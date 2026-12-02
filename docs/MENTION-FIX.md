# Perbaikan rekomendasi mention

Pengguna melaporkan mengetik `@go` tanpa rekomendasi. Pemilih nama sebelumnya hanya dipakai di diskusi tugas. Kolom komentar aktivitas stok lama/pembelian masih berupa textarea biasa walaupun API-nya sudah mengenali mention.

Perbaikan memakai komponen MentionInput bersama pada seluruh kolom komentar aktivitas yang sudah tersedia: tugas, laporan stok lama, dan pembelian. Modul permintaan barang lima tahap belum memiliki kolom komentar; rilis ini tidak menambahkannya.

- Ketik `@` untuk daftar anggota yang boleh membaca aktivitas. Ketik lanjutan nama/username untuk menyaring, misalnya `@go`.
- Rekomendasi ditampilkan di atas textarea, bukan di bawahnya. Memuat, gagal memuat (dengan Coba lagi), dan hasil kosong memiliki keterangan berbeda.
- Klik nama atau gunakan panah atas/bawah dan Enter. Escape menutup rekomendasi tanpa menutup dialog. Tombol Sebut anggota tersedia sebagai alternatif.
- Penyisipan mengikuti posisi kursor, termasuk di tengah catatan dan setelah baris baru; alamat email tidak memicu pemilih.
- Kirim komentar setelah memilih nama agar notifikasi tersimpan. Mengetik/menyeleksi nama saja tidak mengirim notifikasi.
- Akses privat tugas Umum dan validasi penerima di server dipertahankan. Mention tidak memberi akses baru atau mengaktifkan izin push secara otomatis.

Perubahan tampilan saja; tidak ada perubahan skema, stok POS, akun atau peran pengguna. Pengujian kursor/penyisipan ditambahkan, selain regresi aplikasi dan pemeriksaan browser dengan data DEMO.

## Hasil rilis

- 18 November 2026; https://foru.web.id/team/ memakai image `foru-team-hub:mention-fix-20261118`, ID `sha256:fcc2dd8f51c4e8383d3a7a475ee0865d138b5787dc98969b623c9c9451f58254`.
- Bundle `index-Cnhvi1k1.js`, SHA256 `77723386a2ef3b1920f4cb072b7ae75bfd69e14e063104084576e93840254bc5`. Unduhan HTTPS cocok dan memuat komponen rekomendasi nama.
- 33/33 tes lulus, typecheck, ESLint dan production build berhasil. Peringatan ukuran bundle/deprecation pg sebelumnya tetap ada.
- Browser DEMO: `@go` menampilkan Gofur Demo pada komentar stok lama dan diskusi tugas; klik menyisipkan @gofur-demo; panah bawah + Enter memilih @eka-demo. Komentar DEMO tersimpan dengan tepat satu CommentMention dan satu Notification.MENTION untuk Gofur Demo. Layout390px tanpa luapan horizontal atau console error.
- Rehearsal schema diff kosong; produksi tanpa migrasi baru. Health/scheduler sehat, halaman200, API anonim401, write anonim403. Login publik tampil setelah reload; tidak memakai password staf untuk uji.
- Backup sebelum rilis `/opt/foru-team-hub/v2/backups/20261118T123502Z` terverifikasi. Semua ID lama dipertahankan: 5 user, 4 outlet, 14 activity, 8 comment, 1 attachment, 83 activityLog, 0 checklistTemplate, 8 stockRequest, 5 stockDelivery, 39 stockRequestLog. Tidak membuat data demo di PILOT. Container POS/finance tidak berubah.
- Pengguna dengan halaman/PWA yang sudah lama terbuka perlu memuat ulang sekali untuk memakai kolom komentar yang baru. Jangan menghapus data aplikasi/login.
- Backup sesudah rilis `/opt/foru-team-hub/v2/backups/20261118T123704Z` juga terverifikasi; kandidat, pratinjau lokal, tunnel dan database uji telah dihentikan. Image/backup lama tetap disimpan.
