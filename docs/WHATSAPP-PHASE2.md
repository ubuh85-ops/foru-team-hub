# WhatsApp tindakan tim — Phase 2

Tanggal persiapan: 1 Desember 2026 (WIB). Perubahan memperluas aplikasi dan antrean Phase 1 yang sama. Source awal: paket FORU-Team-Hub-WhatsApp-Phase1-20261201.zip. Belum diterapkan ke produksi dan tidak ada pesan WA nyata pada validasi Phase 2.

## Peristiwa dan penerima

| Peristiwa | Penerima | Link |
| --- | --- | --- |
| Tugas baru / PIC pertama | PIC utama dan anggota; perilaku Phase 1 dipertahankan | My To Do → detail tugas |
| Penugasan baru/tambahan aktivitas | PIC/anggota yang baru ditambahkan; tugas, laporan stok lama, pembelian | Detail aktivitas |
| Penugasan checklist | PIC baru per langkah, termasuk beberapa PIC melalui plugin | Detail tugas |
| @mention | Anggota aktif yang disebut dan memiliki akses; selain penulis sendiri | Detail aktivitas/diskusi |
| Permintaan barang dibuat | Leader outlet; Owner jika tidak ada Leader aktif | Detail permintaan |
| PIC pemenuhan ditetapkan/diubah | PIC pemenuhan baru | Detail permintaan |
| Barang diproses | PIC outlet/pembuat permintaan | Detail permintaan |
| Barang dikirim | PIC outlet; jumlah kiriman disertakan | Detail permintaan |
| Barang diterima | PIC pemenuhan; jumlah diterima dan sisa kebutuhan disertakan | Detail permintaan |
| Permintaan ditutup | PIC pemenuhan | Detail permintaan/arsip |

Penugasan awal tugas menghasilkan satu WA per penerima; tidak digandakan menjadi ACTIVITY_ASSIGNED. Langkah yang dibuat bersama tugas tercakup dalam penugasan tugas. Perubahan judul, deadline, catatan, centang checklist dan komentar biasa tidak mengirim WA. Tidak menambah overdue reminder, ringkasan harian, approval, atau integrasi inventory POS. Pencatatan stok tetap konfirmasi manual.

Diskusi yang sudah tersedia adalah pada aktivitas tugas, laporan stok lama, dan pembelian. Phase ini tidak menambah modul komentar pada StockRequest lima tahap.

## Kontrol Owner

Akun → Notifikasi WhatsApp menyediakan pengaturan utama dan empat kategori: tugas baru/PIC pertama, penugasan tambahan, @mention, dan alur permintaan barang. Tiga kategori Phase 2 default **nonaktif**, agar migrasi tidak langsung memulai pengiriman baru. Nilai Phase 1 dan nomor anggota yang sudah disimpan dipertahankan. Perubahan dari klien lama yang tidak menyertakan kategori baru tidak meresetnya.

Riwayat dapat difilter menurut status dan jenis. SENT hanya konfirmasi pengajuan dari OpenClaw, bukan bukti diterima di ponsel. Pengaturan komentar pribadi yang nonaktif juga menghentikan WA @mention. Nomor yang tidak terisi/tidak valid dicatat SKIPPED. Pengaturan dan history hanya untuk Owner ruang operasional.

## Keandalan dan akses

Peristiwa dibuat dalam transaksi bisnis. Kegagalan transport WA terjadi setelah commit dan tidak membatalkan pekerjaan. Kunci idempotensi mencakup peristiwa, versi penugasan/ID komentar/ID pengiriman, dan penerima. Assignment yang dihapus lalu ditambahkan kembali adalah penugasan baru; assignment lama yang belum dikirim ditandai SKIPPED saat ada assignment pengganti.

Worker membaca ulang akses, nomor, status anggota, penugasan, checklist dan tahap permintaan sebelum submit. Event kiriman lama dari siklus parsial sebelumnya dilewati. Mengklik penerimaan yang sama lagi tidak menghasilkan event kedua. UNKNOWN tidak dicoba ulang otomatis/manual; retry transient tetap 1/5/15 menit sesuai Phase 1.

