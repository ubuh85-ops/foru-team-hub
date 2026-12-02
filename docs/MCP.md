# Menghubungkan ChatGPT ke FORU Team Hub

Alamat MCP untuk konektor ChatGPT adalah `https://foru.web.id/team/mcp`. Gunakan OAuth dengan pendaftaran klien dinamis. Masuk ke FORU POS di tab FORU yang ditunjukkan, kembali ke halaman persetujuan, lalu pilih **Izinkan akses untuk sesi ini**. Jika sesi POS berakhir atau akses anggota dicabut, hubungkan kembali. Dua perintah pengingat lama juga terdaftar di alamat ini. Konektor Sites lama menggunakan alamat tersendiri dan tidak menulis ke VPS.

## Contoh penggunaan

- “Buat tugas Persiapan bazar, prioritas High, tanpa outlet. Tambahkan checklist kemasan dan foto produk.” ChatGPT mengembalikan ID tugas setelah data tersimpan. PIC dan waktu boleh diisi kemudian.
- “Cari Ari dan Eka, lalu tugaskan mereka ke tugas tersebut, dengan Ari sebagai PIC utama.” Jika nama kembar, pilih username. PIC utama menutup tugas setelah semua langkah selesai.
- “Tugaskan Ari dan Eka pada langkah foto produk.” PIC langkah harus menjadi anggota tugas.
- “Tampilkan tugas Huis yang terlambat.” Owner atau Leader juga dapat meminta beban anggota dan ringkasan mingguan.
- “Tambahkan catatan @eka foto sudah siap.” Catatan muncul di diskusi tugas. Pengaturan komentar berlaku untuk notifikasi mention.
- “Arsipkan tugas ini.” Owner dan Leader dapat mengarsipkan tugas dalam cakupannya. `foru_update_task` dengan `reopen:true` membukanya kembali. Tugas selesai mengikuti aturan arsip otomatis aplikasi.
- “Apa kebutuhan barang LRT yang belum terpenuhi?” Gunakan `foru_list_stock_requests`, lalu lihat jumlah tersisa dan PIC pemenuhan.
- “Laporan stok aktif apa saja di Huis, dan siapa PIC yang belum mulai?” Gunakan `foru_list_stock` dengan filter `ACTIVE` atau `PENDING`.
- “Siapkan ringkasan WhatsApp tentang tugas, laporan stok, dan kebutuhan barang yang masih terbuka per outlet.” Gabungkan hasil dari `foru_list_tasks`, `foru_list_stock` dan `foru_list_stock_requests`. Lanjutkan membaca halaman sampai semua hasil yang dibutuhkan terkumpul.

## Kontrak

Daftar 28 perintah, field, tipe, nilai yang diizinkan, field wajib dan batas panjang tersedia di `MCP-TOOLS.json`. Berkas dihasilkan dari skema yang sama dengan `tools/list`. Nama perintah dan argumen berlaku untuk percakapan Indonesia dan Inggris.

