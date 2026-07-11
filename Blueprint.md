# iFinance Pro — SaaS System Blueprint
## Panduan Teknis Arsitektur, Basis Data, Matriks Otoritas, & Peta Jalan Pengembangan
**Status Dokumen:** Master Guide  
**Klasifikasi:** Internal Team & Reference  
**Domain Aplikasi**: Keuangan Multi-Tenant, Inventaris IMEI Unit iPhone, Ritel POS.

---

## 1. PENDAHULUAN & VISI PRODUK
**iFinance Pro** adalah platform Software-as-a-Service (SaaS) yang dirancang khusus untuk mengelola operasional ritel toko produk Apple (khususnya iPhone). Fokus utama sistem ini adalah mencatat aliran kas secara real-time, mengontrol mutasi stok berdasarkan nomor seri IMEI unik, menghitung komisi/gaji staf secara otomatis, serta mengelola penagihan lisensi penyewa (*tenant*) dalam struktur multi-cabang.

---

## 2. ARSITEKTUR SaaS & ISOLASI TENANT
Sistem menggunakan pola **Shared Database, Shared Schema**. Setiap penyewa (perusahaan) diidentifikasi dengan `company_id`.
* **Isolasi Data**: Seluruh tabel operasional (produk, transaksi, pengeluaran, karyawan) wajib memiliki kolom `company_id`. Setiap query SQL wajib menyaring data berdasarkan `company_id` yang terikat pada sesi pengguna.
* **Isolasi Sesi**: Sesi disimpan dalam database MySQL (`express-mysql-session`) untuk mencegah hilangnya status login saat server di-restart dan memudahkan penanganan impersonasi.

---

## 3. SKEMA & STRUKTUR DATABASE (MASTER SCHEMA)
Berikut adalah penjelasan 18 tabel database utama beserta fungsinya:

### 3.1. Tabel Perusahaan & Penagihan SaaS
1. **`companies`**: Menyimpan data penyewa (tenant).
   * `id` (INT, PK, Auto Increment)
   * `name` (VARCHAR(255)) - Nama Perusahaan / Toko.
   * `sub_status` (ENUM: `'active'`, `'expired'`, `'suspended'`, `'pending_payment'`) - Status lisensi toko.
   * `sub_expires_at` (TIMESTAMP) - Batas waktu aktif lisensi.
   * `grace_period_until` (TIMESTAMP) - Batas akhir masa tenggang.
   * `trial_claimed` (TINYINT(1)) - Flag klaim gratis 1 kali (`1` = sudah klaim, `0` = belum).
   * `plan_tier` (ENUM: `'trial'`, `'basic'`, `'pro'`, `'enterprise'`) - Tingkat paket langganan penyewa.
   * `max_branches` (INT) - Batas kuota cabang fisik yang diperbolehkan.
   * `max_employees` (INT) - Batas kuota staf kasir/karyawan yang diperbolehkan (tidak menghitung owner).
   * `created_at` (TIMESTAMP) - Waktu pendaftaran.
2. **`invoices`**: Log pembayaran lisensi penyewa.
   * `id` (INT, PK, Auto Increment)
   * `company_id` (INT, FK -> `companies.id`)
   * `amount` (DECIMAL(15,2)) - Nominal tagihan setelah potongan voucher.
   * `billing_period` (INT) - Jumlah bulan perpanjangan (misal: 1, 3, 12).
   * `payment_proof` (VARCHAR(255)) - Nama file gambar bukti transfer bank.
   * `status` (ENUM: `'pending'`, `'approved'`, `'rejected'`)
   * `created_at` (TIMESTAMP) - Waktu pengunggahan bukti.
   * `approved_at` (TIMESTAMP) - Waktu verifikasi oleh Super Admin.
