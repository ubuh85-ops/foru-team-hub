# REST API FORU Team Hub v2

Base URL `/team/api`. JSON, same-origin cookie JWT `foru_team_session` (HttpOnly, SameSite=Lax, Secure pada HTTPS, scope `/team/`, 12 jam). Mutasi wajib `Origin` sesuai origin `PUBLIC_URL`; tidak memakai token dari localStorage. Sesi POS aktif diperiksa setiap permintaan. Cookie opaque v1 diterima selama sesi belum berakhir.

Sukses biasanya `{data: ...}`; list aktivitas `{data:[],meta:{total,page,pageSize,pages}}`. Error `{error:{code,message,requestId,details?,fields?}}`. Status 400 validasi, 401 login/sesi, 403 izin, 404 tidak ada/di luar outlet, 409 versi/duplikasi/referensi, 413 terlalu besar, 429 terlalu sering, 503 POS/migrasi tidak tersedia. Informasi internal database/token tidak dikirim.

## Auth

| Method | Path | Isi / hasil |
|---|---|---|
| POST | `/auth/login` | `{username,password}` POS → cookie. Limit IP30 dan username8 percobaan/10 menit |
| POST | `/auth/logout` | Hapus sesi dan cookie; tetap berfungsi saat POS tidak tersedia |
| GET | `/auth/me` | `{user,requiresActivation,posName,canDemo}` |
| POST | `/auth/activate` | `{code}` hanya akun POS valid yang belum tertaut; kode pribadi sekali pakai |
| POST | `/auth/demo` | Owner PILOT menyiapkan workspace demo terpisah |
| GET | `/bootstrap` | Actor, outlet akses dan kandidat PIC aktif (ID/nama/role/outlet) |
| GET | `/health` | Pemeriksaan DB tanpa data tim; tersedia juga `/team/health` |

Alias auth `/team/auth/*` dipertahankan. Login lokal `/team/auth/demo-local` tersedia hanya ketika development+loopback+ENABLE_LOCAL_DEMO; tidak tersedia di production.

Owner dapat mengirim `x-foru-mode: demo` dan `x-demo-user: demo-owner|demo-ari|demo-eka|demo-siska`. Staff/Leader tidak bisa berpindah ke demo. Header identitas/role dari browser tidak dipercaya.

## Aktivitas

| Method | Path | Fungsi |
|---|---|---|
| GET | `/activities` | List, server filter/sort/pagination |
| GET | `/activities/similar?title=...&outletId=...` | Pembelian aktif dengan nama ternormalisasi sama |
| POST | `/activities` | Buat aktivitas |
| GET | `/activities/:id` | Detail termasuk langkah, komentar, foto, audit dan canManage |
| PATCH | `/activities/:id` | Edit/reassign PIC/deadline/prioritas; payload lengkap + version |
| PATCH | `/activities/:id/status` | `{version,status,completionNotes?,replenishedQuantity?,actualAmount?,purchasedQuantity?,purchaseDate?}` |
| PUT | `/activities/:id/checklist` | `{version,steps:[{id,label,done,note}]}` |
| POST | `/activities/:id/comments` | `{body}` maksimal 2000 karakter |
| POST | `/activities/:id/attachments` | Multipart `file`, opsional `kind=PHOTO|RECEIPT` |
| GET | `/attachments/:id` | File privat setelah pemeriksaan outlet |

Contoh tugas:

```json
{"type":"TASK","title":"Bersihkan area bar","description":"Setelah tutup","category":"Kebersihan","outletId":"huis","picId":"<id anggota aktif>","priority":"NORMAL","dueAt":"2026-11-18T22:00:00+07:00","checklist":["Bersihkan meja","Periksa peralatan"]}
```

Fields umum: type `STOCK_ALERT|TASK|PURCHASE_REQUEST`, title2–150, description≤4000, category≤80, outletId, picId, priority `URGENT|HIGH|NORMAL|LOW`, dueAt ISO dengan offset. Staff bisa assign anggota aktif dalam outlet yang eligible; hanya PIC/Leader outlet/Owner yang dapat mengubah aktivitas. Anggota dalam outlet boleh komentar dan foto. Type tidak dapat diubah.

Stok menambahkan `stock:{currentStock,unit,minimumStock?,condition:LOW|OUT}`. OUT mensyaratkan currentStock=0. Kuantitas nonnegatif maksimal 1 miliar dan tiga desimal. Minimum opsional.

Pembelian menambahkan `purchase:{quantity,unit,purpose,estimatedPrice?,sourceStockAlertId?}`. Quantity>0; harga adalah estimasi **total**, opsional, maksimal Rp999.999.999.999,99. ActualAmount/quantity/date dicatat saat DONE. Bukti diunggah terpisah sebagai RECEIPT. Peringatan nama/outlet sama →409 SIMILAR_PURCHASE; pengajuan terpisah dapat dikonfirmasi `allowDuplicate:true`. Satu alert stok hanya boleh memiliki satu pembelian aktif, tidak dapat dibypass dengan allowDuplicate.

