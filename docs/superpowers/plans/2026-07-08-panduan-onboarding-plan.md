# Panduan Penggunaan & Onboarding Tour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a permanent, role-scoped "Panduan" (help/guide) page reachable from the sidebar on every role, plus a first-login Driver.js walkthrough that highlights each role's real nav items, remembered per-user via a client-side cookie.

**Architecture:** A single new content module (`config/guideContent.js`) is the one source of truth for both features. Feature 1 (`/panduan`) is a thin route+controller+view that reads that module. Feature 2 (tour) adds `data-tour` attributes to existing nav `<a>` tags, a small reusable `startGuideTour()` helper loaded globally, and an auto-trigger script in the shared footer that fires once per user (cookie-gated) and can be manually re-run from the Panduan page.

**Tech Stack:** Node/Express/EJS, Driver.js 1.3.1 (CDN only, no npm install), vanilla JS, existing Tailwind + `public/css/style.css` claymorphism classes (`clay-card`, `clay-btn`, `clay-blue`).

## Global Constraints

- All guide content (menu names, functions, constraints) must be derived from `config/permissions.js` and the real route files — never an invented feature. The verified matrix/route map lives in `docs/superpowers/specs/2026-07-08-panduan-onboarding-design.md`.
- No new npm dependency. Driver.js and its CSS load from CDN (`https://cdn.jsdelivr.net/npm/driver.js@1.3.1/...`), same pattern as the existing Chart.js `<script>` tag in `views/layouts/header.ejs`. Helmet's CSP already whitelists `cdn.jsdelivr.net` for `scriptSrc`/`connectSrc` — no `app.js` CSP change needed.
- No new DB table/column. The "already saw the tour" flag is a client-side cookie (`guide_tour_seen_<user.id>`, `max-age=31536000`), set/read purely via `document.cookie` — the app has no `cookie-parser` and none is being added.
- Do not touch `middleware/subscriptionMiddleware.js`, `views/billing.ejs`, or `views/lockscreen.ejs` — off-limits per the prior hardening round's constraints, unrelated to this feature.
- Session field names (already verified, do not re-derive): `req.session.userId`, `req.session.userRole`, `req.session.isImpersonating` — exposed to every view as `user.id`, `user.role`, `user.isImpersonating` via the global `res.locals.user` middleware in `app.js` (~line 267).
- No test framework exists in this project (`package.json` has no test runner). Verification for every task is `node -c` (syntax) plus manual live verification against the running app and the 4 seeded demo accounts: `super@ifinance.com` / `super123`, `owner@iphonepro.com` / `owner123`, `manager.aceh@iphonepro.com` / `manager123`, `kasir.aceh@iphonepro.com` / `kasir123`.
- Never run `node -e "require(...)"` (or any command) that loads a file transitively requiring `config/db.js` — it opens a live DB connection. `config/guideContent.js` has zero dependencies (pure data), so it is safe to `require()` directly for verification; controllers/routes/app.js are not.
- **Two factual corrections to the committed spec, applied in this plan (both verified against the live route files, not design changes):**
  1. The spec's `super_admin_invoices` menu item (`route: '/super-admin/invoices'`) does not exist as a real page — `routes/superAdminRoutes.js` only has `POST /super-admin/invoices/approve` and `POST /super-admin/invoices/reject` (action-only, no `GET`), and `views/super-admin/` has no `invoices.ejs`. The invoice approve/reject UI is rendered inline on `views/super-admin/dashboard.ejs`. Task 1 below removes the standalone `super_admin_invoices` menu item and folds its function into `super_admin_dashboard`'s `functions` list instead.
  2. `views/layouts/header.ejs`'s super_admin nav branch has a pre-existing bug: its "Audit Log Sistem" link points to `/auth/audit-logs` (gated by tenant permission `audit.view`, which `ROLE_PERMISSIONS.super_admin` — an empty array — does not grant, and which the `super_admin.*` namespace bypass does not cover since `'audit.view'` doesn't start with `super_admin.`). Clicking it as super_admin always 403s. The correct route, already used by the working `GET /super-admin/audit-logs` route (gated by `super_admin.audit`, which IS covered by the bypass) is `/super-admin/audit-logs`. Task 4 below fixes this href since the tour's `data-tour="super_admin_audit"` attribute is being added to that exact link anyway — leaving the wrong href would make the tour highlight a dead link.

---

### Task 1: Guide content data module

**Files:**
- Create: `config/guideContent.js`

**Interfaces:**
- Produces: `GUIDE_SECTIONS` (object keyed by role: `super_admin`, `owner`, `manager`, `employee`; each value has `roleLabel: string`, `menuItems: Array<{key, label, route, tourText, fullDesc, functions: string[], constraints: string[]}>`, `globalConstraints: string[]`).
- Produces: `getGuideScope(role: string): Array<{key: string, roleLabel, menuItems, globalConstraints}>` — used by Task 2's controller and Task 7's footer/manual-trigger wiring (via `menuItems` per role).

- [ ] **Step 1: Write the content module**

Create `config/guideContent.js`:

