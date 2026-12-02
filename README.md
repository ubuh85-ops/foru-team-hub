# FORU Team Hub v2

Versi operasional 2 Desember 2026: WhatsApp untuk penugasan seluruh My To Do, @mention, dan alur permintaan barang dengan link langsung. Ringkasan harian ke grup menghitung data aktual outlet, menjaga tugas Umum tetap privat, dan membatasi satu pengajuan per tanggal WIB. **100 pengujian lulus.** Lihat [panduan Phase 2](docs/WHATSAPP-PHASE2.md) dan [ringkasan harian grup](docs/WHATSAPP-DAILY-GROUP.md).

Integrasi ChatGPT untuk tugas, checklist, penugasan dan laporan tersedia di [panduan MCP](docs/MCP.md) dan [katalog perintah](docs/MCP-TOOLS.json).

**My To Do** tersedia di bawah Dashboard untuk semua pekerjaan yang ditugaskan: tugas/PIC utama, anggota, checklist, laporan stok, pembelian, PIC pemenuhan dan PIC outlet permintaan barang. Tersedia pada sidebar/menu ponsel, dengan Arsip pribadi dan filter. [Panduan](docs/MY-TODO.md) · [Validasi](docs/MY-TODO-VALIDATION.md).

Tugas selesai otomatis masuk **Tugas → Arsip** dan tidak tampil di daftar operasional default. Tugas lama yang DONE juga langsung terlihat di Arsip, dengan checklist/diskusi/foto/riwayat utuh; Buka kembali mengembalikannya ke daftar aktif. [Panduan Arsip](docs/TASK-ARCHIVE.md) · [Validasi rilis](docs/TASK-ARCHIVE-VALIDATION.md).

Perbaikan mention: ketik `@` di diskusi tugas maupun kolom komentar aktivitas stok lama/pembelian untuk melihat rekomendasi nama di atas kolom. Klik nama atau pilih dengan keyboard; tersedia tombol Sebut anggota serta pesan gagal/kosong yang jelas. [Detail perbaikan dan validasi](docs/MENTION-FIX.md).

Pembaruan Tugas & Checklist: outlet opsional/Umum privat, satu PIC utama dengan beberapa anggota, PIC per langkah, progres otomatis dan diskusi @mention. Hanya PIC utama dapat menutup tugas setelah checklist selesai. [Aturan dan arsitektur](docs/TASK-CHECKLIST.md), [bukti rilis](docs/TASK-VALIDATION.md).

Fitur Hapus dan Pulihkan: tugas, pembelian, laporan stok, permintaan barang dan template checklist dapat dipindahkan ke **Tempat sampah** lalu dipulihkan oleh pembuat atau pengelola yang berwenang. Buka avatar akun → Tempat sampah. Item sampah tidak masuk daftar, hitungan operasional atau pengingat; data dan riwayat tetap tersimpan. Lihat [panduan Hapus dan Pulihkan](docs/DELETE-RESTORE.md).

Pembaruan alur stok 18 November 2026: halaman Stok & Kebutuhan kini memakai **OPEN → PROCESSING → DELIVERED → RECEIVED → CLOSED**, dengan penerimaan parsial dan konfirmasi pencatatan stok manual oleh PIC outlet. Permintaan CLOSED otomatis masuk tab **Arsip** dan hilang dari daftar aktif. Dashboard hanya menampilkan aktivitas aktif pada daftar Aktivitas Terbaru. Tidak ada integrasi inventory POS. Lihat [panduan alur stok](docs/STOCK-FLOW.md).

Aplikasi operasional multi-outlet FORU dengan dashboard mengikuti mockup pengguna. Bahasa Indonesia, desktop/tablet/mobile, PWA. **Tugas dan pembelian tetap Open → Dikerjakan → Selesai; kebutuhan stok memakai lima tahap di atas. Tidak ada approval/rejection baru.**

## Arsitektur

```text
Browser/PWA /team/
  React 19 + TypeScript + Vite + Tailwind + Lucide
  React Router + TanStack Query (polling 15 detik)
  React Hook Form + Zod
        │ same-origin REST, HttpOnly JWT cookie
Nginx HTTPS → Express 5 + TypeScript
  ├─ FORU POS /auth/login + /auth/me (validasi setiap permintaan)
  ├─ Prisma 7 + pg driver → PostgreSQL 16 khusus Team Hub
  ├─ File foto privat pada volume /data/attachments
  └─ Pengingat/eskalasi/ringkasan + antrean Web Push setiap 5 menit
```