3. **`saas_settings`**: Konfigurasi global platform.
   * `id` (INT, PK, Default 1)
   * `trial_days_default` (INT, Default 30) - Jumlah hari trial gratis.
   * `price_per_month` (DECIMAL(15,2), Default 250000.00) - Biaya langganan per bulan.
   * `bank_account_info` (TEXT) - Informasi rekening bank admin platform.
   * `updated_at` (TIMESTAMP)
4. **`promo_codes`**: Manajemen voucher platform.
   * `id` (INT, PK, Auto Increment)
   * `code` (VARCHAR(50), Unique) - Kode voucher promo (misal: RITELHEMAT).
   * `discount_percent` (INT) - Diskon persentase (0-100).
   * `discount_amount` (DECIMAL(15,2)) - Nominal potongan flat.
   * `trial_extension_days` (INT) - Bonus tambahan masa trial gratis.
   * `is_active` (TINYINT(1)) - Status keaktifan promo.
   * `expires_at` (TIMESTAMP) - Batas kedaluwarsa voucher.
   * `created_at` (TIMESTAMP)

### 3.2. Tabel Struktur Toko & Pengguna
5. **`branches`**: Daftar kantor cabang ritel dari tenant.
   * `id` (INT, PK, Auto Increment)
   * `company_id` (INT, FK -> `companies.id`)
   * `name` (VARCHAR(255)) - Nama cabang (misal: iFinance Store Malang).
   * `location` (VARCHAR(255)) - Kota lokasi cabang.
   * `address` (TEXT) - Alamat fisik cabang.
   * `created_at` (TIMESTAMP)
6. **`users`**: Kredensial masuk ke sistem.
   * `id` (INT, PK, Auto Increment)
   * `company_id` (INT, FK -> `companies.id`, NULL hanya untuk Super Admin Platform)
   * `name` (VARCHAR(255))
   * `email` (VARCHAR(255), Unique)
   * `password` (VARCHAR(255)) - Hashed password menggunakan bcrypt.
   * `role` (ENUM: `'super_admin'`, `'owner'`, `'manager'`, `'employee'`)
   * `branch_id` (INT, FK -> `branches.id`, NULL untuk Super Admin/Owner)
   * `created_at` (TIMESTAMP)
7. **`employees`**: Data master karyawan (untuk penggajian).
   * `id` (INT, PK, Auto Increment)
   * `company_id` (INT, FK -> `companies.id`)
   * `branch_id` (INT, FK -> `branches.id`)
   * `name` (VARCHAR(255))
   * `position` (VARCHAR(255)) - Jabatan karyawan (misal: Senior Advisor, Kasir).
   * `salary` (DECIMAL(15,2)) - Gaji pokok bulanan.
   * `salary_status` (VARCHAR(50), Default 'Belum Dibayar') - Status pembayaran bulan berjalan.
   * `last_paid_period` (VARCHAR(50)) - Bulan tahun terakhir pembayaran gaji (misal: "Maret 2026").
   * `created_at` (TIMESTAMP)

### 3.3. Tabel Inventaris & Transaksi Gudang
8. **`products`**: Master katalog produk toko.
   * `id` (INT, PK, Auto Increment)
   * `company_id` (INT, FK -> `companies.id`)
   * `branch_id` (INT, FK -> `branches.id`)
   * `model_name` (VARCHAR(255)) - Nama model (misal: iPhone 15 Pro Max).
   * `variant` (VARCHAR(255)) - Spesifikasi (misal: 256GB Blue Titanium).
   * `cost_price` (DECIMAL(15,2)) - Harga modal beli awal produk.
   * `selling_price` (DECIMAL(15,2)) - Harga jual ritel ke pelanggan.
   * `stock` (INT) - Jumlah unit tersedia di cabang ritel terkait.
   * `created_at` (TIMESTAMP)
9. **`product_items`**: Unit serial unik (pelacakan IMEI).
   * `id` (INT, PK, Auto Increment)
   * `product_id` (INT, FK -> `products.id`)
   * `imei` (VARCHAR(100), Unique) - Nomor IMEI fisik 15 digit.
   * `status` (ENUM: `'Available'`, `'Sold'`, `'Transferred'`) - Status pelacakan unit.
   * `income_id` (INT, FK -> `incomes.id`, NULL saat belum laku)
   * `created_at` (TIMESTAMP)