```js
const GUIDE_SECTIONS = {
    super_admin: {
        roleLabel: 'Super Admin',
        menuItems: [
            {
                key: 'super_admin_dashboard',
                label: 'Platform Dashboard',
                route: '/super-admin/dashboard',
                tourText: 'Ringkasan seluruh tenant, MRR, dan kesehatan sistem.',
                fullDesc: 'Ringkasan seluruh tenant yang terdaftar di platform, termasuk status langganan dan kesehatan database.',
                functions: [
                    'Melihat ringkasan jumlah tenant aktif',
                    'Approve / reject invoice pembayaran manual tenant',
                    'Mengirim email test konfigurasi Resend'
                ],
                constraints: ['Tidak menampilkan data transaksi internal tenant manapun']
            },
            {
                key: 'super_admin_companies',
                label: 'Tenant & Lisensi',
                route: '/super-admin/companies',
                tourText: 'Kelola pendaftaran tenant, perpanjang atau suspend lisensi.',
                fullDesc: 'Kelola seluruh perusahaan (tenant) yang terdaftar: perpanjang masa aktif, suspend, atau aktifkan kembali.',
                functions: ['Extend masa langganan tenant', 'Suspend / unsuspend tenant', 'Melihat detail invoice tenant'],
                constraints: ['Perubahan di sini langsung memengaruhi akses login seluruh user tenant terkait']
            },
            {
                key: 'super_admin_broadcasts',
                label: 'Siaran Global',
                route: '/super-admin/broadcasts',
                tourText: 'Kirim pengumuman yang tampil ke semua tenant.',
                fullDesc: 'Membuat pengumuman yang akan tampil sebagai banner di seluruh tenant aktif.',
                functions: ['Tambah siaran baru', 'Aktifkan / nonaktifkan siaran'],
                constraints: ['Hanya satu siaran aktif yang ditampilkan pada satu waktu']
            },
            {
                key: 'super_admin_tickets',
                label: 'Tiket Dukungan',
                route: '/super-admin/tickets',
                tourText: 'Balas tiket dukungan yang dikirim owner/manager tenant.',
                fullDesc: 'Membalas tiket bantuan yang dikirim oleh owner atau manager tenant lewat menu Hubungi Dukungan.',
                functions: ['Membalas tiket'],
                constraints: []
            },
            {
                key: 'super_admin_audit',
                label: 'Audit Log Sistem',
                route: '/super-admin/audit-logs',
                tourText: 'Lihat jejak aktivitas seluruh tenant di platform.',
                fullDesc: 'Jejak aktivitas (login, perubahan data) di seluruh tenant platform, terpisah dari audit log masing-masing tenant.',
                functions: ['Melihat daftar aktivitas platform-wide'],
                constraints: []
            }
        ],
        globalConstraints: [
            'Super Admin tidak memiliki permission tenant apapun secara langsung (finance, branches, users, billing, audit tenant) — untuk mengelola data tenant harus melalui fitur Impersonate pada halaman Tenant & Lisensi.',
            'Saat impersonate, sesi berjalan sebagai role Owner tenant tersebut sampai impersonate dihentikan.'
        ]
    },
    owner: {
        roleLabel: 'Owner',
        menuItems: [
            { key: 'dashboard', label: 'Dasbor Analitik', route: '/', tourText: 'Ringkasan performa seluruh cabang.', fullDesc: 'Ringkasan grafik penjualan, pengeluaran, dan performa seluruh cabang milik tenant.', functions: ['Melihat grafik & ringkasan finansial'], constraints: [] },
            { key: 'cashier', label: 'Kasir POS', route: '/finance/cashier', tourText: 'Catat penjualan dan kelola pembatalan transaksi.', fullDesc: 'Mencatat transaksi penjualan langsung ke pelanggan.', functions: ['Catat penjualan baru', 'Batalkan penjualan dalam 15 menit setelah dibuat (jika belum diretur)'], constraints: ['Pembatalan hanya berlaku 15 menit sejak transaksi dibuat'] },
            { key: 'finance', label: 'Gudang & Produk', route: '/finance', tourText: 'Kelola daftar produk dan stok.', fullDesc: 'Mengelola daftar produk, harga, dan stok per cabang.', functions: ['Tambah produk', 'Edit produk', 'Hapus produk'], constraints: [] },
            { key: 'suppliers', label: 'Supplier & Restok', route: '/finance/suppliers', tourText: 'Kelola data supplier dan proses restok.', fullDesc: 'Mengelola data supplier dan mencatat proses restok barang.', functions: ['Tambah / edit / hapus supplier', 'Restock produk'], constraints: [] },
            { key: 'transfers', label: 'Transfer Stok', route: '/finance/transfers', tourText: 'Pindahkan stok antar cabang.', fullDesc: 'Memindahkan stok produk dari satu cabang ke cabang lain.', functions: ['Buat transfer', 'Setujui transfer', 'Batalkan transfer', 'Tolak transfer'], constraints: [] },
            { key: 'returns', label: 'Retur Unit', route: '/finance/returns', tourText: 'Proses retur unit dari pelanggan.', fullDesc: 'Memproses pengembalian unit dari transaksi penjualan sebelumnya.', functions: ['Proses retur'], constraints: [] },
            { key: 'employees', label: 'Payroll & Staf', route: '/finance/employees', tourText: 'Kelola data karyawan dan penggajian.', fullDesc: 'Mengelola data karyawan dan proses penggajian.', functions: ['Tambah / edit / hapus data karyawan', 'Bayar gaji'], constraints: [] },
            { key: 'branches', label: 'Cabang Ritel', route: '/branches', tourText: 'Kelola daftar cabang toko.', fullDesc: 'Mengelola daftar cabang toko milik tenant.', functions: ['Tambah cabang', 'Edit cabang', 'Hapus cabang'], constraints: ['Hanya Owner yang bisa menambah/mengubah/menghapus cabang'] },
            { key: 'logs', label: 'Jurnal Transaksi', route: '/finance/logs', tourText: 'Lihat riwayat transaksi dan export Excel.', fullDesc: 'Riwayat lengkap transaksi keuangan, bisa diekspor ke Excel.', functions: ['Filter riwayat transaksi', 'Export ke Excel'], constraints: [] },
            { key: 'users', label: 'Manajemen Akun', route: '/auth/users', tourText: 'Kelola akun manager dan kasir.', fullDesc: 'Mendaftarkan dan mengelola akun manager/karyawan.', functions: ['Tambah akun', 'Edit akun', 'Reset password', 'Hapus akun'], constraints: ['Hanya Owner yang memiliki menu ini'] },
            { key: 'billing', label: 'Billing & Langganan', route: '/finance/billing', tourText: 'Kelola paket langganan dan pembayaran.', fullDesc: 'Mengelola paket langganan aktif dan status pembayaran.', functions: ['Pilih/upgrade paket', 'Lihat status pembayaran'], constraints: ['Hanya Owner yang memiliki menu ini'] },
            { key: 'audit', label: 'Audit Logs', route: '/auth/audit-logs', tourText: 'Lihat jejak aktivitas akun tenant ini.', fullDesc: 'Jejak aktivitas login dan perubahan data di tenant ini.', functions: ['Melihat daftar aktivitas'], constraints: ['Hanya Owner yang memiliki menu ini'] },
            { key: 'support', label: 'Hubungi Dukungan', route: '/finance/support', tourText: 'Kirim pertanyaan ke tim dukungan platform.', fullDesc: 'Mengirim tiket bantuan ke tim dukungan platform.', functions: ['Kirim tiket dukungan'], constraints: [] }
        ],
        globalConstraints: []
    },
    manager: {
        roleLabel: 'Manager',
        menuItems: [
            { key: 'dashboard', label: 'Dasbor Analitik', route: '/', tourText: 'Ringkasan performa cabang Anda.', fullDesc: 'Ringkasan grafik penjualan dan pengeluaran cabang Anda.', functions: ['Melihat grafik & ringkasan finansial'], constraints: [] },
            { key: 'cashier', label: 'Kasir POS', route: '/finance/cashier', tourText: 'Catat penjualan dan kelola pembatalan transaksi.', fullDesc: 'Mencatat transaksi penjualan langsung ke pelanggan.', functions: ['Catat penjualan baru', 'Batalkan penjualan dalam 15 menit setelah dibuat (jika belum diretur)'], constraints: ['Pembatalan hanya berlaku 15 menit sejak transaksi dibuat'] },
            { key: 'finance', label: 'Gudang & Produk', route: '/finance', tourText: 'Kelola daftar produk dan stok cabang Anda.', fullDesc: 'Mengelola daftar produk, harga, dan stok cabang Anda.', functions: ['Tambah produk', 'Edit produk', 'Hapus produk'], constraints: ['Hanya berlaku untuk produk milik cabang Anda sendiri'] },
            { key: 'suppliers', label: 'Supplier & Restok', route: '/finance/suppliers', tourText: 'Kelola data supplier dan proses restok.', fullDesc: 'Mengelola data supplier dan mencatat proses restok barang.', functions: ['Tambah / edit / hapus supplier', 'Restock produk'], constraints: [] },
            { key: 'transfers', label: 'Transfer Stok', route: '/finance/transfers', tourText: 'Pindahkan stok antar cabang.', fullDesc: 'Memindahkan stok produk dari/ke cabang Anda.', functions: ['Buat transfer', 'Setujui transfer', 'Batalkan transfer', 'Tolak transfer'], constraints: [] },
            { key: 'returns', label: 'Retur Unit', route: '/finance/returns', tourText: 'Proses retur unit dari pelanggan.', fullDesc: 'Memproses pengembalian unit dari transaksi penjualan sebelumnya.', functions: ['Proses retur'], constraints: [] },
            { key: 'employees', label: 'Payroll & Staf', route: '/finance/employees', tourText: 'Kelola data karyawan dan penggajian.', fullDesc: 'Mengelola data karyawan dan proses penggajian.', functions: ['Tambah / edit / hapus data karyawan', 'Bayar gaji'], constraints: [] },
            { key: 'branches', label: 'Cabang Ritel', route: '/branches', tourText: 'Lihat daftar cabang toko.', fullDesc: 'Melihat daftar cabang toko milik tenant.', functions: ['Melihat daftar cabang'], constraints: ['Manager hanya bisa melihat, tidak bisa menambah/mengubah/menghapus cabang'] },
            { key: 'logs', label: 'Jurnal Transaksi', route: '/finance/logs', tourText: 'Lihat riwayat transaksi dan export Excel.', fullDesc: 'Riwayat lengkap transaksi keuangan, bisa diekspor ke Excel.', functions: ['Filter riwayat transaksi', 'Export ke Excel'], constraints: [] },
            { key: 'support', label: 'Hubungi Dukungan', route: '/finance/support', tourText: 'Kirim pertanyaan ke tim dukungan platform.', fullDesc: 'Mengirim tiket bantuan ke tim dukungan platform.', functions: ['Kirim tiket dukungan'], constraints: [] }
        ],
        globalConstraints: [
            'Manager tidak memiliki menu Manajemen Akun, Billing & Langganan, atau Audit Logs — menu-menu ini hanya dimiliki Owner.',
            'Semua aksi kelola data (produk, transfer) dibatasi ke cabang tempat Manager ditugaskan.'
        ]
    },
    employee: {
        roleLabel: 'Karyawan / Kasir',
        menuItems: [
            { key: 'dashboard', label: 'Dasbor', route: '/', tourText: 'Ringkasan singkat aktivitas Anda.', fullDesc: 'Halaman ringkasan setelah login.', functions: ['Melihat ringkasan'], constraints: [] },
            { key: 'cashier', label: 'Kasir POS', route: '/finance/cashier', tourText: 'Catat penjualan dan batalkan transaksi Anda sendiri.', fullDesc: 'Mencatat transaksi penjualan langsung ke pelanggan.', functions: ['Catat penjualan baru', 'Batalkan penjualan sendiri dalam 15 menit setelah dibuat (jika belum diretur)'], constraints: ['Hanya bisa membatalkan transaksi milik sendiri', 'Pembatalan hanya berlaku 15 menit sejak transaksi dibuat'] }
        ],
        globalConstraints: [
            'Karyawan/Kasir hanya memiliki akses ke Dasbor dan Kasir POS — seluruh menu lain (produk, supplier, transfer, retur, payroll, cabang, akun, billing, audit) tidak terlihat dan akan ditolak (403) bila diakses langsung.'
        ]
    }
};

function getGuideScope(role) {
    const order = {
        super_admin: ['super_admin', 'owner', 'manager', 'employee'],
        owner: ['owner', 'manager', 'employee'],
        manager: ['manager', 'employee'],
        employee: ['employee']
    };
    return (order[role] || []).map(key => ({ key, ...GUIDE_SECTIONS[key] }));
}

module.exports = { GUIDE_SECTIONS, getGuideScope };
```

