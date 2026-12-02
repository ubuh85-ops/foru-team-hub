# Arsip tugas selesai

Tugas berstatus DONE otomatis masuk tab Arsip pada menu Tugas. Daftar Tugas aktif dan daftar Aktivitas operasional secara default tidak memuat tugas selesai. Tugas yang sudah DONE sebelum pembaruan juga langsung masuk Arsip tanpa mengubah record atau riwayatnya.

## Penggunaan

1. Buka Tugas untuk pekerjaan yang belum selesai.
2. Selesaikan checklist, lalu PIC utama menekan Selesaikan tugas. Detail ditutup dan pemberitahuan menyebut bahwa tugas masuk Arsip.
3. Buka Tugas → Arsip untuk mencari tugas selesai. Filter outlet, PIC/anggota dan pencarian tetap tersedia.
4. Buka detail arsip untuk membaca checklist, diskusi, foto dan riwayat.
5. Pengelola yang berwenang dapat menekan Buka kembali. Tugas kembali ke daftar aktif; checklist dan riwayat lama dipertahankan. Arsip migrasi lama yang memang bersifat hanya-baca tetap tidak dapat diedit.

Arsip berbeda dengan Tempat sampah. Tugas selesai tetap dapat dilacak dan masuk laporan penyelesaian. Hapus/pulihkan tetap mengikuti mekanisme sampah; tugas selesai yang dipulihkan kembali ke Arsip.

## Teknis

Arsip tugas ditentukan dari status DONE yang sudah disimpan di PostgreSQL. Tidak ada skema/migrasi baru, penghapusan data atau backfill produksi. archivedAt yang sudah ada untuk arsip migrasi lama tidak disalahgunakan untuk status selesai, sehingga tugas normal tetap dapat dibuka kembali.

GET /activities?type=TASK&archived=true menampilkan tugas DONE. Tanpa pilihan arsip/status selesai, GET /activities mengecualikan tugas DONE. Permintaan eksplisit status=DONE tetap kompatibel dengan tautan penyelesaian lama. Query laporan dan progres memakai opsi internal untuk tetap menyertakan tugas selesai; akses outlet dan tugas Umum privat tetap diperiksa.

Task summary menghitung tugas aktif dan arsip dengan scope akses serta filter yang sama. Laporan/CSV dan jumlah penyelesaian dashboard tetap mencakup tugas selesai. Arsip stok dan alur lima tahap tidak diubah.
