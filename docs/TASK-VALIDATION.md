# Validasi rilis Task & Checklist — 18 November 2026

- URL https://foru.web.id/team/tasks.
- Image `foru-team-hub:task-team-20261118b`, ID `sha256:60eba98562488601dfba5174d12b49056f2f78300e8f75eea50590891db75c7d`.
- JS `index-BJyW4vFq.js`, SHA256 `a866707344e2319c8da7b7ca98d0a6aa181da9b00b77084a85a56bde3579a797`, unduhan HTTPS identik dengan build lokal.
- API/web typecheck, ESLint, production build berhasil. Build memberi peringatan ukuran bundle >500 kB; belum dilakukan pemisahan bundle. Peringatan deprecation query paralel pg masih ada, tanpa kegagalan pengujian.
- 31/31 tests pass, PostgreSQL khusus uji. Mencakup regresi auth POS, stok/pembelian, partial delivery/manual stock-in, arsip, hapus/pulihkan dan tugas tim privat.
- Rehearsal: 6 migrasi applied; Prisma diff: No difference detected. Kandidat READ_ONLY=true/RUN_JOBS=false sehat, API anonim 401.
- Produksi: migrasi `20261118_zz_task_team` sukses; scheduler=true dan features.taskTeam=true, trash=true, stockInMode=manual. Halaman /tasks 200, API anonim 401, write anonim 403. Halaman login tampil sesudah reload browser publik.
- Backup sebelum migrasi `/opt/foru-team-hub/v2/backups/20261118T092457Z`; checksum database/files dan daftar isi pg_restore valid.
- Backup sesudah rilis `/opt/foru-team-hub/v2/backups/20261118T092727Z` juga terverifikasi. Dua kandidat dan database uji sudah dihentikan; hanya Team Hub produksi/database serta layanan POS/finance semula yang berjalan.
- Verifikasi semua ID lama tetap ada: 5 user, 4 outlet, 11 activity, 6 comment, 1 attachment, 53 activityLog, 0 checklistTemplate, 6 stockRequest, 0 stockDelivery, 12 stockRequestLog. Ini snapshot rilis, bukan nilai demo untuk digunakan operasional. Container POS/finance sebelum/sesudah identik.
- DEMO UI: create Umum primary Owner Demo + Ari/Eka, checklist assignment, auto-save 0/50/100%, mention persist, primary completion, status counts, general filter, reuse form, desktop1366 dan mobile390/320. Tidak ada browser console error.
- Tidak login memakai password staf, tidak membuat perubahan uji PILOT, tidak mengirim push nyata. Uji perangkat PWA/push background masih perlu dilakukan staf pada perangkat masing-masing.
- Backup/image lama disimpan. Setelah tugas Umum dibuat, rollback harus memakai image kompatibel dengan nullable outlet; jangan langsung menjalankan image lama yang mengasumsikan outlet selalu ada.