10. **`suppliers`**: Daftar supplier mitra ritel.
    * `id` (INT, PK, Auto Increment)
    * `company_id` (INT, FK -> `companies.id`)
    * `name` (VARCHAR(255))
    * `contact` (VARCHAR(100))
    * `address` (TEXT)
    * `created_at` (TIMESTAMP)
11. **`purchase_orders`**: Transaksi restok/pembelian barang dari supplier.
    * `id` (INT, PK, Auto Increment)
    * `company_id` (INT, FK -> `companies.id`)
    * `branch_id` (INT, FK -> `branches.id`)
    * `product_id` (INT, FK -> `products.id`)
    * `supplier_id` (INT, FK -> `suppliers.id`)
    * `quantity` (INT) - Jumlah unit yang dibeli.
    * `cost_price` (DECIMAL(15,2)) - Harga beli yang disepakati.
    * `purchase_date` (TIMESTAMP)
12. **`stock_transfers`**: Aliran mutasi stok lintas cabang toko.
    * `id` (INT, PK, Auto Increment)
    * `company_id` (INT, FK -> `companies.id`)
    * `product_id` (INT, FK -> `products.id`)
    * `from_branch_id` (INT, FK -> `branches.id`)
    * `to_branch_id` (INT, FK -> `branches.id`)
    * `quantity` (INT)
    * `status` (VARCHAR(50), Default 'In Transit') - Status transfer (`In Transit` / `Received`).
    * `transfer_date` (TIMESTAMP)

### 3.4. Jurnal Aliran Keuangan & Log Keamanan
13. **`capitals`**: Log penambahan kas modal awal.
    * `id` (INT, PK, Auto Increment)
    * `company_id` (INT, FK -> `companies.id`)
    * `branch_id` (INT, FK -> `branches.id`)
    * `amount` (DECIMAL(15,2)) - Nominal dana yang dimasukkan.
    * `description` (TEXT) - Deskripsi asal usul modal.
    * `created_at` (TIMESTAMP)
14. **`incomes`**: Jurnal pencatatan omset/pemasukan POS kasir.
    * `id` (INT, PK, Auto Increment)
    * `company_id` (INT, FK -> `companies.id`)
    * `branch_id` (INT, FK -> `branches.id`)
    * `product_id` (INT, FK -> `products.id`)
    * `invoice_number` (VARCHAR(100)) - Nomor nota transaksi penjualan ritel.
    * `quantity` (INT) - Jumlah produk laku.
    * `total_selling_price` (DECIMAL(15,2)) - Total harga jual ritel.
    * `total_cost_price` (DECIMAL(15,2)) - Total harga pokok pembelian.
    * `profit` (DECIMAL(15,2)) - Keuntungan kotor (`total_selling_price - total_cost_price`).
    * `employee_id` (INT, FK -> `employees.id`) - Karyawan kasir pencatat transaksi.
    * `transaction_date` (TIMESTAMP)
15. **`expenses`**: Jurnal beban pengeluaran operasional cabang.
    * `id` (INT, PK, Auto Increment)
    * `company_id` (INT, FK -> `companies.id`)
    * `branch_id` (INT, FK -> `branches.id`)
    * `category` (VARCHAR(100)) - Kategori beban (Sewa Ruko, Beban Listrik, Pembayaran Gaji Karyawan).
    * `amount` (DECIMAL(15,2)) - Nominal biaya.
    * `description` (TEXT)
    * `employee_name` (VARCHAR(255))
    * `period_month` (VARCHAR(50))
    * `expense_date` (TIMESTAMP)