Status hanya `OPEN|IN_PROGRESS|DONE`. Aktivitas DONE dapat dibuka kembali menjadi OPEN. Penyelesaian mensyaratkan semua langkah checklist sudah tersimpan sebagai done. Pengiriman `version` lama menghasilkan409 VERSION_CONFLICT; tidak mengubah data/audit. Detail DONE perlu dibuka kembali sebelum diedit.

Checklist baru: array label `checklist`, atau `templateId`+`templateVersion`. Langkah lama tidak boleh dihapus/rename pada tugas berjalan. Boleh append, centang, catatan≤300. Maksimal60. Pakai ulang membuat aktivitas baru dengan label yang sama dan centang/catatan direset; snapshot tidak mengikuti perubahan template.

Query list: `q,outletId,picId,type,status=OPEN|IN_PROGRESS|DONE|OVERDUE|ACTIVE,priority,period=all|today|week|month|custom,from=YYYY-MM-DD,to=YYYY-MM-DD,sort=createdAt|updatedAt|dueAt|priority,direction=asc|desc,page=1,pageSize=5..50,archived=false`. Minggu dimulai Senin WIB. ACTIVE memfilter Open/Dikerjakan. Saat status=DONE, periode menggunakan tanggal penyelesaian; selain itu tanggal dibuat. `archived=true` menampilkan arsip migrasi penolakan lama.

## Dashboard dan laporan

GET `/dashboard/summary`, `/dashboard/progress`, `/dashboard/recent`, `/dashboard/deadlines` menerima outlet/periode; recent juga filter jenis. Summary menghitung DB, perbandingan periode, timezone dan periodBasis. Deadlines menampilkan tiga terlambat terakhir dan lima deadline mendatang terdekat, tanpa menyembunyikan pekerjaan lama karena filter tanggal dibuat.

GET `/reports` dan `/reports/export` hanya Owner/Leader, mengikuti scope/filter aktivitas. CSV menangkal awalan rumus spreadsheet, maksimal10.000 rows. Tugas Saya = list type TASK + picId actor.

## Master data

| Route | Methods / isi |
|---|---|
| `/users` | GET roster scope; POST Owner `{name,username,role,state:DRAFT,outletIds}` |
| `/users/:id` | PATCH Owner payload lengkap + version |
| `/users/:id/code` | POST Owner `{version}` → `{code,expiresAt}`, 72 jam sekali pakai, mengganti kode lama |
| `/outlets` | GET scope; POST Owner `{name,code,active}` |
| `/outlets/:id` | PATCH Owner `{name,code,active,version}` |
| `/templates` | GET visible; POST `{title,category:equipment|ingredients|event|other,outletIds,steps:[{label}]}` |
| `/templates/:id` | PATCH payload + version, atau `{action:archive,version}` |
| `/admin/history` | GET Owner admin audit terbaru |

Anggota baru hanya Draft, menjadi aktif setelah aktivasi POS. Tidak bisa menonaktifkan/mengurangi outlet PIC yang masih punya aktivitas aktif, atau mencabut role/akses Owner sendiri. Outlet aktif harus diselesaikan pekerjaannya dahulu sebelum dinonaktifkan. Template bisa diedit Owner/pembuat/Leader yang mengelola semua outlet template.

## Notifikasi, push dan pengingat

- GET `/notifications` →data,unread; personal deadline direkonsiliasi dengan preferensi dan status terkini.
- POST `/notifications/read` `{ids:[]}` hanya notifikasi penerima sendiri.
- GET/PUT `/notifications/preferences`: remindHours0/1/4/24, commentsEnabled, updatesEnabled, pushEnabled, quietEnabled, quietStart/quietEnd menit WIB, showDetails, version. Version0 untuk pembuatan pertama.
- GET `/push/status`: public VAPID key + device metadata milik sendiri, tidak mengembalikan endpoint/kunci privat.
- POST `/push/subscribe`: `{deviceName,subscription:{endpoint,keys:{p256dh,auth}}}`. Endpoint HTTPS penyedia push yang diizinkan, max5 perangkat.
- DELETE `/push/devices/:id`: menonaktifkan perangkat milik sendiri.
- POST `/push/test`: paling sering1/menit, hanya PILOT dan ada perangkat aktif.
- GET/PUT `/automation`: Owner PILOT, remindersEnabled/escalationEnabled/digestEnabled/escalationMinutes/digestHour/digestMinute/version.
- POST `/automation/run`: periksa sekarang dengan kebijakan yang tersimpan; lease mencegah job bersamaan.
- GET `/automation/reports`:31 arsip ringkasan terbaru.

Antrean push memiliki lease/retry exponential maksimal5 percobaan;404/410 menonaktifkan subscription. Sebelum kirim, sistem memeriksa ulang sesi POS, role/outlet, status/PIC/deadline, preferensi, readAt, dan jam tenang. Payload generik secara default. Aktivitas DEMO tidak mengirim push.


## Alur stok manual

REST `/stock-requests`, status lima tahap, pengiriman parsial, konfirmasi stok masuk, serta aturan PIC dijelaskan pada [STOCK-FLOW.md](STOCK-FLOW.md). Endpoint ini tidak mengakses inventory POS.
