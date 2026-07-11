# Panduan Penggunaan & Tutorial Onboarding — Design Spec

**Goal:** Add a permanent, role-scoped "Panduan" (help/guide) page and a first-login interactive
walkthrough, so every role understands what they can click and what they cannot, without guessing
at features that don't exist in the code.

**Style:** Clean white claymorphism — reuse the existing `clay-card` / `clay-btn` / `clay-sidebar`
component classes and off-white palette already defined in `public/css/style.css`. No new color
system, no new npm dependencies.

## Global Constraints

- All content in the guide (menu names, button functions, restrictions) must be derived from the
  actual permission matrix (`config/permissions.js`) and route files (`routes/*.js`) — never an
  invented feature. The verified matrix and route map are reproduced in full below and are the
  single source of truth for the implementation plan.
- No new npm dependency. Driver.js and its CSS load from CDN (jsdelivr), the same pattern already
  used for Chart.js (`views/layouts/header.ejs:12`) and Three.js (`views/layouts/footer.ejs:176`).
- No new DB table/column. The "already saw the tour" flag is a client-side cookie, not server
  state — the app has no `cookie-parser` today and none is being added.
- Protected files from the prior hardening round remain off-limits for unrelated edits:
  `middleware/subscriptionMiddleware.js`, `views/billing.ejs`, `views/lockscreen.ejs`. This work
  only touches `views/layouts/header.ejs` (nav link + tour data attributes) and
  `views/layouts/footer.ejs` (tour trigger script) within the layout files — additive only, no
  removal of existing welcome-modal/subscription-badge logic.
- Session field names to use (verified in `app.js:269-278`, `controllers/authController.js:66-68`):
  `req.session.userId`, `req.session.userRole`, `req.session.isImpersonating` — exposed to every
  view as `user.id`, `user.role`, `user.isImpersonating` via `res.locals.user` (`app.js:271-276`).

---

## Verified Permission Matrix (source of truth for guide content)

`config/permissions.js:1-64`:

```js
const ROLE_PERMISSIONS = {
    owner: [
        'dashboard.view', 'finance.cashier', 'finance.view', 'finance.manage',
        'suppliers.manage', 'transfers.manage', 'branches.view', 'branches.manage',
        'users.manage', 'billing.manage', 'audit.view'
    ],
    manager: [
        'dashboard.view', 'finance.cashier', 'finance.view', 'finance.manage',
        'suppliers.manage', 'transfers.manage', 'branches.view'
    ],
    employee: [
        'dashboard.view', 'finance.cashier'
    ],
    super_admin: []
};
```

`super_admin` only ever passes `hasPermission` via the `super_admin.*` namespace bypass
(`config/permissions.js:57-61`) — it holds none of the tenant permissions above and must
impersonate an owner to touch tenant data.

## Verified Route/Menu Map Per Role

**super_admin** (`routes/superAdminRoutes.js`, all gated by `super_admin.*`):
- Platform Dashboard (`/super-admin/dashboard`)
- Tenant & Lisensi (`/super-admin/companies`) — create/extend/suspend/unsuspend tenant companies
- Invoices (`/super-admin/invoices`) — approve/reject manual payment proofs
- Siaran Global (`/super-admin/broadcasts`) — add/toggle platform-wide announcements
- Tiket Dukungan (`/super-admin/tickets`) — reply to tenant support tickets
- Audit Log Sistem (`/super-admin/audit-logs`) — platform-wide audit trail
- Impersonate (`super_admin.impersonate`) — start impersonating an owner account (session role
  literally becomes `'owner'` during impersonation — `controllers/authController.js:163` pattern),
  stop impersonating (`requireImpersonating` guard)
- Constraint: cannot view or edit any tenant's finance/branch/user data directly — must impersonate
  an owner first.

**owner** (all tenant routes, superset of manager, plus owner-only routes marked below):
- Dasbor Analitik (`/`)
- Kasir POS (`/finance/cashier`) — record a sale (`POST /finance/income`), void own branch's sale
  within the 15-minute window (`POST /finance/income/:id/void`)
- Gudang & Produk (`/finance`) — add/edit/delete product (`/finance/product/*`)
- Supplier & Restok (`/finance/suppliers`) — add/edit/delete supplier, restock
- Transfer Stok (`/finance/transfers`) — create/approve/cancel/reject inter-branch transfers
- Retur Unit (`/finance/returns`) — process a return against a past sale
- Payroll & Staf (`/finance/employees`) — add/edit/delete employee record, pay salary
- Cabang Ritel (`/branches`) — **owner-only**: add/edit/delete branch (`branches.manage`); view is
  shared with manager