Transport tetap bridge privat → Gateway WebSocket send berautentikasi, tanpa agent/LLM. Tidak mengubah container OpenClaw. Kredensial tetap server-only. Semua link mengarah ke aplikasi yang sama, tetap membutuhkan login dan akses. Setelah login, tujuan detail dipertahankan; redirect keluar aplikasi ditolak.

## Persiapan rilis dan rollback

1. Minta persetujuan rilis produksi. Uji WA nyata memerlukan persetujuan penerima/pesan secara terpisah.
2. Buat backup database/attachments dan salin runtime.env serta compose.override.yml privat. Simpan jurnal bridge sesuai prosedur Phase 1.
3. Build source (`npm ci`, `npm run build`) dan image runtime dengan vps/Dockerfile.runtime; bridge Phase 1 tetap dipakai. Paket runtime berisi dist API/web, schema/migrations, scripts, dan vps/runtime. Di VPS, build offline memakai vps/Dockerfile.whatsapp-actions dengan base image Phase 1 yang sudah diverifikasi; manifest dependensi tidak berubah. Client Prisma dibuat ulang dari schema baru tanpa mengunduh paket.
4. Di VPS, gunakan env/network database yang sama dan image baru untuk `node scripts/database.mjs migrate`. Migrasi 20261201_whatsapp_actions bersifat aditif; hapus indeks unique lama per task/event dan pertahankan indeks unique idempotencyKey. Tidak membuat event untuk data historis.
5. Hentikan Team Hub dengan grace period 120 detik dan ganti hanya image service team. Jalankan health check, cek assets publik, akses Owner/staff dan metadata MCP. Jangan mengganti POS, finance, atau Gateway.
6. Owner mengaktifkan kategori yang diinginkan. Untuk melihat tampilan baru, muat ulang halaman/PWA sebelum membuka Akun. Nomor anggota lain harus diisi sendiri; tidak ada nomor hardcoded.
7. Jika perlu rollback, hentikan worker dan tetapkan WHATSAPP_NOTIFICATION_ENABLED=false sebelum memulihkan image Phase 1. Jangan mengandalkan toggle kategori baru: worker Phase 1 belum memahami event Phase 2. Biarkan WhatsApp dijeda sampai antrean Phase 2 ditinjau atau image Phase 2 dipulihkan. Kolom/enum tambahan tetap dapat disimpan. Untuk rollback penuh, pulihkan backup database dalam jendela pemeliharaan. Jangan mengirim ulang UNKNOWN.

## Validasi

Suite PostgreSQL menggunakan database khusus bernama foru_hub_test di loopback container uji berlabel foru.purpose=team-hub-v2-tests. Seluruh pengiriman memakai provider mock; tidak memakai token bridge atau Gateway produksi. Container uji dihentikan setelah suite selesai. Pemeriksaan meliputi jalur web/plugin, default kategori, akses, nomor, rollback transaksi, duplicate event, penugasan ulang, mention, kiriman parsial, retry/UNKNOWN, filter history dan redirect login.

Pratinjau browser memakai respons API sintetis tanpa database/transport produksi. Menu Owner dan lima pengaturan tampil; layar ponsel 390×844 tidak mempunyai overflow horizontal pada dialog. Pengiriman uji pada pratinjau dinonaktifkan. Pratinjau ditutup setelah pemeriksaan.

Hasil: **91 pengujian lulus, 0 gagal, 0 dilewati**. Sembilan migrasi berhasil diterapkan; Prisma migrate diff tidak menemukan perbedaan schema. Build API/web dan pemeriksaan ESLint file yang berubah lulus. Bukti suite tersimpan lokal di work/phase2/validation.log. Image uji: foru-team-hub:wa-actions-tests-20261201. Produksi Phase 1 dan bridge tetap healthy setelah pengujian.
