# Desain: Multi-Kategori Produk & Pelacakan IMEI per Produk

**Status:** Disetujui oleh user, siap dituangkan ke rencana implementasi.

**Catatan penting:** Fitur ini TIDAK BOLEH di-push ke GitHub sampai user secara eksplisit menyatakan sudah matang/siap dan menyetujui push-nya.

## Latar Belakang

Sistem saat ini (iFinance Pro) memodelkan seluruh inventaris sebagai "iPhone": kolom `products.variant` wajib diisi, seluruh alur kasir dan restok berasumsi satu jenis barang. Nyatanya toko menjual juga aksesoris (casing, charger, TWS, jam, headset, dll) yang:
- Tidak selalu punya "varian" yang jelas (tidak wajib diisi).
- Tidak selalu perlu dilacak per unit dengan IMEI/serial number.
- Perlu dikelompokkan agar mudah difilter di kasir dan dilaporkan di dashboard.

## Cakupan

Satu paket perubahan yang saling terkait: skema data, form input produk & restok, filter kategori di kasir, laporan dashboard, dan peringatan stok menipis. Tidak dipecah menjadi beberapa spec karena semua bagian bergantung pada kolom skema yang sama.

## 1. Perubahan Skema Data

Tabel `products` mendapat 3 kolom baru dan 1 perubahan constraint, ditambahkan lewat pola *self-migration* yang sudah ada di `app.js` (IIFE "Database Self-Migrations": `SHOW COLUMNS ... LIKE`, lalu `ALTER TABLE` kondisional bila kolom belum ada) — BUKAN hanya mengedit `schema.sql`, karena `CREATE TABLE IF NOT EXISTS` tidak akan mengubah tabel yang sudah berjalan di database production.

| Kolom | Tipe | Default | Keterangan |
|---|---|---|---|
| `category` | VARCHAR(100) | `'Handphone'` | Bebas diketik (free text). Data lama otomatis diisi `'Handphone'` oleh nilai default kolom saat migrasi. |
| `tracks_imei` | TINYINT(1) | `0` | Menandakan apakah produk ini dilacak per unit dengan IMEI. Saat migrasi, backfill jadi `1` untuk produk yang sudah punya baris di `product_items`, sisanya `0`. |
| `min_stock` | INT | `0` | Ambang batas stok menipis. `0` berarti alert nonaktif untuk produk itu. |

Perubahan constraint: `variant` yang semula `VARCHAR(255) NOT NULL` diubah jadi `VARCHAR(255) NULL` (`MODIFY COLUMN`), supaya produk non-Handphone tidak dipaksa isi varian. Validasi "varian wajib diisi kalau kategori Handphone" ditegakkan di lapisan aplikasi (controller), bukan constraint DB, karena `category` adalah teks bebas dan tidak bisa dicocokkan sempurna di level DB.

**Aturan `tracks_imei`:** hanya boleh bernilai `1` jika `company.plan_tier === 'enterprise'`. Ini ditegakkan di server (controller), bukan hanya di UI — permintaan set `tracks_imei = true` dari perusahaan non-Enterprise ditolak/diabaikan (mengikuti pola yang sudah ada di `supplierController.js` untuk pengecekan IMEI saat ini).

## 2. Form Tambah/Ubah Produk (`views/finance.ejs` + `controllers/financeController.js`)

- Input **Kategori**: text input dengan `<datalist>` berisi daftar kategori unik yang sudah pernah dipakai perusahaan ini (query `SELECT DISTINCT category FROM products WHERE company_id = ?`). User bisa pilih dari daftar atau ketik kategori baru.
- Input **Varian**: tetap ada, tapi `required` dihapus dari HTML dan validasi server disesuaikan: wajib diisi hanya jika `category === 'Handphone'` (perbandingan case-insensitive/trim).
- Input **Stok Minimum**: number input, default 0.
- Checkbox **"Lacak per Unit dengan IMEI"**: hanya bisa dicentang/aktif jika `plan_tier === 'enterprise'`. Untuk plan lain, checkbox disabled dengan teks keterangan upgrade (mengikuti pola disabled yang sudah ada di form restok saat ini).
- Tabel daftar produk mendapat kolom **Kategori**, dan badge merah **"Stok Menipis"** ditampilkan ketika `stock <= min_stock AND min_stock > 0`.
- Modal edit produk (baris 224-308 saat ini) mendapat field yang sama.

## 3. Form Restok (`views/suppliers.ejs` + `controllers/supplierController.js`)