- Jurnal Transaksi (`/finance/logs`, `/finance/export/excel`) — transaction log + Excel export
- Manajemen Akun (`/auth/users`) — **owner-only**: create/edit/delete manager & kasir accounts,
  reset passwords
- Billing & Langganan (`/finance/billing`) — **owner-only**: subscription plan, payment status
- Audit Logs (`/auth/audit-logs`) — **owner-only**: this tenant's own audit trail
- Hubungi Dukungan (`/finance/support`) — submit a support ticket to the platform

**manager**: identical to owner's list above **except**:
- Cabang Ritel: view-only, cannot add/edit/delete branches
- No Manajemen Akun, no Billing & Langganan, no Audit Logs (nav category itself is hidden —
  `views/layouts/header.ejs:184-213` is gated by `can('users.manage')`, which manager lacks)
- Constraint: manager actions are scoped to their own branch (`branch_id` ownership checks
  confirmed on product/transfer routes — a manager cannot edit or delete another branch's data
  even though `finance.manage`/`transfers.manage` are tenant-wide permission strings)

**employee (Karyawan/Kasir)**:
- Dasbor (`/`)
- Kasir POS (`/finance/cashier`) — record a sale, void their own sale within 15 minutes if it
  hasn't already been processed through Retur
- Constraint: no access to any other menu — finance reports, products, suppliers, transfers,
  branches, users, billing, and audit are all invisible and return 403 if hit directly

---

## Feature 1 — Halaman "Panduan" (`/panduan`)

**Route:** new `routes/guideRoutes.js`, single `GET /panduan`, guarded by `isAuthenticated` only
(no specific permission — every logged-in role may open it). Mounted in `app.js` alongside
`dashboardRoutes` (same `app.use('/', ...)` group).

**Controller:** new `controllers/guideController.js`, one function `getPanduanPage(req, res)`:
- Reads `req.session.userRole`.
- Calls `getGuideScope(role)` (defined in the content module below) to get the ordered list of
  section keys to render.
- Renders `views/panduan.ejs` with `sections` (array of resolved section objects, in this order:
  the user's own role first, then any subordinate roles) and a `tourAvailable` flag (always true —
  the "Lihat Tutorial Lagi" button is always shown).

**View:** `views/panduan.ejs` (flat file, follows the existing `views/*.ejs` root convention).
- One `clay-card` per section, each with a collapsible/expand toggle (plain `<details>` element or
  a small hand-rolled JS toggle matching the existing modal-toggle convention — implementer's
  choice, no new UI library) so `super_admin` (4 sections) isn't shown a huge wall of text at once.
  The user's own role's section starts expanded; subordinate-role sections start collapsed.
- Each section renders its `menuItems` as: menu name + route, a bullet list of `functions`
  (button-level actions), and a bullet list of `constraints`.
- A `clay-btn` labeled "Lihat Tutorial Lagi" near the top of the page, calling
  `startGuideTour()` (defined in `public/js/guide-tour.js`, see Feature 2) — this button does
  **not** touch the "already seen" cookie; it's a pure manual re-trigger.

**Content data model:** new `config/guideContent.js`, single source shared by both features:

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
                functions: ['Melihat ringkasan jumlah tenant aktif', 'Mengirim email test konfigurasi Resend'],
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
                key: 'super_admin_invoices',
                label: 'Invoices',
                route: '/super-admin/invoices',
                tourText: 'Setujui atau tolak bukti pembayaran manual tenant.',
                fullDesc: 'Meninjau bukti pembayaran manual yang diunggah tenant dan menyetujui atau menolaknya.',
                functions: ['Approve invoice', 'Reject invoice'],
                constraints: []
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
    const order = { super_admin: ['super_admin', 'owner', 'manager', 'employee'],
                    owner: ['owner', 'manager', 'employee'],
                    manager: ['manager', 'employee'],
                    employee: ['employee'] };
    return (order[role] || []).map(key => ({ key, ...GUIDE_SECTIONS[key] }));
}

