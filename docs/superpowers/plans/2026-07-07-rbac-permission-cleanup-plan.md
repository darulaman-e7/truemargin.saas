# RBAC Permission Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the ad hoc, string-literal role checks scattered across routes/controllers/views with a centralized, permission-based authorization model (`config/permissions.js` + `requirePermission()`), consolidate branch-scoping into shared helpers (`utils/scope.js`), close the one confirmed security gap (`/super-admin/impersonate/stop`), and log every denied access attempt to the existing audit trail — all without changing any existing access behavior.

**Architecture:** A new `config/permissions.js` defines a fixed `ROLE_PERMISSIONS` map (role → permission strings); `super_admin` bypasses checks only within the `super_admin.*` namespace, otherwise it is resolved against `ROLE_PERMISSIONS` like any other role (with a single explicit `audit.view` grant). A new `requirePermission(...permissions)` middleware in `middleware/authMiddleware.js` replaces `hasRole([...])` at every route, logging denials via the existing `AuditLog.log(...)`. A new `utils/scope.js` centralizes the "manager/employee restricted to own branch" logic that's currently duplicated ~16 times across `financeController.js`, `supplierController.js`, and `transferController.js`. Views gain a `res.locals.can(permission)` helper to replace `user.role === 'x'` checks that are genuine permission gates (branch-scope/UI-variant checks are left untouched). A dedicated `requireImpersonating` middleware fixes the unguarded impersonate/stop route without breaking the impersonation flow.

**Tech Stack:** Node.js, Express, EJS, MySQL (mysql2), express-session. No automated test framework exists in this repo — every verification step below is manual (start the server, log in as a seeded demo user, hit the route, observe the result) or a standalone `node -e` script for pure functions.

## Global Constraints

- No behavior change: every route's current allow/deny outcome must be identical after refactor, except the two explicitly intended fixes (impersonate/stop gap closed; denied attempts now audit-logged).
- Permissions are fixed and global across all tenants/companies — no per-company customization (confirmed non-goal).
- `super_admin`'s bypass is **scoped, not universal**: `hasPermission` auto-grants only permission strings in the `super_admin.*` namespace. Every tenant-scoped permission (`finance.*`, `branches.*`, `users.*`, `billing.*`, `suppliers.*`, `transfers.*`, `dashboard.*`) is resolved against `ROLE_PERMISSIONS` with no `super_admin` entry — i.e. denied by default, matching current behavior where `super_admin` needs to impersonate an owner to reach tenant routes. The one exception is `audit.view`, which `super_admin` is directly granted (`ROLE_PERMISSIONS.super_admin = ['audit.view']`) because `routes/auditRoutes.js` already allows this today via `hasRole(['owner', 'super_admin'])`. This constraint was confirmed with the user after self-review caught that a universal bypass would silently widen super_admin's access beyond current behavior.
- Follow existing code style: CommonJS (`require`/`module.exports`), Indonesian-language user-facing strings and comments matching the surrounding file, existing `AuditLog.log(userId, userName, userRole, action, details, ipAddress, companyId)` signature.
- Migrate route files one at a time; the app must remain fully functional after every single task (no partial/broken intermediate state).
- Do not touch view checks that are branch-scope/UI-variant logic (documented per-file below) — only convert checks that map 1:1 to a permission matrix entry.

---

### Task 1: `config/permissions.js` + `requirePermission`/`requireImpersonating` middleware + `can()` view helper

Pure additions — no existing route or controller is touched yet, so the app's behavior is unchanged after this task.

**Files:**
- Create: `config/permissions.js`
- Modify: `middleware/authMiddleware.js` (append two new exports)
- Modify: `app.js:252-278` (add `res.locals.can`)

**Interfaces:**
- Produces: `ROLE_PERMISSIONS` (object, role string → array of permission strings, including a `super_admin: ['audit.view']` entry), `hasPermission(role, permission)` (function → boolean; `super_admin` auto-passes ONLY for permission strings starting with `'super_admin.'`, otherwise resolved against `ROLE_PERMISSIONS` like any other role), `requirePermission(...permissions)` (function → Express middleware, passes if role has ANY of the listed permissions per `hasPermission`), `requireImpersonating` (Express middleware, passes if `req.session.originalSuperAdmin` is truthy), `res.locals.can(permission)` (function → boolean, available in all EJS views).
- Consumes: `models/auditModel.js`'s `AuditLog.log(userId, userName, userRole, action, details, ipAddress, companyId)` (existing, confirmed signature).

- [ ] **Step 1: Create `config/permissions.js`**

```javascript
// ============================================================
// permissions.js — Peta Otorisasi Terpusat (Centralized RBAC)
// ============================================================
// Definisi tetap (fixed), sama untuk seluruh tenant/perusahaan.
//
// PENTING — bypass 'super_admin' bersifat TERBATAS, bukan universal:
// super_admin hanya otomatis lolos untuk permission di namespace
// 'super_admin.*' (panel platform miliknya sendiri). Untuk permission
// milik tenant (finance.*, branches.*, users.*, billing.*, dst),
// super_admin TIDAK didaftarkan di ROLE_PERMISSIONS sehingga otomatis
// ditolak — persis seperti perilaku sebelum refactor ini, di mana
// super_admin harus impersonate seorang owner untuk mengakses data
// tenant. Satu-satunya pengecualian adalah 'audit.view': super_admin
// memang sudah memiliki akses langsung (tanpa impersonasi) ke halaman
// audit log sebelum refactor ini (lihat routes/auditRoutes.js lama:
// hasRole(['owner', 'super_admin'])), jadi permission itu didaftarkan
// eksplisit di bawah agar perilaku tetap identik.

const ROLE_PERMISSIONS = {
    owner: [
        'dashboard.view',
        'finance.cashier',
        'finance.view',
        'finance.manage',
        'suppliers.manage',
        'transfers.manage',
        'branches.view',
        'branches.manage',
        'users.manage',
        'billing.manage',
        'audit.view'
    ],
    manager: [
        'dashboard.view',
        'finance.cashier',
        'finance.view',
        'finance.manage',
        'suppliers.manage',
        'transfers.manage',
        'branches.view'
    ],
    employee: [
        'dashboard.view',
        'finance.cashier'
    ],
    super_admin: [
        'audit.view'
    ]
};

/**
 * hasPermission — Mengecek apakah sebuah role memiliki permission tertentu.
 * super_admin hanya di-bypass otomatis untuk permission bernamespace
 * 'super_admin.*' — permission lain (termasuk milik tenant) tetap
 * dicek normal lewat ROLE_PERMISSIONS (lihat catatan di atas).
 * @param {string} role
 * @param {string} permission
 * @returns {boolean}
 */
function hasPermission(role, permission) {
    if (role === 'super_admin' && permission.startsWith('super_admin.')) return true;
    const granted = ROLE_PERMISSIONS[role];
    return Array.isArray(granted) && granted.includes(permission);
}

module.exports = { ROLE_PERMISSIONS, hasPermission };
```

- [ ] **Step 2: Append `requirePermission` and `requireImpersonating` to `middleware/authMiddleware.js`**

Add this to the top of `middleware/authMiddleware.js` (after the existing header comment, alongside the other `require`-free top of file — this file currently has no `require` statements, so add these two):

```javascript
const { hasPermission } = require('../config/permissions');
const AuditLog = require('../models/auditModel');
```

Then append these two new exports at the end of `middleware/authMiddleware.js` (after the existing `exports.hasRole = ...` block, which stays untouched):

```javascript

/**
 * requirePermission — Guard berbasis permission, pengganti hasRole([...]).
 * Menerima satu atau lebih permission string; lolos jika role memiliki
 * SALAH SATU dari permission yang diminta (atau role adalah super_admin).
 * Percobaan akses yang ditolak dicatat ke audit log untuk keperluan audit.
 * @param {...string} permissions
 */
exports.requirePermission = (...permissions) => {
    return (req, res, next) => {
        const role = req.session && req.session.userRole;
        if (role && permissions.some(p => hasPermission(role, p))) {
            return next();
        }

        AuditLog.log(
            req.session ? req.session.userId : null,
            req.session ? req.session.userName : 'Guest',
            role || 'Guest',
            'Access Denied',
            `Percobaan akses ditolak: butuh permission [${permissions.join(', ')}] pada ${req.method} ${req.originalUrl}`,
            req.ip,
            req.session ? req.session.companyId : null
        );

        return res.status(403).render('error', {
            code: '403',
            title: 'Akses Ditolak',
            message: 'Peran akun Anda tidak memiliki wewenang untuk membuka halaman ini.',
            backUrl: '/',
            backLabel: 'Kembali ke Dasbor'
        });
    };
};

/**
 * requireImpersonating — Guard khusus rute penghentian mode impersonasi.
 * Rute ini sengaja dieksekusi ketika req.session.userRole berisi role
 * OWNER yang sedang disamar, bukan super_admin — sehingga TIDAK BOLEH
 * digerbang dengan requirePermission('super_admin.*') seperti rute lain.
 * Guard ini memeriksa keberadaan sesi impersonasi itu sendiri.
 */
exports.requireImpersonating = (req, res, next) => {
    if (req.session && req.session.originalSuperAdmin) {
        return next();
    }
    return res.redirect('/auth/logout');
};
```

