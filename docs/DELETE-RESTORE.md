# Hapus dan pulihkan item

Pembaruan 18 November 2026 untuk tugas, pembelian, laporan stok lama, permintaan barang dan template checklist. Hapus memindahkan item ke Tempat sampah, bukan menyatakan pekerjaan selesai. Item dapat dipulihkan melalui aplikasi.

## Cara memakai

1. Buka detail tugas, pembelian atau permintaan barang. Pilih Hapus, baca nama item, lalu Hapus sekarang. Batal hapus tidak mengubah data.
2. Pada template checklist, gunakan ikon tempat sampah pada kartu template, lalu konfirmasi. Snapshot checklist pada tugas yang sudah dibuat tetap utuh.
3. Buka avatar akun lalu Tempat sampah, atau tombol Tempat sampah pada halaman aktivitas, tugas, pembelian, kebutuhan barang atau checklist.
4. Cari judul/nama barang atau pilih jenis/outlet, lalu Pulihkan. Status, jumlah, checklist, komentar, foto dan riwayat sebelumnya dipertahankan. Permintaan CLOSED kembali ke Arsip.
5. Jika item yang dipulihkan belum tampak, periksa filter outlet, periode dan status.

## Hak akses

- Semua tindakan memerlukan login dan akses outlet/workspace saat ini.
- Aktivitas: pembuat item, Owner atau Leader dalam akses outlet. PIC yang hanya ditugaskan tidak otomatis berhak menghapus item milik orang lain.
- Permintaan barang: pembuat permintaan, Owner atau Leader dalam akses outlet. PIC pemenuhan tidak otomatis mendapat hak hapus.
- Template: pembuat template, Owner atau Leader yang mencakup semua outlet template, mengikuti aturan pengelolaan template yang sudah ada.
- Daftar Tempat sampah hanya memuat item yang boleh dikelola akun tersebut. Staff tidak dapat membaca atau memulihkan item sampah milik rekan hanya karena outletnya sama.
- Pemulihan pekerjaan aktif memerlukan outlet dan PIC yang aktif/eligible. Pemulihan pembelian memeriksa duplikat aktif serta sumber laporan stok; sumber yang dihapus perlu dipulihkan terlebih dahulu. Permintaan selesai tetap menyimpan status CLOSED.

## Penyimpanan dan API

Migrasi additive `20261118_z_soft_delete` menambahkan nullable `deletedAt` Timestamptz(3) serta indeks workspace/deletedAt pada Activity, StockRequest dan ChecklistTemplate. Record lama mendapat nilai NULL; tidak ada record pengguna yang dihapus oleh deployment.

- GET `/team/api/trash?kind=activity|request|template&q=...&outletId=...&page=...` mengembalikan data beserta meta. Halaman berisi20 item; jenis, pencarian dan outlet bersifat opsional. Filter status sebelum hapus tidak mengubah status asli.
- DELETE `/team/api/trash/:kind/:id`, body `{version}` memindahkan item ke Tempat sampah.
- POST `/team/api/trash/:kind/:id/restore`, body `{version}` memulihkan item.
- Owner dapat memilih satu item di Tempat sampah, menekan **Hapus permanen**, memeriksa nama dan outlet, lalu mengonfirmasi. POST `/team/api/trash/:kind/:id/purge` menerima `{version,confirm:true}`. Konfirmasi menghapus rincian item dan menjadwalkan pembersihan file lampiran. Catatan audit administratif disimpan.
- Di plugin ChatGPT, minta “Cari tugas persiapan di Tempat sampah”. Pilih item dari hasil pencarian, lalu konfirmasikan penghapusan permanen untuk item tersebut.

Hapus/pulihkan memakai transaksi, row lock dan versi. Tindakan dengan versi lama ditolak409. Aktivitas mempunyai log DELETED/RESTORED, permintaan mempunyai StockRequestLog, dan semua jenis mempunyai AdminLog. Foto/file fisik, komentar, checklist, delivery dan riwayat tidak dihapus.

Filter deletedAt=NULL diterapkan pada daftar/detail normal, Dashboard, progres, laporan/CSV terkini, katalog barang, deteksi duplikat, pemakaian template, hitungan aktivitas outlet dan pengingat. Detail atau foto parent yang dihapus mengembalikan404. Komentar/foto baru diperiksa kembali setelah row lock. Aktivitas dan template yang dihapus tidak dapat dipakai/diperbarui melalui endpoint normal.