module.exports = { GUIDE_SECTIONS, getGuideScope };
```

**Nav link placement:** one new `<a>` added to `views/layouts/header.ejs` right before the closing
`</nav>` tag (currently at `header.ejs:228`, immediately before the "Fixed Logout Area" block),
**outside** the existing `if (can('super_admin.dashboard')) {...} else if (can('finance.view'))
{...} else {...}` cascade — so it renders once, unconditionally, for any `typeof user !==
'undefined'`. Styled with the same `nav-link` class and icon-badge pattern as neighboring links
(book/question-mark icon), pointing to `/panduan`.

---

## Feature 2 — Onboarding Tour (Driver.js)

**Library:** Driver.js, loaded from jsdelivr CDN in `views/layouts/header.ejs`, next to the
existing Chart.js `<script>` tag:
```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/driver.js@1.3.1/dist/driver.css">
<script src="https://cdn.jsdelivr.net/npm/driver.js@1.3.1/dist/driver.js.iife.js"></script>
```

**Tour targets:** each nav `<a>` in `header.ejs` that corresponds to a `menuItems[].key` in
`config/guideContent.js` gets a matching `data-tour="<key>"` attribute (additive to the existing
`data-path` attribute already on every nav link).

**Tour script:** new `public/js/guide-tour.js`, loaded at the bottom of `views/layouts/footer.ejs`
(after Driver.js). Exposes one global function:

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

The tour always walks the **current logged-in user's own role section only** (`menuItems` for
`user.role` from `GUIDE_SECTIONS`, not the cumulative multi-role scope used on the Panduan page) —
this matches what's actually visible in that user's own sidebar, since the sidebar only ever
renders one role's menu block at a time.

**Auto-trigger sequencing**, in `views/layouts/footer.ejs` (same script area as the existing
welcome-modal script):
1. Server passes `user.id`, `user.role`, `user.isImpersonating`, and that role's `menuItems`
   (JSON-serialized) into a small inline `<script>` block, the same way the welcome modal already
   reads `user.name`/`user.role` server-side.
2. On `DOMContentLoaded`: if `user` is undefined, or `user.isImpersonating` is true, skip entirely.
   During impersonation `req.session.userId` becomes the **impersonated owner's real ID**
   (`controllers/superAdminController.js:527-528`), on the super_admin's own browser — so without
   this guard, a support session could spuriously trigger that owner's tour mid-impersonation
   purely because this particular browser never set that owner's cookie before. Impersonation is a
   temporary support action, not a genuine first login, so it's excluded outright.
3. Otherwise check `document.cookie` for `guide_tour_seen_<user.id>=1`.
   - If present: do nothing.
   - If absent: if the welcome modal (`#welcomeModal`) is present in the DOM, attach the tour start
     to its existing close button/close function so the tour begins right after the welcome modal
     is dismissed. If the welcome modal is not present (not the user's first login of this
     session), start the tour immediately.
4. On tour completion, skip, or destroy (Driver.js `onDestroyed` callback), set:
   `document.cookie = "guide_tour_seen_" + user.id + "=1; max-age=31536000; path=/"`.

**Manual re-trigger:** the "Lihat Tutorial Lagi" button on `views/panduan.ejs` calls
`startGuideTour(user.role, <that role's menuItems>)` directly — it does not read or write the
`guide_tour_seen_*` cookie at all.

---

## Styling

- Driver.js popover is restyled via a small CSS block appended to `public/css/style.css`
  (overriding `.driver-popover` and related classes) to match `clay-card`: rounded-3xl corners,
  the same soft dual-shadow used elsewhere (`box-shadow: 4px 4px 10px rgba(165,180,203,0.3), -4px
  -4px 10px rgba(255,255,255,0.9)`), off-white background, and the existing `clay-btn` look for
  its Next/Previous/Done buttons.
- `views/panduan.ejs` uses the existing `clay-card` for each role section and `clay-btn` for the
  "Lihat Tutorial Lagi" button — no new component classes needed beyond the Driver.js override
  above.
- New "Panduan" nav icon: a book/question-mark outline SVG in the same inline-SVG style as every
  other nav icon in `header.ejs` (24x24 viewBox, `stroke="currentColor"`, `stroke-width="2.5"`).

## Testing / Verification Plan

- Static: `node -c` on all new/modified `.js` files; visually confirm `/panduan` renders correctly
  for each of the 4 seeded test accounts (super@ifinance.com, owner@iphonepro.com,
  manager.aceh@iphonepro.com, kasir.aceh@iphonepro.com) and shows exactly the expected section
  scope for each (super_admin: 4 sections, owner: 3, manager: 2, employee: 1).
  - **These are the same demo accounts and demo tenant ("iFinance Demo Ritel") already used for all
    prior live verification in this project — see `.superpowers/sdd/progress.md`.**
- Confirm the "Panduan" nav link appears for all 4 roles and no others' role-scope sections leak in
  (e.g. manager's page never shows Manajemen Akun/Billing/Audit even though the section object
  exists in `config/guideContent.js` — it's just never in `getGuideScope('manager')`'s returned
  list).
- Confirm cookie behavior manually: clear `guide_tour_seen_*` cookies, log in as a fresh test
  account → tour auto-starts after the welcome modal closes; refresh the page → tour does not
  auto-start again; click "Lihat Tutorial Lagi" on `/panduan` → tour starts regardless of cookie
  state, and does not clear/reset the cookie.
- Confirm impersonation skip: super_admin starts impersonating an owner → tour does not
  auto-trigger during the impersonated session even if that owner's own cookie was never set on
  this browser.