16. **`audit_logs`**: Log aktivitas pengamanan penyewa.
    * `id` (INT, PK, Auto Increment)
    * `company_id` (INT, FK -> `companies.id`, NULL untuk log platform global)
    * `user_id` (INT, FK -> `users.id`)
    * `user_name` (VARCHAR(255))
    * `user_role` (VARCHAR(100))
    * `action` (VARCHAR(255)) - Aksi yang dilakukan (misal: "Hapus Produk", "Persetujuan Invoice").
    * `details` (TEXT)
    * `ip_address` (VARCHAR(100))
    * `is_impersonating` (TINYINT(1), Default 0) - Flag apakah aksi dilakukan via impersonasi Super Admin.
    * `impersonator_user_id` (INT) - ID Super Admin jika aksi dilakukan via impersonasi.
    * `created_at` (TIMESTAMP)

### 3.5. Tiket Dukungan & Pengumuman Global
17. **`support_tickets`**: Layanan bantuan pelanggan penyewa.
    * `id` (INT, PK, Auto Increment)
    * `company_id` (INT, FK -> `companies.id`)
    * `user_name` (VARCHAR(255))
    * `subject` (VARCHAR(255))
    * `message` (TEXT)
    * `status` (ENUM: `'open'`, `'resolved'`)
    * `reply_message` (TEXT) - Balasan dari tim bantuan Super Admin.
    * `replied_at` (TIMESTAMP)
    * `created_at` (TIMESTAMP)
18. **`system_broadcasts`**: Siaran global pengumuman platform.
    * `id` (INT, PK, Auto Increment)
    * `title` (VARCHAR(255))
    * `message` (TEXT)
    * `is_active` (TINYINT(1)) - Status tayang banner siaran (`1` = aktif, `0` = nonaktif).
    * `created_at` (TIMESTAMP)

---

## 4. MATRIKS OTORITAS PERAN (ROLE-BASED ACCESS CONTROL)

Keamanan rute Express dikontrol menggunakan fungsi pembatas akses di `authMiddleware.js`:
* **`isAuthenticated`**: Memastikan sesi pengguna aktif.
* **`hasRole(['role1', 'role2'])`**: Memeriksa peran sesi pengguna (`req.session.userRole`) terhadap daftar peran yang diperbolehkan.

### Matriks Pemetaan Endpoint Operasional Ritel:
* **Super Admin**: Menguasai rute `/super-admin/*`.
* **Owner**: Menguasai rute `/branches/*` (khusus penambahan/penghapusan) dan `/auth/users` (manajemen akun karyawan). Memiliki hak melihat seluruh data kas keuangan.
* **Manager**: Menguasai CRUD produk gudang, input jurnal beban/pengeluaran, PO supplier, dan transfer barang cabang. Tidak diperkenankan menambah/menghapus cabang ritel fisik maupun membuat akun pengguna baru.
* **Employee**: Dibatasi hanya untuk mengakses rute kasir (`/finance/cashier`) dan posting transaksi ritel (`/finance/income`).

---

## 5. DETAIL ALUR KERJA UTAMA SISTEM

### 5.1. Alur Pendaftaran & Pembukaan Toko (Tenant Onboarding)
1. Owner mendaftarkan tokonya melalui rute `/auth/register-tenant`.
2. Sistem melakukan pengecekan keunikan email di database secara global.
3. Setelah sukses, perusahaan dimasukkan ke tabel `companies` berstatus `pending_payment` dan pemilik pertama dibuat sebagai `owner`. Sesi langsung aktif dan dialihkan ke `/select-plan`.

### 5.2. Alur Klaim Masa Uji Coba (Trial Claim)
1. Owner menekan tombol *"Klaim Uji Coba Gratis"* pada halaman `/select-plan`.
2. Sistem memanggil `postSelectTrial` dan memeriksa kolom `trial_claimed` milik perusahaan:
   * Jika bernilai `1`, kembalikan error (Trial hanya bisa diklaim satu kali).
   * Jika bernilai `0`, tanggal kedaluwarsa lisensi perusahaan diset hari ini + 30 hari.
