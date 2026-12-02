# Validasi My To Do — 19 November 2026

- URL https://foru.web.id/team/my-todo; sidebar di bawah Dashboard, menu ponsel dan pintasan akun.
- Image foru-team-hub:my-todo-20261119b, ID sha256:1d305f5e109744e08d36e79b5785c751d0c8727d9471978abe194b730e02997d.
- Bundle index-7dU7GukP.js, SHA256 8848243ef5b0bfd3105159a18b589ddef70828acd6704a230c3f5aa2effaff49; unduhan publik identik dengan build dan memuat My To Do.
- API/web typecheck, ESLint dan build berhasil. Perubahan source hanya frontend; endpoint, database, akses role dan query PIC/anggota memakai implementasi yang sudah diuji pada rilis sebelumnya. Tidak mengulang seluruh suite backend untuk perubahan ini.
- Uji browser DEMO: awal Owner Demo tidak memiliki tugas aktif, meskipun dapat membaca tugas tim lain. Tugas baru dengan PIC Owner muncul sebagai satu tugas. Setelah Owner dimasukkan sebagai anggota tugas weekend dengan PIC Ari, kedua tugas muncul; tugas exhaust Ari yang tidak melibatkan Owner tetap tidak muncul.
- Arsip pribadi hanya menampilkan SOP milik Owner; tugas selesai grinder milik Eka tidak ikut muncul. Filter PIC tidak ditampilkan pada My To Do; permintaan daftar dan hitungan memakai ID akun yang sedang masuk. Menu Tugas tetap menyediakan tampilan tim.
- Menu ponsel390px membuka My To Do dan menutup drawer; tidak ada luapan horizontal atau console error. Navigasi sidebar dapat digulir agar semua menu tetap dapat dibuka.
- Rehearsal schema diff kosong; produksi tanpa migrasi. Health/scheduler sehat, halaman My To Do200, API anonim401, write anonim403; login publik tampil setelah reload. Tidak login memakai password staf atau menguji push nyata.
- Backup sebelum rilis /opt/foru-team-hub/v2/backups/20261119T032145Z terverifikasi. Seluruh ID lama dipertahankan: 5 user, 4 outlet, 17 activity, 9 comment, 1 attachment, 91 activityLog, 0 checklistTemplate, 12 stockRequest, 5 stockDelivery, 47 stockRequestLog. POS/finance sebelum/sesudah tetap identik. Tidak membuat data uji di PILOT.
- Backup sesudah rilis /opt/foru-team-hub/v2/backups/20261119T032346Z juga terverifikasi. Kedua kandidat, database uji, server preview dan tunnel sudah dihentikan; backup/image lama disimpan.