- [ ] **Step 3: Add `res.locals.can` in `app.js`**

In `app.js`, the Global Locals block currently reads (around line 252):

```javascript
// ── 4.5. Global Locals (user tersedia di semua view EJS) ─────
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
```

Add the `can()` helper immediately after the `res.locals.user = {...}` assignment closes. The modified block:

```javascript
// ── 4.5. Global Locals (user tersedia di semua view EJS) ─────
const { hasPermission } = require('./config/permissions');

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
        try {
            const [broadcastRows] = await db.query(
                "SELECT * FROM system_broadcasts WHERE is_active = 1 ORDER BY created_at DESC LIMIT 1"
            );
            if (broadcastRows.length > 0) {
                res.locals.activeBroadcast = broadcastRows[0];
            }
        } catch (err) {
            console.error('Gagal mengambil pengumuman aktif:', err);
        }
    } else {
        res.locals.user = undefined;
        res.locals.can = () => false;
    }
    next();
});
```

Note the `require('./config/permissions')` is placed right above this middleware block (top-level, evaluated once at startup) — do not put it inside the `app.use` callback.

- [ ] **Step 4: Verify with a standalone script (no test framework in repo)**

Run:
```bash
node -e "
const { hasPermission, ROLE_PERMISSIONS } = require('./config/permissions');
console.assert(hasPermission('super_admin', 'super_admin.dashboard') === true, 'FAIL: super_admin namespace bypass');
console.assert(hasPermission('super_admin', 'super_admin.companies') === true, 'FAIL: super_admin namespace bypass');
console.assert(hasPermission('super_admin', 'audit.view') === true, 'FAIL: super_admin explicit audit.view grant');
console.assert(hasPermission('super_admin', 'finance.view') === false, 'FAIL: super_admin must NOT bypass tenant permissions');
console.assert(hasPermission('super_admin', 'branches.manage') === false, 'FAIL: super_admin must NOT bypass tenant permissions');
console.assert(hasPermission('super_admin', 'billing.manage') === false, 'FAIL: super_admin must NOT bypass tenant permissions');
console.assert(hasPermission('owner', 'billing.manage') === true, 'FAIL: owner billing.manage');
console.assert(hasPermission('manager', 'billing.manage') === false, 'FAIL: manager billing.manage should be false');
console.assert(hasPermission('employee', 'finance.cashier') === true, 'FAIL: employee finance.cashier');
console.assert(hasPermission('employee', 'finance.view') === false, 'FAIL: employee finance.view should be false');
console.assert(hasPermission('bogus_role', 'dashboard.view') === false, 'FAIL: unknown role should be false');
console.log('All permission matrix assertions passed.');
"
```
Expected output: `All permission matrix assertions passed.` (no assertion failures printed).

Then start the app and confirm it boots without error:
```bash
node -e "require('./app.js')" &
sleep 2
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/welcome
kill %1
```
Expected: HTTP status code `200` printed, no stack trace in output.

- [ ] **Step 5: Commit**

```bash
git add config/permissions.js middleware/authMiddleware.js app.js
git commit -m "feat(rbac): add permissions config, requirePermission/requireImpersonating middleware, can() view helper"
```

---

### Task 2: `utils/scope.js` — branch-scoping helpers

Pure addition — no controller is touched yet.

**Files:**
- Create: `utils/scope.js`

