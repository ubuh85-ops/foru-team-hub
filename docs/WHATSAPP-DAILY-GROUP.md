# Ringkasan harian ke grup WhatsApp

Ringkasan menggunakan antrean WhatsApp Team Hub yang sama, tanpa agent/LLM dan tanpa aplikasi terpisah. Tujuan ditentukan lewat WHATSAPP_DAILY_GROUP_ID dan WHATSAPP_DAILY_GROUP_NAME pada server. Bridge hanya menerima ID grup yang secara eksplisit terdapat pada OPENCLAW_BRIDGE_ALLOWED_GROUPS; DM lama tetap memakai validasi nomor.

Owner mengatur **Akun → Notifikasi WhatsApp → Ringkasan harian ke grup**. Tersedia toggle, waktu WIB, pratinjau baca-saja, dan riwayat bertipe DAILY_GROUP_SUMMARY. Anggota selain Owner tidak dapat mengakses pengaturan/pratinjau/riwayat. Tujuan grup ditampilkan sesuai konfigurasi terverifikasi, bukan diisi bebas oleh staf.

Isi mencakup tugas aktif outlet, deadline hari ini, tugas terlambat, tugas selesai sejak tengah malam WIB, permintaan OPEN/PROCESSING/DELIVERED/RECEIVED, permintaan CLOSED hari ini, serta maksimal tiga tindakan penting (permintaan Urgent, tugas terlambat, barang menunggu diterima). Semua outlet aktif ruang PILOT tercakup. Data DEMO, sampah, outlet nonaktif, dan tugas pribadi/Umum tanpa outlet tidak dibagikan ke grup.

Tanggal dan jumlah dihitung secara konsisten dalam satu transaksi baca pada saat ringkasan diantrekan. Teks aktual disimpan sebagai snapshot; tidak ada isi demo yang dikirim. Link menuju My To Do pada aplikasi yang sama dan tetap mengikuti login/hak akses. Header mencantumkan waktu snapshot WIB.

Worker memeriksa jadwal setiap lima detik. Kunci unik DAILY_GROUP_SUMMARY:PILOT:YYYY-MM-DD mencegah dua ringkasan pada tanggal yang sama, termasuk ketika dua worker berjalan bersamaan atau tujuan diubah. Pengaktifan/perubahan jam setelah slot hari ini berlaku pada jadwal berikutnya; tidak mengirim mundur untuk hari yang terlewat. Penonaktifan global/kategori atau perubahan grup membatalkan pengajuan yang belum dikirim. Ringkasan tertunda dari tanggal sebelumnya dilewati.

Status SENT berarti penyedia mengonfirmasi pengajuan, bukan bukti semua anggota grup menerima. Retry transient memakai mekanisme 1/5/15 menit yang ada; hasil UNKNOWN tidak diulang. Pratinjau tidak mengirim pesan. Kegagalan menyiapkan ringkasan tidak menghentikan antrean penugasan/mention.

Migrasi aditif 20261202_daily_whatsapp_group menambah pengaturan, event, dan kolom target grup/tanggal pada tabel yang ada. Nomor/PIC/pengaturan Phase 1/2 tetap dipertahankan. Default ringkasan nonaktif. Pengaktifan terjadwal memerlukan tujuan, jam, dan arahan Owner. Penerapan menyimpan backup database, env, compose, serta journal bridge; rollback ke image lama harus menjeda WhatsApp karena worker lama belum memahami event grup.

Validasi: 100 pengujian lulus dengan provider tiruan, sepuluh migrasi berhasil, dan Prisma migrate diff tidak menemukan perbedaan. Termasuk batas tanggal WIB, kontrol Owner, privasi tugas Umum, jumlah aktual, penjadwalan sekali per hari, allowlist grup, kedaluwarsa, dan UNKNOWN. Tidak ada pesan nyata dikirim selama pengujian.

Rujukan transport: [WhatsApp OpenClaw](https://docs.openclaw.ai/channels/whatsapp) dan [direktori CLI](https://docs.openclaw.ai/cli/directory). Instalasi FORU memakai Gateway 2026.11.10 dan RPC send langsung yang sudah dipakai untuk laporan grup FORU; Gateway tetap privat.
