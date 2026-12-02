# FORU Team Hub — WhatsApp Phase 1

Implementasi pada aplikasi Team Hub yang sudah ada, diperbarui 27 November 2026.

## Cakupan dan basis kode

- Dua peristiwa yang didukung adalah `TASK_CREATED_WITH_PIC` dan `TASK_INITIAL_PIC_ASSIGNED`.
- PIC utama dan anggota penugasan tugas menerima pesan masing-masing pada penugasan awal. Penambahan anggota setelah penugasan awal, penggantian PIC, perubahan deadline, dan perubahan checklist tidak menghasilkan pesan WhatsApp fase ini.
- Task dibuat tanpa penugasan belum menghasilkan pesan. Penugasan pertamanya melalui web atau MCP memakai outbox yang sama.
- Pengingat, laporan harian, dan notifikasi stok tidak ditambahkan ke WhatsApp.
- Basis sumber berada di `2026-11-26/referenced-chatgpt-conversation-this-is-an/work/foru-team-hub`. Ekstensi baca stok internal dari rilis `ops-stock-read-20261127` dipertahankan dalam sumber server.
- Pemeriksaan baca-saja VPS menemukan OpenClaw `2026.11.10 (6ea542f)`, pada container `foru-ai-ops-pilot-gateway-1`. CLI berada di `/app/dist/index.js` dan mendukung `message send --channel whatsapp --target … --message … --json`.
- Skema User Team Hub dan Employee POS tidak memiliki nomor telepon pribadi yang dapat dipakai. `User.whatsappNumber` ditambahkan pada database Team Hub. Nomor bisnis, outlet, dan pelanggan POS memiliki tujuan berbeda.

## Perilaku dan konsistensi

Pembuatan/perubahan tugas menulis outbox dalam transaksi database yang sama. Worker lima detik membaca hanya record yang sudah committed, memeriksa akses dan penugasan, menyusun pesan dengan waktu Asia/Jakarta, lalu mengirim di luar transaksi tugas. Kegagalan penyedia terjadi setelah tugas tersimpan.

`Activity.whatsappInitialAssignmentAt` mencatat bahwa penugasan awal sudah pernah diproses, termasuk ketika notifikasi sedang dimatikan. Penghapusan dan pemasangan ulang PIC tidak mengirim pesan baru. Migrasi menandai tugas lama yang sudah mempunyai PIC/anggota atau bukti penugasan dalam riwayat. Tugas lama yang belum pernah ditugaskan tetap dapat menghasilkan peristiwa penugasan pertama.

Outbox menyimpan ID, jenis peristiwa, ID tugas, ID penerima, snapshot nomor dan tugas, pesan, status, percobaan, ID penyedia, respons penyedia yang dipilih, kode kesalahan, waktu pembuatan/pengajuan/retry, dan versi. Respons yang dicatat mencakup ID pesan aktual, status HTTP atau kode kegagalan yang dikenali. Output mentah CLI, header otorisasi, dan token tidak disimpan dalam riwayat atau log.

Kunci unik berlaku per tugas, penerima, dan jenis peristiwa. Worker menggunakan row lock `SKIP LOCKED`, token lease, dan pembaruan bersyarat agar beberapa worker dapat berbagi antrean. Catatan disimpan tanpa foreign key ke tugas agar audit pengajuan tetap ada setelah tugas dihapus permanen. Worker menolak pengiriman jika tugas dihapus, selesai/diarsipkan, penerima dinonaktifkan, nomor berubah, penugasan dicabut, atau akses outlet dicabut.

| Status | Arti |
| --- | --- |
| PENDING | Menunggu worker |
| PROCESSING | Worker sedang memproses |
| SENT | Penyedia mengembalikan ID pesan untuk pengajuan ini |
| FAILED | Kegagalan definitif atau batas retry tercapai |
| RETRY | Kegagalan yang dipastikan aman dicoba ulang |
| SKIPPED | Dimatikan atau penerima/tugas tidak memenuhi syarat |
| UNKNOWN | Pesan mungkin sudah diajukan, hasilnya belum pasti |

SENT mengonfirmasi pengajuan kepada penyedia. Penerimaan pesan oleh perangkat tidak dilacak pada fase ini.

