# Hasil validasi — 18 November 2026

## Rilis

- URL aktif: https://foru.web.id/team/
- Cutover terverifikasi sekitar 09.19 WIB, 18 November 2026.
- Runtime image: `foru-team-hub:v2-20261118-final`.
- Image ID: `sha256:d60e184813ca2b82988ecebc6a74cae9aa6e8d067ef7c7165d262810764f31a8`.
- JavaScript publik: `index-BQjKHHlc.js`, SHA256 `508d57d29298b17deac42f26afb1e9f34d2d20563fe841aa8997b7da8f506d15`. Hasil unduhan HTTPS identik dengan file dalam image dan build lokal.
- Nginx syntax check lulus; hanya upstream `/team/` dialihkan ke v2. POS/finance tetap sehat.
- Pemeriksaan pertama cutover sempat gagal saat membuka snapshot SQLite WAL dari mount read-only setelah v1 berhenti; pemulihan otomatis mengaktifkan v1 kembali. Percobaan akhir menggunakan koneksi SQLite read-only dengan izin metadata WAL/SHM pada mount, berhasil. Tidak ada mutasi record v1 atau impor ganda.

## Pemeriksaan otomatis

| Pemeriksaan | Hasil |
|---|---|
| ESLint (termasuk typescript-eslint8.73.0) | Lulus |
| TypeScript API + frontend | Lulus |
| Prisma Client generate | Lulus |
| Prisma deploy migrations | Tiga migrasi lulus di test, rehearsal dan final |
| Test API/core/otorisasi | 13 lulus, 0 gagal, 0 dilewati; PostgreSQL sungguhan |
| CLI setup dari .env contoh | Migrasi dan seed DEMO lulus tanpa variabel shell manual |
| Vite + API production build | Lulus setelah pembaruan alat development |
| Runtime image Linux/aarch64 | Dibangun dan healthy di VPS |
| `npm audit --omit=dev` | 0 vulnerabilities pada pemeriksaan terakhir |
| Audit semua dependencies | 10 referensi high dari satu advisory Picomatch di rantai alat development; lihat catatan keamanan |
| Source helper scripts syntax | Lulus untuk importer/snapshot/preparer; verifier dan route helper dijalankan di VPS |

Tes meliputi: pemalsuan header identitas/role, tenant POS salah, akun dicabut, CSRF, scope outlet, Staff assign PIC eligible, larangan edit non-PIC, role terbaru, konkurensi/version conflict, audit sebelum/sesudah, notifikasi penugasan/komentar/read scope, validasi stok/kuantitas, duplikasi pembelian dan sumber alert, pembelian langsung dikerjakan/selesai tanpa approval, actual amount/qty/date, checklist snapshot/reset/immutability/complete/reopen, foto privat/ukuran/signature/outlet, KPI database, pagination, ACTIVE dan DONE date filter, tanggal WIB invalid, CSV formula escaping, owner-only management, kode sekali pakai, guard pekerjaan aktif/self protection, demo isolation/idempotency, cookie legacy, logout saat POS outage, job dedup, eskalasi/digest, push retry/410, quiet hours, enkripsi Web Push roundtrip, verifikasi VAPID dan endpoint allowlist.

POS/push di suite otomatis memakai adapter test; tidak mengirim notifikasi ke staf. Database test terpisah dari database operasional dan diakses lewat SSH tunnel loopback. Container test dan rehearsal dihentikan setelah validasi.

## Migrasi dan cadangan

Jumlah akhir cocok dengan snapshot terakhir v1:

| Data | Jumlah |
|---|---:|
| Anggota PILOT | 5 |
| Aktivitas PILOT | 6 |
| Komentar | 3 |
| Log lama | 18 |
| Log migrasi tambahan | 6 |
| Notifikasi lama | 8 |
| Sesi terenkripsi yang dipertahankan | 5 |
| Foto / template aktual yang tersimpan saat cutover | 0 / 0 |