`apps/web` dan `apps/api` terpisah; semua izin role/outlet diperiksa API. POS hanya digunakan untuk identitas. Role POS tidak menentukan role Team Hub. Tidak ada sinkronisasi inventori atau transaksi pembelian otomatis ke POS.

## Fitur

- Dashboard: query database, empat KPI, periode WIB hari/minggu/bulan/custom, feed, progres outlet, deadline.
- Kebutuhan barang: buat permintaan, penugasan PIC pemenuhan, lima status, pengiriman/penerimaan parsial, konfirmasi stok masuk manual, notifikasi, riwayat dan filter. Laporan stok sebelumnya tetap dapat dibuka pada tab terpisah.
- Tugas: edit/reassign/deadline/prioritas, Tugas Saya, reopen, checklist tersimpan dengan versi untuk mencegah perubahan tertimpa.
- Checklist dan template perlengkapan/bahan baku/event dapat dipakai ulang. Tugas baru mendapat snapshot langkah sendiri; centang/catatan lama direset. Mengubah template tidak mengubah tugas lama.
- Pembelian: estimasi opsional, peringatan duplikat aktif per item/outlet, tautan alert stok, realisasi/kuantitas/tanggal/bukti saat selesai.
- Kolaborasi: komentar, maksimal enam foto JPG/PNG/WebP ≤2 MB, notifikasi DB/read count, audit kronologis sebelum/sesudah.
- Owner: pengguna, kode aktivasi sekali pakai 72 jam, role/outlet, outlet tambah/edit/nonaktifkan, laporan/CSV, pengingat tim.
- Leader: kelola aktivitas pada outlet penugasan. Staff: buat dan assign PIC yang eligible pada outletnya; ubah/selesaikan aktivitas yang menjadi tanggung jawabnya.
- Pengingat dan Web Push opsional; jam tenang, privasi isi, perangkat, pengingat deadline, eskalasi Leader, arsip ringkasan Owner. Jadwal diatur di aplikasi; default dimatikan.

## Menjalankan lokal

Node.js **24 LTS** dan PostgreSQL 16. Jangan memakai database produksi untuk test/seed/reset.

```sh
npm ci
cp .env.example .env
npm run db:migrate
npm run seed:demo
npm run dev
```

Sesuaikan `DATABASE_URL` dan `DATA_DIR` absolut di `.env`. Untuk pratinjau tanpa POS, set `ENABLE_LOCAL_DEMO=true`, `NODE_ENV=development`, `PUBLIC_URL=http://127.0.0.1:5173/team/`; tombol demo lokal muncul pada Vite development. Server menolak opsi ini pada production/domain publik.

Kunjungi `http://127.0.0.1:5173/team/`. Seed hanya menulis workspace **DEMO**. Tidak membuat anggota/data PILOT. Contoh nama dan angka pada mockup bukan data aktual.

Alternatif Docker Compose development (kredensial yang tercantum hanya sintetis untuk lokal):

```sh
docker compose up --build
```

Port hanya terikat loopback. Database test pada `127.0.0.1:55442`. Container dev menjalankan migrasi, seed demo, API dan Vite. Compose development belum dijalankan pada Docker Desktop pengguna karena daemon lokal tidak tersedia saat pengerjaan; runtime production diuji terpisah di VPS.

## Konfigurasi

| Variabel | Fungsi |
|---|---|
| `DATABASE_URL` | Database PostgreSQL khusus Team Hub; jangan memakai database POS/finance |
| `PUBLIC_URL` | URL lengkap berakhiran `/team/`; production wajib HTTPS |
| `BASE_PATH` / `VITE_BASE_PATH` | Prefix API/UI; build frontend harus sama dengan server |
| `PORT` | API development 4091, runtime Docker 4090 |
| `DATA_DIR` | Volume privat untuk key sesi/VAPID dan foto |
| `WEB_DIR` | Folder hasil Vite; runtime `/app/apps/web/dist` |
| `POS_API_URL` | Backend POS internal, production `http://api:3000/api` |
| `POS_BUSINESS_ID` | `business_foru` |
| `RUN_JOBS` | `false` pada rehearsal; `true` pada production aktif |
| `READ_ONLY` | Menolak mutasi HTTP saat staging/migrasi |
| `ENABLE_LOCAL_DEMO` | Login demo development loopback saja; selalu `false` di production |