- [ ] **Step 2: Syntax check**

Run: `node -c config/guideContent.js`
Expected: no output (exit code 0).

- [ ] **Step 3: Verify scope counts (safe — no DB dependency)**

Run:
```bash
node -e "
const { getGuideScope } = require('./config/guideContent');
['super_admin','owner','manager','employee'].forEach(r => {
    console.log(r, '->', getGuideScope(r).length, 'sections,', getGuideScope(r).map(s => s.key).join(','));
});
"
```
Expected output:
```
super_admin -> 4 sections, super_admin,owner,manager,employee
owner -> 3 sections, owner,manager,employee
manager -> 2 sections, manager,employee
employee -> 1 sections, employee
```

- [ ] **Step 4: Commit**

```bash
git add config/guideContent.js
git commit -m "feat(guide): add role-scoped guide content data module"
```

---

### Task 2: Panduan route, controller, and app.js mount

**Files:**
- Create: `routes/guideRoutes.js`
- Create: `controllers/guideController.js`
- Modify: `app.js` (route require + mount, alongside `dashboardRoutes`)

**Interfaces:**
- Consumes: `getGuideScope(role)` from Task 1's `config/guideContent.js`.
- Produces: `GET /panduan` (any authenticated role), renders `views/panduan.ejs` with locals `{ sections, tourAvailable: true }` — consumed by Task 3.

