# Alur stok outlet — konfirmasi manual

Permintaan pengguna 18 November 2026, termasuk dua penyesuaian terakhir: **gunakan halaman Stok & Kebutuhan yang sudah ada** dan **tidak mengintegrasikan inventory POS**. Tidak ada menu sidebar tambahan dan tidak ada approval.

## Pemakaian

1. PIC outlet membuka Stok & Kebutuhan → Buat Permintaan. Pilih outlet, pilih/ketik nama barang, jumlah, satuan, Normal/Urgent, dan catatan opsional. Outlet, satuan dan prioritas sudah memiliki default; nama yang pernah digunakan dapat dipilih lagi. Permintaan mendapat nomor dari database dan status OPEN.
2. Leader/Owner mendapat notifikasi. Jika belum ada Leader aktif pada outlet tersebut, notifikasi diterima Owner. Leader menetapkan PIC pemenuhan lalu Proses; PIC pemenuhan yang sudah ditetapkan juga dapat menekan Proses. Status PROCESSING.
3. PIC pemenuhan menekan Barang Dikirim dan mengisi jumlah. Status DELIVERED; PIC outlet mendapat notifikasi. Satu kiriman harus diterima dahulu sebelum kiriman berikutnya.
4. PIC outlet mengecek jumlah, mencatat stok masuk pada pencatatan inventory yang dipakai sehari-hari, lalu mengisi jumlah diterima dan mencentang **Stok masuk sudah saya catat di inventory**. Referensi/catatan stok masuk opsional. Klik Barang Diterima. Status RECEIVED.
5. PIC outlet menekan Selesai setelah seluruh kebutuhan terpenuhi dan semua kiriman memiliki konfirmasi stok masuk. Status CLOSED. Leader/Owner atau PIC pemenuhan tidak dapat menutup permintaan milik PIC outlet lain.

Team Hub menyimpan **pernyataan konfirmasi manual**, nama PIC, waktu, jumlah dan referensinya. Team Hub tidak memverifikasi buku/sistem inventory eksternal dan tidak mengubah kuantitas stok di POS. Tidak ada pemanggilan API inventory POS atau perubahan source/database inventory POS. Login FORU POS tetap dipakai sebagaimana sebelumnya.

## Pengiriman sebagian

Setiap kiriman mempunyai catatan sendiri. Sisa dihitung dari jumlah diminta dikurangi jumlah yang sudah diterima dan dikonfirmasi. Contoh: diminta12, dikirim8, diterima6 → sisa6. Status RECEIVED diberi keterangan diterima sebagian; Selesai belum tersedia. PIC pemenuhan mengirim sisanya, status kembali DELIVERED untuk kiriman terbaru. Catatan kiriman sebelumnya tetap utuh.

Jumlah dikirim tidak boleh melebihi sisa kebutuhan, jumlah diterima tidak boleh melebihi kiriman/sisa, kuantitas harus positif maksimal tiga desimal. Total dikirim dapat melebihi diminta jika kiriman sebelumnya diterima lebih sedikit; sisa selalu dihitung dari jumlah yang benar-benar diterima.

## Penyederhanaan dan kompatibilitas

- Sidebar tetap Stok & Kebutuhan. Desktop menampilkan lima ringkasan status, filter, tabel, dan panel detail; ponsel menggunakan kartu, filter status ringkas, dan tombol tambah di navigasi bawah.
- Tab Laporan stok sebelumnya mempertahankan akses ke laporan lama. Jalur input stok baru dari tombol tambah dan pemilih jenis Stok menggunakan formulir kebutuhan yang sama.
- PIC outlet tetap pembuat permintaan; PIC pemenuhan disimpan terpisah. Mengganti PIC pemenuhan tidak memindahkan hak penerimaan/penutupan.
- Edit rincian hanya saat OPEN oleh PIC outlet atau pengelola outlet. PIC pemenuhan hanya dapat diubah Leader/Owner, bukan saat pengiriman berjalan atau setelah CLOSED.
- Data DEMO terpisah. Lima permintaan contoh hanya ditambahkan saat membuka/menjalankan seed demo; tidak diisikan ke PILOT.
- KPI stok dan progres outlet/laporan menyertakan kebutuhan baru. CSV menyertakan baris STOCK_REQUEST dan nomor/jumlah/satuan permintaan. Riwayat stok lama tetap disimpan.

## API