Saat ini textarea IMEI muncul/wajib berdasarkan `planTier` yang statis untuk seluruh form. Diubah menjadi dinamis:
- Saat produk dipilih di dropdown restok, JS di sisi klien mengecek `tracks_imei` produk tersebut (data produk dengan flag ini dikirim ke view sebagai JSON, mirip pola `dbImeis` yang sudah ada di `cashier.ejs`).
- Textarea IMEI ditampilkan & wajib diisi hanya jika produk yang dipilih punya `tracks_imei = true`.
- Validasi Enterprise-only TETAP di server (`supplierController.js`): jika bukan Enterprise, `imeis` tetap dikosongkan paksa terlepas dari apa yang dikirim klien — perilaku ini tidak berubah, hanya kondisi tampil UI-nya yang jadi per-produk.

## 4. POS Kasir (`views/cashier.ejs`)

- **Tab filter kategori**: dibuat otomatis dari daftar kategori yang ada di produk cabang tersebut (bukan hardcode). Klik tab menyaring daftar produk yang ditampilkan di kasir.
- **Logic IMEI**: saat ini disimpulkan dari ada-tidaknya data di `dbImeis` untuk `product_id` terpilih. Diubah agar didasarkan langsung pada `product.tracks_imei` — lebih eksplisit dan konsisten dengan form produk. Perilaku fallback: jika `tracks_imei = true` tapi tidak ada unit `Available` di `product_items`, tampilkan pesan "stok IMEI habis" alih-alih menyembunyikan field begitu saja (mencegah kasir menjual tanpa mencatat IMEI).

## 5. Dashboard (`views/dashboard.ejs` + `controllers/financeController.js`)

- **Chart baru** "Kontribusi Penjualan per Kategori": doughnut chart, mengikuti pola persis `renderDoughnutChartInstance` yang sudah ada untuk breakdown pengeluaran. Data dari query baru: `JOIN incomes ON incomes.product_id = products.id GROUP BY products.category`, menjumlahkan `total_selling_price` dan `profit` per kategori. Tidak perlu kolom/FK baru di `incomes` — relasi `product_id` sudah ada.
- **Banner stok menipis**: counter/badge "N produk stok menipis" di dashboard, dihitung dari `SELECT COUNT(*) FROM products WHERE stock <= min_stock AND min_stock > 0 AND company_id = ?` (dengan scope cabang jika berlaku).

## Alur Data Ringkas

```
Form Tambah Produk → (category, tracks_imei*, min_stock, variant?) → products (self-migration columns)
                                                                          |
                          ┌───────────────────────────────────────────────┼─────────────────────────────┐
                          v                                                v                             v
                  Restok (suppliers.ejs)                          Kasir (cashier.ejs)           Dashboard/Laporan
                  IMEI textarea muncul jika                        Tab kategori + IMEI            Chart kategori (JOIN incomes)
                  produk.tracks_imei = true                        jika produk.tracks_imei         + banner stok menipis
                  (Enterprise-only tetap                           = true
                  ditegakkan di server)
```
`*` hanya settable jika `plan_tier === 'enterprise'`, ditegakkan di server.

## Penanganan Error

- Set `tracks_imei = true` oleh perusahaan non-Enterprise → ditolak di controller (silent-clear ke `false`, konsisten dengan pola existing di `supplierController.js`, atau pesan error eksplisit — dipilih: **error eksplisit** saat submit form produk, karena ini aksi sadar user, beda dengan restok yang formnya statis).
- Kategori kosong saat submit → default ke `'Handphone'` di server (mengikuti default kolom DB) supaya konsisten dengan data lama.
- Varian kosong untuk kategori selain Handphone → diterima (NULL). Varian kosong untuk kategori Handphone → ditolak dengan pesan validasi.
- Restok dengan jumlah IMEI yang tidak cocok dengan quantity → tetap pakai validasi `validateRestockForm` yang sudah ada, tidak berubah.

## Pengujian

Tidak ada test suite otomatis di proyek ini (`package.json` tidak punya script `test`). Verifikasi dilakukan manual:
- Tambah produk kategori "Aksesoris" tanpa varian, tanpa IMEI → berhasil, muncul di kasir dengan tab kategori "Aksesoris".
- Tambah produk kategori "Handphone" tanpa varian → ditolak dengan pesan error.
- Coba centang "Lacak IMEI" di plan non-Enterprise → ditolak/disabled.
- Set `min_stock` lebih besar dari `stock` → badge "Stok Menipis" muncul di daftar produk dan banner dashboard.
- Restok produk aksesoris (tracks_imei=false) → textarea IMEI tidak muncul, tidak wajib.
- Restok produk Handphone (tracks_imei=true, plan Enterprise) → textarea IMEI muncul dan wajib, tervalidasi jumlahnya.
- Dashboard menampilkan chart kontribusi kategori dengan data yang sesuai dari beberapa transaksi lintas kategori.

## Batasan (Out of Scope)

- Tidak ada upload foto produk (multer tidak digunakan, tidak diminta user).
- Tidak ada perubahan pada `product_items`/IMEI schema itu sendiri, hanya cara IMEI di-trigger tampil.
- Tidak mengubah struktur role/permission RBAC yang sudah ada.
