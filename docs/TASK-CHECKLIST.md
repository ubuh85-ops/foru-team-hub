# Tugas & Checklist FORU

## Tujuan

Mengelola pekerjaan outlet maupun pekerjaan umum melalui satu PIC utama, beberapa anggota, checklist, catatan dan foto. Desain mengikuti referensi PRD pengguna: daftar tugas dengan progres, detail checklist berdampingan dengan diskusi di desktop, dan kolom bertumpuk di ponsel.

## Aturan produk

- Outlet opsional khusus TASK. Stock alert dan pembelian tetap wajib memiliki outlet.
- **Umum bersifat privat**: hanya pembuat, PIC utama, anggota dan Owner dalam workspace yang sama. Leader di luar tim tugas tidak mendapat akses.
- Tugas ber-outlet mengikuti akses outlet yang sudah ada. PIC utama dan anggota harus aktif serta memiliki akses outlet; tugas Umum dapat melibatkan anggota lintas outlet.
- Satu PIC utama; anggota tidak boleh menduplikasi PIC utama. Maksimal 30 anggota.
- Checklist maksimal 60 langkah. PIC langkah dipilih dari PIC utama atau anggota tugas. Langkah tanpa PIC dapat dikerjakan oleh anggota tugas.
- Pembuat dapat mengelola metadata. PIC utama dapat mengelola tugas dan seluruh checklist. Anggota Staff hanya dapat mencentang/mencatat langkah miliknya atau yang belum diberi PIC. Owner/Leader yang memang dapat membaca tugas dapat mengelola checklist.
- Progres = langkah tercentang / jumlah langkah, dibulatkan ke persen. Tanpa checklist ditampilkan 0/0, 0%; PIC utama tetap boleh menyelesaikan tugas tersebut.
- Status Open → Dikerjakan → Selesai. Centang pertama otomatis menjadikan Open sebagai Dikerjakan. Progres 100% tidak otomatis menutup tugas: **hanya PIC utama** boleh menyelesaikannya setelah semua langkah dicentang.
- Pengelola dapat membuka kembali tugas selesai. Checklist yang sudah dicentang tetap dipertahankan untuk audit; buka kembali tidak sama dengan memakai ulang.
- Pakai ulang/template membuat tugas baru dengan seluruh centang, catatan dan PIC langkah kosong. Anggota lama tidak disalin diam-diam. Label langkah lama tidak dapat dihapus/diubah; tambahkan langkah baru untuk menjaga riwayat.
- Hapus memindahkan tugas ke Tempat sampah dan dapat dipulihkan sesuai akses. Tugas tidak dihapus permanen.
- Penugasan tugas/checklist, komentar, @mention dan perubahan status menghasilkan notifikasi dalam aplikasi untuk penerima yang masih berhak membaca tugas. Pengiriman push mengikuti pengaturan perangkat yang sudah ada.
- @mention tidak memberikan akses baru. Untuk tugas Umum, tambahkan orang sebagai anggota lebih dahulu. Mention orang tanpa akses ditolak.
- Tidak ada approval, Gantt, procurement kompleks atau integrasi stok POS.

## Arsitektur

Memakai React + TypeScript, React Query, React Hook Form/Zod, API Express, Prisma/PostgreSQL serta autentikasi POS dan peran FORU yang sudah berjalan. Modul UI `tasks.tsx` memakai API aktivitas yang sama, bukan menyimpan data di browser.

Perubahan data melalui migrasi `20261118_zz_task_team`: Activity.outletId nullable dengan CHECK hanya TASK boleh NULL; tabel ActivityMember; ChecklistStep.picId; CommentMention; NotificationType.MENTION. Tugas lama tetap memiliki outlet/PIC dan tidak diubah menjadi Umum.

`activityScope`/`canViewActivity` menjadi sumber aturan baca. Aturan diterapkan di daftar, detail, pencarian, hitungan dashboard, laporan/CSV, lampiran, notifikasi, pengiriman push, dan Tempat sampah. Perubahan keanggotaan langsung mencabut akses baca/notifikasi berikutnya; PIC langkah anggota yang dikeluarkan dikosongkan.

Semua perubahan status/checklist/metadata memakai version compare-and-swap. Konflik menghasilkan 409 dan UI memuat ulang data. Komentar mengunci baris tugas dan memeriksa ulang akses di transaksi. Mention deduplikasi per komentar.

API tambahan: GET `/activities/task-people`, GET `/activities/task-summary`, GET `/activities/:id/mention-candidates`. POST/PATCH aktivitas menerima `outletId: null` dan `memberIds`. PUT checklist menerima `picId`. DTO menyertakan progres dan izin tindakan; server memvalidasi ulang semua izin.

## Demo dan validasi

Dua tugas Umum ditambahkan **hanya ke workspace DEMO** lewat seed idempotent. Tidak ada tugas, komentar atau notifikasi uji yang dibuat di PILOT. Pengujian otomatis menggunakan PostgreSQL terpisah dan mock pengiriman push. Bukti hasil final serta pemeriksaan desktop/ponsel dicatat pada hasil rilis.

## Operasi rilis

Uji migrasi pada rehearsal, lalu backup database dan data sebelum migrasi produksi. Simpan versi/image sebelumnya. Setelah ada tugas Umum, jangan menjalankan image lama yang mengasumsikan outlet wajib: gunakan image perbaikan yang kompatibel, atau lakukan prosedur pemulihan penuh dengan persetujuan pemilik karena pemulihan backup dapat kehilangan perubahan baru.