Semua route pada `/team/api/stock-requests` memakai auth, CSRF dan scope outlet yang sama dengan aplikasi. Input divalidasi server. List mendukung `outletId,status,priority,q,page,pageSize`. Status hanya OPEN, PROCESSING, DELIVERED, RECEIVED, CLOSED. Prioritas hanya NORMAL/URGENT.

| Method | Path | Payload / hasil |
|---|---|---|
| GET | `/` | `{data,counts,meta}`; counts mengikuti outlet/prioritas/search, bukan tab status |
| GET | `/catalog?outletId=...&q=...` | Nama dan satuan dari permintaan sebelumnya pada outlet yang boleh dibaca |
| POST | `/` | `{outletId,itemName,requestedQuantity,unit,priority,notes?}`; requester selalu actor |
| GET | `/:id` | Detail, kiriman, sisa, hak tindakan dan riwayat |
| PATCH | `/:id` | Payload lengkap + version; outlet tidak dapat dipindah |
| POST | `/:id/assign` | `{version,fulfillmentPicId}` |
| POST | `/:id/process` | `{version,fulfillmentPicId?}` |
| POST | `/:id/deliver` | `{version,quantity}` |
| POST | `/:id/receive` | `{version,deliveryId,quantity,stockInConfirmed:true,stockInReference?}` |
| POST | `/:id/close` | `{version}` |

Penerimaan memakai transaksi dan row lock pada permintaan. Pengulangan penerimaan yang identik pada deliveryId sama mengembalikan duplicate:true tanpa menambah catatan, notifikasi atau jumlah. Pengulangan dengan jumlah/referensi berbeda ditolak409. Versi lama pada edit/proses/kirim/tutup ditolak409. Ini mencegah **konfirmasi ganda di Team Hub**, bukan pencatatan manual ganda di sistem luar.

## Database dan rilis

Migrasi additive `20261118_stock_requests`: StockRequest, StockDelivery, StockRequestLog, enum status, dan FK Notification.stockRequestId. Tabel/record aktivitas lama tidak dipetakan ulang. Nomor permintaan memakai sequence unik; nomor dapat melompat karena transaksi/seed DEMO dan tidak digunakan ulang.

Tidak ada dependency baru. Runtime, auth, role, notifikasi, PWA, backup dan Compose yang sudah ada dipakai kembali. Sebelum rollout: backup PostgreSQL+file+env privat, migrasi rehearsal dan cek kesesuaian schema, health kandidat dengan jobs dimatikan, lalu migrasi final dan ganti image aplikasi. Rollback image lama tetap dapat memakai schema additive; jangan drop tabel baru atau memulihkan database lama setelah ada penulisan baru.

## Pengujian

- Lint, typecheck dan build lulus. Suite PostgreSQL: **19 lulus**, termasuk enam kelompok khusus stock flow/Arsip, dengan0 skip/0 gagal pada pengujian akhir.
- Role/outlet scope, requester tidak dapat dipalsukan, Leader notification/fallback Owner, assign PIC eligible, hanya fulfillment PIC mengirim, edit hanya OPEN, version conflict, dan dua pengiriman bersamaan diuji.
- Konfirmasi stok wajib; dua penerimaan bersamaan menghasilkan satu catatan. Penerimaan dengan nilai berbeda ditolak. Pengiriman parsial, sisa kebutuhan, penutupan hanya oleh PIC outlet, dan larangan tutup sebelum stok dikonfirmasi diuji.
- Filter, search nomor, katalog historis, riwayat, notifikasi/deep link, demo isolation, KPI dan ekspor CSV diuji. Daftar aktif menolak CLOSED; Arsip hanya menampilkan CLOSED dan tetap dibatasi outlet/workspace. Riwayat serta kiriman tetap dapat dibuka setelah pengarsipan. Dashboard recent tidak menyertakan aktivitas DONE.
- Browser DEMO: buat permintaan, proses, kirim2 dari4, terima dengan centang konfirmasi, sisa2 tetap terbuka, kirim sisanya, terima dan tutup. Form input stok umum diarahkan ke alur ini. Deep link dimuat ulang dengan satu panel detail.
- Desktop1672/default1265, tablet768, mobile390 dan320 diperiksa tanpa overflow horizontal pada keadaan yang diperiksa. Screenshot desktop/mobile berisi DEMO, bukan data aktual.
- Performa staf di dunia nyata/target30 detik belum diuji bersama staf; formulir baru memerlukan dua isian utama setelah default dan satu submit. Push perangkat nyata tetap memerlukan izin dan uji perangkat; notifikasi in-app tersimpan di database.
- Catatan dependency development pada VALIDATION.md masih berlaku; tidak ada paket baru untuk stock flow.