Secret sesi dan VAPID dibuat di `DATA_DIR/private.json`, bukan source/env example. Backup file ini bersama database dan foto. Migrasi mempertahankan key lama dan sesi POS terenkripsi. Jangan menyalin file ini ke chat/repository.

## Pemeriksaan

```sh
npm run lint
npm run typecheck
# DATABASE_URL harus menunjuk database localhost bernama foru_hub_test:
npm test
npm run build
npm audit --omit=dev
```

Tes memakai PostgreSQL sungguhan, bukan mock penyimpanan. Tes mengosongkan **database test** dan menolak nama/host lain. Pada pengerjaan, database test terpisah berada di VPS dengan SSH tunnel loopback karena Docker Desktop lokal tidak aktif. POS dan layanan push dimock di tes; tidak mengirim pesan ke perangkat staf.

## Produksi, backup, migrasi

Lihat [panduan VPS](docs/VPS.md), [API](docs/API.md), [validasi](docs/VALIDATION.md), dan [rencana](docs/IMPLEMENTATION.md).

- Build standar: `docker build -t foru-team-hub:v2 .`.
- VPS terbatas: `npm run build` lokal, kirim dist/schema/scripts/runtime lock, lalu `docker build -f vps/Dockerfile.runtime -t ... .`.
- `vps/compose.yml` memakai PostgreSQL terpisah tanpa port publik, user DB aplikasi non-superuser, file volume privat, container aplikasi read-only/UID1000, HTTPS Nginx yang sudah ada.
- `scripts/import-v1.mjs` hanya menerima tujuan kosong. Impor ID/status/detail/checklist/komentar/foto/riwayat/notifikasi/anggota/POS links/sesi/pengaturan. Verifikasi jumlah dan checksum foto. Tidak menyisipkan seed ke PILOT.
- Pembelian lama pending→OPEN, approved/ordered→IN_PROGRESS, received→DONE. Rejected lama diarsipkan, bukan dinyatakan selesai. Data mentah/status sebelumnya tetap tersedia dalam legacyData/audit.
- Jalankan `sh vps/backup.sh` di VPS untuk dump PostgreSQL + file + key + env privat. Backup ini mengandung rahasia dan wajib tetap pada media privat.

## Batas yang perlu diketahui

- Stok dilaporkan manual; selesai membeli tidak otomatis mengubah inventori POS.
- Polling, bukan websocket. Tidak ada penyimpanan perubahan offline; koneksi diperlukan untuk login dan mutasi. PWA menyimpan shell/aset publik, tidak API/foto/data akun.
- Push bergantung izin browser/OS dan sesi POS yang masih valid. iOS perlu ditambahkan ke Home Screen. Uji notifikasi perangkat nyata per staf tetap diperlukan; tidak dapat menjamin waktu pengantaran oleh OS.
- Perbandingan KPI memakai periode sebelumnya berdurasi sama **dengan status saat ini**, bukan rekonstruksi histori status masa lalu. KPI aktif memakai tanggal dibuat; Selesai memakai tanggal selesai. Ini ditampilkan pada UI.
- Foto divalidasi jenis/signature/ukuran dan disajikan privat. Tidak ada antivirus, OCR, pengeditan atau normalisasi gambar/metadata EXIF.
- Impor audit lama tidak mengarang before/after yang dahulu tidak dicatat; log baru lengkap. Tanggal selesai lama memakai log selesai, atau updated_at jika log tidak tersedia (basis ditandai pada legacyData).
- CSV dibatasi 10.000 aktivitas per ekspor; notification center menampilkan 200 terbaru dan arsip ringkasan 31 terbaru.

## WhatsApp task notifications, Phase 1

Implementation, approval-gated deployment, OpenClaw requirements and validation results are documented in [docs/WHATSAPP-PHASE1.md](docs/WHATSAPP-PHASE1.md).