3. Status perusahaan diubah menjadi `active`, flag `trial_claimed` diset menjadi `1`. Sesi diperbarui dan Owner diarahkan ke halaman dasbor utama `/`.

### 5.3. Alur Pembayaran & Persetujuan Manual
1. Owner memilih periode pembayaran (misal: 12 bulan) dan mengunggah gambar bukti transfer di `/select-plan`.
2. Sistem menyimpan detail pembayaran ke tabel `invoices` berstatus `pending` dan memastikan status perusahaan tetap `pending_payment`.
3. Super Admin masuk ke dasbor admin `/super-admin/dashboard`, meninjau invoice tertunda, memeriksa kesesuaian gambar bukti transfer, lalu menekan tombol *"Approve"*.
4. Sistem menjalankan transaksi database:
   * Mengubah status invoice menjadi `approved`.
   * Menghitung tanggal kedaluwarsa lisensi baru (jika masa aktif saat ini belum lewat, perpanjangan dimulai dari tanggal kedaluwarsa yang lama; jika sudah lewat, dimulai dari tanggal hari ini).
   * Menetapakan masa tenggang baru (*Grace Period*) yaitu tanggal kedaluwarsa + 3 hari.
   * Mengubah status perusahaan menjadi `active`.
5. Transaksi di-commit dan operasional toko ritel kembali terbuka penuh.

### 5.4. Alur Transaksi Keuangan Toko (Operasional Harian)
1. Kasir membuka menu kasir POS ritel, memilih produk yang dicari, dan memilih nomor IMEI unit fisik iPhone yang laku.
2. Sistem memeriksa ketersediaan stok produk dan memastikan status IMEI bernilai `Available`.
3. Setelah kasir menekan tombol jual:
   * Sistem mencatat transaksi ke tabel `incomes` (menghitung total selling price, cost price, profit, dan bonus komisi karyawan terkait).
   * Mengurangi nilai kolom `stock` produk sebanyak `quantity` penjualan.
   * Mengubah status di tabel `product_items` dari `Available` menjadi `Sold` dan mengikat `income_id`-nya.

---

## 6. FORMULA PERHITUNGAN KAS & PROFIT (MODUL FINANSIAL)
Perhitungan keuangan dihitung dinamis dari database (`financeModel.js`):

1. **Total Modal Pokok (Total Capital)**:
   $$\text{Total Capital} = \sum \text{capitals.amount}$$
   *Merupakan total suntikan dana tunai awal cabang ritel.*
2. **Total Pendapatan (Total Income)**:
   $$\text{Total Income} = \sum \text{incomes.total\_selling\_price}$$
   *Merupakan omset kotor dari produk iPhone yang terjual lewat kasir.*
3. **Total Beban (Total Expense)**:
   $$\text{Total Expense} = \sum \text{expenses.amount}$$
   *Akumulasi biaya sewa, operasional, internet, listrik, dan pembayaran gaji karyawan.*
4. **Modal Berjalan / Kas Aktif Saat Ini (Current Capital)**:
   $$\text{Current Capital} = \text{Total Capital} - \text{Total Expense} + \text{Total Income}$$
   *Likuiditas dana kas tunai aktif yang siap digunakan untuk operasional ruko saat ini.*
5. **Keuntungan Kotor (Gross Profit)**:
   $$\text{Gross Profit} = \sum \text{incomes.profit}$$
   *Selisih harga jual dikurangi harga modal beli produk terjual.*
6. **Laba Bersih (Net Profit)**:
   $$\text{Net Profit} = \text{Gross Profit} - \text{Total Expense}$$
   *Hasil bersih keuntungan operasional toko ritel setelah dikurangi pengeluaran operasional dan gaji.*

---

## 7. RENCANA KERJA PENGEMBANGAN (ENGINEERING ROADMAP)