## Hasil rilis VPS — 18 November 2026

- Aktif di https://foru.web.id/team/stock, image `foru-team-hub:stock-manual-20261118`, SHA256 `7f88f74154e1b83a194b400d31a22d84df4b69d9114356b62008d9afc7eb7e36`.
- Migrasi rehearsal cocok dengan schema Prisma (tidak ada perbedaan); kandidat sehat dengan scheduler mati. Migrasi produksi additive berhasil dan aplikasi sehat dengan scheduler aktif.
- Backup sebelum rilis: `/opt/foru-team-hub/v2/backups/20261118T033944Z`; checksum database/file lulus dan daftar isi arsip PostgreSQL dapat dibaca. Backup setelah rilis: `/opt/foru-team-hub/v2/backups/20261118T034229Z`.
- Semua ID record lama yang dicatat sebelum rollout tetap ada: 5 pengguna, 3 outlet, 7 aktivitas, 3 komentar, 32 log. Tidak membuat permintaan PILOT atau DEMO pada produksi. Seed DEMO hanya dipakai di lingkungan uji.
- Container POS dan finance tidak berganti selama rollout. Tidak ada perubahan inventori POS, sumber POS, atau database POS.
- HTTP publik: halaman200, health200 dengan `stockRequests:true` dan `stockInMode:manual`; pembacaan anonim401 dan penulisan anonim403. Hash bundle publik sama dengan hasil build lokal.
- Browser publik menampilkan halaman login dengan bundle baru. Uji alur lengkap menggunakan DEMO lokal; login produksi sebagai staf/PIC belum diuji dalam pemeriksaan ini.
- Kandidat dan database uji terpisah dihentikan setelah verifikasi. Image lama dan cadangan dipertahankan untuk rollback aplikasi tanpa menghapus tabel/permintaan baru.

## Pemisahan daftar aktif dan Arsip

Permintaan CLOSED diarsipkan secara otomatis berdasarkan status, tanpa menghapus record atau memindahkan tabel. GET `/stock-requests` secara default mengembalikan hanya OPEN/PROCESSING/DELIVERED/RECEIVED; tambahkan `archived=true` untuk daftar CLOSED. Filter status tidak dapat melewati batas daftar aktif/Arsip. Total, pagination dan jumlah per status dihitung dalam daftar yang sedang dibuka; filter outlet, pencarian, prioritas dan kontrol akses tetap berlaku.

Tab **Arsip** ada di halaman Stok & Kebutuhan. Setelah Selesai berhasil, detail ditutup, daftar aktif dan jumlahnya diperbarui, serta pesan menjelaskan bahwa permintaan masuk Arsip. Arsip dapat membuka detail, pengiriman dan riwayat; tidak menyediakan tombol perubahan status. Tautan yang disalin dari permintaan CLOSED menyertakan `view=archive`.

Aktivitas Terbaru pada Dashboard hanya menampilkan aktivitas aktif; KPI Selesai dan laporan tetap menghitung sejarah penyelesaian. Data aktivitas lama tidak diubah status/arsipnya oleh pembaruan ini.

Browser DEMO memverifikasi penutupan Cup plastik: daftar aktif turun dari4 menjadi3, Arsip naik dari1 menjadi2, dan detail kiriman/riwayat tetap utuh. Arsip desktop1672 dan mobile390 diperiksa, tanpa overflow horizontal pada ponsel. Screenshot Arsip menggunakan DEMO.

Pembaruan Arsip aktif pada18 November2026, image `foru-team-hub:stock-archive-20261118`, SHA256 `18334a0291eff1e803e3038e283dc1c8f46f8042fbce0be894c07672f8232003`. Tidak memerlukan perubahan schema tambahan. Backup sebelum pembaruan `/opt/foru-team-hub/v2/backups/20261118T035541Z` lulus checksum dan arsip PostgreSQL dapat dibaca. Semua ID record sebelum rollout tetap ada, termasuk35 log aktivitas pada snapshot tersebut. Tidak membuat data permintaan PILOT/DEMO pada produksi. Bundle publik `index-Bdchcvff.js` memiliki hash SHA256 `80eb5e6db3a91cfbbfc84cb34b9f9117369f0cd7543fcd3b4b426c2e71f3d1c1`, sesuai build lokal. Health aktif, pembacaan anonim401 dan penulisan anonim403; container POS/finance tetap sama. Pengujian akhir setelah perubahan dashboard:19 lulus,0 gagal/skip.