**Interfaces:**
- Produces: `getEffectiveBranchId(req)` (returns `null` for `owner`/`super_admin`, else `req.session.branchId`), `assertBranchOwnership(db, branchId, companyId)` (async, returns `true`/`false` after querying `branches` table).
- Consumes: `req.session.userRole`, `req.session.branchId` (existing session fields); a `db`-like object with `.query(sql, params)` returning `[rows]` (matches `config/db.js`'s pool interface, and the `connection` object obtained via `db.getConnection()` in transactional controller methods — both expose `.query()`).

- [ ] **Step 1: Create `utils/scope.js`**

```javascript
// ============================================================
// scope.js — Helper Pembatasan Data Berdasarkan Cabang (Branch Scoping)
// ============================================================
// Owner (dan super_admin saat impersonasi belum aktif) melihat SEMUA
// cabang di perusahaannya. Manager dan karyawan dibatasi hanya pada
// cabang tempat mereka ditugaskan (req.session.branchId).

/**
 * getEffectiveBranchId — Menentukan cabang efektif untuk query data.
 * @param {object} req - Express request (harus punya req.session)
 * @returns {number|null} null berarti tidak dibatasi (lihat semua cabang)
 */
function getEffectiveBranchId(req) {
    const role = req.session.userRole;
    if (role === 'owner' || role === 'super_admin') {
        return null;
    }
    return req.session.branchId;
}

/**
 * assertBranchOwnership — Memastikan sebuah cabang benar terdaftar
 * di bawah perusahaan (company) yang bersangkutan. Mencegah serangan
 * lintas-tenant (cross-tenant) di mana ID cabang milik perusahaan lain
 * dipaksakan lewat form/body request.
 * @param {object} db - pool atau connection dengan method .query()
 * @param {number} branchId
 * @param {number} companyId
 * @returns {Promise<boolean>}
 */
async function assertBranchOwnership(db, branchId, companyId) {
    const [rows] = await db.query(
        'SELECT id FROM branches WHERE id = ? AND company_id = ?',
        [branchId, companyId]
    );
    return rows.length > 0;
}

module.exports = { getEffectiveBranchId, assertBranchOwnership };
```

- [ ] **Step 2: Verify with a standalone script**

Run:
```bash
node -e "
const { getEffectiveBranchId } = require('./utils/scope');
console.assert(getEffectiveBranchId({ session: { userRole: 'owner', branchId: 5 } }) === null, 'FAIL: owner should be null');
console.assert(getEffectiveBranchId({ session: { userRole: 'super_admin', branchId: null } }) === null, 'FAIL: super_admin should be null');
console.assert(getEffectiveBranchId({ session: { userRole: 'manager', branchId: 3 } }) === 3, 'FAIL: manager should return branchId');
console.assert(getEffectiveBranchId({ session: { userRole: 'employee', branchId: 7 } }) === 7, 'FAIL: employee should return branchId');
console.log('getEffectiveBranchId assertions passed.');
"
```
Expected output: `getEffectiveBranchId assertions passed.`

- [ ] **Step 3: Commit**

```bash
git add utils/scope.js
git commit -m "feat(rbac): add utils/scope.js branch-scoping helpers"
```

---

### Task 3: Convert `routes/branchRoutes.js`, `routes/userRoutes.js`, `routes/auditRoutes.js` to `requirePermission`

**Files:**
- Modify: `routes/branchRoutes.js` (full file)
- Modify: `routes/userRoutes.js` (full file)
- Modify: `routes/auditRoutes.js` (full file)

**Interfaces:**
- Consumes: `requirePermission(...permissions)` from Task 1.

- [ ] **Step 1: Rewrite `routes/branchRoutes.js`**

```javascript
const express = require('express');
const router = express.Router();
const branchController = require('../controllers/branchController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

// Pemetaan endpoint manajemen cabang toko (Hanya satu deklarasi controller)
router.get('/', isAuthenticated, requirePermission('branches.view'), branchController.getBranches);
router.post('/add', isAuthenticated, requirePermission('branches.manage'), branchController.createBranch);
router.post('/edit', isAuthenticated, requirePermission('branches.manage'), branchController.editBranch);
router.get('/delete/:id', isAuthenticated, requirePermission('branches.manage'), branchController.removeBranch);

module.exports = router;
```

- [ ] **Step 2: Rewrite `routes/userRoutes.js`**

```javascript
const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

// Mount on /auth
router.get('/users', isAuthenticated, requirePermission('users.manage'), userController.getUsers);
router.post('/users/add', isAuthenticated, requirePermission('users.manage'), userController.createUser);
router.post('/users/edit', isAuthenticated, requirePermission('users.manage'), userController.editUser);
router.post('/users/change-password', isAuthenticated, requirePermission('users.manage'), userController.changePassword);
router.get('/users/delete/:id', isAuthenticated, requirePermission('users.manage'), userController.removeUser);

module.exports = router;
```

- [ ] **Step 3: Rewrite `routes/auditRoutes.js`**

```javascript
const express = require('express');
const router = express.Router();
const auditController = require('../controllers/auditController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

router.get('/audit-logs', isAuthenticated, requirePermission('audit.view'), auditController.getAuditLogsPage);

module.exports = router;
```

- [ ] **Step 4: Manual verification**

Start the app (`npm start`), then using a browser or curl with session cookies:

1. Log in as owner (`owner@iphonepro.com` / `owner123`): confirm `/branches`, `/auth/users`, `/auth/audit-logs` all load (200, page renders).
2. Log in as manager (`manager.aceh@iphonepro.com` / `manager123`): confirm `/branches` loads (200), but `/auth/users` and `/auth/audit-logs` return the 403 "Akses Ditolak" page.
3. Log in as employee (`kasir.aceh@iphonepro.com` / `kasir123`): confirm `/branches`, `/auth/users`, `/auth/audit-logs` all return 403.
4. Log in as super_admin (`super@ifinance.com` / `super123`) — impersonate a company (via `/super-admin/companies` → Impersonate) and confirm `/branches` and `/auth/users` load as the impersonated owner.
5. After step 3's employee 403 on `/branches`, log in as owner and check `/auth/audit-logs` — confirm a new row with action `Access Denied` and details mentioning `branches.view` and `GET /branches` appears.

Expected: all outcomes match pre-refactor behavior (identical to the `hasRole` arrays these replaced), plus the new audit log entry from the denied attempt.

- [ ] **Step 5: Commit**

```bash
git add routes/branchRoutes.js routes/userRoutes.js routes/auditRoutes.js
git commit -m "refactor(rbac): convert branch/user/audit routes to requirePermission"
```

---

### Task 4: Convert `routes/billingRoutes.js`, `routes/superAdminRoutes.js` to `requirePermission` + fix impersonate/stop gap

**Files:**
- Modify: `routes/billingRoutes.js` (full file)
- Modify: `routes/superAdminRoutes.js` (full file)

**Interfaces:**
- Consumes: `requirePermission(...permissions)`, `requireImpersonating` from Task 1. `super_admin.*` permissions are never enumerated in `ROLE_PERMISSIONS` — `requirePermission('super_admin.dashboard')` etc. relies entirely on the scoped `super_admin` namespace bypass in `hasPermission()` (auto-passes only because the permission string starts with `'super_admin.'`), exactly like the old `hasRole(['super_admin'])` relied on an explicit role match. The specific string passed for super-admin-only routes doesn't need a matrix entry (it will never match for any other role) — it exists purely for readability/audit-log clarity. This bypass does NOT extend to tenant-scoped permissions (`finance.*`, `branches.*`, etc.) — those remain denied for `super_admin` exactly as before.

- [ ] **Step 1: Rewrite `routes/billingRoutes.js`**

```javascript
const express = require('express');
const router = express.Router();
const billingController = require('../controllers/billingController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

const noCache = (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
};

// Halaman Pemilihan Paket & Aktivasi Trial
router.get('/select-plan', isAuthenticated, requirePermission('billing.manage'), noCache, billingController.getSelectPlanPage);
router.post('/billing/select-trial', isAuthenticated, requirePermission('billing.manage'), billingController.postSelectTrial);

// Halaman Billing & Riwayat Transaksi
router.get('/finance/billing', isAuthenticated, requirePermission('billing.manage'), noCache, billingController.getBillingPage);
router.get('/billing/check-status/:id', isAuthenticated, requirePermission('billing.manage'), billingController.getCheckStatus);

// Pembuatan Transaksi Midtrans Snap secara Dinamis (AJAX)
router.post('/billing/create-transaction', isAuthenticated, requirePermission('billing.manage'), billingController.postCreateTransaction);

// Webhook Notifikasi Pembayaran dari Midtrans (Public API, Bypass Auth & CSRF)
router.post('/billing/webhook', billingController.postWebhook);

module.exports = router;
```

- [ ] **Step 2: Rewrite `routes/superAdminRoutes.js`**

```javascript
const express = require('express');
const router = express.Router();
const superAdminController = require('../controllers/superAdminController');
const { isAuthenticated, requirePermission, requireImpersonating } = require('../middleware/authMiddleware');

// Kunci rute super-admin hanya untuk pengguna dengan role 'super_admin'
router.get('/super-admin/dashboard', isAuthenticated, requirePermission('super_admin.dashboard'), superAdminController.getDashboard);
router.get('/super-admin/companies', isAuthenticated, requirePermission('super_admin.companies'), superAdminController.getCompaniesPage);
router.post('/super-admin/companies/add', isAuthenticated, requirePermission('super_admin.companies'), superAdminController.postAddCompany);
router.post('/super-admin/companies/extend', isAuthenticated, requirePermission('super_admin.companies'), superAdminController.postExtendCompany);
router.post('/super-admin/companies/suspend', isAuthenticated, requirePermission('super_admin.companies'), superAdminController.postSuspendCompany);
router.post('/super-admin/companies/unsuspend', isAuthenticated, requirePermission('super_admin.companies'), superAdminController.postUnsuspendCompany);
router.post('/super-admin/invoices/approve', isAuthenticated, requirePermission('super_admin.invoices'), superAdminController.postApproveInvoice);
router.post('/super-admin/invoices/reject', isAuthenticated, requirePermission('super_admin.invoices'), superAdminController.postRejectInvoice);
router.post('/super-admin/settings/update', isAuthenticated, requirePermission('super_admin.settings'), superAdminController.postUpdateSettings);
router.post('/super-admin/promos/add', isAuthenticated, requirePermission('super_admin.promos'), superAdminController.postAddPromo);
router.post('/super-admin/promos/toggle', isAuthenticated, requirePermission('super_admin.promos'), superAdminController.postTogglePromo);

// Pengumuman Global (Broadcasts)
router.get('/super-admin/broadcasts', isAuthenticated, requirePermission('super_admin.broadcasts'), superAdminController.getBroadcastsPage);
router.post('/super-admin/broadcasts/add', isAuthenticated, requirePermission('super_admin.broadcasts'), superAdminController.postAddBroadcast);
router.post('/super-admin/broadcasts/toggle', isAuthenticated, requirePermission('super_admin.broadcasts'), superAdminController.postToggleBroadcast);

// Tiket Bantuan (Support Tickets)
router.get('/super-admin/tickets', isAuthenticated, requirePermission('super_admin.tickets'), superAdminController.getTicketsPage);
router.post('/super-admin/tickets/reply', isAuthenticated, requirePermission('super_admin.tickets'), superAdminController.postReplyTicket);

// Impersonasi Toko (Login Sebagai Owner)
router.post('/super-admin/companies/impersonate', isAuthenticated, requirePermission('super_admin.impersonate'), superAdminController.postImpersonateCompany);
router.get('/super-admin/impersonate/stop', isAuthenticated, requireImpersonating, superAdminController.stopImpersonating);

module.exports = router;
```

Note: `/super-admin/impersonate/stop` now has `requireImpersonating` as an explicit route-level guard (the security gap from the design spec) — it no longer relies solely on the inline check buried inside `superAdminController.stopImpersonating`, which stays as-is for defense in depth.

- [ ] **Step 3: Manual verification**

1. Log in as super_admin: confirm every `/super-admin/*` route still loads (200).
2. Log in as owner or manager: confirm every `/super-admin/*` route returns 403 (this hasn't changed — was already `hasRole(['super_admin'])`).
3. **Impersonate/stop gap check (the actual fix):** as super_admin, without ever starting an impersonation session (skip the impersonate step), directly navigate to `/super-admin/impersonate/stop`. Before this fix, `req.session.originalSuperAdmin` is undefined, so the controller's inline check redirects to `/auth/logout` anyway — behavior is unchanged in this specific case since `requireImpersonating` performs the identical check before the controller even runs. Confirm: redirected to `/auth/logout`.
4. **Impersonate/stop happy path:** as super_admin, click "Impersonate" on a company from `/super-admin/companies`, confirm you land on `/` as the owner with the impersonation banner. Then click "Kembali ke Admin" (hits `/super-admin/impersonate/stop`), confirm you land back on `/super-admin/dashboard` as super_admin (the critical case this middleware must not break, since during this request `req.session.userRole` is the impersonated owner's role, not `super_admin` — verifying `requireImpersonating` does NOT key off role).
5. As owner (not impersonated, no `req.session.originalSuperAdmin`), navigate directly to `/super-admin/impersonate/stop`: confirm redirect to `/auth/logout` (unchanged edge case, owner never had this session field either).
6. Billing: log in as owner, confirm `/select-plan` and `/finance/billing` load. Log in as manager or employee, confirm both return 403.

- [ ] **Step 4: Commit**

```bash
git add routes/billingRoutes.js routes/superAdminRoutes.js
git commit -m "refactor(rbac): convert billing/super-admin routes to requirePermission, fix impersonate/stop guard gap"
```

---

### Task 5: Convert `routes/supplierRoutes.js`, `routes/transferRoutes.js` to `requirePermission`

**Files:**
- Modify: `routes/supplierRoutes.js` (full file)
- Modify: `routes/transferRoutes.js` (full file)

**Interfaces:**
- Consumes: `requirePermission(...permissions)` from Task 1.

- [ ] **Step 1: Rewrite `routes/supplierRoutes.js`**

```javascript
const express = require('express');
const router = express.Router();
const supplierController = require('../controllers/supplierController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

// Mount on /finance
router.get('/suppliers', isAuthenticated, requirePermission('suppliers.manage'), supplierController.getSuppliersPage);
router.post('/suppliers/add', isAuthenticated, requirePermission('suppliers.manage'), supplierController.addSupplier);
router.post('/suppliers/edit', isAuthenticated, requirePermission('suppliers.manage'), supplierController.editSupplier);
router.get('/suppliers/delete/:id', isAuthenticated, requirePermission('suppliers.manage'), supplierController.removeSupplier);
router.post('/suppliers/restock', isAuthenticated, requirePermission('suppliers.manage'), supplierController.processRestock);

module.exports = router;
```

- [ ] **Step 2: Rewrite `routes/transferRoutes.js`**

```javascript
const express = require('express');
const router = express.Router();
const transferController = require('../controllers/transferController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

// Mount on /finance
router.get('/transfers', isAuthenticated, requirePermission('transfers.manage'), transferController.getTransfersPage);
router.post('/transfers/add', isAuthenticated, requirePermission('transfers.manage'), transferController.executeTransfer);
router.post('/transfers/approve', isAuthenticated, requirePermission('transfers.manage'), transferController.approveTransfer);

module.exports = router;
```

- [ ] **Step 3: Manual verification**

1. Owner and manager: confirm `/finance/suppliers` and `/finance/transfers` both load.
2. Employee: confirm both return 403.
3. Owner: submit a restock (`POST /finance/suppliers/restock`) and a transfer (`POST /finance/transfers/add`) — confirm both succeed as before.

- [ ] **Step 4: Commit**

```bash
git add routes/supplierRoutes.js routes/transferRoutes.js
git commit -m "refactor(rbac): convert supplier/transfer routes to requirePermission"
```

---

### Task 6: Convert `routes/financeRoutes.js` to `requirePermission`

Largest route file — kept as its own task per the "test cycle per task" rule.

**Files:**
- Modify: `routes/financeRoutes.js` (full file)

**Interfaces:**
- Consumes: `requirePermission(...permissions)` from Task 1.
- Note: `router.get('/cashier', ...)` and `router.post('/income', ...)` currently have NO role restriction beyond `isAuthenticated` (open to all roles including employee — the cashier/kasir flow). These map to `finance.cashier`, which all three non-super-admin roles hold, so `requirePermission('finance.cashier')` preserves the exact "everyone logged in" behavior for these two routes without weakening or changing it.

- [ ] **Step 1: Rewrite `routes/financeRoutes.js`**

```javascript
const express = require('express');
const router = express.Router();
const financeController = require('../controllers/financeController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

// Alamat: http://localhost:3000/finance/dashboard
router.get('/dashboard', isAuthenticated, requirePermission('finance.view'), financeController.getDashboardPage);

// Alamat: http://localhost:3000/finance/cashier
router.get('/cashier', isAuthenticated, requirePermission('finance.cashier'), financeController.getCashierPage);

// Alamat: http://localhost:3000/finance
router.get('/', isAuthenticated, requirePermission('finance.view'), financeController.getFinancePage);

// Jalur Aksi Form Input
router.post('/product/add', isAuthenticated, requirePermission('finance.manage'), financeController.createProduct);
router.post('/income', isAuthenticated, requirePermission('finance.cashier'), financeController.addIncome); // Cashier sales allowed for all
router.post('/expense', isAuthenticated, requirePermission('finance.manage'), financeController.addExpense);

// Jalur Log & Excel
router.get('/logs', isAuthenticated, requirePermission('finance.view'), financeController.getLogsPage);
router.get('/export/excel', isAuthenticated, requirePermission('finance.view'), financeController.exportExcel);

// Jalur CRUD Karyawan (Alamat: http://localhost:3000/finance/employees)
router.get('/employees', isAuthenticated, requirePermission('finance.manage'), financeController.getEmployeePage);
router.post('/employees/add', isAuthenticated, requirePermission('finance.manage'), financeController.addEmployee);
router.post('/employees/edit', isAuthenticated, requirePermission('finance.manage'), financeController.editEmployee);
router.get('/employees/delete/:id', isAuthenticated, requirePermission('finance.manage'), financeController.removeEmployee);
router.post('/salary/pay', isAuthenticated, requirePermission('finance.manage'), financeController.processSalary);

// Jalur CRUD Produk Gudang & Biaya Operasional
router.post('/product/edit', isAuthenticated, requirePermission('finance.manage'), financeController.editProduct);
router.get('/product/delete/:id', isAuthenticated, requirePermission('finance.manage'), financeController.removeProduct);
router.post('/expense/edit', isAuthenticated, requirePermission('finance.manage'), financeController.editExpense);
router.get('/expense/delete/:id', isAuthenticated, requirePermission('finance.manage'), financeController.removeExpense);

// Tiket Bantuan / Dukungan Teknis Klien
router.get('/support', isAuthenticated, requirePermission('finance.manage'), financeController.getSupportPage);
router.post('/support/add', isAuthenticated, requirePermission('finance.manage'), financeController.postAddSupportTicket);

// Manajemen Retur Unit & Refund
router.get('/returns', isAuthenticated, requirePermission('finance.manage'), financeController.getReturnsPage);
router.post('/returns/process', isAuthenticated, requirePermission('finance.manage'), financeController.processReturn);

module.exports = router;
```

- [ ] **Step 2: Manual verification**

1. Owner and manager: confirm `/finance/dashboard`, `/finance`, `/finance/logs`, `/finance/export/excel`, `/finance/employees`, `/finance/support`, `/finance/returns` all load; confirm product/expense/employee add/edit/delete and salary pay all still work.
2. Employee: confirm `/finance/cashier` loads and `POST /finance/income` (a cashier sale) succeeds; confirm all other `/finance/*` routes above return 403.
3. Re-run the full cashier checkout flow as employee end-to-end (add to cart, submit sale) to confirm nothing in the request pipeline broke.

- [ ] **Step 3: Commit**

```bash
git add routes/financeRoutes.js
git commit -m "refactor(rbac): convert finance routes to requirePermission"
```

---

### Task 7: Remove dead code and redundant controller-level role checks

**Files:**
- Modify: `middleware/authMiddleware.js` (delete `isOwner`, `isOwnerOrManager`)
- Modify: `controllers/branchController.js` (remove redundant checks in `getBranches`, `createBranch`, `editBranch`, `removeBranch`)
- Modify: `controllers/userController.js` (remove redundant checks in `getUsers`, `createUser`, `editUser`, `changePassword`, `removeUser`)

**Interfaces:**
- Consumes: nothing new. This task only deletes code now proven unreachable because route-level `requirePermission` (Task 3) already blocks unauthorized roles before the controller runs.

- [ ] **Step 1: Delete `isOwner` and `isOwnerOrManager` from `middleware/authMiddleware.js`**

Remove this entire block (currently lines 28-62 in the original file, right after `isGuest` and before `hasRole`):

```javascript
/**
 * isOwner — Hanya owner yang boleh akses.
 * Render halaman 403 jika bukan owner.
 */
exports.isOwner = (req, res, next) => {
    if (req.session && req.session.userRole === 'owner') {
        return next();
    }
    return res.status(403).render('error', {
        code: '403',
        title: 'Akses Ditolak',
        message: 'Halaman ini hanya dapat diakses oleh Pemilik Usaha (Owner). Hubungi administrator jika Anda merasa ini adalah kesalahan.',
        backUrl: '/',
        backLabel: 'Kembali ke Dasbor'
    });
};

/**
 * isOwnerOrManager — Owner dan Manager boleh akses.
 */
exports.isOwnerOrManager = (req, res, next) => {
    const allowed = ['owner', 'manager'];
    if (req.session && allowed.includes(req.session.userRole)) {
        return next();
    }
    return res.status(403).render('error', {
        code: '403',
        title: 'Akses Ditolak',
        message: 'Halaman ini hanya dapat diakses oleh Owner atau Manager. Anda tidak memiliki wewenang yang cukup.',
        backUrl: '/',
        backLabel: 'Kembali ke Dasbor'
    });
};
```

(Confirmed dead: neither symbol is imported anywhere outside this file — verified across all `routes/*.js` and `controllers/*.js`.)

- [ ] **Step 2: Remove redundant check in `controllers/branchController.js:getBranches`**

Before:
```javascript
exports.getBranches = async (req, res) => {
    try {
        // Owner and Manager can view branches list
        if (req.session.userRole === 'employee') {
            return res.status(403).send('Akses ditolak: Karyawan tidak memiliki wewenang untuk melihat jaringan cabang.');
        }
        const branches = await Branch.getAll(req.session.companyId) || [];
        res.render('branches', { branches });
    } catch (error) {
        res.status(500).send(error.message);
    }
};
```

After:
```javascript
exports.getBranches = async (req, res) => {
    try {
        const branches = await Branch.getAll(req.session.companyId) || [];
        res.render('branches', { branches });
    } catch (error) {
        res.status(500).send(error.message);
    }
};
```

- [ ] **Step 3: Remove redundant checks in `controllers/branchController.js:createBranch/editBranch/removeBranch`**

In each of the three functions, remove the leading block:
```javascript
        if (req.session.userRole !== 'owner') {
            return res.status(403).send('Akses ditolak: Hanya Owner yang dapat meresmikan cabang baru.');
        }
```
(and its two siblings with the equivalent Indonesian messages for edit/delete — "memperbarui informasi cabang" / "menghapus cabang toko") — each is the first statement inside its function's `try` block. After removal, `createBranch` starts directly with `const { name, location } = req.body;`, `editBranch` starts directly with `const { id, name, location } = req.body;`, and `removeBranch` starts directly with `const { id } = req.params;`.

- [ ] **Step 4: Remove redundant checks in `controllers/userController.js` (all 5 methods)**

In `getUsers`, `createUser`, `editUser`, `changePassword`, `removeUser`, remove the leading block in each:
```javascript
        if (req.session.userRole !== 'owner') {
            return res.status(403).send('Akses ditolak: Hanya pemilik toko yang dapat mengelola akun pengguna.'); // (or 'Akses ditolak.' in the other 4 methods)
        }
```
After removal, `getUsers` starts directly with `const companyId = req.session.companyId;`, `createUser` starts directly with `const { name, email, password, role, branch_id } = req.body;`, `editUser` starts directly with `const { id, name, email, role, branch_id } = req.body;`, `changePassword` starts directly with `const { id, new_password } = req.body;`, `removeUser` starts directly with `const { id } = req.params;`.

- [ ] **Step 5: Manual verification**

1. Confirm `grep -rn "isOwner\b\|isOwnerOrManager\b" --include=*.js .` (excluding `node_modules`) returns zero matches outside `middleware/authMiddleware.js`'s own deletion (i.e., zero matches total).
2. Re-run the same manual checks from Task 3 Step 4 (owner/manager/employee against `/branches`, `/auth/users`) — confirm identical results, now enforced purely at the route layer.
3. Start the app and exercise branch create/edit/delete and user create/edit/delete as owner — confirm all still work end-to-end (the removed checks were redundant, not the only guard).

- [ ] **Step 6: Commit**

```bash
git add middleware/authMiddleware.js controllers/branchController.js controllers/userController.js
git commit -m "refactor(rbac): remove dead isOwner/isOwnerOrManager and redundant controller role checks"
```

---

### Task 8: Migrate branch-scoping in `financeController.js` to `utils/scope.js` helpers

**Files:**
- Modify: `controllers/financeController.js` (14 call sites across `getDashboardPage`, `getFinancePage`, `createProduct`, `addIncome`, `addExpense`, `editProduct`, `removeProduct`, `editExpense`, `removeExpense`, `getEmployeePage`, `addEmployee`, `editEmployee`, `removeEmployee`, `processSalary`, `getReturnsPage`, `processReturn`)

**Interfaces:**
- Consumes: `getEffectiveBranchId(req)`, `assertBranchOwnership(db, branchId, companyId)` from Task 2.

- [ ] **Step 1: Add the import**

At the top of `controllers/financeController.js`, alongside the existing requires:
```javascript
const Finance = require('../models/financeModel');
const Branch = require('../models/branchModel');
const ExcelJS = require('exceljs');
const db = require('../config/db');
const AuditLog = require('../models/auditModel');
const bcrypt = require('bcryptjs');
const { getEffectiveBranchId, assertBranchOwnership } = require('../utils/scope');
```

- [ ] **Step 2: `getDashboardPage` (lines 11-26)**

Before:
```javascript
        const userBranchId = req.session.branchId;
        const companyId = req.session.companyId;
        
        let branchId = req.query.branch_id || null;
        if (userRole === 'manager') {
            branchId = userBranchId;
        } else if (branchId === 'all' || branchId === '') {
            branchId = null;
        }
```

After:
```javascript
        const companyId = req.session.companyId;
        const effectiveBranchId = getEffectiveBranchId(req);

        let branchId = effectiveBranchId;
        if (effectiveBranchId === null) {
            const requested = req.query.branch_id || null;
            branchId = (requested === 'all' || requested === '') ? null : requested;
        }
```

(`userRole` on line 13 and `userBranchId`, now unused by this block, remain declared since `userRole` is still read later in this same function at `res.redirect(req.session.userRole === 'employee' ? ...)`-style branches elsewhere in the file — but within `getDashboardPage` specifically, check for other uses of `userBranchId`; it is not used elsewhere in this function, so it may be deleted. `userRole` IS still referenced by `showWelcome` logic above it — leave the `const userRole = req.session.userRole;` declaration on line 13 untouched.)

- [ ] **Step 3: `getFinancePage` (lines 173-195)**

Before:
```javascript
exports.getFinancePage = async (req, res) => {
    try {
        const branchId = req.session.branchId || null;
        const companyId = req.session.companyId;

        let branches = [];
        if (req.session.userRole === 'owner') {
            branches = await Branch.getAll(companyId) || [];
        } else {
            const allBranches = await Branch.getAll(companyId) || [];
            branches = allBranches.filter(b => b.id === req.session.branchId);
        }
```

After:
```javascript
exports.getFinancePage = async (req, res) => {
    try {
        const companyId = req.session.companyId;
        const effectiveBranchId = getEffectiveBranchId(req);
        const branchId = effectiveBranchId;

        let branches = [];
        if (effectiveBranchId === null) {
            branches = await Branch.getAll(companyId) || [];
        } else {
            const allBranches = await Branch.getAll(companyId) || [];
            branches = allBranches.filter(b => b.id === effectiveBranchId);
        }
```

- [ ] **Step 4: `createProduct` (lines 200-223) — add ownership assertion**

Before:
```javascript
        let { branch_id, model_name, variant, cost_price, selling_price, stock } = req.body;
        const companyId = req.session.companyId;

        if (req.session.userRole !== 'owner') {
            branch_id = req.session.branchId;
        }

        // Validasi Margin Laba Negatif
        if (parseFloat(selling_price) < parseFloat(cost_price)) {
            return res.status(400).send('Gagal: Harga jual toko tidak boleh lebih rendah dari harga modal beli.');
        }

        // Security check: Verify branch belongs to the company
        const [branchCheck] = await db.query(
            'SELECT id FROM branches WHERE id = ? AND company_id = ?',
            [branch_id, companyId]
        );
        if (branchCheck.length === 0) {
            return res.status(403).send('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }
```

After:
```javascript
        let { branch_id, model_name, variant, cost_price, selling_price, stock } = req.body;
        const companyId = req.session.companyId;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }

        // Validasi Margin Laba Negatif
        if (parseFloat(selling_price) < parseFloat(cost_price)) {
            return res.status(400).send('Gagal: Harga jual toko tidak boleh lebih rendah dari harga modal beli.');
        }

        // Security check: Verify branch belongs to the company
        if (!(await assertBranchOwnership(db, branch_id, companyId))) {
            return res.status(403).send('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }
```

- [ ] **Step 5: `addIncome` (lines 242-374) — uses transactional `connection`, not `db`**

Before:
```javascript
        let { branch_id, employee_id, cart_data } = req.body;
        const companyId = req.session.companyId;

        if (req.session.userRole !== 'owner') {
            branch_id = req.session.branchId;
        }

        // Security check: Verify branch belongs to the company
        const [branchCheck] = await connection.query(
            'SELECT id FROM branches WHERE id = ? AND company_id = ?',
            [branch_id, companyId]
        );
        if (branchCheck.length === 0) {
            throw new Error('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }
```

After:
```javascript
        let { branch_id, employee_id, cart_data } = req.body;
        const companyId = req.session.companyId;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }

        // Security check: Verify branch belongs to the company
        if (!(await assertBranchOwnership(connection, branch_id, companyId))) {
            throw new Error('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }
```

(`assertBranchOwnership` accepts any object with `.query()` — the transactional `connection` from `db.getConnection()` satisfies this, same as `db` itself.)

- [ ] **Step 6: `addExpense` (lines 376-411)**

Before:
```javascript
        let { branch_id, category, amount, description } = req.body;
        const companyId = req.session.companyId;

        if (req.session.userRole !== 'owner') {
            branch_id = req.session.branchId;
        }

        // Security check: Verify branch belongs to the company
        const [branchCheck] = await db.query(
            'SELECT id FROM branches WHERE id = ? AND company_id = ?',
            [branch_id, companyId]
        );
        if (branchCheck.length === 0) {
            return res.status(403).send('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }
```

After:
```javascript
        let { branch_id, category, amount, description } = req.body;
        const companyId = req.session.companyId;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }

        // Security check: Verify branch belongs to the company
        if (!(await assertBranchOwnership(db, branch_id, companyId))) {
            return res.status(403).send('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }
```

- [ ] **Step 7: `editProduct` (line 426 ownership check)**

Before:
```javascript
        if (req.session.userRole !== 'owner' && prodRows[0].branch_id !== req.session.branchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk mengedit produk cabang lain.');
        }
```

After:
```javascript
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && prodRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk mengedit produk cabang lain.');
        }
```

- [ ] **Step 8: `removeProduct` (line 480 ownership check)**

Before:
```javascript
        if (req.session.userRole !== 'owner' && prodRows[0].branch_id !== req.session.branchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk menghapus produk cabang lain.');
        }
```

After:
```javascript
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && prodRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk menghapus produk cabang lain.');
        }
```

- [ ] **Step 9: `editExpense` (line 512 ownership check)**

Before:
```javascript
        if (req.session.userRole !== 'owner' && expRows[0].branch_id !== req.session.branchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk mengubah pengeluaran cabang lain.');
        }
```

After:
```javascript
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && expRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk mengubah pengeluaran cabang lain.');
        }
```

- [ ] **Step 10: `removeExpense` (line 559 ownership check)**

Before:
```javascript
        if (req.session.userRole !== 'owner' && expRows[0].branch_id !== req.session.branchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk menghapus pengeluaran cabang lain.');
        }
```

After:
```javascript
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && expRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk menghapus pengeluaran cabang lain.');
        }
```

- [ ] **Step 11: `getEmployeePage` (lines 587-595)**

Before:
```javascript
        let branches = [];
        if (req.session.userRole === 'owner') {
            branches = await Branch.getAll(companyId) || [];
        } else {
            const allBranches = await Branch.getAll(companyId) || [];
            branches = allBranches.filter(b => b.id === req.session.branchId);
        }
```

After:
```javascript
        const effectiveBranchId = getEffectiveBranchId(req);
        let branches = [];
        if (effectiveBranchId === null) {
            branches = await Branch.getAll(companyId) || [];
        } else {
            const allBranches = await Branch.getAll(companyId) || [];
            branches = allBranches.filter(b => b.id === effectiveBranchId);
        }
```

Note: this function's first line, `const branchId = req.session.branchId || null;`, stays as-is (it feeds `Finance.getEmployeesByBranch(companyId, branchId)` a couple lines later using the raw session value already equivalent to `getEffectiveBranchId` for manager/employee, and `null` for owner already matches `req.session.branchId || null` since owner's `branchId` is `null` in the session — no behavior change either way, so this specific line is left untouched to keep the diff minimal).

- [ ] **Step 12: `addEmployee` (lines 614-615)**

Before:
```javascript
        if (req.session.userRole !== 'owner') {
            branch_id = req.session.branchId;
        }
```

After:
```javascript
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }
```

- [ ] **Step 13: `editEmployee` (lines 682-687, combined ownership + override)**

Before:
```javascript
        if (req.session.userRole !== 'owner') {
            if (empRows[0].branch_id !== req.session.branchId) {
                return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk mengedit karyawan cabang lain.');
            }
            branch_id = req.session.branchId;
        }
```

After:
```javascript
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            if (empRows[0].branch_id !== effectiveBranchId) {
                return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk mengedit karyawan cabang lain.');
            }
            branch_id = effectiveBranchId;
        }
```

- [ ] **Step 14: `removeEmployee` (line 726 ownership check)**

Before:
```javascript
        if (req.session.userRole !== 'owner' && empRows[0].branch_id !== req.session.branchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk menghapus karyawan cabang lain.');
        }
```

After:
```javascript
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && empRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk menghapus karyawan cabang lain.');
        }
```

- [ ] **Step 15: `processSalary` (line 761 ownership check)**

Before:
```javascript
        if (req.session.userRole !== 'owner' && empRows[0].branch_id !== req.session.branchId) {
            throw new Error('Akses ditolak: Anda tidak memiliki wewenang untuk memproses gaji karyawan cabang lain.');
        }
```

After:
```javascript
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && empRows[0].branch_id !== effectiveBranchId) {
            throw new Error('Akses ditolak: Anda tidak memiliki wewenang untuk memproses gaji karyawan cabang lain.');
        }
```

- [ ] **Step 16: `getReturnsPage` (lines 1033-1069) — truthy-guard variant, preserve exactly**

Before:
```javascript
exports.getReturnsPage = async (req, res) => {
    try {
        const companyId = req.session.companyId;
        const branchId = req.session.branchId || null;
        const userRole = req.session.userRole;

        // Fetch sold items (items with Sold status) - Filtered by branch for manager
        let soldItemsQuery = `
            SELECT pi.imei, p.model_name, p.variant, i.invoice_number, i.transaction_date
            FROM product_items pi
            JOIN products p ON pi.product_id = p.id
            JOIN incomes i ON pi.income_id = i.id
            WHERE pi.status = 'Sold' AND p.company_id = ?
        `;
        const soldParams = [companyId];
        if (userRole === 'manager' && branchId) {
            soldItemsQuery += ' AND p.branch_id = ?';
            soldParams.push(branchId);
        }
        soldItemsQuery += ' ORDER BY i.transaction_date DESC';
        const [soldItems] = await db.query(soldItemsQuery, soldParams);

        // Fetch return logs (negative quantities or REFUND- invoices) - Filtered by branch for manager
        let returnLogsQuery = `
            SELECT i.*, p.model_name, p.variant, b.name as branch_name
            FROM incomes i
            JOIN products p ON i.product_id = p.id
            JOIN branches b ON i.branch_id = b.id
            WHERE i.company_id = ? AND (i.quantity < 0 OR i.invoice_number LIKE 'REFUND-%')
        `;
        const returnParams = [companyId];
        if (userRole === 'manager' && branchId) {
            returnLogsQuery += ' AND i.branch_id = ?';
            returnParams.push(branchId);
        }
```

After (replace `userRole === 'manager' && branchId` with `effectiveBranchId` truthy-checked — this preserves the exact original semantics: employees can never reach this route per the route guard, so the only role that can have a non-null `effectiveBranchId` here is manager, and the original code's `branchId` was already just `req.session.branchId || null`, i.e. falsy-guarded the same way):

```javascript
exports.getReturnsPage = async (req, res) => {
    try {
        const companyId = req.session.companyId;
        const effectiveBranchId = getEffectiveBranchId(req);

        // Fetch sold items (items with Sold status) - Filtered by branch for manager
        let soldItemsQuery = `
            SELECT pi.imei, p.model_name, p.variant, i.invoice_number, i.transaction_date
            FROM product_items pi
            JOIN products p ON pi.product_id = p.id
            JOIN incomes i ON pi.income_id = i.id
            WHERE pi.status = 'Sold' AND p.company_id = ?
        `;
        const soldParams = [companyId];
        if (effectiveBranchId) {
            soldItemsQuery += ' AND p.branch_id = ?';
            soldParams.push(effectiveBranchId);
        }
        soldItemsQuery += ' ORDER BY i.transaction_date DESC';
        const [soldItems] = await db.query(soldItemsQuery, soldParams);

        // Fetch return logs (negative quantities or REFUND- invoices) - Filtered by branch for manager
        let returnLogsQuery = `
            SELECT i.*, p.model_name, p.variant, b.name as branch_name
            FROM incomes i
            JOIN products p ON i.product_id = p.id
            JOIN branches b ON i.branch_id = b.id
            WHERE i.company_id = ? AND (i.quantity < 0 OR i.invoice_number LIKE 'REFUND-%')
        `;
        const returnParams = [companyId];
        if (effectiveBranchId) {
            returnLogsQuery += ' AND i.branch_id = ?';
            returnParams.push(effectiveBranchId);
        }
```

Leave the rest of `getReturnsPage` (query execution, `res.render('finance/returns', {...})` with its own inline `user: {...role, branchId: req.session.branchId}` object) untouched — that `user` object passed to the view is unrelated to the query-scoping logic just changed.

- [ ] **Step 17: `processReturn` (line 1109 truthy-guard variant, preserve exactly)**

Before:
```javascript
        // Keamanan: Manajer hanya boleh memproses retur barang dari cabang mereka sendiri
        if (req.session.userRole === 'manager' && req.session.branchId && parseInt(item.branch_id) !== parseInt(req.session.branchId)) {
            throw new Error('Akses ditolak: Anda tidak memiliki wewenang untuk memproses retur barang cabang ruko lain.');
        }
```

After:
```javascript
        // Keamanan: Manajer hanya boleh memproses retur barang dari cabang mereka sendiri
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId && parseInt(item.branch_id) !== parseInt(effectiveBranchId)) {
            throw new Error('Akses ditolak: Anda tidak memiliki wewenang untuk memproses retur barang cabang ruko lain.');
        }
```

- [ ] **Step 18: Manual verification**

1. As owner: confirm dashboard branch filter dropdown still works (all branches selectable, `?branch_id=all` shows aggregate).
2. As manager (branch Aceh): confirm dashboard, finance page, employee page, returns page all show ONLY Aceh's data; confirm they cannot edit/delete a product, expense, or employee belonging to Medan branch (expect 403 if IDs are crafted manually via curl).
3. As manager: create a product, add income (sale), add expense, add employee, process a return — all should silently force `branch_id` to their own branch regardless of what's submitted.
4. As owner: perform the same actions but explicitly choosing a different branch — confirm the chosen branch is respected (owner is never overridden).
5. Confirm `node -e "require('./controllers/financeController.js')"` doesn't throw (syntax/require sanity check).

- [ ] **Step 19: Commit**

```bash
git add controllers/financeController.js
git commit -m "refactor(rbac): migrate financeController branch-scoping to utils/scope.js helpers"
```

---

### Task 9: Migrate branch-scoping in `supplierController.js` and `transferController.js` to `utils/scope.js` helpers

**Files:**
- Modify: `controllers/supplierController.js` (2 call sites: `getSuppliersPage`, `processRestock`)
- Modify: `controllers/transferController.js` (2 call sites: `executeTransfer`, `approveTransfer`)

**Interfaces:**
- Consumes: `getEffectiveBranchId(req)`, `assertBranchOwnership(db, branchId, companyId)` from Task 2.

- [ ] **Step 1: Add the import to `controllers/supplierController.js`**

```javascript
const Supplier = require('../models/supplierModel');
const Branch = require('../models/branchModel');
const Finance = require('../models/financeModel');
const db = require('../config/db');
const { getEffectiveBranchId, assertBranchOwnership } = require('../utils/scope');
```

- [ ] **Step 2: `getSuppliersPage` (lines 16-20)**

Before:
```javascript
        let branches = [];
        if (req.session.userRole === 'owner') {
            branches = await Branch.getAll(companyId) || [];
        } else {
            const allBranches = await Branch.getAll(companyId) || [];
            branches = allBranches.filter(b => b.id === req.session.branchId);
        }
```

After:
```javascript
        const effectiveBranchId = getEffectiveBranchId(req);
        let branches = [];
        if (effectiveBranchId === null) {
            branches = await Branch.getAll(companyId) || [];
        } else {
            const allBranches = await Branch.getAll(companyId) || [];
            branches = allBranches.filter(b => b.id === effectiveBranchId);
        }
```

- [ ] **Step 3: `processRestock` (lines 85-87 override + security check further down)**

Before:
```javascript
        const userRole = req.session.userRole;
        const userBranchId = req.session.branchId;
        const companyId = req.session.companyId;
        const AuditLog = require('../models/auditModel');
        
        let { branch_id, product_id, supplier_id, quantity, cost_price, imeis } = req.body;
        
        if (userRole !== 'owner') {
            branch_id = userBranchId;
        }

        // Security check: Verify that branch belongs to this company
        const [branchCheck] = await connection.query(
            'SELECT id FROM branches WHERE id = ? AND company_id = ?',
            [branch_id, companyId]
        );
        if (branchCheck.length === 0) {
            throw new Error('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }
```

After:
```javascript
        const userRole = req.session.userRole;
        const companyId = req.session.companyId;
        const AuditLog = require('../models/auditModel');
        
        let { branch_id, product_id, supplier_id, quantity, cost_price, imeis } = req.body;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }

        // Security check: Verify that branch belongs to this company
        if (!(await assertBranchOwnership(connection, branch_id, companyId))) {
            throw new Error('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }
```

`userRole` stays declared and is still read later in this same function at the unrelated `if (userRole === 'super_admin') { isEnterprise = true; }` Enterprise IMEI-tracking feature-flag check (line 123 in the original file) — that check is explicitly out of scope for this branch-scoping migration and is left completely untouched.

- [ ] **Step 4: Add the import to `controllers/transferController.js`**

```javascript
const Transfer = require('../models/transferModel');
const Branch = require('../models/branchModel');
const Finance = require('../models/financeModel');
const db = require('../config/db');
const AuditLog = require('../models/auditModel');
const { getEffectiveBranchId } = require('../utils/scope');
```

(`assertBranchOwnership` is not needed here — `executeTransfer`'s existing security check queries `products`/`branches` with its own logic already, not a direct call to the ownership-check pattern; only `getEffectiveBranchId` is used in this file.)

- [ ] **Step 5: `executeTransfer` (lines 36-44)**

Before:
```javascript
        const userRole = req.session.userRole;
        const userBranchId = req.session.branchId;
        const companyId = req.session.companyId;

        let { product_id, from_branch_id, to_branch_id, quantity } = req.body;

        if (userRole !== 'owner') {
            from_branch_id = userBranchId;
        }
```

After:
```javascript
        const companyId = req.session.companyId;

        let { product_id, from_branch_id, to_branch_id, quantity } = req.body;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            from_branch_id = effectiveBranchId;
        }
```

(`userRole` and `userBranchId` are not referenced anywhere else in `executeTransfer` — confirmed by re-reading the full function body — so both declarations are safely removed along with the block they fed.)

- [ ] **Step 6: `approveTransfer` (lines 98-99, 112)**

Before:
```javascript
        const { id } = req.body;
        const userRole = req.session.userRole;
        const userBranchId = req.session.branchId;
        const companyId = req.session.companyId;

        // 1. Ambil detail transfer
        const [rows] = await connection.query('SELECT * FROM stock_transfers WHERE id = ? AND company_id = ?', [id, companyId]);
        if (rows.length === 0) throw new Error('Transfer tidak ditemukan.');
        
        const transfer = rows[0];
        if (transfer.status !== 'In Transit') {
            throw new Error('Transfer sudah selesai diproses sebelumnya.');
        }

        // Keamanan: Hanya manager cabang tujuan atau owner yang boleh menyetujui
        if (userRole !== 'owner' && parseInt(transfer.to_branch_id) !== parseInt(userBranchId)) {
            throw new Error('Akses ditolak: Hanya cabang tujuan yang dapat menyetujui penerimaan barang ini.');
        }
```

After:
```javascript
        const { id } = req.body;
        const companyId = req.session.companyId;

        // 1. Ambil detail transfer
        const [rows] = await connection.query('SELECT * FROM stock_transfers WHERE id = ? AND company_id = ?', [id, companyId]);
        if (rows.length === 0) throw new Error('Transfer tidak ditemukan.');
        
        const transfer = rows[0];
        if (transfer.status !== 'In Transit') {
            throw new Error('Transfer sudah selesai diproses sebelumnya.');
        }

        // Keamanan: Hanya manager cabang tujuan atau owner yang boleh menyetujui
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && parseInt(transfer.to_branch_id) !== parseInt(effectiveBranchId)) {
            throw new Error('Akses ditolak: Hanya cabang tujuan yang dapat menyetujui penerimaan barang ini.');
        }
```

- [ ] **Step 7: Manual verification**

1. As manager (Aceh): confirm `/finance/suppliers` shows only Aceh; submitting a restock always writes to Aceh regardless of any tampered `branch_id` in the POST body.
2. As manager (Aceh): attempt `approveTransfer` on a transfer whose `to_branch_id` is Medan — expect the thrown error (403-equivalent failure response), same as before.
3. As manager (Medan): approve a transfer whose `to_branch_id` is Medan — expect success.
4. As owner: perform a restock choosing any branch, and approve any In-Transit transfer regardless of destination — expect both to succeed (owner unrestricted, unchanged).
5. `node -e "require('./controllers/supplierController.js'); require('./controllers/transferController.js')"` — confirm no throw.

- [ ] **Step 8: Commit**

```bash
git add controllers/supplierController.js controllers/transferController.js
git commit -m "refactor(rbac): migrate supplier/transfer controller branch-scoping to utils/scope.js helpers"
```

---

### Task 10: Migrate genuine permission-gate view checks to `can()`

Only touches checks that map 1:1 to a permission matrix entry. Branch-scope/UI-variant checks (documented per file below) are explicitly left unchanged.

**Files:**
- Modify: `views/layouts/header.ejs` (4 checks: lines 50, 108, 184, 366, 384 — 5 total occurrences across super_admin/users.manage/billing.manage)
- Modify: `views/branches.ejs` (4 checks: lines 21, 48, 82, 105)
- Modify: `views/finance.ejs` (6 checks: lines 15, 137, 142, 155, 164, 180)
- Modify: `views/audit.ejs` (3 checks: lines 32, 45, 73)
- Modify: `views/lockscreen.ejs` (1 check: line 100)

**Interfaces:**
- Consumes: `res.locals.can(permission)` from Task 1, available automatically in every EJS template (no import needed).
- Left unchanged (do NOT touch, confirmed branch-scope/UI-variant or descriptive checks): `views/layouts/footer.ejs:149` (descriptive copy), `views/dashboard.ejs:19` (branch-selector UI), `views/finance.ejs:36,91` (branch-selector-vs-readonly UI variant, distinct from the `!== 'employee'` checks being migrated in this same file), `views/transfers.ejs:46,68,115` (branch-selector UI + branch-id comparison logic), `views/suppliers.ejs:79` (branch-selector UI).

- [ ] **Step 1: `views/layouts/header.ejs` line 50 — super_admin menu switch**

Before:
```html
                <% if (typeof user !== 'undefined' && user.role === 'super_admin') { %>
```

After:
```html
                <% if (typeof user !== 'undefined' && can('super_admin.dashboard')) { %>
```

- [ ] **Step 2: `views/layouts/header.ejs` line 108 — owner/manager vs employee menu branch**

Before:
```html
                <% } else if (typeof user !== 'undefined' && user.role !== 'employee') { %>
```

After:
```html
                <% } else if (typeof user !== 'undefined' && can('finance.view')) { %>
```

(`finance.view` is held by owner and manager only, exactly matching the original `role !== 'employee'` condition in this branch — since the preceding `if` already excludes `super_admin`, and `employee` never has `finance.view`, this is behaviorally identical.)

- [ ] **Step 3: `views/layouts/header.ejs` line 184 — "Manajemen Akun" nav (owner only)**

Before:
```html
                    <% if (typeof user !== 'undefined' && user.role === 'owner') { %>
```

After:
```html
                    <% if (typeof user !== 'undefined' && can('users.manage')) { %>
```

- [ ] **Step 4: `views/layouts/header.ejs` lines 366 and 384 — "Buka Billing"/"Perpanjang" buttons (owner only)**

Both occurrences, before:
```html
                    <% if (typeof user !== 'undefined' && user.role === 'owner') { %>
```

Both occurrences, after:
```html
                    <% if (typeof user !== 'undefined' && can('billing.manage')) { %>
```

- [ ] **Step 5: `views/branches.ejs` — 4 occurrences of `user.role === 'owner'` gating add/edit/delete UI**

Lines 21, 105 (both wrap the "Tambah Cabang Baru" form / edit modal):
Before: `<% if (user.role === 'owner') { %>`
After: `<% if (can('branches.manage')) { %>`

Line 48 (column-span class):
Before: `<div class="<%= user.role === 'owner' ? 'lg:col-span-2' : 'lg:col-span-3' %>">`
After: `<div class="<%= can('branches.manage') ? 'lg:col-span-2' : 'lg:col-span-3' %>">`

Line 82 (edit/delete buttons per branch row):
Before: `<% if (user.role === 'owner') { %>`
After: `<% if (can('branches.manage')) { %>`

- [ ] **Step 6: `views/finance.ejs` — 6 occurrences of `user.role !== 'employee'`**

Lines 15, 137, 142, 155, 164, 180 — all gate cost-price visibility / edit-delete buttons / the entire expenses table (a `finance.manage` concern, not `finance.view`, since `finance.manage` is what distinguishes owner+manager from employee in the matrix, and employee never reaches this page at all per the route guard — but the check exists defensively in the view). All 6, before:
```html
<% if (user.role !== 'employee') { %>
```
All 6, after:
```html
<% if (can('finance.manage')) { %>
```

Leave lines 36 and 91 (`user.role === 'owner'`, branch-selector dropdown vs read-only input) completely untouched — these are branch-scope UI variants, not permission gates.

- [ ] **Step 7: `views/audit.ejs` — 3 occurrences of `user.role === 'super_admin'`**

Lines 32, 45, 73 — before (each occurrence):
```html
<% if (user.role === 'super_admin') { %>
```
After (each occurrence):
```html
<% if (can('super_admin.dashboard')) { %>
```

Line 45's ternary form specifically:
Before: `<td colspan="<%= user.role === 'super_admin' ? 7 : 6 %>" ...>`
After: `<td colspan="<%= can('super_admin.dashboard') ? 7 : 6 %>" ...>`

- [ ] **Step 8: `views/lockscreen.ejs` line 100**

Before:
```html
            <% if (typeof user !== 'undefined' && user && user.role === 'owner') { %>
```

After:
```html
            <% if (typeof user !== 'undefined' && user && can('billing.manage')) { %>
```

Note: `lockscreen.ejs` is rendered directly by `middleware/subscriptionMiddleware.js` via `res.render('lockscreen', { reason, companyName, user: {...} })` — it does NOT go through the normal Global Locals middleware chain in `app.js` for this particular render call, since it's rendered mid-request from a different middleware with its own explicit locals object. Verify `res.locals.can` is still available in this render (it is, since Express merges `res.locals` set earlier in the chain with the object passed to `res.render()`, and `subscriptionMiddleware` runs after the Global Locals block in `app.js`'s middleware order — confirmed by reading `app.js`'s middleware registration order, where `app.use(subscriptionMiddleware)` appears immediately after the Global Locals `app.use` block).

- [ ] **Step 9: Manual verification**

1. As super_admin: confirm sidebar shows the Super Admin menu (unchanged); as owner/manager: confirm sidebar shows Owner/Manager menu with "Manajemen Akun" only for owner, "Buka Billing"/"Perpanjang" only for owner; as employee: confirm cashier-only menu.
2. As owner: confirm `/branches` shows add/edit/delete controls; as manager: confirm `/branches` shows the list without add/edit/delete controls (view-only).
3. As manager: confirm `/finance` hides cost-price column and edit/delete buttons and the entire expenses table (same as before, since employee never reaches `/finance` and manager has `finance.manage`) — wait, re-check: manager DOES have `finance.manage`, so manager should SEE the cost-price/edit/delete/expenses — only employee (who can't reach `/finance` anyway per route guard) would have been hidden. Since this page is unreachable by employee, this check is effectively dead UI defense — confirm rendering is visually identical to pre-refactor for owner and manager (both see everything).
4. As owner: confirm `/auth/audit-logs` shows the Tenant/Perusahaan column; log in as owner (not super_admin) and confirm it's hidden (owner doesn't have `super_admin.dashboard`).
5. Trigger a locked/suspended company scenario (or inspect via super-admin suspending a test company) and confirm the lockscreen "Hubungi Admin"/"Buka Panel Billing" button still shows for owner and is hidden for manager/employee.

- [ ] **Step 10: Commit**

```bash
git add views/layouts/header.ejs views/branches.ejs views/finance.ejs views/audit.ejs views/lockscreen.ejs
git commit -m "refactor(rbac): migrate genuine permission-gate view checks to can() helper"
```

---

### Task 11: Full end-to-end manual verification across all 4 roles

**Files:** none (verification-only task; no code changes)

**Interfaces:** none — this task exercises the complete system built by Tasks 1-10.

- [ ] **Step 1: Prepare demo data**

Run the seed script (only if the demo database is not already seeded):
```bash
node seed-saas.js
```
This creates: super_admin (`super@ifinance.com` / `super123`), owner (`owner@iphonepro.com` / `owner123`), manager Aceh (`manager.aceh@iphonepro.com` / `manager123`), manager Medan (`manager.medan@iphonepro.com` / `manager123`), kasir Aceh (`kasir.aceh@iphonepro.com` / `kasir123`), kasir Medan (`kasir.medan@iphonepro.com` / `kasir123`), all under one company with 3 branches (Banda Aceh, Medan, Pekanbaru).

- [ ] **Step 2: Start the app**

```bash
npm start
```
Expected: console prints `✅ iFinance Pro berjalan di http://localhost:3000` with no error stack traces.

- [ ] **Step 3: Owner full pass**

Log in as `owner@iphonepro.com`. Visit and confirm 200/renders-correctly for: `/`, `/finance/cashier`, `/finance`, `/finance/dashboard`, `/branches`, `/finance/suppliers`, `/finance/transfers`, `/finance/returns`, `/finance/employees`, `/finance/logs`, `/auth/users`, `/finance/billing`, `/auth/audit-logs`. Confirm add/edit/delete works for branches, users, products, expenses, employees, suppliers; confirm a transfer + approval round-trip works; confirm a sale (income) + return round-trip works.

- [ ] **Step 4: Manager full pass (Aceh)**

Log in as `manager.aceh@iphonepro.com`. Confirm 200 for: `/`, `/finance/cashier`, `/finance`, `/finance/dashboard`, `/branches` (view-only), `/finance/suppliers`, `/finance/transfers`, `/finance/returns`, `/finance/employees`, `/finance/logs`. Confirm 403 for: `/auth/users`, `/finance/billing`, `/auth/audit-logs`, `/super-admin/dashboard`. Confirm every create/edit action (product, expense, employee, restock, transfer) is silently forced to Aceh branch regardless of any submitted `branch_id`. Confirm attempting to edit/delete a Medan-branch product/expense/employee (by manually crafting the URL/ID) returns 403.

- [ ] **Step 5: Employee/kasir full pass (Aceh)**

Log in as `kasir.aceh@iphonepro.com`. Confirm 200 for: `/`, `/finance/cashier`. Confirm 403 for: `/finance`, `/finance/dashboard`, `/branches`, `/finance/suppliers`, `/finance/transfers`, `/finance/returns`, `/finance/employees`, `/finance/logs`, `/auth/users`, `/finance/billing`, `/auth/audit-logs`. Confirm a cashier sale (`POST /finance/income`) succeeds and is recorded under Aceh branch.

- [ ] **Step 6: Super admin full pass**

Log in as `super@ifinance.com`. Confirm 200 for all `/super-admin/*` routes (via the scoped `super_admin.*` namespace bypass in `hasPermission()`). Confirm 200 for `/auth/audit-logs` (via the explicit `ROLE_PERMISSIONS.super_admin = ['audit.view']` grant — matches pre-refactor behavior, since `routes/auditRoutes.js` used `hasRole(['owner', 'super_admin'])`). Confirm 403 for `/finance/*`, `/branches`, `/auth/users`, `/finance/billing` — these routes require tenant-scoped permissions (`finance.view`, `branches.view`, `users.manage`, `billing.manage`) that are not in the `super_admin.*` namespace and have no `super_admin` entry in `ROLE_PERMISSIONS`, so `hasPermission` denies them by default. This matches pre-refactor behavior exactly: `hasRole(['owner','manager'])` etc. never included `super_admin`, so super_admin only reaches tenant data via impersonation (at which point `req.session.userRole` becomes the impersonated owner's role). There is no remaining ambiguity here — this is the confirmed, intended design.

- [ ] **Step 7: Audit log verification**

As owner, visit `/auth/audit-logs` and confirm: (a) all normal actions from Steps 3-6 (Branch Created, Product Created, Sales Transaction, etc.) appear as before, (b) every 403 encountered during Steps 4-6 produced a corresponding `Access Denied` row with the attempted permission and path visible in the Detail column, (c) the impersonation start/stop entries from Task 4's verification appear correctly.

- [ ] **Step 8: Report results to user**

Summarize which steps passed as expected. If any step's actual result deviated from what's documented above (e.g., an unexpected 200/403), report it as a discrepancy to investigate — but no open design questions remain at this point; the super_admin permission scope was resolved during planning (see Global Constraints) and Step 6 above states the definitive expected behavior.