Default retry tiga kali setelah percobaan awal, dengan jeda satu, lima, dan lima belas menit. Koneksi ditolak sebelum pengajuan, executable tidak tersedia, rate limit, dan ketiadaan listener WhatsApp yang dikenali dapat dicoba ulang. Timeout, koneksi terputus setelah kemungkinan pengajuan, respons tanpa ID pesan, dan lease terputus menjadi UNKNOWN. Status UNKNOWN tidak dicoba ulang secara otomatis maupun melalui tombol retry.

Nomor tidak valid atau kosong menjadi SKIPPED. Perbaikan nomor berlaku untuk peristiwa berikutnya. Mengaktifkan pengaturan tidak mengirim ulang riwayat yang sudah SKIPPED.

## Konfigurasi server

| Variabel | Default / penggunaan |
| --- | --- |
| WHATSAPP_NOTIFICATION_ENABLED | false, sakelar utama server |
| WHATSAPP_PROVIDER | openclaw |
| OPENCLAW_TRANSPORT | cli, gateway, atau bridge |
| OPENCLAW_GATEWAY_URL | URL internal Gateway atau bridge |
| OPENCLAW_GATEWAY_TOKEN | Token Gateway untuk gateway, token bridge untuk bridge |
| OPENCLAW_CLI_PATH | openclaw, path executable untuk transport cli |
| WHATSAPP_MAX_RETRIES | 3 |
| WHATSAPP_RETRY_INTERVALS_SECONDS | 60,300,900 |
| WHATSAPP_TIMEOUT_MS | 90000 |
| FORU_HUB_BASE_URL | URL aplikasi termasuk path /team/ |

URL penghubung harus memakai loopback, alamat privat, nama Docker, atau domain .internal. Redirect HTTP ditolak. Kredensial hanya tersedia di backend. Simpan env/token pada file milik operator dengan izin terbatas, hindari memasukkan nilai token ke argumen perintah, repositori, screenshot, atau log.

Pengiriman juga memerlukan `WhatsAppSetting.enabled` dan `newTaskEnabled` aktif di database. Keduanya dikelola Owner. `RUN_JOBS=false` atau `READ_ONLY=true` menonaktifkan worker pada server aplikasi.

## Transport OpenClaw

### CLI pada runtime yang sama

`OpenClawWhatsAppProvider` memanggil executable menggunakan `execFile(path, args, {shell:false})`. Judul, nomor, dan isi pesan menjadi argumen terpisah. CLI memerlukan konfigurasi dan kanal WhatsApp yang sudah tertaut pada akun sistem yang menjalankannya.

### Gateway privat

Transport gateway menggunakan endpoint resmi `POST /tools/invoke`, tool `message`, action `send`, channel `whatsapp`, dan Bearer token. Endpoint tersebut mengikuti kebijakan tool OpenClaw. Tidak ada pemanggilan agent atau LLM.

### Bridge untuk instalasi Docker FORU

Instalasi FORU yang diperiksa menjalankan Gateway pada loopback di dalam container. Contoh `vps/compose.whatsapp-bridge.example.yml` menjalankan bridge kecil pada network namespace yang sama. CLI bridge berbicara kepada Gateway lokal. Team Hub bergabung dengan jaringan Docker privat melalui `vps/compose.whatsapp-team.example.yml`.

Bridge menyediakan dua endpoint berautentikasi, GET /health dan POST /v1/messages. Bridge memakai secret terpisah dari kredensial Gateway, menerima hanya target E.164 dan teks, serta memanggil CLI dengan argumen aman. Journal pada volume persisten menyimpan hasil menurut kunci idempotensi. Hasil SENT/UNKNOWN yang sudah tercatat mencegah pengajuan kedua dengan kunci yang sama.

Tidak ada port publik atau Docker socket pada konfigurasi bridge. Gateway tetap pada loopback. Volume journal wajib dipertahankan saat restart, upgrade, dan backup.

Jika bridge terputus dan meninggalkan file .lock, periksa pengajuan di OpenClaw sebelum tindakan pemulihan. UNKNOWN dan journal yang sudah mencatat kemungkinan pengiriman harus tetap dipertahankan. Menghapus journal untuk memaksa pengiriman dapat menghasilkan pesan ganda.