Aktif duplikat/source key pembelian dilepas saat hapus dan diperiksa/diperoleh lagi saat pulih, dalam transaksi yang sama. Penghitungan orphan untuk penonaktifan anggota/outlet mengabaikan item sampah; pemulihan kemudian memeriksa ulang kelayakan PIC/outlet. Tidak ada perubahan ke inventory, database atau source FORU POS. POS tetap hanya dipakai untuk login.

Notifikasi yang merujuk item sampah tidak ditampilkan, personal deadline dan eskalasi tidak dibuat untuknya, dan antrean push menolak parent yang dihapus. Notifikasi yang sudah terkirim atau sedang dikirim tidak dapat ditarik kembali dari perangkat. Snapshot ringkasan harian yang sudah tersimpan tetap merupakan sejarah saat snapshot dibuat.

## Validasi

Suite PostgreSQL akhir:25 lulus,0 gagal,0 skip. Enam kelompok baru memeriksa izin pembuat/Leader/Owner dan outlet/workspace, komentar/foto/checklist yang tetap ada, pemulihan file privat, penghapusan bersamaan, versi stale, PIC nonaktif, pelepasan dan pemulihan guard duplikat, CLOSED dengan penerimaan tetap utuh, snapshot template, penolakan update tanpa versi, notifikasi/push yang disembunyikan dan hitungan outlet.

Typecheck API/web, lint dan build lulus. Migrasi database kosong berhasil setelah semua migrasi sebelumnya; rehearsal dan schema diff dipakai sebelum produksi.

Browser DEMO: tugas dihapus dan dipulihkan kembali berstatus Dikerjakan; pembatalan konfirmasi tidak menghapus; permintaan Sirup caramel dihapus/pulih ke Open; template Persiapan Bazar dihapus/pulih beserta langkahnya. Tempat sampah diperiksa pada desktop1366x900 dan mobile390x844; tidak ada overflow horizontal pada keadaan yang diperiksa. Konfirmasi hapus berada di dalam aplikasi. Data PILOT tidak dipakai untuk pengujian mutasi.

## Rilis dan pemulihan aplikasi

Backup database/file/env privat sebelum migrasi. Migrasi rehearsal, cek schema dan kandidat read-only/jobs mati, kemudian migrasi produksi dan ganti hanya image Team Hub. Pertahankan semua backup dan image lama.

Sesudah pengguna mulai memakai Tempat sampah, rollback aplikasi harus tetap mendukung deletedAt. Image lama sebelum fitur ini dapat menampilkan item sampah kembali dan tidak memulihkan guard duplikatnya. Jangan memulihkan dump lama di atas data produksi baru atau menghapus kolom deletedAt untuk rollback.

Rilis aktif di https://foru.web.id/team/ pada18 November2026. Image `foru-team-hub:delete-20261118`, SHA256 `546c0ac43e9bf038dbc89277b2da55eb2e7c59eb2925c922365f68162888a959`. Backup sebelum rilis `/opt/foru-team-hub/v2/backups/20261118T080117Z` lulus checksum dan daftar arsip PostgreSQL dapat dibaca. Rehearsal cocok dengan schema Prisma; migrasi produksi dan health sehat, scheduler aktif. API tempat sampah anonim401, penulisan anonim403, halaman publik200. Bundle publik `index-DmWVlBXp.js` memiliki hash `da698c90d940f89a9eeb041ccae96c18c5ac6db3e47d7e33f684c82d6b20eec0`, sama dengan hasil build lokal.

Semua ID record sebelum rollout tetap ada:5 pengguna,4 outlet,9 aktivitas,6 komentar,43 log aktivitas; tidak ada permintaan stok baru atau template PILOT yang dibuat untuk uji. Container POS/finance tetap sama selama rollout. Browser publik memuat halaman login dan bundle baru; mutasi end-to-end dilakukan pada DEMO lokal, tanpa masuk sebagai staf pada produksi. Kandidat, database uji dan pratinjau lokal dihentikan setelah pemeriksaan.