Verifikasi isi **47 catatan** lulus, bukan hanya jumlah: nama/username/role/state/outlet/POS link, judul/PIC/creator/prioritas/deadline/versi/status/waktu/data mentah/checklist, komentar, log, notifikasi/read state, sesi terenkripsi, kode aktivasi. Key sesi/VAPID sama; tidak ditampilkan atau dikirim keluar VPS. Tidak menambahkan seed DEMO ke PILOT. Status aktif saat verifikasi: 2 OPEN, 4 DONE.

Backup final: `/opt/foru-team-hub/v2/backups/20261118T022218Z`. Checksum dump dan arsip file lulus; gzip integrity lulus. Dump dipulihkan memakai `pg_restore --exit-on-error` ke database verifikasi baru terpisah, menghasilkan 5 anggota, 6 aktivitas, 3 komentar, 24 log. Backup v1, konfigurasi Nginx dan image v1 tetap disimpan untuk pemulihan. Backup offsite/retensi otomatis belum dikonfigurasi.

## Pemeriksaan browser dan publik

- Desktop1440, viewport default sekitar1265, tablet768, mobile390 dan320 diperiksa. Dashboard/form/checklist/report tidak memiliki overflow horizontal pada ukuran yang diperiksa; tabel laporan juga muat dalam kontainernya pada320.
- UI demo: login lokal, membuat tugas/PIC Ari, simpan checklist, selesai, pakai ulang dengan0/2 centang, filter LRT, navigasi laporan dan menu mobile. Data tetap tersimpan setelah halaman dimuat ulang.
- Halaman publik login v2 termuat di HTTPS, tanpa tombol login demo lokal dan tanpa console error/warning pada pemeriksaan.
- Health200, login200, manifest200, SW200, JS200. API bootstrap/activities tanpa sesi401. Mutasi tanpa Origin403. Data API/foto memakai no-store; file privat tidak menjadi aset publik.
- Background scheduler aktif; pemeriksaan awal memindai dua aktivitas aktif, menghasilkan0 notifikasi baru/0 push sesuai toggle yang dimatikan.
- Screenshot output: `FORU-v2-desktop-demo.jpg`, `FORU-v2-mobile-demo.jpg` (seed demo, bukan data aktual), dan `FORU-v2-login-publik.jpg`.

## Catatan keamanan dan batas uji

Alat development diperbarui ke concurrently9.2.5 dan typescript-eslint8.73.0 untuk temuan yang mempunyai perbaikan resmi. Audit seluruh source masih melaporkan satu advisory [Picomatch GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) dengan10 referensi high melalui dependensi Vite/linter. Pada saat pemeriksaan, versi resmi terbaru Picomatch4.0.7 masih tercakup dan patched version belum dinyatakan. Tidak melakukan downgrade atau memasang patch tidak resmi untuk membuat audit tampak bersih. Development server hanya loopback; runtime VPS tidak memasang Vite/linter/concurrently dan audit runtime0. Jangan memublikasikan development server atau menerima pola glob tidak tepercaya ke alat build. Tinjau pembaruan upstream sebelum perluasan penggunaan development.

Prisma/pg menghasilkan peringatan deprecation pada sebagian query paralel dalam pengujian, tanpa kegagalan test. pg dipin8.23.1; kompatibilitas pg9 belum diuji. Build memuat peringatan anotasi komentar PURE Zod yang dihapus Rollup, tanpa kegagalan build.

Yang **belum diverifikasi langsung**:

- Login ulang produksi dengan password akun pengguna setelah upgrade. Alur POS diuji lewat adapter test, kontrak integrasi lama dipertahankan, dan sesi/key/link lama dibandingkan; password/token pengguna tidak diambil untuk pengujian browser.
- Push nyata, izin/instalasi PWA, offline shell, kamera/upload, dan perilaku background di perangkat iOS/Android staf. Protokol/antrean/validasi/upload sudah diuji otomatis; pengantaran OS tetap memerlukan uji perangkat.
- Compose development di Docker Desktop lokal, karena daemon lokal tidak aktif. Runtime Docker production/Compose PostgreSQL diuji di VPS.
- Load test operasional skala besar, antivirus/EXIF stripping, backup offsite dan monitoring/alert eksternal.

PWA memerlukan koneksi untuk login dan perubahan data. Tidak mendukung perubahan offline. Jangan menyebut seluruh skenario perangkat atau audit alat development sudah bersih.