## Langkah deployment setelah disetujui

Paket ini belum dideploy ke produksi. Langkah berikut ditujukan kepada operator setelah mendapat persetujuan deployment.

1. Catat image produksi yang sedang aktif dan backup database, lampiran, konfigurasi privat, serta journal bridge jika sudah ada. Verifikasi backup sebelum perubahan.
2. Instal dependensi dari lockfile dengan `npm ci --ignore-scripts`, lalu jalankan `npm run lint`, `npm run typecheck`, dan `npm run build` pada workspace ini.
3. Jalankan pengujian pada PostgreSQL terpisah bernama `foru_hub_test`. Suite menolak URL database produksi. Semua pengujian WhatsApp memakai provider tiruan.
4. Build image Team Hub dengan Dockerfile runtime yang sudah ada. Build bridge dari root repo dengan `docker build -f vps/Dockerfile.openclaw-bridge -t foru-team-hub:openclaw-bridge-phase1 .`.
5. Buat direktori `/opt/foru-team-hub/whatsapp-bridge/state` milik UID/GID 1000 dengan mode 0700. Buat file token acak minimal 32 karakter di `/opt/foru-team-hub/whatsapp-bridge/token`, milik UID/GID 1000 dan mode 0600. Jangan menampilkan isinya. Masukkan nilai yang sama secara privat sebagai OPENCLAW_GATEWAY_TOKEN Team Hub untuk transport bridge.
6. Periksa path volume OpenClaw dan nama network pada contoh Compose. Pertahankan image OpenClaw yang dipin sesuai rilis yang telah diperiksa. Mulai bridge memakai konfigurasi contoh setelah pemeriksaan Compose.
7. Tambahkan jaringan OpenClaw pada layanan Team Hub memakai overlay contoh. Isi env WhatsApp sesuai .env.example dan URL `https://foru.web.id/team/`. Biarkan WHATSAPP_NOTIFICATION_ENABLED=false selama pemeriksaan awal.
8. Terapkan migrasi baru `20261127_whatsapp_task_outbox` pada rehearsal terlebih dahulu. Bandingkan schema Prisma dan database. Setelah lolos, terapkan migrasi produksi menggunakan prosedur database Team Hub yang sudah ada.
9. Ganti image layanan Team Hub dengan image baru. Pastikan health aplikasi, login POS, MCP, My To Do, dan endpoint baca stok internal tetap berjalan.
10. Jalankan `node scripts/whatsapp-preflight.mjs` dalam runtime Team Hub. Perintah ini hanya memeriksa koneksi. Tidak mengirim pesan.
11. Setelah konfigurasi dan kanal siap, aktifkan WHATSAPP_NOTIFICATION_ENABLED dan restart hanya layanan Team Hub sesuai prosedur rilis. Di aplikasi masuk sebagai Owner, buka Akun → Notifikasi WhatsApp, isi nomor anggota, dan aktifkan pengaturan pengiriman serta notifikasi tugas baru.
12. Pesan uji nyata memerlukan persetujuan penerima/tujuan yang jelas dari pengguna. Tombol Kirim pesan uji meminta pilihan anggota dan konfirmasi. Verifikasi ID penyedia di riwayat setelah pengiriman diizinkan.

Migrasi bersifat penambahan. Jika perlu rollback aplikasi, matikan pengiriman, hentikan worker, simpan antrean dan journal, lalu gunakan image sebelumnya. Pertahankan tabel/kolom baru agar outbox dan audit dapat diperiksa.

## Pengelolaan melalui aplikasi

Owner membuka Akun → Notifikasi WhatsApp. Nomor bisa diisi dalam format 08…, 628…, atau +62…. Nomor internasional lain divalidasi dengan metadata libphonenumber. Staff dan Leader tidak dapat membuka pengaturan, nomor anggota, riwayat, maupun endpoint retry.

Pemeriksaan koneksi tidak mengirim pesan. Jika Gateway terjangkau tetapi kesiapan kanal belum diketahui, halaman hanya menyatakan bahwa Gateway dapat dijangkau. Pesan uji menghasilkan satu record berpenanda isTest dan memakai kunci idempotensi tersendiri.