- [ ] **Step 1: Write the controller**

Create `controllers/guideController.js`:

```js
const { getGuideScope } = require('../config/guideContent');

exports.getPanduanPage = (req, res) => {
    const role = req.session.userRole;
    const sections = getGuideScope(role);
    res.render('panduan', { sections, tourAvailable: true });
};
```

- [ ] **Step 2: Write the route**

Create `routes/guideRoutes.js`:

```js
const express = require('express');
const router = express.Router();
const guideController = require('../controllers/guideController');
const { isAuthenticated } = require('../middleware/authMiddleware');

router.get('/panduan', isAuthenticated, guideController.getPanduanPage);

module.exports = router;
```

- [ ] **Step 3: Mount the route in app.js**

In `app.js`, find this exact line (around line 308):
```js
const dashboardRoutes  = require('./routes/dashboardRoutes');
```
Add immediately after it:
```js
const guideRoutes      = require('./routes/guideRoutes');
```

Then find this exact line (around line 345):
```js
app.use('/',          dashboardRoutes);
```
Add immediately after it:
```js
app.use('/',          guideRoutes);
```

- [ ] **Step 4: Syntax check**

Run: `node -c controllers/guideController.js && node -c routes/guideRoutes.js && node -c app.js`
Expected: no output (exit code 0) for all three.

- [ ] **Step 5: Commit**

```bash
git add routes/guideRoutes.js controllers/guideController.js app.js
git commit -m "feat(guide): add /panduan route and controller"
```

(Live verification of the actual page happens in Task 3, once the view exists — rendering this route today would 500 on a missing view.)

---

### Task 3: Panduan view + sidebar nav link

**Files:**
- Create: `views/panduan.ejs`
- Modify: `views/layouts/header.ejs` (add "Panduan" nav link)