- `assigned_user_ids` pada create atau penggantian tim adalah daftar terurut. Anggota pertama menjadi PIC utama. `foru_assign_task` menambah anggota. `foru_unassign_task` dapat mengosongkan PIC utama. Penambahan PIC langkah menggunakan daftar lengkap pengganti.
- Status layanan mengikuti web. `TO_DO` sama dengan `OPEN`, dan `MEDIUM` sama dengan `NORMAL`. `BLOCKED` ditolak sebagai `INVALID_STATUS`. Ringkasan menandai metrik ini dengan null.
- Waktu perubahan menggunakan ISO 8601 dengan zona waktu. Filter rentang tanggal menerima YYYY-MM-DD, inklusif menurut WIB. List aktif merupakan default. `archived:true` mencakup arsip manual dan tugas selesai. Halaman pertama bernomor 1, limit awal 20, maksimum 100.
- Gunakan ulang `idempotency_key` dengan isi identik saat retry. Satu tugas, checklist awal, catatan, histori, notifikasi dan bukti retry berada dalam satu transaksi. Bulk sampai 50 menghasilkan hasil untuk tiap indeks mulai dari 0. Kegagalan satu tugas dapat dikoreksi dengan permintaan baru. Server menolak perubahan isi batch dengan kunci lama.
- Kirim `version` dari pembacaan terakhir untuk menolak perubahan basi. Perubahan MCP mengunci tugas, mengecek ulang akses dan memperbarui versi yang digunakan web. Penyelesaian langkah menyimpan identitas pemanggil. Penghapusan langkah memerlukan `confirm:true`.
- Progres dengan nol langkah bernilai null. Centang terakhir tidak menutup tugas. Catatan menyimpan ID anggota yang di-mention. Laporan dan workload terbatas pada tugas yang bisa dilihat Owner/Leader. Rekomendasi urutan memakai keterlambatan, prioritas, lalu tenggat.
- Hasil tool ada pada `structuredContent` dan `content`. Kesalahan mempunyai `isError:true`, `success:false`, serta kode dan pesan pada `error`. Pendaftaran ulang setelah pindah alamat dan pemberian izin adalah tindakan pemilik koneksi ChatGPT.

## Stok dan permintaan barang

Kedua perintah baca memakai sesi FORU POS dan cakupan outlet akun Team Hub. Cari ID dengan `foru_list_outlets`. Tanpa `outlet_id`, cakupannya seluruh outlet yang diizinkan. Outlet di luar akses mengembalikan `FORBIDDEN`. Hasil diurutkan dari pembaruan terbaru untuk laporan stok dan dari pembuatan terbaru untuk kebutuhan barang, dengan ID sebagai pengurut kedua. Halaman dimulai dari 1, batas awal 20, dan batas maksimum 100. `total` menghitung seluruh hasil sesuai filter.

| Perintah | Sumber di web | Filter |
|---|---|---|
| `foru_list_stock` | Stok & Kebutuhan → Laporan stok sebelumnya | `ACTIVE` (default) untuk Open atau Dikerjakan yang belum diarsipkan, `PENDING` untuk Open yang belum diarsipkan, `OUT_OF_STOCK` dan `LOW_STOCK` untuk kondisi OUT dan LOW pada laporan aktif, `RESOLVED` untuk Done, serta `ALL` untuk seluruh laporan yang tidak dihapus. `keyword` mencari nama atau deskripsi. `counts_by_outlet` mencakup hitungan nol. |
| `foru_list_stock_requests` | Stok & Kebutuhan → Kebutuhan barang | Tanpa status, kembalikan permintaan aktif. Filter `OPEN`, `PROCESSING`, `DELIVERED`, `RECEIVED`, atau `CLOSED` untuk arsip. `priority` memakai nilai yang tersimpan di aplikasi. |

Status dalam setiap item dikembalikan persis seperti tersimpan. Jumlah yang dibaca dari kolom desimal dikembalikan sebagai string agar presisi tetap utuh. Nilai stok yang belum diketahui tetap `null`. `remaining_quantity` mengikuti jumlah yang sudah dicatat masuk di Team Hub. `purchase_pic_name` berisi PIC pemenuhan. `needed_at` bernilai `null` karena skema permintaan belum memiliki tanggal dibutuhkan. Nama barang dan catatan adalah isi dari data FORU.

