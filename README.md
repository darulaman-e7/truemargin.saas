<div align="center">

# iFinance Pro

### Sistem Manajemen Keuangan Multi-Cabang & Multi-Tenant (SaaS)

[![Node.js](https://img.shields.io/badge/Node.js-18+-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-4.x-000000?style=flat-square&logo=express&logoColor=white)](https://expressjs.com)
[![MySQL](https://img.shields.io/badge/MySQL-8.0+-4479A1?style=flat-square&logo=mysql&logoColor=white)](https://mysql.com)
[![EJS](https://img.shields.io/badge/EJS-Template-B4CA65?style=flat-square&logo=ejs&logoColor=black)](https://ejs.co)
[![TailwindCSS](https://img.shields.io/badge/TailwindCSS-4.x-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![License](https://img.shields.io/badge/License-MIT-fbbf24?style=flat-square)](LICENSE)
[![Status](https://img.shields.io/badge/Status-Active-22c55e?style=flat-square)]()

**iFinance Pro** adalah platform ERP keuangan multi-tenant (SaaS) berbasis web untuk manajemen multi-cabang toko ritel iPhone. Platform ini menyediakan kontrol akses berbasis peran dan izin (RBAC), paket langganan berjenjang dengan kuota otomatis, laporan keuangan real-time, manajemen stok dan supplier, serta panduan onboarding interaktif untuk pengguna baru.

</div>

---

## Daftar Isi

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

## Fitur Unggulan

**Keamanan & Akses (Enterprise-Grade)**
- Role-Based Access Control (RBAC) berbasis permission-string, terpusat di `config/permissions.js`
- Empat peran: Super Admin, Owner, Manager, Employee (Kasir)
- Session-based auth dengan `express-session` + `req.session.regenerate()` (pertahanan fiksasi sesi)
- Password hashing menggunakan `bcryptjs`
- Audit log otomatis mendeteksi aksi yang dilakukan lewat sesi impersonasi Super Admin (Node.js `AsyncLocalStorage`)
- Security headers menggunakan `helmet` dan API rate limiting untuk menangkal brute force

**Billing & Langganan SaaS (Multi-Tenant)**
- Paket sewa berjenjang dengan penguncian otomatis kapasitas toko (Free Trial / Pro / Enterprise)
- Penanganan masa aktif rollover — akumulasi otomatis sisa hari lisensi saat perpanjangan lebih awal
- Masa tenggang (grace period) dengan banner peringatan sebelum penutupan paksa operasional

**Manajemen Cabang & POS Kasir**
- Multi-cabang dengan data terisolasi per tenant menggunakan `company_id`
- Pembuatan cabang utama otomatis saat pendaftaran tenant baru
- Data karyawan dan gaji per cabang
- POS kasir ritel terintegrasi unit fisik (IMEI) iPhone
- Transfer stok lintas cabang dengan alur persetujuan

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
│                        iFinance Pro                         │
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
                 │  │        Models       │  │
                 │  └─────────────────────┘  │
                 └──────────────┬────────────┘
                                ▼
                 ┌──────────────────────────────┐
                 │         MySQL Database        │
                 │  companies │ users │ branches │
                 │  products  │ invoices │ ...    │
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
| Autentikasi | bcryptjs + express-session | ^3.0.3 / ^1.19.0 |
| Keamanan (HTTP) | helmet + express-rate-limit | ^8.2.0 / ^8.5.2 |
| Context Storage | AsyncLocalStorage | Node.js core |
| Konfigurasi | dotenv | ^16.4.5 |
| Export laporan | exceljs | ^4.4.0 |
| Upload file | multer | ^2.2.0 |
| Email transaksional | resend | ^4.0.1 |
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
git clone https://github.com/gempurbudianarki/iFinance-Pro-SaaS-System.git
cd iFinance-Pro-SaaS-System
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
# CREATE DATABASE ifinance;

# Jalankan skema tabel:
node run-schema.js
```

**6. Seed data awal** (opsional — untuk data demo)
```bash
# Seeder SaaS multi-tenant lengkap (super admin, 3 paket, akun demo per peran)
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

Buat file `.env` di root project berdasarkan `.env.example`:

```env
# ── Database Configuration ─────────────────────────────────
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_password_here
DB_NAME=ifinance

# ── Session Secret ──────────────────────────────────────────
SESSION_SECRET=your_super_secret_key_here

# ── Server Port ─────────────────────────────────────────────
PORT=3000
```

> Penting: jangan pernah commit file `.env` ke repository. File ini sudah masuk ke `.gitignore`.

---

## Skema Database

| Tabel | Deskripsi |
|-------|-----------|
| `companies` | Data tenant/perusahaan penyewa (multi-tenant) |
| `users` | Data pengguna + peran (`super_admin`/`owner`/`manager`/`employee`), terikat ke `company_id` |
| `branches` | Data cabang/outlet toko per tenant |
| `employees` | Data karyawan dan gaji per cabang |
| `products` | Master model dan varian iPhone |
| `product_items` | Unit fisik per IMEI, terikat ke cabang |
| `incomes` | Transaksi pemasukan keuangan |
| `expenses` | Transaksi pengeluaran keuangan |
| `invoices` | Penjualan/transaksi kasir (POS) |
| `capitals` | Modal/kas masuk per cabang |
| `suppliers` | Data supplier/vendor |
| `purchase_orders` | Pembelian stok dari supplier |
| `stock_transfers` | Transfer unit stok antar cabang |
| `promo_codes` | Kode promo pendaftaran tenant baru |
| `saas_settings` | Konfigurasi paket dan batas kuota per tier |
| `support_tickets` | Tiket dukungan tenant ke Super Admin |
| `system_broadcasts` | Pengumuman platform ke seluruh tenant |
| `audit_logs` | Log aktivitas pengguna dan tanda impersonasi |

Untuk skema lengkap, buka file [`schema.sql`](schema.sql).

---

## Struktur Proyek

```
iFinance-Pro-SaaS-System/
│
├── config/                     Konfigurasi database, permission & panduan
│   ├── db.js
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
│   ├── superAdminController.js
│   ├── supplierController.js
│   ├── transferController.js
│   ├── auditController.js
│   └── userController.js
│
├── middleware/                 Middleware autentikasi, otorisasi & langganan
│   ├── authMiddleware.js
│   ├── permissionMiddleware.js
│   └── subscriptionMiddleware.js
│
├── models/                     Model data & query database
│   ├── userModel.js
│   ├── branchModel.js
│   ├── financeModel.js
│   ├── auditModel.js
│   └── ...
│
├── routes/                     Definisi endpoint URL
│   ├── authRoutes.js
│   ├── dashboardRoutes.js
│   ├── guideRoutes.js          Halaman Panduan (/panduan)
│   ├── branchRoutes.js
│   ├── financeRoutes.js
│   ├── supplierRoutes.js
│   ├── transferRoutes.js
│   ├── userRoutes.js
│   ├── auditRoutes.js
│   ├── billingRoutes.js
│   └── superAdminRoutes.js     Panel platform Super Admin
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
├── design-system/               Panduan design & token
│
├── app.js                      Entry point aplikasi
├── schema.sql                  Skema database lengkap
├── seed-saas.js                Seeder data demo SaaS multi-tenant
├── .env.example                Contoh konfigurasi environment
├── .gitignore
└── package.json
```

---

## Sistem Autentikasi & Peran

iFinance Pro menggunakan Role-Based Access Control (RBAC) berbasis permission-string, didefinisikan secara terpusat di [`config/permissions.js`](config/permissions.js) (`ROLE_PERMISSIONS` + `hasPermission(role, permission)`), dengan empat peran (kolom `role ENUM` di tabel `users`):

| Peran | Cakupan Akses | Deskripsi |
|-------|----------------|-----------|
| Super Admin | Platform (lintas tenant) | Mengelola seluruh perusahaan/tenant, paket langganan, dan audit log platform. Tidak otomatis memiliki akses data tenant — harus melakukan impersonasi terhadap seorang Owner untuk masuk ke dashboard tenant |
| Owner | Global (semua cabang milik tenant) | Akses penuh ke seluruh data, laporan, karyawan, dan pengaturan langganan perusahaannya |
| Manager | Per-cabang | Mengelola keuangan, transfer stok, dan supplier di cabang yang ditugaskan |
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

**Manajemen Keuangan & Kasir**
- Input transaksi pemasukan/pengeluaran dan penjualan unit iPhone (POS kasir)
- Filter dan pencarian berdasarkan tanggal/cabang
- Pembatalan penjualan (void sale) dalam jendela waktu terbatas
- Export laporan ke Excel (`exceljs`)

**Manajemen Cabang**
- Registrasi outlet/cabang baru dengan validasi kuota paket
- Edit informasi cabang dan monitoring status operasional
- Kelola data karyawan dan gaji per cabang

**Manajemen Supplier**
- Daftar supplier/vendor
- Riwayat pembelian dari supplier
- Status pembayaran supplier

**Transfer Stok Antar Cabang**
- Transfer unit stok antar cabang dengan verifikasi kepemilikan produk dan cabang tujuan
- Alur persetujuan: In Transit → Approved / Cancelled / Rejected
- Histori transfer lengkap per cabang

**Manajemen Pengguna**
- Tambah/edit/hapus akun karyawan (dibatasi kuota paket langganan)
- Assign peran (manager/employee) dan cabang
- Reset password

**Audit Log**
- Merekam aktivitas penting (transaksi, transfer, perubahan pengguna)
- Menandai transparan aksi yang dilakukan lewat sesi impersonasi Super Admin
- Filter berdasarkan pengguna/tanggal dan export ke Excel
- Hanya tersedia untuk paket Pro dan Enterprise

**Billing & Langganan**
- Halaman pemilihan dan upgrade paket (Free Trial / Pro / Enterprise)
- Perpanjangan masa aktif dengan akumulasi sisa hari (rollover)
- Banner masa tenggang (grace period) saat langganan mendekati atau melewati jatuh tempo

**Panel Super Admin**
- Kelola seluruh perusahaan/tenant platform dan impersonasi Owner untuk bantuan teknis
- Audit log platform lintas tenant (`/super-admin/audit-logs`), terpisah dari audit log tenant
- Broadcast pengumuman ke seluruh tenant

**Panduan Penggunaan & Onboarding Tour**
- Halaman bantuan `/panduan` yang kontennya menyesuaikan peran pengguna (`config/guideContent.js`)
- Tur onboarding interaktif berbasis Driver.js yang otomatis tampil sekali pada login pertama (dilacak lewat cookie `guide_tour_seen_<userId>`)
- Tur dilewati otomatis saat sesi sedang dalam mode impersonasi

---

## API Routes

Semua route diprefix sesuai mount point-nya di `app.js` (`/auth`, `/finance`, `/branches`, `/`, `/super-admin`).

| Method | Endpoint | Deskripsi | Akses |
|--------|----------|-----------|-------|
| GET | `/auth/login` | Halaman login | Public |
| POST | `/auth/login` | Proses login | Public |
| GET | `/auth/logout` | Logout | Auth |
| GET | `/auth/register-tenant` | Halaman registrasi tenant baru | Public |
| POST | `/auth/register-tenant` | Proses registrasi tenant + cabang utama | Public |
| GET | `/` | Dashboard utama | Auth |
| GET | `/panduan` | Halaman Panduan Penggunaan (konten sesuai peran) | Auth |
| GET | `/finance` | Daftar transaksi cabang | `finance.view` |
| POST | `/finance/add` | Tambah transaksi | `finance.manage` |
| GET | `/finance/export` | Export laporan ke Excel | `finance.manage` |
| GET | `/finance/cashier` | Halaman POS kasir | `finance.cashier` |
| GET | `/finance/suppliers` | Daftar supplier | `suppliers.manage` |
| POST | `/finance/transfers/add` | Ajukan transfer stok | `transfers.manage` |
| POST | `/finance/transfers/approve` | Setujui transfer stok | `transfers.manage` |
| GET | `/branches` | Daftar cabang | `branches.view` |
| POST | `/branches/add` | Tambah cabang baru | `branches.manage` |
| GET | `/auth/users` | Daftar pengguna/karyawan | `users.manage` |
| GET | `/auth/audit-logs` | Log aktivitas tenant | `audit.view` |
| GET | `/billing` | Halaman langganan & paket | `billing.manage` |
| GET | `/super-admin/companies` | Daftar tenant platform | `super_admin.*` |
| POST | `/super-admin/companies/impersonate` | Mulai sesi impersonasi Owner | `super_admin.impersonate` |
| GET | `/super-admin/impersonate/stop` | Akhiri sesi impersonasi | Auth (impersonating) |

> Akses ditentukan lewat permission-string di [`config/permissions.js`](config/permissions.js), bukan hard-code nama peran — lihat bagian [Sistem Autentikasi & Peran](#sistem-autentikasi--peran).

---

## Keamanan Lanjutan & Batasan Kuota (SaaS Plan Tiers)

Aplikasi iFinance Pro dilengkapi dengan sistem pembatasan kuota sumber daya (resource limits) dan pengamanan tingkat industri untuk mencegah eksploitasi data serta menjamin keadilan alokasi sumber daya server antar penyewa (tenants).

### 1. Pembagian Kuota Toko Berdasarkan Paket (Resource Quotas)

Setiap penyewa toko (company) secara ketat dibatasi jumlah data aktifnya berdasarkan tingkat paket langganan mereka:

| Paket / Tier | Biaya Sewa | Batas Cabang (`max_branches`) | Batas Karyawan (`max_employees`) | Detail Kegunaan |
|--------------|------------|-------------------------------|-----------------------------------|-----------------|
| Free Trial | Gratis (30 hari) | 1 cabang | 2 karyawan | Masa uji coba operasional awal toko ritel |
| Pro Plan | Bulanan | 5 cabang | 10 karyawan | Ritel gawai multi-cabang skala menengah |
| Enterprise | Tahunan (sewa 12 bulan) | 999 (tak terbatas) | 999 (tak terbatas) | Korporasi besar ritel gawai tanpa hambatan |

- **Proteksi guard check (HTTP 403):** sistem melakukan double-check di level database saat Owner mencoba meresmikan cabang baru (`/branches/add`) atau membuat akun staf baru (`/auth/users/create`). Jika kuota terlampaui, transaksi digagalkan secara aman sebelum query insert dieksekusi.

### 2. Log Audit Pendeteksian Impersonasi (Audit Trail)

- iFinance Pro menyediakan fitur impersonasi di mana Super Admin platform dapat masuk sementara ke dashboard penyewa sebagai Owner untuk membantu menangani kendala teknis.
- Guna mencegah penyalahgunaan wewenang dan manipulasi data kas oleh Super Admin, platform menggunakan Node.js `AsyncLocalStorage` sebagai global context middleware.
- Setiap log perubahan kas, stok, maupun karyawan secara transparan mencatat bendera `is_impersonating = 1` serta ID asli Super Admin yang melakukan manipulasi data di audit log.

### 3. Barikade Keamanan Web (Web Hardening)

1. **HTTP security headers:** menggunakan `helmet` untuk meminimalkan kerentanan XSS (cross-site scripting), menonaktifkan MIME sniffing, dan menyembunyikan sidik jari server (`X-Powered-By`).
2. **API rate limiting:** membatasi request ke rute `/auth` sebanyak 100 kali per 15 menit menggunakan `express-rate-limit` guna menangkal serangan brute-force password.
3. **Session fixation defense:** melakukan regenerasi ID sesi (`req.session.regenerate()`) setiap kali terjadi eskalasi atau de-eskalasi hak akses (seperti login dan impersonasi) untuk menangkal pembajakan token cookie.

---

## Tim Developer

<table>
<tr>
<td width="50%">

**Gempur Budi Anarki**
[GitHub: gempurbudianarki](https://github.com/gempurbudianarki)

Lead Developer & Architect — bertanggung jawab atas arsitektur sistem, backend development, database design, dan implementasi fitur utama iFinance Pro.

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

Copyright (c) 2025 Gempur Budi Anarki & Darul Aman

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

[![Star](https://img.shields.io/github/stars/gempurbudianarki/iFinance-Pro-SaaS-System?style=social)](https://github.com/gempurbudianarki/iFinance-Pro-SaaS-System)
[![Fork](https://img.shields.io/github/forks/gempurbudianarki/iFinance-Pro-SaaS-System?style=social)](https://github.com/gempurbudianarki/iFinance-Pro-SaaS-System/fork)

Made by **Gempur Budi Anarki** & **Darul Aman**

&copy; 2025 iFinance Pro — All Rights Reserved

</div>
# truemargin.saas