Riwayat dapat difilter berdasarkan status. Coba kirim ulang tersedia bagi record FAILED yang dipastikan aman dikirim ulang. UNKNOWN memerlukan investigasi operator. Token dan output mentah penyedia tidak disertakan ke frontend.

## Referensi yang diperiksa

- [OpenClaw CLI message](https://docs.openclaw.ai/cli/message)
- [OpenClaw tools invoke HTTP API](https://docs.openclaw.ai/gateway/tools-invoke-http-api)
- Dokumentasi dan help CLI yang dibundel pada container OpenClaw 2026.11.10 di VPS FORU, diperiksa baca-saja pada 27 November 2026.

## Hasil validasi 27 November 2026

- 70 pengujian lulus, 0 gagal, 0 dilewati, pada PostgreSQL khusus `foru_hub_test`. Provider WhatsApp diganti mock pada semua pengujian pengiriman.
- Delapan migrasi, termasuk migrasi outbox baru, berhasil diterapkan dari database uji kosong. Backfill penugasan lama dan penugasan pertama untuk tugas lama tanpa PIC teruji.
- Pemeriksaan Prisma migrate diff pada database uji mendeteksi kecocokan schema.
- Lint, typecheck, dan build API/web lulus. Build Vite mempertahankan peringatan ukuran bundle yang sudah ada.
- Image kandidat Team Hub berhasil mengimpor aplikasi dan pustaka normalisasi nomor dalam container terisolasi.
- Image bridge berbasis versi OpenClaw terpasang berhasil dibangun, mengimpor modul bridge, dan menjalankan CLI --version dengan jaringan container dimatikan.
- Pratinjau admin diperiksa melalui Chrome lokal dengan akun dan data sintetis. Pengaturan, formulir nomor anggota, konfirmasi pesan uji, filter history, dan tampilan UNKNOWN diperiksa. Provider pratinjau juga mock.
- Pengiriman ke nomor nyata belum diuji. Migrasi dan deployment produksi menunggu persetujuan pengguna.

Untuk menjalankan ulang suite, set DATABASE_URL ke PostgreSQL localhost khusus `foru_hub_test`, terapkan migrasi, lalu jalankan `npm test`. Fixture suite mengosongkan database uji tersebut dan tidak boleh diarahkan ke data operasional.

## Penyesuaian rilis 1 Desember 2026

Bridge memakai RPC WebSocket Gateway berautentikasi untuk metode send pada instalasi OpenClaw 2026.11.10. Transport ini meneruskan kunci idempotensi antrean dan menghindari startup CLI per pesan. OPENCLAW_BRIDGE_UPSTREAM_TRANSPORT=cli tetap tersedia sebagai pilihan eksplisit. Endpoint Gateway tetap pada loopback container dan API Team Hub memakai token bridge terpisah.

Batas tunggu pengajuan pada VPS ditetapkan 90 detik, termasuk tunggu resi Gateway. Lease worker mengikuti batas tunggu ditambah 30 detik. Penghentian layanan memberi waktu untuk menyelesaikan pengajuan aktif. Pesan yang sudah diterima tetapi resinya datang setelah batas tunggu tetap UNKNOWN dan tidak dicoba ulang otomatis.

## Aktivasi produksi 1 Desember 2026

Rilis aktif menggunakan image foru-team-hub:wa-phase1-20261201b dan bridge foru-team-hub:wa-bridge-20261201b. Seluruh 75 pengujian lulus. Uji tambahan yang disetujui Owner menghasilkan status SENT, satu percobaan, dan ID penyedia tercatat. Uji pertama dikonfirmasi diterima pengguna tetapi tetap UNKNOWN karena resi melewati batas tunggu awal. Riwayat tersebut dipertahankan.

Pengaturan diakses Owner melalui Akun → Notifikasi WhatsApp. Nomor pribadi hanya dimasukkan melalui data anggota. Bridge memakai RPC send Gateway berautentikasi, menyimpan journal idempotensi privat, serta mempunyai healthcheck sendiri.
