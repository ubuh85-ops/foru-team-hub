# Validasi Arsip tugas — 19 November 2026

- URL: https://foru.web.id/team/tasks?archived=true.
- Image: foru-team-hub:task-archive-20261119; ID sha256:87ced8f7aca431fa7423c27d20075d063fa63b3bdf730a04d2cc455e23c65257.
- Bundle index-BPBn4V2g.js, SHA256 b96edec8c99f3b7a0ea8392a0ccaa9c76dc984bf265827a35784e093fbab29c7; HTTPS cocok dengan build dan memuat UI Arsip tugas.
- Typecheck API/web, ESLint, production build dan 37/37 tes berhasil. Peringatan ukuran bundle >500kB dan deprecation query pg sebelumnya masih ada.
- Tes baru: selesai hilang dari daftar aktif/global, arsip scope/filter/hitung tepat, laporan/CSV tetap memuat penyelesaian, buka kembali, hapus/pulihkan tetap mengarsipkan tugas DONE, tugas Umum selesai lama otomatis masuk arsip tanpa backfill dan tetap privat.
- Demo browser: 2 aktif/2 arsip → buka kembali Update SOP → 3 aktif/1 arsip → selesaikan → 2 aktif/2 arsip. Filter Umum di Arsip bekerja. Desktop dan layar390px diperiksa; tidak ada luapan horizontal atau console error.
- Rehearsal schema diff kosong. Produksi tidak memakai migrasi baru. Pemeriksaan baca saja atas query produksi: 0 tugas DONE pada daftar aktif, 6 pada Arsip, 3 aktif pada snapshot pemeriksaan. Tidak menulis record operasional untuk pengujian.
- Health/scheduler sehat, halaman200, API anonim401, write anonim403; login publik terlihat setelah reload. Tidak masuk menggunakan password staf atau menguji push nyata.
- Seluruh ID lama dipertahankan: 5 user, 4 outlet, 14 activity, 8 comment, 1 attachment, 83 activityLog, 0 checklistTemplate, 12 stockRequest, 5 stockDelivery, 44 stockRequestLog. Container POS/finance tetap identik sebelum/sesudah rilis.
- Backup sebelum rilis /opt/foru-team-hub/v2/backups/20261119T025023Z dan sesudah rilis /opt/foru-team-hub/v2/backups/20261119T025256Z; checksum database/files dan daftar pg_restore valid. Kandidat, database uji, dev server dan tunnel telah dihentikan; image/backup sebelumnya dipertahankan.
- Source pekerjaan ini ada di salinan Team Hub terpisah dalam work/foru-team-hub-task-archive pada workspace POS, karena direktori sebelumnya kini hanya dapat dibaca. Source POS tidak diubah. Perintah build/test mengikuti package Team Hub yang berbasis npm; tidak menjalankan ulang tes POS yang tidak diubah.