### TAHAP 1: Otomatisasi Cabang Default & Pembersihan Awal (Selesai ✅)
* [x] **Fitur Auto-Create Cabang Utama**:
  * Modifikasi fungsi `postRegisterTenant` di `controllers/authController.js` dibungkus transaksi database sehingga registrasi otomatis membukakan cabang perdana bernama *"Cabang Utama"*.
* [ ] **Wizard Panduan Onboarding Baru**:
  * Menambahkan UI pemandu di halaman dasbor ketika mendeteksi akun baru terdaftar agar tidak langsung dihadapkan pada tabel/grafik analisis kosong tanpa petunjuk pengerjaan.

### TAHAP 2: Penguatan Keamanan & Log Audit Transaksi (Selesai ✅)
* [ ] **Row-Level Security (RLS) Filter Database**:
  * Melakukan audit menyeluruh pada rute CRUD produk, supplier, PO, pengeluaran, dan transfer barang untuk memastikan parameter `company_id` dari session selalu disematkan dalam klausa WHERE query database (menutup celah manipulasi ID / IDOR).
* [x] **Penyempurnaan Logging Impersonasi**:
  * Menambahkan kolom `is_impersonating` (Boolean) dan `impersonator_user_id` pada tabel `audit_logs` melalui self-migration model.
  * Menggunakan `AsyncLocalStorage` global middleware di `app.js` untuk melacak asinkron sesi saat ini, mendeteksi otomatis jika Super Admin melakukan penyamaran tindakan, dan mencatat log dengan bendera `is_impersonating = 1`.

### TAHAP 3: Integrasi Payment Gateway & Langganan Otomatis (Selesai ✅ - Tier Limits & Billing UI)
* [x] **Sistem Paket Sewa Berjenjang (Tiered Plans & Limits)**:
  * Menambahkan kolom `plan_tier`, `max_branches`, dan `max_employees` ke dalam tabel `companies`.
  * Membagi batas premium kuota operasional ritel:
    * **Free Trial**: Maksimal 1 Cabang, 2 Karyawan.
    * **Pro Plan (Langganan 1/6 Bulan)**: Maksimal 5 Cabang, 10 Karyawan.
    * **Enterprise Plan (Langganan Tahunan/12 Bulan)**: Cabang dan Karyawan Tak Terbatas (999 kuota).
  * Memasang proteksi *Guard Check* pada pembuatan cabang dan karyawan baru untuk membatasi input berdasarkan level paket penyewa.
* [x] **Desain Ulang Visual Billing & Plan**:
  * Mengubah total visual halaman pemilihan paket `select-plan.ejs` dan histori tagihan `billing.ejs` ke dalam konsep **Premium Dark Glassmorphism** (Slate-950) yang selaras dengan seluruh dashboard iFinance Pro.
* [ ] **Integrasi API Midtrans**:
  * Menghapus alur unggah bukti transfer bank secara manual yang memakan waktu verifikasi lama.
  * Menggunakan sistem Virtual Account bank transfer otomatis, e-wallet, atau pembayaran QRIS.
  * Menyediakan endpoint webhook `/billing/webhook` untuk secara asinkron mengubah status pembayaran penyewa menjadi `active` ketika menerima sinyal sukses bayar dari server gateway pembayaran.

### TAHAP 4: Optimasi Fitur POS Kasir & Laporan Cetak (Prioritas 4)
* [ ] **Fitur Scanner Barcode / IMEI**:
  * Menggunakan kamera gawai atau perangkat scanner barcode USB untuk memindai nomor seri IMEI iPhone secara otomatis saat kasir melakukan input penjualan ritel.
* [ ] **Fitur Cetak Struk Penjualan Kasir**:
  * Membuat layout struk mini berukuran kertas kasir 58mm/80mm dalam format cetak instan (thermal printing).
* [ ] **Ekspor PDF & Neraca Keuangan Bulanan**:
  * Tombol ekspor laporan neraca laba-rugi ritel bulanan dalam format file PDF selain format Excel (*exceljs*).

---

