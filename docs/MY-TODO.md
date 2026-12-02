# My To Do

Menu My To Do berada di bawah Dashboard dan dapat diakses semua peran. Pada ponsel buka tombol menu, lalu My To Do. Pintasan akun yang sebelumnya bernama Tugas saya juga menuju halaman ini.

Halaman menampilkan tugas ketika akun yang sedang masuk menjadi PIC utama atau anggota tugas. Pembuat tugas yang bukan PIC/anggota tetap dapat melihat tugas melalui menu Tugas sesuai izin baca, tetapi tugas itu tidak menjadi pekerjaan pribadinya di My To Do.

Filter PIC dikunci ke identitas sesi dan tidak dapat diganti menjadi orang lain pada halaman ini. Filter outlet dimulai dari Semua outlet agar tugas Umum dan tugas lintas outlet tidak tersembunyi oleh filter dashboard sebelumnya. Pencarian, status aktif dan urutan deadline tetap tersedia.

Tugas selesai hanya muncul pada tab Arsip yang difilter untuk akun yang sama. Hak akses tugas Umum dan outlet tetap diperiksa API yang sudah ada. My To Do tidak memberikan hak baca baru.

Implementasi memakai ulang TasksPage dan filter picId API yang sudah mencakup PIC utama serta anggota. Tidak menambah skema, endpoint, peran, akun atau integrasi POS. Navigasi tim tetap tersedia di menu Tugas.