Contoh berikut menggunakan ID dan data ilustrasi. Tampilkan `structuredContent` dari respons MCP.

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"foru_list_stock","arguments":{"outlet_id":"huis-demo","status":"OUT_OF_STOCK","page":1,"limit":20}}}
```

```json
{"success":true,"data":{"total":1,"page":1,"limit":20,"counts_by_outlet":[{"outlet_id":"huis-demo","outlet_name":"Huis","total":1}],"items":[{"id":"alert-demo","item_name":"Susu UHT","outlet_id":"huis-demo","outlet_name":"Huis","quantity":"0","minimum_stock":null,"unit":"liter","condition":"OUT","status":"OPEN","priority":"HIGH","pic_name":"PIC Demo","updated_at":"2026-11-26T04:00:00.000Z","archived_at":null}]}}
```

```json
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"foru_list_stock_requests","arguments":{"outlet_id":"lrt-demo","status":"PROCESSING","priority":"URGENT"}}}
```

```json
{"success":true,"data":{"total":1,"page":1,"limit":20,"items":[{"id":"request-demo","request_number":"REQ-000042","item_name":"Susu UHT","outlet_id":"lrt-demo","outlet_name":"LRT","quantity":"3.5","remaining_quantity":3.5,"unit":"liter","status":"PROCESSING","priority":"URGENT","outlet_pic_name":"PIC Outlet Demo","purchase_pic_name":"PIC Pemenuhan Demo","requested_at":"2026-11-26T04:00:00.000Z","needed_at":null,"notes":"Untuk operasional sore."}]}}
```

## Rilis perintah stok

1. Jalankan `npm ci`, `npm run lint`, `npm run typecheck`, dan `npm run build`. Jalankan migrasi dan `npm test` pada PostgreSQL uji lokal `foru_hub_test`. Uji ini membersihkan data pada database uji tersebut.
2. Buat image baru dengan `vps/Dockerfile.runtime` sesuai [panduan VPS](VPS.md). Rilis ini menggunakan skema yang sudah terpasang.
3. Periksa kandidat dengan mode read-only dan scheduler dinonaktifkan. Pastikan katalog memuat 28 perintah dan kedua perintah stok memberi tantangan OAuth untuk panggilan anonim. Setelah backup terverifikasi, ganti tag `FORU_IMAGE` pada Compose Team Hub dan jalankan `docker compose up -d --no-deps team`. Jika pemeriksaan gagal, kembalikan tag image sebelumnya.
4. Periksa ulang `tools/list` pada endpoint produksi. Bila ChatGPT masih menampilkan katalog lama, jalankan **Scan Tools** untuk koneksi FORU Team Hub – Tugas atau sambungkan kembali setelah sesi kedaluwarsa. Bandingkan kedua perintah dengan tab web menggunakan akun dan filter outlet yang sama.

## Arsitektur dan operasi

Rencana implementasi mengikuti pemisahan layanan yang ditemukan di repository. Katalog notifikasi lama berada di worker Sites generasi pertama. Aplikasi aktif menggunakan PostgreSQL, sesi POS, Prisma, dan aturan akses per pengguna pada VPS. Endpoint baru ditempatkan di aplikasi VPS. Perintah menggunakan Activity, anggota, checklist, komentar, log, antrean notifikasi, serta pemeriksaan akses yang dipakai aplikasi.

Migrasi `20261119_mcp_tasks` memperbolehkan tugas tanpa PIC atau deadline, menambah tanggal mulai, metadata dan penugasan tambahan pada langkah, sumber log, bukti idempotensi dan kode OAuth sementara. Data historis tetap memiliki ID semula. Foreign key PIC, outlet, dan penugasan tetap berlaku. Untuk rollback setelah tugas tanpa PIC/deadline dibuat, gunakan versi yang dapat membaca nilai null tersebut.

Endpoint resource metadata ditunjukkan pada tantangan WWW-Authenticate. Issuer menggunakan path `/team/oauth`. Callback yang didaftarkan adalah `https://chatgpt.com/connector_platform_oauth_redirect`. Server menautkan authorization code sekali pakai melalui PKCE S256 ke sesi POS, dengan pemeriksaan izin pada setiap panggilan. Token berlaku hingga satu jam dan memerlukan sesi POS aktif. Proses notifikasi memerlukan Owner ruang PILOT. Database uji menggunakan akun sintetis dan pengiriman push tiruan.
