# FORU Team Hub v2 — pelaksanaan

Spesifikasi sumber: lampiran pengguna 18 November 2026; mockup adalah acuan visual, bukan data operasional.

## Keputusan

- Versi baru React 19/TypeScript/Vite/Tailwind/Lucide/React Router/TanStack Query/React Hook Form/Zod, API Express/TypeScript/Prisma/PostgreSQL.
- Pertahankan login FORU POS, penugasan tim/outlet, komentar/lampiran/riwayat, reusable checklist, preferensi push, dan proses pengingat VPS. Semua izin diperiksa server.
- Hanya tiga status aktivitas: OPEN, IN_PROGRESS, DONE. Tidak ada approval/rejection baru. Status pembelian lama dipetakan dengan riwayat migrasi; penolakan lama diarsipkan untuk tidak dianggap pembelian selesai.
- PostgreSQL/database, volume dan container milik Team Hub terpisah dari POS/finance. Versi SQLite lama menjadi cadangan rollback; jangan menulis ke dua versi sekaligus.
- Seed demo terpisah memakai penanda workspace DEMO; data pilot diimpor dari salinan akhir database lama, bukan mockup.

## Urutan dan bukti

- [x] Foundation: schema/migrasi, login/sesi, pengguna/outlet, layout.
- [x] Operasional: create/edit/reassign/status/reopen, stok/pembelian, validasi/otorisasi, checklist/template.
- [x] Dashboard/report: agregasi DB, periode WIB, progres/deadline, pagination/filter server.
- [x] Kolaborasi: komentar, foto, notifikasi, audit before/after, push/pengingat dipertahankan.
- [x] Kualitas: lint, typecheck, tes API PostgreSQL aktual, build, tampilan desktop/tablet/mobile, migrasi/backup/rollback.
- [x] Delivery: deployment VPS, verifikasi publik, source/README/API docs/env/Compose/seed/hasil tes.

## Batas penggantian produksi

Jangan ganti layanan lama sebelum kandidat lulus tes, schema dan pengalihan siap, snapshot akhir tervalidasi, dan rollback mempunyai image/database/konfigurasi yang tepat. Ruang VPS teramati hanya sekitar 1,4 GB; gunakan layer runtime kecil dan image PostgreSQL yang sudah tersedia. Jangan menghapus image, volume atau backup lama tanpa kebutuhan dan izin yang tepat.

Rilis VPS aktif 18 November 2026, health200 dan scheduler aktif. Perbandingan 47 catatan migrasi cocok. Tes core/otorisasi 13 lulus; lint/typecheck/build lulus. Backup PostgreSQL dipulihkan ke database verifikasi terpisah. Lihat VALIDATION.md untuk batas pengujian dan advisory development yang belum dipatch upstream.
