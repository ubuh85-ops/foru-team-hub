# Deployment FORU VPS

Target yang sudah diotorisasi pengguna: `https://foru.web.id/team/`. Login FORU POS tetap digunakan. Tidak mengubah database/source POS atau finance.

## Lokasi

| Komponen | Lokasi |
|---|---|
| Source runtime v2 | `/opt/foru-team-hub/releases/20261118-v2` |
| Compose / env privat | `.../vps/compose.yml` dan `.../vps/.env` |
| Data v2 | `/opt/foru-team-hub/v2/data` |
| PostgreSQL v2 | `/opt/foru-team-hub/v2/database` |
| Rehearsal | `/opt/foru-team-hub/v2/rehearsal`, database `foru_team_rehearsal` |
| Backup v2 | `/opt/foru-team-hub/v2/backups` |
| Data SQLite v1 | `/opt/foru-team-hub/data` — dipertahankan untuk pemulihan |
| Release v1 | `/opt/foru-team-hub/releases/20261117-vps1` |
| Nginx yang sudah ada | `/opt/foru-pos/deploy/nginx-web-https.conf` |

App v2 container `foru-team-hub-v2`, PostgreSQL `foru-team-hub-v2-db`. DB hanya pada network internal `foru-team-hub-v2_database`, tanpa port host. App juga memakai network `deploy_default` untuk POS/Nginx. App DB user `foru_team` non-superuser dan tidak punya hak create DB/role. PostgreSQL Team Hub adalah container terpisah dari DB POS/finance.

Jangan mencetak `.env`, `private.json`, sesi POS, subscription key, atau dump database ke chat/log publik. File source yang dikirim tidak menyertakan rahasia/data operasional.

## Persiapan

1. Jalankan lint, typecheck, test PostgreSQL, build lokal. Paketkan dist/schema/migrasi/scripts/vps/runtime lock. Build image dengan `vps/Dockerfile.runtime`.
2. Jalankan `scripts/prepare-vps.mjs 20261118-v2` di node:24-alpine dengan `/opt/foru-team-hub:/host`. Membuat secret acak di VPS dan env mode0600 tanpa mencetak nilainya; bukan menyalin password dari chat. Pemilik file mengikuti pemilik release, data UID1000.
3. `docker compose up -d db` dari folder vps, lalu jalankan image dengan env privat dan network database untuk `node scripts/provision-db.mjs`. Membuat role terbatas serta database final/rehearsal.
4. `node scripts/database.mjs migrate-rehearsal` di image pada network DB.

## Rehearsal dan gerbang cutover

- Snapshot SQLite menggunakan `scripts/snapshot-v1.mjs`, `node:sqlite.backup`, koneksi sumber SQLite read-only dan tujuan baru `/snapshot`. Pada snapshot final setelah v1 berhenti, mount sumber mengizinkan SQLite membuat metadata WAL/SHM sementara agar database WAL dapat dibaca; tidak ada mutasi record v1. Setelah backup, journal snapshot diubah menjadi DELETE agar dapat dibaca dari mount read-only; sumber tetap utuh. `PRAGMA integrity_check` wajib ok.
- Salin key dan foto hanya di VPS. Jalankan `node scripts/database.mjs import-rehearsal` dengan snapshot `/legacy` dan data rehearsal `/data`. Import menolak tujuan yang memiliki pengguna/aktivitas/config.
- Cocokkan jumlah anggota, ID/isi aktivitas, komentar, log lama+log migrasi, foto/checksum, notifikasi, sesi, template. Foreign key dijaga PostgreSQL. Simpan hasil ringkas, bukan data pribadi.
- Jalankan kandidat dengan `PUBLIC_URL=https://foru.web.id/team/`, URL DB rehearsal, `READ_ONLY=true`, `RUN_JOBS=false`. Periksa health, aset Vite berscope `/team/`, manifest/service worker, protected API401, mutasi503. Kandidat tidak dipasang pada route publik.

## Cutover

1. Siapkan backup konfigurasi Nginx dan tag immutable image v1. Pastikan kandidat telah lulus gerbang sebelumnya.
2. Hentikan hanya container v1 Team Hub agar tidak ada perubahan tambahan saat snapshot akhir. POS dan finance tetap berjalan. Snapshot konsisten terakhir pada direktori baru, simpan key/foto/database v1.
3. Jalankan migrasi schema final `node scripts/database.mjs migrate`, lalu `node scripts/database.mjs import` ke database final **kosong**, bukan database rehearsal.
4. Atur owner file volume v2 UID/GID1000. Ubah env `READ_ONLY=false`, `RUN_JOBS=true`, image ke tag final yang telah diverifikasi. `docker compose up -d team`.
5. Pastikan health200/container healthy. Ubah hanya upstream route `/team/` dari `foru-team-hub:4090` ke `foru-team-hub-v2:4090`, pertahankan prefix. `nginx -t` harus lulus sebelum reload.
6. Periksa HTTPS route login/static/manifest/SW/API, autentikasi wajib, job scheduler, jumlah data dan kesehatan layanan lain. Jangan menjalankan v1 dan v2 sebagai penerima perubahan bersamaan.

Cookie v1 masih dapat digunakan bila sesi POS belum kedaluwarsa. Bila sudah habis, pengguna masuk lagi dengan akun POS. Tidak perlu mengganti password atau membuat akun POS baru. Peran/outlet/state tetap mengikuti Team Hub; aktivasi lama yang belum dipakai tetap diperiksa sekali pakai.

## Pemulihan

Sebelum ada penulisan baru ke v2: hentikan container v2, aktifkan v1, kembalikan file Nginx cadangan, tes konfigurasi dan reload. Database v1 tetap utuh. Restart v1 hanya setelah v2 berhenti menerima perubahan.

**Setelah ada penulisan baru ke v2**, jangan langsung mengembalikan database v1 karena data baru akan hilang. Hentikan penulisan, backup v2, lalu pulihkan v2 dari backup atau lakukan rekonsiliasi eksplisit. Tag image lama saja tidak melakukan rollback schema/data secara otomatis.

Tidak melakukan pruning image/volume/backup lama otomatis.

## Backup dan restore

`sh vps/backup.sh` menghasilkan dump PostgreSQL format custom, tar key+foto, env privat dan checksums dalam folder0700. Backup mengandung data operasional/rahasia; simpan salinan di media privat pengguna. Retensi dan backup offsite terjadwal perlu dipilih pemilik server; script tidak menghapus backup.

Uji pemulihan ke **database/direktori baru**, `pg_restore --no-owner --role=foru_team`, salin file/key ke volume baru, pastikan checksum serta jumlah data. Jangan menimpa database aktif untuk menguji restore.

Monitoring: `/team/health` memeriksa DB; docker healthcheck setiap30 detik. Owner dapat melihat pemeriksaan terakhir/pengingat di aplikasi. Background job setiap5 menit, dengan DB lease dan event key untuk deduplikasi. Default toggle pengingat dipertahankan dari v1; tidak mengaktifkan push tanpa izin pengguna.
