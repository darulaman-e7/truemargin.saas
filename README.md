<div align="center">

# truemargin.pro

### Sistem Manajemen Keuangan Multi-Cabang & Multi-Tenant (SaaS)

[![Node.js](https://img.shields.io/badge/Node.js-18+-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-4.x-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com)
[![MySQL](https://img.shields.io/badge/MySQL-8.0+-4479A1?style=flat-square&logo=mysql&logoColor=white)](https://mysql.com)
[![EJS](https://img.shields.io/badge/EJS-Template-B4CA65?style=flat-square&logo=ejs&logoColor=black)](https://ejs.co)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-4.x-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![License](https://img.shields.io/badge/License-MIT-fbbf24?style=flat-square)](LICENSE)
[![Status](https://img.shields.io/badge/Status-Active-22c55e?style=flat-square)]()

**truemargin.pro** adalah platform ERP keuangan multi-tenant (SaaS) berbasis web untuk manajemen multi-cabang toko ritel iPhone & gawai. Platform ini menyediakan kontrol akses berbasis peran dan izin (RBAC), paket langganan berjenjang dengan pembayaran Midtrans Snap, isolasi data per tenant (hingga dukungan database fisik terpisah), laporan keuangan real-time, manajemen stok IMEI dan supplier, serta panduan onboarding interaktif.

</div>

---

## Daftar Isi

- [Alur Proyek (End-to-End Flow)](#alur-proyek-end-to-end-flow)
  - [1. Alur Request & Pipeline Keamanan (`app.js`)](#1-alur-request--pipeline-keamanan-appjs)
  - [2. Alur Registrasi Tenant, Verifikasi & Langganan SaaS](#2-alur-registrasi-tenant-verifikasi--langganan-saas)
  - [3. Alur Login, Routing Peran & Impersonasi](#3-alur-login-routing-peran--impersonasi)
  - [4. Alur Operasional Toko (Stok, Kasir, Keuangan & Transfer)](#4-alur-operasional-toko-stok-kasir-keuangan--transfer)
  - [5. Alur Isolasi Multi-Tenant & Multi-DB (`config/db.js`)](#5-alur-isolasi-multi-tenant--multi-db-configdbjs)
- [Fitur Unggulan](#fitur-unggulan)
- [Arsitektur Sistem](#arsitektur-sistem)
- [Tech Stack](#tech-stack)
- [Instalasi & Setup](#instalasi--setup)
- [Konfigurasi Environment](#konfigurasi-environment)
- [Skema Database](#skema-database)
- [Struktur Proyek](#struktur-proyek)
- [Sistem Autentikasi & Peran](#sistem-autentikasi--peran)
- [Modul Sistem](#modul-sistem)
- [API Routes](#api-routes)
- [Keamanan Lanjutan & Batasan Kuota (SaaS Plan Tiers)](#keamanan-lanjutan--batasan-kuota-saas-plan-tiers)
- [Tim Developer](#tim-developer)
- [Kontribusi](#kontribusi)
- [Lisensi](#lisensi)

---

## Alur Proyek (End-to-End Flow)

Bagian ini menjelaskan bagaimana **truemargin.pro** bekerja dari saat HTTP request masuk, proses onboarding tenant baru, pembayaran langganan, hingga operasional harian cabang toko.

### 1. Alur Request & Pipeline Keamanan (`app.js`)

Setiap request yang masuk ke server Express melewati lapisan middleware berurutan sebelum mencapai controller:

```
HTTP Request
   │
   ▼
[1] express.static('public')          ── Aset statis langsung dilayani tanpa rate limiter
   │
   ▼
[2] Helmet + Permissions-Policy       ── Header CSP, HSTS, anti-MIME sniffing, blokir sensor browser
   │
   ▼
[3] Rate Limiter                      ── Global: 100 req/menit | /auth/login & /auth/register-tenant: 5 req/menit
   │
   ▼
[4] Body Parser + Session (MySQLStore)── Session disimpan di MySQL (durasi 2 jam, httpOnly, sameSite: lax)
   │
   ▼
[5] AsyncLocalStorage Context         ── Membungkus req agar dbProxy & AuditLog tahu companyId & status impersonasi
   │
   ▼
[6] CSRF Protection & Auto-Injection  ── Validasi _csrf / x-csrf-token (kecuali webhook /billing/webhook)
   │                                     & otomatis menyisipkan <input type="hidden" name="_csrf"> ke form POST EJS
   ▼
[7] Global Locals                     ── Menyuntikkan user, can(permission), roleMenuItems, & activeBroadcast ke view
   │
   ▼
[8] subscriptionMiddleware            ── Cek status tenant: suspended / pending_payment / grace period / expired
   │
   ▼
[9] checkVerified (verifyMiddleware)  ── Jika is_verified === 0, arahkan paksa ke /auth/verify-email-instructions
   │
   ▼
[10] Route + isAuthenticated + requirePermission('...') ── Eksekusi Controller & Model
```

### 2. Alur Registrasi Tenant, Verifikasi & Langganan SaaS

Alur onboarding penyewa (toko/perusahaan baru) berlangsung otomatis dari pendaftaran hingga akun siap beroperasi:

```
[Pengunjung: /welcome]
        │
        ▼
[Daftar Toko: GET/POST /auth/register-tenant]
  • Validasi keunikan email (cek tabel users)
  • Opsional cek kode voucher via GET /auth/check-promo
  • Transaksi DB:
    1. Insert companies (sub_status = 'pending_payment')
    2. Auto-provisioning cabang default: "Cabang Utama" (branches)
    3. Insert user role 'owner' (is_verified = 0 + email_verification_token)
  • Kirim email verifikasi (utils/mailer.js) & regenerate session
        │
        ▼
[Verifikasi Email: /auth/verify-email-instructions ──► /auth/verify?token=...]
  • Klik link email -> is_verified = 1
  • Belum verifikasi? Semua halaman non-auth diblokir oleh checkVerified
        │
        ▼
[Pilih Paket Langganan: GET /select-plan]
        ├──► Opsi A: Free Trial (POST /billing/select-trial)
        │      └─ Aktifkan paket trial (+ bonus trial_extension_days jika pakai promo)
        │
        └──► Opsi B: Paket Berbayar — Basic / Pro / Enterprise (POST /billing/create-transaction)
               ├─ Hitung harga & diskon voucher promo_codes
               ├─ Jika total = Rp 0 (diskon 100%) -> langsung aktifkan paket
               └─ Jika berbayar -> buat invoice 'pending' & generate token Midtrans Snap
                      │
                      ▼
               [Pembayaran Midtrans Snap]
                 • Konfirmasi via POST /billing/webhook (atau auto-sync di /finance/billing)
                 • Invoice -> 'approved'
                 • companies: sub_status = 'active', kuota max_branches & max_employees diperbarui
                 • Masa aktif rollover (ditambah ke sisa masa aktif jika masih aktif) + Grace Period 3 hari
```

Selain itu, scheduler harian di `app.js` (`node-cron`, jalan pukul **08:00** waktu server melalui `jobs/expiryReminders.js`) mengirim email pengingat otomatis kepada Owner pada **H-7**, **H-3**, dan **H-1** sebelum masa langganan berakhir. Jika masa aktif habis:
- Selama masih dalam **Grace Period**, aplikasi tetap bisa diakses dengan banner peringatan.
- Setelah melewati Grace Period (atau jika di-`suspend` Super Admin), `subscriptionMiddleware` menampilkan halaman `lockscreen` sampai langganan diperpanjang.

### 3. Alur Login, Routing Peran & Impersonasi

Saat pengguna login (`POST /auth/login`):
1. Password diverifikasi dengan `bcryptjs` dan session ID di-regenerate (`req.session.regenerate()`) untuk mencegah *session fixation*.
2. Aktivitas login dicatat ke `audit_logs`, lalu pengguna diarahkan ke `/` (`dashboardController.getDashboard`), yang memetakan tujuan berdasarkan peran:
   - **`super_admin`** → `/super-admin/dashboard` (kelola tenant, perpanjangan/suspend, approval invoice manual, promo code, system broadcast, tiket dukungan, serta audit log lintas platform).
   - **`owner` & `manager`** → `/finance/dashboard` (ringkasan profit, kas, cabang, dan performa penjualan).
   - **`employee` (Kasir)** → `/finance/cashier` (langsung ke halaman POS Kasir).
3. **Impersonasi Super Admin**: Di `config/permissions.js`, `super_admin` tidak diberi izin operasional tenant (`finance.*`, `branches.*`, dll.). Untuk membantu tenant secara teknis, Super Admin harus masuk melalui `POST /super-admin/companies/impersonate` dan keluar via `/super-admin/impersonate/stop`. Berkat `AsyncLocalStorage`, setiap aksi selama sesi impersonasi otomatis tercatat di `audit_logs` beserta identitas asli Super Admin.

### 4. Alur Operasional Toko (Stok, Kasir, Keuangan & Transfer)

```
[1] Master Cabang & Karyawan
    • Owner menambah cabang (/branches/add) & akun staf (/auth/users/add)
      └─ Dijaga batas kuota paket (max_branches & max_employees)
    • Data gaji karyawan dikelola di /finance/employees

[2] Master Produk & Restok Supplier (/finance/suppliers)
    • Owner/Manager mendaftarkan supplier & membuat produk di cabang
    • Proses restok (POST /finance/suppliers/restock):
      ├─ Validasi kepemilikan cabang, supplier, dan produk milik tenant
      ├─ Validasi harga modal <= harga jual (cegah margin negatif)
      └─ Khusus paket Enterprise / produk IMEI: input nomor IMEI fisik ke product_items ('Available')

[3] Transaksi POS Kasir & Retur (/finance/cashier)
    • Kasir/Manager/Owner input penjualan (POST /finance/income):
      ├─ Mencatat pendapatan, pajak (tax_amount), & pembuat transaksi (created_by_user_id)
      └─ Memotong stok / mengubah status unit IMEI menjadi 'Sold'
    • Koreksi & Retur:
      ├─ Void penjualan (POST /finance/income/:id/void)
      └─ Retur unit & refund (/finance/returns -> POST /finance/returns/process)

[4] Transfer Stok Antar Cabang (/finance/transfers)
    • Cabang asal mengajukan transfer (POST /finance/transfers/add) -> status 'In Transit'
    • Cabang tujuan memproses persetujuan:
      ├─ Approve (POST /finance/transfers/approve) -> stok/unit pindah ke cabang tujuan
      └─ Reject / Cancel (POST /finance/transfers/:id/reject | cancel) -> stok dikembalikan

[5] Pengeluaran, Penggajian & Laporan
    • Catat biaya operasional (POST /finance/expense)
    • Bayar gaji & komisi karyawan (POST /finance/salary/pay) -> tercatat di payroll_history & otomatis jadi expense cabang
    • Export laporan keuangan ke Excel (GET /finance/export/excel)
    • Tiket bantuan ke Super Admin (/finance/support) & Audit Log tenant (/auth/audit-logs)
```

### 5. Alur Isolasi Multi-Tenant & Multi-DB (`config/db.js`)

`config/db.js` membungkus pool koneksi MySQL menggunakan `Proxy` + `AsyncLocalStorage`:
- **Tabel Master/Platform** (`companies`, `invoices`, `users`, `saas_settings`, `promo_codes`, `support_tickets`, `system_broadcasts`) selalu diarahkan ke **database utama** (`mainPromisePool`).
- **Tabel Operasional Tenant** (`branches`, `products`, `product_items`, `incomes`, `expenses`, `employees`, `suppliers`, `purchase_orders`, `stock_transfers`, `audit_logs`, `payroll_history`, dll.) dicek berdasarkan `companyId` di session:
  - Jika `companies.db_host` & `db_name` kosong → memakai database utama dengan isolasi kolom `company_id`.
  - Jika `companies.db_host` & `db_name` terisi → membuat & men-cache connection pool dedicated khusus tenant tersebut (dengan pembersihan otomatis setiap 5 menit untuk pool yang idle > 15 menit).

---

## Fitur Unggulan

**Keamanan & Akses (Enterprise-Grade)**
- Role-Based Access Control (RBAC) berbasis permission-string, terpusat di [`config/permissions.js`](config/permissions.js)
- Empat peran: Super Admin, Owner, Manager, Employee (Kasir)
- Session-based auth dengan `express-session` (`express-mysql-session`) + `req.session.regenerate()` (pertahanan fiksasi sesi)
- Proteksi CSRF otomatis pada form EJS + header token, serta password hashing menggunakan `bcryptjs`
- Audit log otomatis mendeteksi aksi yang dilakukan lewat sesi impersonasi Super Admin (Node.js `AsyncLocalStorage`)
- Security headers menggunakan `helmet` dan API rate limiting (`express-rate-limit`) untuk menangkal brute force

**Billing & Langganan SaaS (Multi-Tenant)**
- Paket sewa berjenjang dengan penguncian otomatis kapasitas toko (`trial`, `basic`, `pro`, `enterprise`)
- Integrasi pembayaran **Midtrans Snap** + webhook handler + auto-sync status invoice pending
- Dukungan kode promo/voucher diskon & perpanjangan masa trial
- Penanganan masa aktif rollover & masa tenggang (grace period) 3 hari dengan banner peringatan serta pengingat email H-7, H-3, H-1 (`node-cron`)

**Manajemen Cabang & POS Kasir**
- Multi-cabang dengan data terisolasi per tenant (`company_id` dan dukungan DB fisik terpisah)
- Pembuatan `Cabang Utama` otomatis saat pendaftaran tenant baru
- Manajemen karyawan, komisi, dan penggajian (`payroll_history`) per cabang
- POS kasir ritel terintegrasi unit fisik (IMEI), pajak, void sale, dan manajemen retur/refund
- Transfer stok lintas cabang dengan alur persetujuan (`In Transit` → `Approved` / `Cancelled` / `Rejected`)

**Panduan Penggunaan & Onboarding**
- Halaman bantuan `/panduan` dengan konten yang menyesuaikan peran pengguna
- Tur onboarding interaktif (Driver.js) yang tampil otomatis pada login pertama

**Antarmuka**
- UI modern dengan glassmorphism dan clay design
- Maskot 3D interaktif berbasis WebGL (Three.js)
- Tampilan responsif untuk semua ukuran layar

---

## Arsitektur Sistem

```
┌─────────────────────────────────────────────────────────────┐
│                        truemargin.pro                       │
│              Multi-Tenant / Multi-Branch ERP System         │
└─────────────────────────────────────────────────────────────┘
                              │
     ┌───────────────┬───────────────┬───────────────┐
     ▼                ▼               ▼               ▼
┌──────────┐   ┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│  Super   │   │    Owner    │  │   Manager   │  │  Employee   │
│  Admin   │   │  (Global)   │  │  (Cabang)   │  │  (Cabang)   │
└──────────┘   └─────────────┘  └─────────────┘  └─────────────┘
     │                │               │               │
     └────────────────┴───────┬───────┴───────────────┘
                              ▼
                ┌───────────────────────────┐
                │      Express.js Server    │
                │  ┌─────────┐ ┌──────────┐ │
                │  │ Routes  │ │Middleware│ │
                │  └────┬────┘ └────┬─────┘ │
                │       │           │       │
                │  ┌────▼───────────▼────┐  │
                │  │     Controllers     │  │
                │  └──────────┬──────────┘  │
                │             │             │
                │  ┌──────────▼──────────┐  │
                │  │   Models & Proxy    │  │
                │  └─────────────────────┘  │
                └──────────────┬────────────┘
                               ▼
                ┌──────────────────────────────┐
                │         MySQL Database       │
                │  companies │ users │ branches│
                │  products  │ invoices │ ...  │
                └──────────────────────────────┘
```

---

## Tech Stack

| Layer | Teknologi | Versi |
|-------|-----------|-------|
| Runtime | Node.js | 18.x atau lebih tinggi |
| Framework | Express.js | ^4.19.2 |
| Template Engine | EJS | ^3.1.10 |
| Database | MySQL | 8.0+ |
| Driver Database | mysql2 | ^3.9.7 |
| Session Store | express-session + express-mysql-session | ^1.19.0 / ^3.0.3 |
| Autentikasi | bcryptjs | ^3.0.3 |
| Keamanan (HTTP) | helmet + express-rate-limit | ^8.2.0 / ^8.5.2 |
| Context Storage | AsyncLocalStorage | Node.js core |
| Konfigurasi | dotenv | ^16.4.5 |
| Payment Gateway | Midtrans Snap API | REST / Snap.js |
| Export laporan | exceljs | ^4.4.0 |
| Upload file | multer | ^2.2.0 |
| Email transaksional | resend + nodemailer | ^4.0.1 / ^9.0.3 |
| Penjadwalan tugas | node-cron | ^3.0.3 |
| Frontend | TailwindCSS + CSS kustom | ^4.3.2 |
| Onboarding tour | Driver.js | 1.3.1 (CDN) |
| 3D Engine | Three.js | r128 |

---

## Instalasi & Setup

### Prasyarat

- [Node.js](https://nodejs.org/) v18 atau lebih tinggi
- [MySQL](https://www.mysql.com/) v8.0+
- [Git](https://git-scm.com/)

### Langkah Instalasi

**1. Clone repository**
```bash
git clone https://github.com/darulaman-e7/truemargin.saas.git
cd truemargin.saas
```

**2. Install dependencies**
```bash
npm install
```

**3. Buat file `.env` dari contoh**
```bash
cp .env.example .env
```

**4. Isi konfigurasi database** di file `.env` (lihat bagian [Konfigurasi Environment](#konfigurasi-environment))

**5. Buat database & jalankan skema**
```bash
# Buat database MySQL terlebih dahulu:
# CREATE DATABASE iphone_finance_db;

# Import schema.sql ke database MySQL Anda
mysql -u root -p iphone_finance_db < schema.sql
```
> Catatan: Saat server dijalankan, `app.js` juga menjalankan *self-migration* otomatis untuk memastikan kolom terbaru (`plan_tier`, `tax_amount`, `tracks_imei`, `payroll_history`, dll.) tersedia.

**6. Seed data awal** (opsional — untuk data demo)
```bash
# Seeder SaaS multi-tenant lengkap (super admin, paket, akun demo per peran)
node seed-saas.js
```

**7. Jalankan server**
```bash
npm start
```

**8. Buka browser**
```
http://localhost:3000
```

---

## Konfigurasi Environment

Buat file `.env` di root project berdasarkan [`.env.example`](.env.example):

```env
# ── Server Configuration ────────────────────────────────────
PORT=3000
APP_URL=http://localhost:3000/

# ── Database Configuration ──────────────────────────────────
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_DATABASE=iphone_finance_db

# ── Security & Session Configuration ────────────────────────
SESSION_SECRET=your_super_secret_key_here

# ── Midtrans Payment Gateway (Opsional / Billing SaaS) ──────
MIDTRANS_IS_PRODUCTION=false
MIDTRANS_SERVER_KEY=your_midtrans_server_key
MIDTRANS_CLIENT_KEY=your_midtrans_client_key

# ── Email Transaksional (Opsional / Verifikasi & Pengingat) ─
RESEND_API_KEY=your_resend_api_key
```

> Penting: jangan pernah commit file `.env` ke repository. File ini sudah masuk ke `.gitignore`.

---

## Skema Database

| Tabel | Deskripsi |
|-------|-----------|
| `companies` | Data tenant/perusahaan penyewa, status langganan, batas kuota, serta kredensial DB isolasi fisik opsional |
| `users` | Data pengguna + peran (`super_admin`/`owner`/`manager`/`employee`), status verifikasi email, terikat ke `company_id` |
| `branches` | Data cabang/outlet toko per tenant |
| `employees` | Data karyawan dan gaji pokok per cabang |
| `payroll_history` | Riwayat penggajian bulanan beserta komisi per karyawan |
| `products` | Master model, kategori, stok minimum, flag `tracks_imei`, dan varian produk per cabang |
| `product_items` | Unit fisik per IMEI (`Available`, `Sold`, `Transferred`, `Returned`, `Defective`), terikat ke cabang |
| `incomes` | Transaksi pemasukan/penjualan kasir, pajak (`tax_amount`), dan status (`Completed`/`Voided`) |
| `expenses` | Transaksi pengeluaran operasional & gaji per cabang |
| `invoices` | Tagihan langganan SaaS tenant & metadata transaksi Midtrans Snap |
| `capitals` | Modal/kas masuk per cabang |
| `suppliers` | Data supplier/vendor |
| `purchase_orders` | Pembelian/restok dari supplier |
| `stock_transfers` | Transfer unit stok antar cabang (`In Transit`, `Approved`, `Cancelled`, `Rejected`) |
| `promo_codes` | Kode promo/diskon/perpanjangan trial tenant |
| `saas_settings` | Konfigurasi platform SaaS |
| `support_tickets` | Tiket dukungan tenant ke Super Admin |
| `system_broadcasts` | Pengumuman platform ke seluruh tenant sesuai `target_roles` |
| `audit_logs` | Log aktivitas pengguna dan penanda sesi impersonasi |

Untuk skema lengkap, buka file [`schema.sql`](schema.sql).

---

## Struktur Proyek

```
truemargin.saas/
│
├── config/                     Konfigurasi database, permission & panduan
│   ├── db.js                   Multi-DB proxy & connection pool manager
│   ├── permissions.js          Peta RBAC terpusat (ROLE_PERMISSIONS + hasPermission)
│   └── guideContent.js         Konten halaman Panduan & onboarding tour per peran
│
├── controllers/                Logic bisnis per modul
│   ├── authController.js
│   ├── billingController.js
│   ├── branchController.js
│   ├── dashboardController.js
│   ├── financeController.js
│   ├── guideController.js
│   ├── legalController.js
│   ├── superAdminController.js
│   ├── supplierController.js
│   ├── transferController.js
│   ├── auditController.js
│   └── userController.js
│
├── jobs/                       Tugas terjadwal (cron)
│   └── expiryReminders.js      Pengingat email kedaluwarsa H-7, H-3, H-1
│
├── middleware/                 Middleware autentikasi, otorisasi & langganan
│   ├── authMiddleware.js
│   ├── permissionMiddleware.js
│   └── subscriptionMiddleware.js
│
├── middlewares/                Middleware verifikasi email global
│   └── verifyMiddleware.js
│
├── models/                     Model data & query database
│   ├── auditModel.js
│   ├── branchModel.js
│   ├── financeModel.js
│   ├── supplierModel.js
│   ├── transferModel.js
│   └── userModel.js
│
├── routes/                     Definisi endpoint URL
│   ├── authRoutes.js
│   ├── auditRoutes.js
│   ├── billingRoutes.js
│   ├── branchRoutes.js
│   ├── dashboardRoutes.js
│   ├── financeRoutes.js
│   ├── guideRoutes.js
│   ├── superAdminRoutes.js
│   ├── supplierRoutes.js
│   ├── transferRoutes.js
│   └── userRoutes.js
│
├── utils/                      Helper utilitas (mailer, scoping cabang)
│   ├── mailer.js
│   └── scope.js
│
├── views/                      Template EJS
│   ├── layouts/
│   │   ├── header.ejs          Layout header global
│   │   └── footer.ejs          Layout footer + maskot 3D + onboarding tour
│   ├── super-admin/            Panel platform Super Admin
│   ├── panduan.ejs             Halaman bantuan & Panduan Penggunaan
│   ├── billing.ejs             Halaman langganan & paket
│   ├── dashboard.ejs           Dashboard utama
│   └── ...
│
├── public/                     Aset statis (CSS, JS, images)
│   ├── css/
│   └── js/
│       └── guide-tour.js       Driver.js onboarding tour engine
│
├── design-system/              Panduan design & token
├── docs/                       Dokumentasi tambahan
├── app.js                      Entry point aplikasi & middleware pipeline
├── schema.sql                  Skema database lengkap
├── seed-saas.js                Seeder data demo SaaS multi-tenant
├── .env.example                Contoh konfigurasi environment
├── .gitignore
└── package.json
```

---

## Sistem Autentikasi & Peran

truemargin.pro menggunakan Role-Based Access Control (RBAC) berbasis permission-string, didefinisikan secara terpusat di [`config/permissions.js`](config/permissions.js) (`ROLE_PERMISSIONS` + `hasPermission(role, permission)`), dengan empat peran (kolom `role ENUM` di tabel `users`):

| Peran | Cakupan Akses | Deskripsi |
|-------|----------------|-----------|
| Super Admin | Platform (lintas tenant) | Mengelola seluruh perusahaan/tenant, paket langganan, promo, broadcast, tiket, dan audit log platform. Tidak otomatis memiliki akses data tenant — harus melakukan impersonasi terhadap seorang Owner untuk masuk ke dashboard tenant |
| Owner | Global (semua cabang milik tenant) | Akses penuh ke seluruh data, laporan, karyawan, audit log tenant, dan pengaturan langganan perusahaannya |
| Manager | Per-cabang | Mengelola keuangan, kasir, retur, transfer stok, dan supplier di cabang yang ditugaskan |
| Employee (Kasir) | Terbatas | Input transaksi kasir dan melihat dashboard cabang yang ditugaskan |

Setiap render halaman memiliki akses ke `res.locals.user`, `res.locals.can(permission)`, dan `res.locals.roleMenuItems` (menu Panduan sesuai peran) melalui middleware global di `app.js`.

### Akun Demo (setelah `node seed-saas.js`)

```
Super Admin → Email: super@ifinance.com          | Pass: super123
Owner       → Email: owner@iphonepro.com         | Pass: owner123
Manager     → Email: manager.aceh@iphonepro.com  | Pass: manager123
Kasir       → Email: kasir.aceh@iphonepro.com     | Pass: kasir123
```

---

## Modul Sistem

**Dashboard**
- Ringkasan keuangan real-time per cabang
- Notifikasi masa tenggang langganan dan broadcast platform
- Menu dinamis sesuai peran (`res.locals.roleMenuItems`)

**Manajemen Keuangan, Kasir & Retur**
- Input transaksi pemasukan/pengeluaran dan penjualan unit (POS kasir)
- Filter dan pencarian berdasarkan tanggal/cabang
- Pembatalan penjualan (void sale) dan proses retur/refund unit (`/finance/returns`)
- Export laporan ke Excel (`exceljs`)

**Manajemen Cabang & Penggajian**
- Registrasi outlet/cabang baru dengan validasi kuota paket
- Edit informasi cabang dan monitoring status operasional
- Kelola data karyawan, komisi, dan proses penggajian bulanan (`payroll_history`)

**Manajemen Supplier & Restok**
- Daftar supplier/vendor dan riwayat pembelian (`purchase_orders`)
- Restok unit dengan validasi margin harga modal terhadap harga jual serta pencatatan IMEI (paket Enterprise)

**Transfer Stok Antar Cabang**
- Transfer unit stok antar cabang dengan verifikasi kepemilikan produk dan cabang tujuan
- Alur persetujuan: `In Transit` → `Approved` / `Cancelled` / `Rejected`

**Manajemen Pengguna**
- Tambah/edit/hapus akun karyawan (dibatasi kuota paket langganan)
- Assign peran (`manager`/`employee`) dan cabang, serta reset password

**Audit Log**
- Merekam aktivitas penting (login, transaksi, transfer, perubahan pengguna, langganan)
- Menandai transparan aksi yang dilakukan lewat sesi impersonasi Super Admin
- Terpisah antara audit log tenant (`/auth/audit-logs`) dan audit log platform (`/super-admin/audit-logs`)

**Billing & Langganan**
- Pemilihan paket awal (`/select-plan`) & halaman billing (`/finance/billing`)
- Pembayaran otomatis via Midtrans Snap + webhook + fail-safe auto-sync status transaksi
- Perpanjangan masa aktif rollover + grace period 3 hari

**Panel Super Admin**
- Kelola seluruh perusahaan/tenant platform, suspend/unsuspend, dan impersonasi Owner
- Approval/reject invoice manual, manajemen kode promo, broadcast global, dan tiket dukungan

**Panduan Penggunaan & Onboarding Tour**
- Halaman bantuan `/panduan` yang kontennya menyesuaikan peran pengguna (`config/guideContent.js`)
- Tur onboarding interaktif berbasis Driver.js yang otomatis tampil sekali pada login pertama (dilewati saat mode impersonasi)

---

## API Routes

Semua route di-mount di [`app.js`](app.js) dengan prefix `/auth`, `/finance`, `/branches`, dan `/`.

| Method | Endpoint | Deskripsi | Akses |
|--------|----------|-----------|-------|
| GET | `/welcome` | Halaman landing / selamat datang | Public |
| GET/POST | `/auth/login` | Halaman & proses login | Public (rate-limited) |
| GET | `/auth/logout` | Logout & hapus session | Auth |
| GET/POST | `/auth/register-tenant` | Registrasi tenant baru + auto-provisioning cabang | Public (rate-limited) |
| GET | `/auth/check-promo` | Validasi kode voucher/promo secara async | Public |
| GET | `/auth/verify` | Verifikasi token email pengguna baru | Public |
| GET/POST | `/auth/forgot-password` & `/auth/reset-password` | Alur lupa & reset password | Public |
| GET | `/` | Pengalihan dashboard sesuai peran | Auth |
| GET | `/panduan` | Halaman Panduan Penggunaan sesuai peran | Auth |
| GET | `/select-plan` | Halaman pilih paket / trial tenant baru | `billing.manage` |
| POST | `/billing/select-trial` | Aktivasi paket Free Trial | `billing.manage` |
| GET | `/finance/billing` | Halaman manajemen billing & auto-sync Midtrans | `billing.manage` |
| POST | `/billing/create-transaction` | Buat transaksi Midtrans Snap / klaim voucher | `billing.manage` |
| POST | `/billing/webhook` | Webhook notifikasi pembayaran Midtrans | Public (Bypass CSRF) |
| GET | `/finance/dashboard` | Dashboard keuangan cabang | `finance.view` |
| GET | `/finance` | Daftar transaksi, produk & pengeluaran cabang | `finance.view` |
| GET | `/finance/cashier` | Halaman POS kasir | `finance.cashier` |
| POST | `/finance/income` | Input penjualan / pemasukan kasir | `finance.cashier` |
| POST | `/finance/income/:id/void` | Pembatalan transaksi penjualan (void) | `finance.cashier` |
| GET/POST | `/finance/returns` & `/finance/returns/process` | Halaman & proses retur unit + refund | `finance.manage` |
| GET | `/finance/export/excel` | Export laporan ke Excel | `finance.view` |
| GET/POST | `/finance/employees` & `/finance/salary/pay` | Kelola karyawan & proses gaji | `finance.manage` |
| GET/POST | `/finance/suppliers` & `/finance/suppliers/restock` | Daftar supplier & proses restok | `suppliers.manage` |
| GET/POST | `/finance/transfers` & `/finance/transfers/add` | Daftar & pengajuan transfer stok | `transfers.manage` |
| POST | `/finance/transfers/approve` | Setujui transfer stok (`reject`/`cancel` juga tersedia) | `transfers.manage` |
| GET/POST | `/finance/support` & `/finance/support/add` | Tiket dukungan teknis ke Super Admin | `finance.manage` |
| GET/POST | `/branches` & `/branches/add` | Daftar & tambah cabang baru | `branches.view` / `branches.manage` |
| GET/POST | `/auth/users` & `/auth/users/add` | Daftar & tambah pengguna/karyawan | `users.manage` |
| GET | `/auth/audit-logs` | Log aktivitas tenant | `audit.view` |
| GET | `/super-admin/dashboard` & `/super-admin/companies` | Dashboard & kelola tenant platform | `super_admin.*` |
| POST | `/super-admin/companies/impersonate` | Mulai sesi impersonasi Owner | `super_admin.impersonate` |
| GET | `/super-admin/impersonate/stop` | Akhiri sesi impersonasi | Auth (impersonating) |

> Akses ditentukan lewat permission-string di [`config/permissions.js`](config/permissions.js), bukan hard-code nama peran — lihat bagian [Sistem Autentikasi & Peran](#sistem-autentikasi--peran).

---

## Keamanan Lanjutan & Batasan Kuota (SaaS Plan Tiers)

Aplikasi truemargin.pro dilengkapi dengan sistem pembatasan kuota sumber daya (resource limits) dan pengamanan berlapis untuk menjaga isolasi data antar penyewa (tenants).

### 1. Pembagian Kuota Toko Berdasarkan Paket (Resource Quotas)

Berdasarkan konfigurasi di [`controllers/billingController.js`](controllers/billingController.js), setiap penyewa (company) dibatasi jumlah cabang dan karyawan aktifnya sesuai paket:

| Paket / Tier | Biaya / Bulan | Batas Cabang (`max_branches`) | Batas Karyawan (`max_employees`) | Detail Kegunaan |
|--------------|---------------|-------------------------------|----------------------------------|-----------------|
| `trial` | Gratis (30 hari) | 1 cabang | 2 karyawan | Masa uji coba operasional awal toko |
| `basic` | Rp 150.000 | 2 cabang | 5 karyawan | Toko ritel kecil dengan 1–2 outlet |
| `pro` | Rp 300.000 | 5 cabang | 15 karyawan | Ritel multi-cabang skala menengah |
| `enterprise` | Rp 600.000 | 9999 (tak terbatas) | 9999 (tak terbatas) | Skala besar + pelacakan IMEI unit fisik |

- **Proteksi guard check:** sistem melakukan pengecekan jumlah cabang/karyawan di level database saat Owner mencoba menambah cabang baru (`/branches/add`) atau membuat akun staf baru (`/auth/users/add`). Jika kuota terlampaui, aksi ditolak sebelum insert dieksekusi.

### 2. Log Audit Pendeteksian Impersonasi (Audit Trail)

- Super Admin platform dapat masuk sementara ke dashboard penyewa sebagai Owner untuk membantu kendala teknis.
- Platform menggunakan Node.js `AsyncLocalStorage` sebagai global context middleware.
- Setiap aktivitas selama sesi impersonasi otomatis ditandai di `audit_logs` beserta identitas asli Super Admin.

### 3. Barikade Keamanan Web (Web Hardening)

1. **HTTP security headers:** menggunakan `helmet` (CSP, HSTS, anti-MIME sniffing) serta `Permissions-Policy`.
2. **API rate limiting:** pembatas global 100 request/menit dan pembatas ketat 5 request/menit pada `POST /auth/login` serta `POST /auth/register-tenant`.
3. **CSRF protection:** token CSRF unik per sesi, divalidasi pada semua method pengubah state (`POST`, `PUT`, `DELETE`, `PATCH`) dan disuntikkan otomatis ke form EJS.
4. **Session fixation defense:** regenerasi ID sesi (`req.session.regenerate()`) pada login, registrasi tenant, dan impersonasi.

---

## Tim Developer

<table>
<tr>
<td width="50%">

**Gempur Budi Anarki**
[GitHub: gempurbudianarki](https://github.com/gempurbudianarki)

Lead Developer & Architect — bertanggung jawab atas arsitektur sistem, backend development, database design, dan implementasi fitur utama truemargin.pro.

Spesialisasi: Full-Stack Web Development, Database Architecture, System Design & ERP, UI/UX Engineering.

</td>
<td width="50%">

**Darul Aman**
[GitHub: darulaman](https://github.com/darulaman)

Co-Developer & UI Engineer — bertanggung jawab atas pengembangan antarmuka pengguna, design system, integrasi maskot Three.js, dan pengalaman pengguna secara keseluruhan.

Spesialisasi: Frontend Development, 3D Web Animation (Three.js), UI/UX Design, Quality Assurance.

</td>
</tr>
</table>

---

## Kontribusi

Kontribusi sangat disambut. Jika Anda ingin berkontribusi:

1. Fork repository ini
2. Buat branch fitur baru: `git checkout -b feature/nama-fitur`
3. Commit perubahan: `git commit -m "feat: tambah fitur xyz"`
4. Push ke branch: `git push origin feature/nama-fitur`
5. Buat Pull Request

### Konvensi Commit

```
feat:     Fitur baru
fix:      Perbaikan bug
docs:     Perubahan dokumentasi
style:    Perubahan styling/UI
refactor: Refactoring kode
test:     Penambahan tes
chore:    Maintenance
```

---

## Lisensi

```
MIT License

Copyright (c) 2025 truemargin.pro — Gempur Budi Anarki & Darul Aman

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
```

---

<div align="center">

[![Star](https://img.shields.io/github/stars/darulaman-e7/truemargin.saas?style=social)](https://github.com/darulaman-e7/truemargin.saas)
[![Fork](https://img.shields.io/github/forks/darulaman-e7/truemargin.saas?style=social)](https://github.com/darulaman-e7/truemargin.saas/fork)

Made by **Gempur Budi Anarki** & **Darul Aman**

&copy; 2025–2026 truemargin.pro — All Rights Reserved

</div>