## 8. SPESIFIKASI KEANDALAN & KEAMANAN TINGKAT INDUSTRI (ENTERPRISE-GRADE SPECIFICATIONS)

Untuk menjamin aplikasi iFinance Pro layak digunakan pada level korporasi dengan kepatuhan hukum (*regulatory compliance*) dan keamanan tinggi, sistem wajib mengadopsi standar industri berikut:

### 8.1. Penanganan Pajak (Taxation & PPN 11%)
Sebagai platform retail gawai berharga tinggi, sistem wajib mematuhi sistem perpajakan:
* **Penghitungan PPN**: Database pada tabel `incomes` wajib mendukung penyimpanan PPN terpisah (misal: PPN 11% dari total harga jual ritel).
* **Faktur Pajak Sederhana**: Nota penjualan ritel yang dicetak dari kasir harus memisahkan harga sebelum pajak (DPP) dan nilai PPN secara akurat untuk memudahkan pelaporan SPT masa PPN pemilik ruko.

### 8.2. Logika Retur Barang & Pengembalian Dana (Refund & Returns)
Real-world retail sering kali menghadapi klaim retur barang rusak (cacat pabrik):
* **Status IMEI Baru**: Menambahkan status `'Returned'` dan `'Defective'` pada tabel `product_items.status`.
* **Jurnal Penyeimbang (Void/Contra-Revenue)**: Jika barang diretur, sistem tidak boleh langsung menghapus data transaksi asli. Sistem harus mencatat transaksi penyeimbang (*Contra-Revenue*) pada tabel pemasukan dengan nilai negatif, atau membuat tabel `incomes_refunds` untuk mendokumentasikan pemotongan saldo kas berjalan ritel.

### 8.3. Isolasi Data Fisik untuk Tenant Enterprise (Physical Isolation)
Untuk tenant skala korporasi besar yang membayar sewa premium, sistem harus siap bermigrasi dari skema isolasi logis (*Logical Isolation / company_id*) ke isolasi fisik:
* **Multi-DB Connection Manager**: Lapisan data backend (*config/db.js*) harus mendukung pembacaan dinamik kredensial koneksi DB berdasarkan metadata tenant. Tenant enterprise akan diarahkan ke host/database MySQL terpisah secara fisik untuk menjamin keamanan dari kebocoran data (*zero cross-tenant data leakage*).

### 8.4. Versioning Data & Diff Logging pada Audit Log
Audit log standar industri tidak hanya mencatat *"siapa melakukan apa"*, tetapi juga mencatat perubahan data secara presisi:
* **Skema Diff Log**: Kolom `details` pada tabel `audit_logs` harus menyimpan JSON objek berstruktur:
  ```json
  {
    "action": "UPDATE_PRODUCT",
    "target_table": "products",
    "record_id": 42,
    "changes": {
      "selling_price": { "old": 15000000.00, "new": 14500000.00 }
    }
  }
  ```
  Ini berguna untuk melacak kecurangan internal karyawan (misal: secara sengaja menurunkan harga jual gawai di sistem kasir).

### 8.5. Mekanisme Proteksi & Keamanan Lanjutan
1. **API Rate Limiting**: Batasi maksimum request dari satu alamat IP (misal: maks 100 request/menit untuk API operasional, maks 5 request/menit untuk login dan register) menggunakan middleware `express-rate-limit` untuk menangkis serangan *Brute Force* dan *DDoS*.
2. **CSRF (Cross-Site Request Forgery) Protection**: Mencegah eksploitasi sesi dengan menyematkan token CSRF pada setiap form POST EJS.
3. **HTTP Header Security (Helmet.js)**: Menggunakan middleware `helmet` untuk menyembunyikan identitas framework (X-Powered-By: Express) dan mengaktifkan proteksi XSS bawaan browser.
4. **Session Fixation Defense**: Setiap kali status autentikasi berubah (setelah login/logout/stop impersonasi), panggil `req.session.regenerate()` untuk membuang ID sesi lama dan membuat ID sesi baru yang aman.