**Interfaces:**
- Consumes: `sections` (array from Task 2's `getGuideScope`), `user` (from `res.locals.user`, always available since route is `isAuthenticated`-gated).

- [ ] **Step 1: Write the view**

Create `views/panduan.ejs`:

```html
<%- include('layouts/header') %>

<div class="p-4 sm:p-6 lg:p-8 space-y-6">
    <div class="clay-card p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
            <h1 class="text-xl font-black text-slate-800 font-outfit">Panduan Penggunaan</h1>
            <p class="text-xs text-slate-500 mt-1">Penjelasan menu, fungsi tombol, dan batasan akses untuk role Anda: <span class="font-bold text-slate-700"><%= user.role %></span>.</p>
        </div>
        <button id="startTourBtn" type="button" class="clay-btn clay-blue text-xs uppercase tracking-wider whitespace-nowrap">
            Lihat Tutorial Lagi
        </button>
    </div>

    <% sections.forEach(function (section) { %>
        <details class="clay-card p-6" <%= section.key === user.role ? 'open' : '' %>>
            <summary class="cursor-pointer font-black text-sm text-slate-800 font-outfit list-none flex items-center justify-between">
                <span><%= section.roleLabel %></span>
                <span class="text-[10px] font-bold uppercase tracking-widest text-slate-400">Klik untuk buka/tutup</span>
            </summary>

            <div class="mt-4 space-y-4">
                <% section.menuItems.forEach(function (item) { %>
                    <div class="border-t border-slate-100 pt-4">
                        <p class="text-sm font-bold text-slate-700"><%= item.label %> <span class="text-[11px] font-mono text-slate-400">(<%= item.route %>)</span></p>
                        <p class="text-xs text-slate-500 mt-1"><%= item.fullDesc %></p>
                        <% if (item.functions.length > 0) { %>
                            <ul class="mt-2 text-xs text-slate-600 list-disc list-inside space-y-0.5">
                                <% item.functions.forEach(function (fn) { %>
                                    <li><%= fn %></li>
                                <% }); %>
                            </ul>
                        <% } %>
                        <% if (item.constraints.length > 0) { %>
                            <ul class="mt-2 text-xs text-rose-500 list-disc list-inside space-y-0.5">
                                <% item.constraints.forEach(function (c) { %>
                                    <li><%= c %></li>
                                <% }); %>
                            </ul>
                        <% } %>
                    </div>
                <% }); %>

                <% if (section.globalConstraints.length > 0) { %>
                    <div class="border-t border-slate-100 pt-4">
                        <p class="text-[11px] font-black uppercase tracking-widest text-slate-400">Batasan Umum</p>
                        <ul class="mt-2 text-xs text-rose-500 list-disc list-inside space-y-0.5">
                            <% section.globalConstraints.forEach(function (c) { %>
                                <li><%= c %></li>
                            <% }); %>
                        </ul>
                    </div>
                <% } %>
            </div>
        </details>
    <% }); %>
</div>

<script>
    document.addEventListener('DOMContentLoaded', function () {
        var btn = document.getElementById('startTourBtn');
        if (btn) {
            btn.addEventListener('click', function () {
                if (typeof startGuideTour === 'function') {
                    startGuideTour(
                        <%- JSON.stringify(user.role) %>,
                        <%- JSON.stringify(typeof roleMenuItems !== 'undefined' ? roleMenuItems : []) %>
                    );
                }
            });
        }
    });
</script>

<%- include('layouts/footer') %>
```

- [ ] **Step 2: Add the "Panduan" nav link**

In `views/layouts/header.ejs`, find this exact block (the end of the nav cascade, currently ending around line 227-228):
```html
                <% } %>
            </nav>
```
Replace with:
```html
                <% } %>

                <!-- Panduan — visible to every role, outside the role cascade above -->
                <% if (typeof user !== 'undefined' && user) { %>
                <div class="flex items-center gap-2 px-2 pt-3 pb-0.5">
                    <span class="w-1.5 h-1.5 rounded-full bg-teal-500 shrink-0"></span>
                    <span class="text-[8.5px] font-black text-slate-400 uppercase tracking-widest font-outfit">Bantuan</span>
                </div>
                <a href="/panduan" data-path="/panduan" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-teal-700 hover:bg-teal-50/70 font-semibold text-xs transition-all duration-200">
                    <span class="w-8 h-8 rounded-xl bg-teal-50 flex items-center justify-center text-teal-600 shrink-0 border border-teal-100/50">
                        <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" /></svg>
                    </span>
                    <span>Panduan</span>
                </a>
                <% } %>
            </nav>
```

- [ ] **Step 3: Syntax check**

Run: `node -c app.js` (EJS files aren't checked by `node -c`; confirm no stray `<%`/`%>` mismatch by eye — the diff above is balanced: one new `<% if %>` opened and closed).

- [ ] **Step 4: Restart the app and verify live**

The app runs as a bare `node app.js` process (no supervisor). Restart it:
```bash
pkill -f "node app.js" || true
cd /home/acehtanggap1/htdocs/acehtanggap.cloud && nohup node app.js > /tmp/app.log 2>&1 &
sleep 1
cat /tmp/app.log
```
Expected: `✅ [Database] Berhasil terhubung ke database utama.` and `✅ iFinance Pro berjalan di http://localhost:3000`, no errors.

Then log in as each of the 4 demo accounts via browser or curl (with `X-Forwarded-Proto: https` header, since `cookie.secure=true` + `trust proxy`) and confirm:
- The "Panduan" nav link appears in the sidebar for all 4 roles.
- `GET /panduan` renders 200 with the expected section count: super_admin sees 4 `<details>` blocks (Super Admin, Owner, Manager, Karyawan/Kasir), owner sees 3, manager sees 2, employee sees 1.
- The logged-in user's own role section is expanded (`open` attribute) by default; others are collapsed.
- Manager's page never shows "Manajemen Akun" / "Billing & Langganan" / "Audit Logs" items (they don't exist in `GUIDE_SECTIONS.manager.menuItems`).
- Super admin's page shows exactly 5 items under "Super Admin" (Platform Dashboard, Tenant & Lisensi, Siaran Global, Tiket Dukungan, Audit Log Sistem) — no "Invoices" entry.

- [ ] **Step 5: Commit**

```bash
git add views/panduan.ejs views/layouts/header.ejs
git commit -m "feat(guide): add Panduan page and sidebar nav link"
```

---

### Task 4: Driver.js CDN, tour data attributes, and audit-log link fix

**Files:**
- Modify: `views/layouts/header.ejs` (Driver.js CDN tags, `data-tour` attributes, audit-log href fix)

**Interfaces:**
- Produces: every nav `<a>` matching a `menuItems[].key` from Task 1 now carries `data-tour="<key>"`, consumed by Task 6's `startGuideTour()` via `document.querySelector('[data-tour="..."]')`.

- [ ] **Step 1: Add Driver.js CDN tags**

In `views/layouts/header.ejs`, find this exact line (in `<head>`, currently line 12):
```html
    <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
```
Replace with:
```html
    <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/driver.js@1.3.1/dist/driver.css">
    <script src="https://cdn.jsdelivr.net/npm/driver.js@1.3.1/dist/driver.js.iife.js"></script>
```

- [ ] **Step 2: Add `data-tour` to the super_admin nav links, and fix the Audit Log Sistem href bug**

Find this exact block (super_admin branch, currently lines 58-106):
```html
                    <a href="/super-admin/dashboard" data-path="/super-admin/dashboard" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-indigo-700 hover:bg-indigo-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/super-admin/dashboard" data-path="/super-admin/dashboard" data-tour="super_admin_dashboard" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-indigo-700 hover:bg-indigo-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/super-admin/companies" data-path="/super-admin/companies" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-emerald-700 hover:bg-emerald-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/super-admin/companies" data-path="/super-admin/companies" data-tour="super_admin_companies" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-emerald-700 hover:bg-emerald-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/super-admin/broadcasts" data-path="/super-admin/broadcasts" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-amber-700 hover:bg-amber-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/super-admin/broadcasts" data-path="/super-admin/broadcasts" data-tour="super_admin_broadcasts" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-amber-700 hover:bg-amber-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/super-admin/tickets" data-path="/super-admin/tickets" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-rose-700 hover:bg-rose-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/super-admin/tickets" data-path="/super-admin/tickets" data-tour="super_admin_tickets" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-rose-700 hover:bg-rose-50/70 font-semibold text-xs transition-all duration-200">
```

Find this exact line (the buggy link — this is the ONLY occurrence of `/auth/audit-logs` inside the super_admin branch, distinct from the owner branch's correct `/auth/audit-logs` link further down):
```html
                    <a href="/auth/audit-logs" data-path="/auth/audit-logs" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-rose-700 hover:bg-rose-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with (fixes the route AND adds the tour attribute):
```html
                    <a href="/super-admin/audit-logs" data-path="/super-admin/audit-logs" data-tour="super_admin_audit" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-rose-700 hover:bg-rose-50/70 font-semibold text-xs transition-all duration-200">
```

- [ ] **Step 3: Add `data-tour` to the owner/manager nav links**

Find:
```html
                    <a href="/" data-path="/" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-sky-700 hover:bg-sky-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/" data-path="/" data-tour="dashboard" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-sky-700 hover:bg-sky-50/70 font-semibold text-xs transition-all duration-200">
```

Find (first occurrence, inside the `finance.view` branch):
```html
                    <a href="/finance/cashier" data-path="/finance/cashier" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-sky-700 hover:bg-sky-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/finance/cashier" data-path="/finance/cashier" data-tour="cashier" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-sky-700 hover:bg-sky-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/branches" data-path="/branches" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-sky-700 hover:bg-sky-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/branches" data-path="/branches" data-tour="branches" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-sky-700 hover:bg-sky-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/finance" data-path="/finance" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-violet-700 hover:bg-violet-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/finance" data-path="/finance" data-tour="finance" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-violet-700 hover:bg-violet-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/finance/suppliers" data-path="/finance/suppliers" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-violet-700 hover:bg-violet-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/finance/suppliers" data-path="/finance/suppliers" data-tour="suppliers" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-violet-700 hover:bg-violet-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/finance/transfers" data-path="/finance/transfers" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-violet-700 hover:bg-violet-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/finance/transfers" data-path="/finance/transfers" data-tour="transfers" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-violet-700 hover:bg-violet-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/finance/returns" data-path="/finance/returns" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-violet-700 hover:bg-violet-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/finance/returns" data-path="/finance/returns" data-tour="returns" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-violet-700 hover:bg-violet-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/finance/employees" data-path="/finance/employees" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-emerald-700 hover:bg-emerald-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/finance/employees" data-path="/finance/employees" data-tour="employees" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-emerald-700 hover:bg-emerald-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/finance/logs" data-path="/finance/logs" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-emerald-700 hover:bg-emerald-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/finance/logs" data-path="/finance/logs" data-tour="logs" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-emerald-700 hover:bg-emerald-50/70 font-semibold text-xs transition-all duration-200">
```

Find (inside the owner-only `can('users.manage')` block):
```html
                    <a href="/auth/users" data-path="/auth/users" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-orange-700 hover:bg-orange-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/auth/users" data-path="/auth/users" data-tour="users" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-orange-700 hover:bg-orange-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/finance/billing" data-path="/finance/billing" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-orange-700 hover:bg-orange-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/finance/billing" data-path="/finance/billing" data-tour="billing" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-orange-700 hover:bg-orange-50/70 font-semibold text-xs transition-all duration-200">
```

Find (the owner branch's audit link — this one is already correct, only add the tour attribute):
```html
                    <a href="/auth/audit-logs" data-path="/auth/audit-logs" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-orange-700 hover:bg-orange-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/auth/audit-logs" data-path="/auth/audit-logs" data-tour="audit" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-orange-700 hover:bg-orange-50/70 font-semibold text-xs transition-all duration-200">
```

Find:
```html
                    <a href="/finance/support" data-path="/finance/support" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-orange-700 hover:bg-orange-50/70 font-semibold text-xs transition-all duration-200">
```
Replace with:
```html
                    <a href="/finance/support" data-path="/finance/support" data-tour="support" class="nav-link cursor-pointer flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-slate-600 hover:text-orange-700 hover:bg-orange-50/70 font-semibold text-xs transition-all duration-200">
```

- [ ] **Step 4: Add `data-tour` to the employee (cashier-only) nav link**

Find:
```html
                    <a href="/finance/cashier" data-path="/finance/cashier" class="nav-link flex items-center gap-3 px-3.5 py-2 rounded-xl text-slate-550 hover:text-slate-800 hover:bg-white/60 font-semibold text-xs">
```
Replace with:
```html
                    <a href="/finance/cashier" data-path="/finance/cashier" data-tour="cashier" class="nav-link flex items-center gap-3 px-3.5 py-2 rounded-xl text-slate-550 hover:text-slate-800 hover:bg-white/60 font-semibold text-xs">
```

- [ ] **Step 5: Verify the fix and no leftover broken link**

Run: `grep -n 'href="/auth/audit-logs"' views/layouts/header.ejs`
Expected: exactly **one** match (the owner branch's link, now with `data-tour="audit"`), not two.

Run: `grep -c 'data-tour=' views/layouts/header.ejs`
Expected: `19` (5 super_admin + 13 owner/manager including the shared cashier link + 1 employee cashier link = matches the count of `data-tour` attributes added across Steps 2-4).

- [ ] **Step 6: Restart and confirm no page-load regression**

```bash
pkill -f "node app.js" || true
cd /home/acehtanggap1/htdocs/acehtanggap.cloud && nohup node app.js > /tmp/app.log 2>&1 &
sleep 1
cat /tmp/app.log
```
Expected: same clean startup log as Task 3, no errors. Load any authenticated page as super_admin and confirm the sidebar still renders correctly and `/super-admin/audit-logs` link now works (200, not 403) when clicked.

- [ ] **Step 7: Commit**

```bash
git add views/layouts/header.ejs
git commit -m "feat(guide): add Driver.js CDN and tour data attributes; fix super_admin audit-log link"
```

---

### Task 5: Expose per-role menu items to every view

**Files:**
- Modify: `app.js` (global locals middleware)

**Interfaces:**
- Consumes: `GUIDE_SECTIONS` from Task 1's `config/guideContent.js`.
- Produces: `res.locals.roleMenuItems` (array, current session role's `menuItems`, or `[]` if logged out) — consumed by Task 3's `panduan.ejs` and Task 7's `footer.ejs`.

- [ ] **Step 1: Extend the global locals middleware**

In `app.js`, find this exact line (around line 265):
```js
const { hasPermission } = require('./config/permissions');
```
Replace with:
```js
const { hasPermission } = require('./config/permissions');
const { GUIDE_SECTIONS } = require('./config/guideContent');
```

Find this exact block (the global locals middleware, around lines 267-293):
```js
app.use(async (req, res, next) => {
    res.locals.activeBroadcast = null;
    if (req.session && req.session.userId) {
        res.locals.user = {
            id:        req.session.userId,
            name:      req.session.userName,
            role:      req.session.userRole,
            branchId:  req.session.branchId,
            companyId: req.session.companyId,
            isImpersonating: req.session.isImpersonating || false
        };
        res.locals.can = (permission) => hasPermission(req.session.userRole, permission);
```
Replace with:
```js
app.use(async (req, res, next) => {
    res.locals.activeBroadcast = null;
    if (req.session && req.session.userId) {
        res.locals.user = {
            id:        req.session.userId,
            name:      req.session.userName,
            role:      req.session.userRole,
            branchId:  req.session.branchId,
            companyId: req.session.companyId,
            isImpersonating: req.session.isImpersonating || false
        };
        res.locals.can = (permission) => hasPermission(req.session.userRole, permission);
        res.locals.roleMenuItems = GUIDE_SECTIONS[req.session.userRole]
            ? GUIDE_SECTIONS[req.session.userRole].menuItems
            : [];
```

Find this exact block (the `else` branch of the same middleware):
```js
    } else {
        res.locals.user = undefined;
        res.locals.can = () => false;
    }
    next();
});
```
Replace with:
```js
    } else {
        res.locals.user = undefined;
        res.locals.can = () => false;
        res.locals.roleMenuItems = [];
    }
    next();
});
```

- [ ] **Step 2: Syntax check**

Run: `node -c app.js`
Expected: no output (exit code 0).

- [ ] **Step 3: Restart and verify live**

```bash
pkill -f "node app.js" || true
cd /home/acehtanggap1/htdocs/acehtanggap.cloud && nohup node app.js > /tmp/app.log 2>&1 &
sleep 1
cat /tmp/app.log
```
Expected: clean startup, no errors. Log in as `manager.aceh@iphonepro.com` and load `/panduan` — page still renders correctly (the panduan.ejs button script from Task 3 references `roleMenuItems`, now actually populated instead of falling back to `[]`).

- [ ] **Step 4: Commit**

```bash
git add app.js
git commit -m "feat(guide): expose current role's menu items as res.locals.roleMenuItems"
```

---

### Task 6: Tour engine script and claymorphism popover styling

**Files:**
- Create: `public/js/guide-tour.js`
- Modify: `public/css/style.css` (Driver.js popover override, appended at end of file)

**Interfaces:**
- Produces: global function `startGuideTour(role: string, menuItems: Array<{key, label, tourText}>): DriverObject | undefined` — consumed by Task 3's manual re-trigger button and Task 7's auto-trigger script.

- [ ] **Step 1: Write the tour script**

Create `public/js/guide-tour.js`:

```js
function startGuideTour(role, menuItems) {
    const steps = menuItems
        .filter(item => document.querySelector(`[data-tour="${item.key}"]`))
        .map(item => ({
            element: `[data-tour="${item.key}"]`,
            popover: { title: item.label, description: item.tourText }
        }));
    if (steps.length === 0) return;
    const driverObj = window.driver.js.driver({
        showProgress: true,
        nextBtnText: 'Selanjutnya',
        prevBtnText: 'Kembali',
        doneBtnText: 'Selesai',
        steps
    });
    driverObj.drive();
    return driverObj;
}
```

- [ ] **Step 2: Syntax check**

Run: `node -c public/js/guide-tour.js`
Expected: no output (exit code 0).

- [ ] **Step 3: Add the claymorphism popover CSS override**

Append to the end of `public/css/style.css`:

```css

/* ============================================================
   DRIVER.JS ONBOARDING TOUR — Claymorphism Popover Override
   ============================================================ */
.driver-popover {
    background: #ffffff !important;
    border-radius: 24px !important;
    border: 1px solid rgba(255, 255, 255, 0.7) !important;
    box-shadow:
        4px 4px 10px rgba(165, 180, 203, 0.3),
        -4px -4px 10px rgba(255, 255, 255, 0.9) !important;
    padding: 20px !important;
    font-family: 'Plus Jakarta Sans', 'Inter', sans-serif !important;
}
.driver-popover-title {
    color: #0f172a !important;
    font-family: 'Outfit', sans-serif !important;
    font-weight: 800 !important;
}
.driver-popover-description {
    color: #475569 !important;
}
.driver-popover-navigation-btns button {
    border-radius: 16px !important;
    font-weight: 800 !important;
    font-family: 'Plus Jakarta Sans', sans-serif !important;
    padding: 8px 16px !important;
    border: 1.5px solid rgba(255, 255, 255, 0.8) !important;
    text-shadow: none !important;
    background: #f0f9ff !important;
    color: #0369a1 !important;
    box-shadow:
        inset 2px 2px 4px rgba(255, 255, 255, 0.9),
        inset -2px -2px 4px rgba(3, 105, 161, 0.08) !important;
}
.driver-popover-close-btn {
    color: #94a3b8 !important;
}
```

- [ ] **Step 4: Commit**

```bash
git add public/js/guide-tour.js public/css/style.css
git commit -m "feat(guide): add Driver.js tour engine and claymorphism popover styling"
```

(Live verification of the tour actually running happens in Task 7, once it's wired into the page.)

---

### Task 7: Wire the tour into footer.ejs (auto-trigger) and panduan.ejs (manual re-trigger)

**Files:**
- Modify: `views/layouts/footer.ejs` (load `guide-tour.js`, auto-trigger sequencing)

**Interfaces:**
- Consumes: `startGuideTour(role, menuItems)` from Task 6, `user` / `roleMenuItems` from `res.locals` (Task 5), `#welcomeModal` / `#welcomeCloseBtn` (pre-existing, `views/layouts/footer.ejs`).

- [ ] **Step 1: Add the auto-trigger script block**

In `views/layouts/footer.ejs`, find this exact block (the end of the `showWelcome` conditional, currently around lines 533-536):
```html
        </script>
    <% } %>

    <!-- Toggle sidebar script on mobile devices -->
```
Replace with:
```html
        </script>
    <% } %>

    <!-- Onboarding tour: auto-trigger once per user (cookie-gated), skipped during impersonation -->
    <% if (typeof user !== 'undefined' && user) { %>
    <script src="/js/guide-tour.js"></script>
    <script>
        document.addEventListener('DOMContentLoaded', function () {
            var isImpersonating = <%- JSON.stringify(!!user.isImpersonating) %>;
            if (isImpersonating) return;

            var userId = <%- JSON.stringify(user.id) %>;
            var userRole = <%- JSON.stringify(user.role) %>;
            var menuItems = <%- JSON.stringify(typeof roleMenuItems !== 'undefined' ? roleMenuItems : []) %>;
            var cookieName = 'guide_tour_seen_' + userId;
            var alreadySeen = document.cookie.split('; ').some(function (c) {
                return c.indexOf(cookieName + '=') === 0;
            });
            if (alreadySeen) return;

            function markSeen() {
                document.cookie = cookieName + '=1; max-age=31536000; path=/';
            }

            function beginTour() {
                var driverObj = startGuideTour(userRole, menuItems);
                if (driverObj && typeof driverObj.setConfig === 'function') {
                    driverObj.setConfig({ onDestroyed: markSeen });
                }
            }

            var welcomeCloseBtn = document.getElementById('welcomeCloseBtn');
            if (welcomeCloseBtn) {
                welcomeCloseBtn.addEventListener('click', beginTour);
            } else {
                beginTour();
            }
        });
    </script>
    <% } %>

    <!-- Toggle sidebar script on mobile devices -->
```

- [ ] **Step 2: Syntax check surrounding files**

Run: `node -c app.js` (footer.ejs itself isn't `node -c`-checkable; visually confirm the added `<% if %>` block is balanced — it is, one open/one close).

- [ ] **Step 3: Restart and verify the full flow live**

```bash
pkill -f "node app.js" || true
cd /home/acehtanggap1/htdocs/acehtanggap.cloud && nohup node app.js > /tmp/app.log 2>&1 &
sleep 1
cat /tmp/app.log
```
Expected: clean startup, no errors.

In a browser:
1. Clear cookies for the app's origin (or use a private window).
2. Log in as `kasir.aceh@iphonepro.com` / `kasir123` (first login this session → `showWelcome` triggers the welcome modal since `getCashierPage` — wait, verified `getCashierPage` does NOT pass `showWelcome`, so no welcome modal for employee → confirm the tour starts **immediately** on page load instead, highlighting "Dasbor" (if present) and "Kasir POS" via `data-tour="cashier"`).
3. Click "Selanjutnya"/"Kembali" through the steps, then "Selesai" (or the X close) — confirm `document.cookie` now contains `guide_tour_seen_<id>=1`.
4. Refresh the page — confirm the tour does **not** auto-start again.
5. Go to `/panduan`, click "Lihat Tutorial Lagi" — confirm the tour starts again regardless of the cookie, and confirm the cookie value is unchanged after finishing it (manual trigger never touches the cookie).
6. Log in as `owner@iphonepro.com` / `owner123` in a fresh private window (first login this session) — confirm the welcome modal (3D slime mascot) appears first, and the tour starts only **after** clicking its close button.
7. As `super@ifinance.com` / `super123`, use the existing Impersonate feature to impersonate the demo owner — confirm the tour does **not** auto-trigger during the impersonated session even though `document.cookie` for that owner's `guide_tour_seen_<owner_id>` was never set on this browser.

- [ ] **Step 4: Commit**

```bash
git add views/layouts/footer.ejs
git commit -m "feat(guide): wire onboarding tour auto-trigger into footer"
```

---

### Task 8: Final whole-feature verification

**Files:** none (verification only).

- [ ] **Step 1: Full route/permission spot-check unaffected**

Confirm this feature didn't change any `requirePermission` gating anywhere else: `git diff main -- middleware/authMiddleware.js config/permissions.js` should be empty (these files are untouched by this plan).

- [ ] **Step 2: Cross-role content leakage check**

Log in as each of the 4 demo accounts and open `/panduan`. Confirm:
- super_admin: 4 sections (Super Admin, Owner, Manager, Karyawan/Kasir), Super Admin's own section shows 5 menu items, no "Invoices" item anywhere.
- owner: 3 sections (Owner, Manager, Karyawan/Kasir), Owner's own section shows 12 menu items including Manajemen Akun/Billing/Audit Logs.
- manager: 2 sections (Manager, Karyawan/Kasir), Manager's own section shows 9 menu items, no Manajemen Akun/Billing/Audit Logs anywhere.
- employee: 1 section (Karyawan/Kasir only), 2 menu items (Dasbor, Kasir POS).

- [ ] **Step 3: Confirm the header.ejs audit-log bugfix didn't regress the owner's own audit link**

As `owner@iphonepro.com`, click "Audit Logs" in the sidebar — still resolves the same as before this feature (200, or the pre-existing plan-tier billing redirect if the demo tenant isn't on `pro`/`enterprise` — not a regression, unrelated to this feature). As `super@ifinance.com`, click "Audit Log Sistem" — now resolves 200 instead of 403.

- [ ] **Step 4: No forbidden files touched**

Run: `git diff main --stat -- middleware/subscriptionMiddleware.js views/billing.ejs views/lockscreen.ejs`
Expected: empty output (no changes to these files across the whole feature branch).

- [ ] **Step 5: Update the progress ledger**

Append to `.superpowers/sdd/progress.md`:
```
# Panduan Penggunaan & Onboarding Tour — Progress Ledger

Plan: docs/superpowers/plans/2026-07-08-panduan-onboarding-plan.md
Working directly on `main` (user consent given — matches prior session pattern).
Task 1: complete (config/guideContent.js — corrected super_admin_invoices fold-in vs spec)
Task 2: complete (guideRoutes.js + guideController.js + app.js mount)
Task 3: complete (panduan.ejs + sidebar nav link)
Task 4: complete (Driver.js CDN + data-tour attrs + super_admin audit-log href bugfix)
Task 5: complete (res.locals.roleMenuItems)
Task 6: complete (guide-tour.js + claymorphism popover CSS)
Task 7: complete (footer.ejs auto-trigger wiring)
Task 8: complete (final live verification, all 4 roles, cookie + impersonation-skip confirmed)
```

---

## Self-Review

**Spec coverage:** Feature 1 (route/controller/view/nav link) — Tasks 2-3. Feature 2 (Driver.js CDN, data-tour attributes, tour script, cookie auto-trigger, manual re-trigger, impersonation skip) — Tasks 4, 6, 7. Styling (claymorphism popover override, new nav icon) — Tasks 3, 6. Content-source constraint (derived from `config/permissions.js`/routes) — Task 1, with both spec inaccuracies (Invoices route, audit-log href bug) corrected and called out in Global Constraints. Testing/verification plan — Tasks 3, 4, 7, 8 mirror the spec's exact checklist (section counts, cross-role leakage, cookie behavior, impersonation skip).

**Placeholder scan:** No TBD/TODO markers; every step has complete, runnable code or an exact command with expected output.

**Type/signature consistency:** `startGuideTour(role, menuItems)` — same 2-arg signature used identically in Task 3 (manual button), Task 6 (definition), and Task 7 (auto-trigger, via the returned `driverObj.setConfig` rather than a 3rd parameter, keeping manual re-trigger cookie-free as required). `getGuideScope(role)` (Task 1) → consumed by `guideController.getPanduanPage` (Task 2) → rendered as `sections` in `panduan.ejs` (Task 3). `res.locals.roleMenuItems` (Task 5) is consumed identically in `panduan.ejs` (Task 3) and `footer.ejs` (Task 7) with the same `typeof roleMenuItems !== 'undefined' ? roleMenuItems : []` fallback pattern.

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-07-08-panduan-onboarding-plan.md`. Two execution options:

1. **Subagent-Driven (recommended)** — fresh subagent per task, review between tasks, fast iteration. Matches the pattern used for the entire RBAC cleanup + Hardening Round 2 work in this project.
2. **Inline Execution** — execute tasks in this session directly, batch execution with checkpoints.

Which approach?
