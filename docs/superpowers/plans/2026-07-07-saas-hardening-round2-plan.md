# SaaS Hardening Round 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close 5 independent gaps identified in the SaaS feature-completeness survey: a cross-tenant audit-log data leak, a missing sale-void capability for cashiers, a missing cancel/reject path for inter-branch transfers, a fake dashboard health check, and the absence of any subscription-expiry email notification system.

**Architecture:** Each of the 5 gaps is fixed independently within the existing MVC-ish structure (`routes/` → `controllers/` → `models/` → `views/`), following patterns already established in the codebase: `requirePermission(...)` route guards, `getEffectiveBranchId`/branch-ownership checks for branch-scoped data, `AuditLog.log(...)` for state-changing actions, transactional `connection.beginTransaction()/commit()/rollback()` for multi-table writes, and the self-migrating `SHOW COLUMNS`/`ALTER TABLE` pattern (no formal migration framework exists) for schema changes.

**Tech Stack:** Node.js, Express, EJS, MySQL (`mysql2`), no automated test framework (confirmed: no jest/mocha config, no `*.test.js` files anywhere in the repo) — every verification step below is either a `node -c` syntax check, static code tracing, or a read-only `curl` request against the live app using an existing session cookie. New dependencies for Task 5: `resend`, `node-cron`. Task 5 uses the [Resend](https://resend.com) transactional email API (via a real `RESEND_API_KEY` already present in `.env`, added by the project owner) rather than raw SMTP — since a real API key is configured, Task 5's implementer must NOT trigger a live send during automated verification (that would email a real inbox); live send verification is deferred to Task 6, run by the user.

## Global Constraints

- Work directly on `main` (user consent already on file — same working pattern as the prior RBAC permission cleanup).
- Never modify `middleware/subscriptionMiddleware.js`, `views/billing.ejs`, `views/layouts/header.ejs`, or `views/lockscreen.ejs` — these have pre-existing uncommitted WIP from earlier in the project and must stay untouched.
- Never read or print the full `.env` file or any secret/password value — only check key *names* when needed.
- The live `node app.js` process on this box has no supervisor (bare process, PPID 1). Do not restart it without a fresh, explicit user confirmation at that specific point in time.
- No live-mutation testing (creating/voiding sales, creating/cancelling transfers) against real tenant data without explicit user confirmation — mirrors the DB-safety policy enforced during the RBAC cleanup (see `.superpowers/sdd/progress.md`, "POLICY" notes under Task 3 and Task 6). Read-only `curl` GETs against the live app using existing session cookies in `/tmp/rbac-test/` are acceptable (already used and approved in that cleanup's Task 11).
- Every new state-changing action must call `AuditLog.log(userId, userName, userRole, action, details, req.ip, companyId)`, matching the exact call shape used throughout `controllers/financeController.js` and `controllers/transferController.js`.
- Every new branch-scoped check must use `getEffectiveBranchId(req)` from `utils/scope.js` (returns `null` for owner/super_admin, the branch ID for manager/employee), matching `controllers/transferController.js:approveTransfer`'s exact pattern.
- All new SQL must be parameterized (`?` placeholders) — no string-interpolated user input, matching every existing query in this codebase.

---

## Task 1: Fix cross-tenant audit-log leak (super_admin)

**Files:**
- Modify: `models/auditModel.js:55-69` (rewrite `getAll`)
- Modify: `controllers/auditController.js:16` (update call site for new `getAll` signature)
- Modify: `config/permissions.js:6-17,46-48` (rewrite misleading comment, remove `'audit.view'` from `super_admin`)
- Modify: `routes/superAdminRoutes.js` (add new route)
- Modify: `controllers/superAdminController.js` (add `getAuditLogsPage`)
- Create: `views/super-admin/audit-logs.ejs`
- Modify: `views/super-admin/dashboard.ejs` (add a link to the new page)

**Interfaces:**
- Produces: `AuditLog.getAll({ companyId = null, page = 1, pageSize = 50 } = {})` → `Promise<{ rows: object[], total: number }>` (breaking change from the old `getAll(companyId = null)` → `object[]` shape — every caller must be updated in this task).
- Produces: `GET /super-admin/audit-logs?company_id=&page=`, permission `super_admin.audit` (auto-granted via `hasPermission()`'s existing `role === 'super_admin' && permission.startsWith('super_admin.')` bypass in `config/permissions.js:61` — no new entry needed in `ROLE_PERMISSIONS`).

- [ ] **Step 1: Rewrite `AuditLog.getAll` with real pagination**

In `models/auditModel.js`, replace lines 54-69:

```js
    // Retrieve all audit logs ordered by time
    getAll: async (companyId = null) => {
        let query = `
            SELECT a.*, c.name as company_name 
            FROM audit_logs a
            LEFT JOIN companies c ON a.company_id = c.id
        `;
        const params = [];
        if (companyId !== null) {
            query += ' WHERE a.company_id = ?';
            params.push(companyId);
        }
        query += ' ORDER BY a.created_at DESC LIMIT 500';
        const [rows] = await db.query(query, params);
        return rows;
    }
```

with:

```js
    // Retrieve audit logs ordered by time, paginated, optionally scoped to one company
    getAll: async ({ companyId = null, page = 1, pageSize = 50 } = {}) => {
        let query = `
            SELECT a.*, c.name as company_name 
            FROM audit_logs a
            LEFT JOIN companies c ON a.company_id = c.id
        `;
        let countQuery = 'SELECT COUNT(*) as total FROM audit_logs a';
        const params = [];
        const countParams = [];
        if (companyId !== null) {
            query += ' WHERE a.company_id = ?';
            countQuery += ' WHERE a.company_id = ?';
            params.push(companyId);
            countParams.push(companyId);
        }
        const safePage = Math.max(1, parseInt(page) || 1);
        const offset = (safePage - 1) * pageSize;
        query += ' ORDER BY a.created_at DESC LIMIT ? OFFSET ?';
        params.push(pageSize, offset);

        const [rows] = await db.query(query, params);
        const [countRows] = await db.query(countQuery, countParams);
        return { rows, total: countRows[0].total };
    }
```

- [ ] **Step 2: Update `controllers/auditController.js`'s call site**

Replace line 16:

```js
        const logs = await AuditLog.getAll(companyId) || [];
```

with:

```js
        const { rows: logs } = await AuditLog.getAll({ companyId });
```

- [ ] **Step 3: Verify syntax**

Run: `node -c models/auditModel.js && node -c controllers/auditController.js`
Expected: no output, exit code 0.

- [ ] **Step 4: Remove the stale `audit.view` grant from `super_admin` and fix the comment**

In `config/permissions.js`, replace the file header comment (lines 1-17):

```js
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
```

with:

```js
// ============================================================
// permissions.js — Peta Otorisasi Terpusat (Centralized RBAC)
// ============================================================
// Definisi tetap (fixed), sama untuk seluruh tenant/perusahaan.
//
// PENTING — bypass 'super_admin' bersifat TERBATAS, bukan universal:
// super_admin hanya otomatis lolos untuk permission di namespace
// 'super_admin.*' (panel platform miliknya sendiri). Untuk permission
// milik tenant (finance.*, branches.*, users.*, billing.*, audit.*,
// dst), super_admin TIDAK didaftarkan di ROLE_PERMISSIONS sehingga
// otomatis ditolak — super_admin harus impersonate seorang owner
// untuk mengakses data tenant. super_admin punya halaman audit-log
// platform sendiri di /super-admin/audit-logs (permission
// super_admin.audit, lolos lewat bypass namespace di atas), yang
// menampilkan log semua tenant dengan filter per perusahaan —
// terpisah total dari halaman audit tenant di /auth/audit-logs.
```

Then replace lines 46-48:

```js
    super_admin: [
        'audit.view'
    ]
```

with:

```js
    super_admin: []
```

- [ ] **Step 5: Verify syntax**

Run: `node -c config/permissions.js`
Expected: no output, exit code 0.

- [ ] **Step 6: Add the new route**

In `routes/superAdminRoutes.js`, insert after line 7 (`router.get('/super-admin/dashboard', ...)`):

```js
router.get('/super-admin/audit-logs', isAuthenticated, requirePermission('super_admin.audit'), superAdminController.getAuditLogsPage);
```

- [ ] **Step 7: Add `getAuditLogsPage` to `controllers/superAdminController.js`**

Insert after the closing `};` of `exports.getDashboard` (after line 78):

```js
exports.getAuditLogsPage = async (req, res) => {
    try {
        const companyIdFilter = req.query.company_id ? parseInt(req.query.company_id) : null;
        const page = parseInt(req.query.page) || 1;
        const pageSize = 50;

        const { rows: logs, total } = await AuditLog.getAll({ companyId: companyIdFilter, page, pageSize });
        const [companies] = await db.query('SELECT id, name FROM companies ORDER BY name ASC');

        res.render('super-admin/audit-logs', {
            logs,
            companies,
            companyIdFilter,
            page,
            totalPages: Math.max(1, Math.ceil(total / pageSize))
        });
    } catch (error) {
        res.status(500).send('Gagal memuat log audit platform: ' + error.message);
    }
};
```

`db` and `AuditLog` are already required at the top of this file (lines 1 and 3) — no new imports needed.

- [ ] **Step 8: Verify syntax**

Run: `node -c routes/superAdminRoutes.js && node -c controllers/superAdminController.js`
Expected: no output, exit code 0.

- [ ] **Step 9: Create `views/super-admin/audit-logs.ejs`**

```html
<%- include('../layouts/header') %>

<!-- Page Title -->
<div class="mb-8 relative z-10">
    <div class="flex items-center gap-2 mb-2">
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 text-[9px] font-black uppercase tracking-wider font-outfit">
            <svg xmlns="http://www.w3.org/2000/svg" class="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
            Platform Control
        </span>
    </div>
    <h2 class="text-2xl font-black text-slate-800 tracking-tight font-outfit leading-none">Log Audit Seluruh Tenant</h2>
    <p class="text-xs text-slate-400 mt-1.5 font-medium">Jejak aktivitas digital lintas seluruh perusahaan terdaftar di platform. Gunakan filter untuk menyaring satu tenant.</p>
</div>

<div class="clay-card rounded-3xl p-6 relative z-10">
    <div class="flex items-center justify-between mb-6 flex-wrap gap-3">
        <h3 class="text-xs font-bold text-slate-800 uppercase tracking-wider font-outfit flex items-center gap-2">
            <span class="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse"></span>
            Rekaman Jejak Digital (Semua Tenant)
        </h3>
        <form method="GET" action="/super-admin/audit-logs" class="flex items-center gap-2">
            <select name="company_id" onchange="this.form.submit()" class="p-2 clay-input text-[10px] cursor-pointer">
                <option value="">Semua Perusahaan</option>
                <% companies.forEach(c => { %>
                    <option value="<%= c.id %>" <%= companyIdFilter === c.id ? 'selected' : '' %>><%= c.name %></option>
                <% }) %>
            </select>
        </form>
    </div>

    <div class="overflow-x-auto max-h-[500px]">
        <table class="w-full text-left text-xs border-collapse">
            <thead class="bg-white sticky top-0 text-slate-400 z-10 font-outfit border-b-2 border-slate-100">
                <tr>
                    <th class="p-3 pl-4">Tanggal & Waktu</th>
                    <th class="p-3">Tenant / Perusahaan</th>
                    <th class="p-3">Pengguna</th>
                    <th class="p-3">Otoritas</th>
                    <th class="p-3">Jenis Aksi</th>
                    <th class="p-3">Detail Aktivitas</th>
                    <th class="p-3 text-center">IP Address</th>
                </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 text-slate-700">
                <% if (logs.length === 0) { %>
                    <tr>
                        <td colspan="7" class="p-6 text-center text-slate-400 italic">Tidak ada log yang cocok dengan filter ini.</td>
                    </tr>
                <% } else { %>
                    <% logs.forEach(log => { %>
                        <tr class="hover:bg-slate-50/50 transition">
                            <td class="p-3 pl-4 text-slate-400 font-medium whitespace-nowrap">
                                <%= new Date(log.created_at).toLocaleString('id-ID') %>
                            </td>
                            <td class="p-3 text-indigo-600 font-black font-outfit">
                                <%= log.company_name || 'Platform Admin' %>
                            </td>
                            <td class="p-3 font-bold text-slate-800 font-outfit">
                                <%= log.user_name %>
                            </td>
                            <td class="p-3">
                                <span class="inline-block px-2 py-0.5 rounded-lg text-[9px] font-bold uppercase tracking-wider font-outfit bg-slate-100 text-slate-600">
                                    <%= log.user_role %>
                                </span>
                            </td>
                            <td class="p-3">
                                <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold border uppercase tracking-wider font-outfit bg-slate-500/10 text-slate-600 border-slate-500/20">
                                    <%= log.action %>
                                </span>
                            </td>
                            <td class="p-3 text-slate-500 font-medium max-w-xs"><%= log.details %></td>
                            <td class="p-3 text-center font-mono text-[10px] text-slate-400">
                                <%= log.ip_address || '127.0.0.1' %>
                            </td>
                        </tr>
                    <% }) %>
                <% } %>
            </tbody>
        </table>
    </div>

    <% if (totalPages > 1) { %>
        <div class="flex items-center justify-center gap-2 mt-6 text-[10px] font-bold">
            <% for (let p = 1; p <= totalPages; p++) { %>
                <a href="/super-admin/audit-logs?page=<%= p %><%= companyIdFilter ? '&company_id=' + companyIdFilter : '' %>"
                   class="px-3 py-1.5 rounded-lg <%= p === page ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200' %>">
                    <%= p %>
                </a>
            <% } %>
        </div>
    <% } %>
</div>

<%- include('../layouts/footer') %>
```

- [ ] **Step 10: Add a link from the super-admin dashboard**

In `views/super-admin/dashboard.ejs`, find this block (around line 173-180, the "Diagnostik & Kesehatan Platform" card header):

```html
    <div class="clay-card rounded-3xl p-6 lg:col-span-2">
        <h3 class="text-xs font-black text-slate-700 uppercase tracking-wider font-outfit flex items-center gap-2.5 mb-5">
            <span class="w-7 h-7 flex items-center justify-center bg-emerald-100 text-emerald-600 rounded-xl">
                <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
            </span>
            Diagnostik & Kesehatan Platform
        </h3>
```

Replace with (adds a link button next to the heading):

```html
    <div class="clay-card rounded-3xl p-6 lg:col-span-2">
        <div class="flex items-center justify-between mb-5">
            <h3 class="text-xs font-black text-slate-700 uppercase tracking-wider font-outfit flex items-center gap-2.5">
                <span class="w-7 h-7 flex items-center justify-center bg-emerald-100 text-emerald-600 rounded-xl">
                    <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                </span>
                Diagnostik & Kesehatan Platform
            </h3>
            <a href="/super-admin/audit-logs" class="text-[9px] font-black uppercase tracking-wider text-indigo-600 hover:text-indigo-700 bg-indigo-50 px-3 py-1.5 rounded-lg border border-indigo-100">
                Log Audit Semua Tenant &rarr;
            </a>
        </div>
```

Note this replaces the original `<h3>...</h3>` (which was not wrapped in a flex div) with a `<div class="flex items-center justify-between mb-5">` wrapper containing both the `<h3>` (now without its own `mb-5`) and the new link — the diagnostics grid `<div class="grid grid-cols-2 md:grid-cols-3 gap-4 text-xs">` that follows is unchanged and still closes correctly against this new wrapping `<div>`.

- [ ] **Step 11: Verify EJS templates parse (no automated test framework — static syntax check only)**

Run: `node -e "require('ejs').compile(require('fs').readFileSync('views/super-admin/audit-logs.ejs', 'utf8'))" && node -e "require('ejs').compile(require('fs').readFileSync('views/super-admin/dashboard.ejs', 'utf8'))"`
Expected: no output, exit code 0 (confirms no EJS syntax errors; does not require a DB connection since `ejs.compile` only parses the template).

- [ ] **Step 12: Live read-only verification**

Using the existing session helpers in `/tmp/rbac-test/` (already used and approved during the prior RBAC cleanup):

```bash
cat /tmp/rbac-test/super_sid.txt 2>/dev/null || /tmp/rbac-test/login.sh super@ifinance.com super123 > /tmp/rbac-test/super_sid.txt
/tmp/rbac-test/check.sh /tmp/rbac-test/super_sid.txt /super-admin/audit-logs
```

Expected: `200`. Then confirm cross-tenant isolation is fixed by hitting the old tenant route as super_admin:

```bash
/tmp/rbac-test/check.sh /tmp/rbac-test/super_sid.txt /auth/audit-logs
```

Expected: `403` (previously `200` with leaked cross-tenant rows — this is the bug being fixed). Confirm the owner's own audit page is unaffected:

```bash
cat /tmp/rbac-test/owner_sid.txt 2>/dev/null || /tmp/rbac-test/login.sh owner@iphonepro.com owner123 > /tmp/rbac-test/owner_sid.txt
/tmp/rbac-test/check.sh /tmp/rbac-test/owner_sid.txt /auth/audit-logs
```

Expected: `200` (unchanged — owner never touched `ROLE_PERMISSIONS.owner`, which still has `'audit.view'`).

- [ ] **Step 13: Commit**

```bash
git add models/auditModel.js controllers/auditController.js config/permissions.js routes/superAdminRoutes.js controllers/superAdminController.js views/super-admin/audit-logs.ejs views/super-admin/dashboard.ejs
git commit -m "fix(rbac): give super_admin its own scoped audit-log page, stop cross-tenant leak"
```

---

## Task 2: Void/cancel-sale for cashiers

**Files:**
- Modify: `app.js:230-237` (extend the existing self-migration IIFE with two new columns on `incomes`)
- Modify: `controllers/financeController.js` (`addIncome`'s insert, `processReturn`'s refund insert, new `voidIncome`, `getCashierPage`'s query)
- Modify: `routes/financeRoutes.js` (add void route)
- Modify: `models/financeModel.js` (`getSummary`, `getMonthlyChartData`, `getIncomeLogs` — exclude voided sales from totals)
- Modify: `controllers/superAdminController.js:96,101` (`trxCounts`, `revenueSums` — exclude voided sales from platform-wide stats)
- Modify: `views/cashier.ejs` (add a "recent sales / void" panel)

**Interfaces:**
- Produces: `incomes.status` (`ENUM('Completed','Voided')`, default `'Completed'`) and `incomes.created_by_user_id` (`INT`, nullable) columns.
- Produces: `POST /finance/income/:id/void`, permission `finance.cashier`, handled by `exports.voidIncome` in `controllers/financeController.js`.
- Consumes: `getEffectiveBranchId` is NOT needed for `voidIncome` — authorization is by `created_by_user_id` matching `req.session.userId`, not by branch.

- [ ] **Step 1: Add the schema self-migration**

In `app.js`, inside the existing `// Database Self-Migrations` IIFE, insert a new numbered block right after migration `2` (the `tax_amount` migration, ending at line 237) and before migration `3` (the `product_items` status enum update):

```js

        // 2.5. Add status and created_by_user_id columns to incomes table (void-sale support)
        const [columnsIncomeVoid] = await db.query("SHOW COLUMNS FROM incomes LIKE 'created_by_user_id'");
        if (columnsIncomeVoid.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom status dan created_by_user_id ke tabel incomes...');
            await db.query(`
                ALTER TABLE incomes
                ADD COLUMN status ENUM('Completed', 'Voided') NOT NULL DEFAULT 'Completed',
                ADD COLUMN created_by_user_id INT DEFAULT NULL
            `);
            console.log('✅ [DB Migration] Kolom status dan created_by_user_id berhasil ditambahkan ke incomes.');
        }
```

- [ ] **Step 2: Verify syntax**

Run: `node -c app.js`
Expected: no output, exit code 0.

- [ ] **Step 3: Record `created_by_user_id` on every new sale in `addIncome`**

In `controllers/financeController.js`, replace the insert at lines 326-330:

```js
            // Insert single income record linked by invoiceNumber
            const [incomeResult] = await connection.query(
                `INSERT INTO incomes (company_id, branch_id, product_id, invoice_number, quantity, total_selling_price, total_cost_price, profit, employee_id, tax_amount) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [companyId, branch_id, product_id, invoiceNumber, quantity, totalSellingPrice, totalCostPrice, profit, employee_id || null, taxAmount]
            );
```

with:

```js
            // Insert single income record linked by invoiceNumber
            const [incomeResult] = await connection.query(
                `INSERT INTO incomes (company_id, branch_id, product_id, invoice_number, quantity, total_selling_price, total_cost_price, profit, employee_id, tax_amount, created_by_user_id) 
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [companyId, branch_id, product_id, invoiceNumber, quantity, totalSellingPrice, totalCostPrice, profit, employee_id || null, taxAmount, req.session.userId]
            );
```

- [ ] **Step 4: Record `created_by_user_id` on the refund path in `processReturn`**

In the same file, replace the insert at lines 1131-1134:

```js
        // 3. Masukkan transaksi penyeimbang ke tabel incomes
        const [refundResult] = await connection.query(`
            INSERT INTO incomes (company_id, branch_id, product_id, invoice_number, quantity, total_selling_price, total_cost_price, profit, employee_id, tax_amount)
            VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, ?)
        `, [companyId, item.branch_id, item.product_id, refundInvoiceNumber, refundSellingPrice, refundCostPrice, refundProfit, item.employee_id || null, refundTaxAmount]);
```

with:

```js
        // 3. Masukkan transaksi penyeimbang ke tabel incomes
        const [refundResult] = await connection.query(`
            INSERT INTO incomes (company_id, branch_id, product_id, invoice_number, quantity, total_selling_price, total_cost_price, profit, employee_id, tax_amount, created_by_user_id)
            VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, ?, ?)
        `, [companyId, item.branch_id, item.product_id, refundInvoiceNumber, refundSellingPrice, refundCostPrice, refundProfit, item.employee_id || null, refundTaxAmount, req.session.userId]);
```

- [ ] **Step 5: Add the `voidIncome` controller function**

In `controllers/financeController.js`, insert a new function right after `exports.addIncome`'s closing `};` (after line 369, before `exports.addExpense`):

```js

exports.voidIncome = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.params;
        const companyId = req.session.companyId;

        const [rows] = await connection.query('SELECT * FROM incomes WHERE id = ? AND company_id = ?', [id, companyId]);
        if (rows.length === 0) {
            throw new Error('Transaksi penjualan tidak ditemukan.');
        }
        const income = rows[0];

        if (income.created_by_user_id !== req.session.userId) {
            throw new Error('Akses ditolak: Anda hanya dapat membatalkan transaksi yang Anda buat sendiri.');
        }
        if (income.status !== 'Completed') {
            throw new Error('Transaksi ini sudah dibatalkan sebelumnya.');
        }

        const minutesElapsed = (Date.now() - new Date(income.transaction_date).getTime()) / 60000;
        if (minutesElapsed > 15) {
            throw new Error('Batas waktu pembatalan (15 menit) sudah lewat. Silakan gunakan menu Retur untuk mengoreksi transaksi ini.');
        }

        await connection.query("UPDATE incomes SET status = 'Voided' WHERE id = ?", [id]);

        await connection.query(
            "UPDATE product_items SET status = 'Available', income_id = NULL WHERE income_id = ?",
            [id]
        );

        await connection.query(
            'UPDATE products SET stock = stock + ? WHERE id = ? AND company_id = ?',
            [income.quantity, income.product_id, companyId]
        );

        await connection.commit();

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Sale Voided',
            `Membatalkan transaksi penjualan No Invoice ${income.invoice_number} (${income.quantity} unit)`,
            req.ip,
            companyId
        );

        res.redirect('/finance/cashier');
    } catch (error) {
        await connection.rollback();
        res.status(500).send('Gagal membatalkan transaksi: ' + error.message);
    } finally {
        connection.release();
    }
};
```

`db` and `AuditLog` are already required at the top of this file (lines 4 and 5) — no new imports needed.

- [ ] **Step 6: Register the void route**

In `routes/financeRoutes.js`, insert after line 17 (`router.post('/income', ...)`):

```js
router.post('/income/:id/void', isAuthenticated, requirePermission('finance.cashier'), financeController.voidIncome);
```

- [ ] **Step 7: Verify syntax**

Run: `node -c controllers/financeController.js && node -c routes/financeRoutes.js`
Expected: no output, exit code 0.

- [ ] **Step 8: Add a "recent sales" query to `getCashierPage`**

In `controllers/financeController.js`, replace `exports.getCashierPage` (lines 810-840):

```js
exports.getCashierPage = async (req, res) => {
    try {
        const branchId = req.session.branchId || null;
        const companyId = req.session.companyId;

        const products = await Finance.getProductsByBranch(companyId, branchId, false) || [];
        const employees = await Finance.getEmployeesByBranch(companyId, branchId) || [];
        
        // Fetch available IMEI items
        const [productItems] = await db.query(
            `SELECT pi.* 
             FROM product_items pi
             JOIN products p ON pi.product_id = p.id
             WHERE pi.status = 'Available' AND p.company_id = ? ${branchId ? 'AND p.branch_id = ?' : ''}`,
            branchId ? [companyId, branchId] : [companyId]
        );
        
        res.render('cashier', {
            products,
            employees,
            productItems: productItems || [],
            user: {
                name: req.session.userName,
                role: req.session.userRole,
                branchId: branchId
            }
        });
    } catch (error) {
        res.status(500).send("Gagal memuat panel kasir karyawan: " + error.message);
    }
};
```

with:

```js
exports.getCashierPage = async (req, res) => {
    try {
        const branchId = req.session.branchId || null;
        const companyId = req.session.companyId;

        const products = await Finance.getProductsByBranch(companyId, branchId, false) || [];
        const employees = await Finance.getEmployeesByBranch(companyId, branchId) || [];
        
        // Fetch available IMEI items
        const [productItems] = await db.query(
            `SELECT pi.* 
             FROM product_items pi
             JOIN products p ON pi.product_id = p.id
             WHERE pi.status = 'Available' AND p.company_id = ? ${branchId ? 'AND p.branch_id = ?' : ''}`,
            branchId ? [companyId, branchId] : [companyId]
        );

        // Fetch this cashier's own sales from the last 15 minutes (void-eligibility window)
        const [recentSales] = await db.query(
            `SELECT i.id, i.invoice_number, i.quantity, i.total_selling_price, i.transaction_date, i.status, p.model_name, p.variant
             FROM incomes i
             JOIN products p ON i.product_id = p.id
             WHERE i.company_id = ? AND i.created_by_user_id = ? AND i.transaction_date >= (NOW() - INTERVAL 15 MINUTE)
             ORDER BY i.transaction_date DESC`,
            [companyId, req.session.userId]
        );
        
        res.render('cashier', {
            products,
            employees,
            productItems: productItems || [],
            recentSales: recentSales || [],
            user: {
                name: req.session.userName,
                role: req.session.userRole,
                branchId: branchId
            }
        });
    } catch (error) {
        res.status(500).send("Gagal memuat panel kasir karyawan: " + error.message);
    }
};
```

- [ ] **Step 9: Verify syntax**

Run: `node -c controllers/financeController.js`
Expected: no output, exit code 0.

- [ ] **Step 10: Exclude voided sales from reporting totals in `models/financeModel.js`**

Replace `getSummary` (lines 4-41):

```js
    getSummary: async (companyId, branchId = null, connection = null) => {
        const executor = connection || db;
        try {
            let branchQueryTotal = ' WHERE company_id = ?';
            let branchQueryIncome = ' WHERE company_id = ?';
            let branchQueryExpense = ' WHERE company_id = ?';
            const paramsTotal = [companyId];
            const paramsIncome = [companyId];
            const paramsExpense = [companyId];

            if (branchId) {
                branchQueryTotal += ' AND branch_id = ?';
                branchQueryIncome += ' AND branch_id = ?';
                branchQueryExpense += ' AND branch_id = ?';
                paramsTotal.push(branchId);
                paramsIncome.push(branchId);
                paramsExpense.push(branchId);
            }

            const [capitalRow] = await executor.query('SELECT SUM(amount) as total_capital FROM capitals' + branchQueryTotal, paramsTotal);
            const [incomeRow] = await executor.query('SELECT SUM(total_selling_price) as total_income, SUM(profit) as gross_profit FROM incomes' + branchQueryIncome, paramsIncome);
            const [expenseRow] = await executor.query('SELECT SUM(amount) as total_expense FROM expenses' + branchQueryExpense, paramsExpense);
```

with:

```js
    getSummary: async (companyId, branchId = null, connection = null) => {
        const executor = connection || db;
        try {
            let branchQueryTotal = ' WHERE company_id = ?';
            let branchQueryIncome = " WHERE company_id = ? AND status = 'Completed'";
            let branchQueryExpense = ' WHERE company_id = ?';
            const paramsTotal = [companyId];
            const paramsIncome = [companyId];
            const paramsExpense = [companyId];

            if (branchId) {
                branchQueryTotal += ' AND branch_id = ?';
                branchQueryIncome += ' AND branch_id = ?';
                branchQueryExpense += ' AND branch_id = ?';
                paramsTotal.push(branchId);
                paramsIncome.push(branchId);
                paramsExpense.push(branchId);
            }

            const [capitalRow] = await executor.query('SELECT SUM(amount) as total_capital FROM capitals' + branchQueryTotal, paramsTotal);
            const [incomeRow] = await executor.query('SELECT SUM(total_selling_price) as total_income, SUM(profit) as gross_profit FROM incomes' + branchQueryIncome, paramsIncome);
            const [expenseRow] = await executor.query('SELECT SUM(amount) as total_expense FROM expenses' + branchQueryExpense, paramsExpense);
```

Replace `getMonthlyChartData` (lines 43-63):

```js
    getMonthlyChartData: async (companyId, branchId = null, connection = null) => {
        const executor = connection || db;
        let branchFilter = ' WHERE company_id = ?';
        const params = [companyId];
        if (branchId) {
            branchFilter += ' AND branch_id = ?';
            params.push(branchId);
        }
        const query = `
            SELECT 
                DATE_FORMAT(transaction_date, '%M %Y') as month,
                SUM(total_selling_price) as income,
                SUM(profit) as profit
            FROM incomes
            ${branchFilter}
            GROUP BY DATE_FORMAT(transaction_date, '%M %Y'), YEAR(transaction_date), MONTH(transaction_date)
            ORDER BY MIN(transaction_date) ASC
        `;
        const [rows] = await executor.query(query, params);
        return rows;
    },
```

with:

```js
    getMonthlyChartData: async (companyId, branchId = null, connection = null) => {
        const executor = connection || db;
        let branchFilter = " WHERE company_id = ? AND status = 'Completed'";
        const params = [companyId];
        if (branchId) {
            branchFilter += ' AND branch_id = ?';
            params.push(branchId);
        }
        const query = `
            SELECT 
                DATE_FORMAT(transaction_date, '%M %Y') as month,
                SUM(total_selling_price) as income,
                SUM(profit) as profit
            FROM incomes
            ${branchFilter}
            GROUP BY DATE_FORMAT(transaction_date, '%M %Y'), YEAR(transaction_date), MONTH(transaction_date)
            ORDER BY MIN(transaction_date) ASC
        `;
        const [rows] = await executor.query(query, params);
        return rows;
    },
```

Replace `getIncomeLogs` (lines 196-213) — this one keeps voided rows visible (so an owner/manager can still see the audit trail of what was voided) but exposes `status` to the view instead of hiding rows, so no query change is needed here; **do not modify `getIncomeLogs`**. (`views/finance/logs.ejs`, out of scope for this plan, is left to render whatever `status` value it finds — voided rows will simply show `status: 'Voided'` in the raw data if that view is later updated; not required for this task since the survey only flagged the totals leak, not the logs page.)

- [ ] **Step 11: Verify syntax**

Run: `node -c models/financeModel.js`
Expected: no output, exit code 0.

- [ ] **Step 12: Exclude voided sales from super-admin platform-wide stats**

In `controllers/superAdminController.js`, replace lines 95-98:

```js
        // Fetch total transactions count
        const [trxCounts] = await db.query('SELECT company_id, COUNT(*) AS count FROM incomes GROUP BY company_id');
        const trxMap = {};
        trxCounts.forEach(r => { trxMap[r.company_id] = r.count; });
```

with:

```js
        // Fetch total transactions count (excludes voided sales)
        const [trxCounts] = await db.query("SELECT company_id, COUNT(*) AS count FROM incomes WHERE status = 'Completed' GROUP BY company_id");
        const trxMap = {};
        trxCounts.forEach(r => { trxMap[r.company_id] = r.count; });
```

And replace lines 100-103:

```js
        // Fetch total sales revenue
        const [revenueSums] = await db.query('SELECT company_id, SUM(total_selling_price) AS total FROM incomes GROUP BY company_id');
        const revenueMap = {};
        revenueSums.forEach(r => { revenueMap[r.company_id] = parseFloat(r.total || 0); });
```

with:

```js
        // Fetch total sales revenue (excludes voided sales)
        const [revenueSums] = await db.query("SELECT company_id, SUM(total_selling_price) AS total FROM incomes WHERE status = 'Completed' GROUP BY company_id");
        const revenueMap = {};
        revenueSums.forEach(r => { revenueMap[r.company_id] = parseFloat(r.total || 0); });
```

- [ ] **Step 13: Verify syntax**

Run: `node -c controllers/superAdminController.js`
Expected: no output, exit code 0.

- [ ] **Step 14: Add the recent-sales/void panel to `views/cashier.ejs`**

Insert a new panel between the closing `</div>` of the outer grid (line 152) and the hidden data div (line 153):

```html
</div>

<div class="clay-card p-6 mt-8 relative z-10">
    <h3 class="text-xs font-bold mb-4 text-rose-600 flex items-center gap-2 font-outfit uppercase tracking-wider">
        Transaksi Saya (15 Menit Terakhir)
    </h3>
    <% if (recentSales.length === 0) { %>
        <p class="text-xs text-slate-400 italic">Belum ada transaksi dalam 15 menit terakhir.</p>
    <% } else { %>
        <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
                <thead class="text-slate-400 border-b-2 border-slate-100">
                    <tr>
                        <th class="p-2">Invoice</th>
                        <th class="p-2">Produk</th>
                        <th class="p-2">Qty</th>
                        <th class="p-2">Total</th>
                        <th class="p-2">Status</th>
                        <th class="p-2 text-center">Aksi</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                    <% recentSales.forEach(sale => { %>
                        <tr>
                            <td class="p-2 font-mono"><%= sale.invoice_number %></td>
                            <td class="p-2"><%= sale.model_name %> <%= sale.variant %></td>
                            <td class="p-2"><%= sale.quantity %></td>
                            <td class="p-2">Rp <%= parseFloat(sale.total_selling_price).toLocaleString('id-ID') %></td>
                            <td class="p-2">
                                <% if (sale.status === 'Voided') { %>
                                    <span class="text-rose-500 font-bold">Dibatalkan</span>
                                <% } else { %>
                                    <span class="text-emerald-600 font-bold">Selesai</span>
                                <% } %>
                            </td>
                            <td class="p-2 text-center">
                                <% if (sale.status === 'Completed') { %>
                                    <form action="/finance/income/<%= sale.id %>/void" method="POST" class="inline" onsubmit="return confirm('Batalkan transaksi ini? Stok & IMEI akan dikembalikan.')">
                                        <button type="submit" class="cursor-pointer px-3 py-1 bg-rose-100 text-rose-600 hover:bg-rose-200 font-bold rounded-lg text-[10px] uppercase">Batalkan</button>
                                    </form>
                                <% } %>
                            </td>
                        </tr>
                    <% }) %>
                </tbody>
            </table>
        </div>
    <% } %>
</div>
<div id="pos-imeis-data" data-imeis="<%= JSON.stringify(productItems) %>" class="hidden"></div>
```

Note this replaces the original closing `</div>` of the outer grid plus the original hidden data div line (`<div id="pos-imeis-data" ...></div>`) with: the same closing `</div>`, the new panel, then the same hidden data div — so the hidden div is not duplicated, just moved after the new panel.

- [ ] **Step 15: Verify syntax**

Run: `node -e "require('ejs').compile(require('fs').readFileSync('views/cashier.ejs', 'utf8'))"`
Expected: no output, exit code 0.

- [ ] **Step 16: Static verification (no live mutation per Global Constraints)**

Trace through the code by hand (or have a fresh subagent trace it) to confirm:
1. `addIncome` writes `req.session.userId` into `created_by_user_id` for every item in the cart loop.
2. `voidIncome` rejects when `created_by_user_id !== req.session.userId`, rejects when `status !== 'Completed'`, rejects when `minutesElapsed > 15`, and on success restores `product_items.status`, restores `products.stock`, and sets `incomes.status = 'Voided'`.
3. `getCashierPage`'s new query correctly scopes to `created_by_user_id = req.session.userId` (a cashier can never see another cashier's sales in this panel) and to the 15-minute window.
4. `getSummary`, `getMonthlyChartData`, `trxCounts`, and `revenueSums` all now filter `status = 'Completed'`, so a voided sale disappears from every dashboard total.

Do not run `node -e "require(...)"` on `controllers/financeController.js`, `models/financeModel.js`, or `controllers/superAdminController.js` directly or transitively — this transitively requires `config/db.js` and triggers a live DB connection attempt, which is out of bounds per the Global Constraints (matches the policy tightened after Task 6 of the prior RBAC cleanup). Live end-to-end verification (make a sale, void it, confirm stock/IMEI restored) is deferred to Task 6 of this plan, run by the user.

- [ ] **Step 17: Commit**

```bash
git add app.js controllers/financeController.js routes/financeRoutes.js models/financeModel.js controllers/superAdminController.js views/cashier.ejs
git commit -m "feat(finance): add self-service sale void for cashiers within a 15-minute window"
```

---

## Task 3: Transfer cancel/reject

**Files:**
- Modify: `models/transferModel.js` (add `Transfer.reverse`)
- Modify: `controllers/transferController.js` (add `cancelTransfer`, `rejectTransfer`)
- Modify: `routes/transferRoutes.js` (add two routes)
- Modify: `views/transfers.ejs` (add "Batalkan"/"Tolak" buttons)

**Interfaces:**
- Consumes: `getEffectiveBranchId(req)` from `utils/scope.js` (already imported in `controllers/transferController.js:6`).
- Produces: `Transfer.reverse(companyId, transferId, newStatus, connection = null)` → restores stock/IMEI at the source branch and sets `stock_transfers.status = newStatus` (`'Cancelled'` or `'Rejected'`).
- Produces: `POST /finance/transfers/:id/cancel` and `POST /finance/transfers/:id/reject`, both permission `transfers.manage`.

- [ ] **Step 1: Add `Transfer.reverse` to `models/transferModel.js`**

Insert after `approve`'s closing `},` (after line 127, before the closing `};` of the `Transfer` object on line 128):

```js

    reverse: async (companyId, transferId, newStatus, connection = null) => {
        const executor = connection || db;
        const [rows] = await executor.query('SELECT * FROM stock_transfers WHERE id = ? AND company_id = ?', [transferId, companyId]);
        if (rows.length === 0) throw new Error('Transaksi transfer tidak ditemukan.');
        const transfer = rows[0];
        if (transfer.status !== 'In Transit') throw new Error('Transaksi transfer ini sudah selesai diproses.');

        // Restore stock at source
        await executor.query('UPDATE products SET stock = stock + ? WHERE id = ? AND company_id = ?', [transfer.quantity, transfer.product_id, companyId]);

        // Restore IMEI items to Available at source (they were marked 'Transferred' by Transfer.create)
        await executor.query(
            "UPDATE product_items SET status = 'Available' WHERE product_id = ? AND status = 'Transferred' LIMIT ?",
            [transfer.product_id, transfer.quantity]
        );

        await executor.query('UPDATE stock_transfers SET status = ? WHERE id = ? AND company_id = ?', [newStatus, transferId, companyId]);
    }
```

Also add a comma after `approve`'s closing `}` on line 127 (it currently has none since it was the last property) — the property list order becomes `getAll`, `create`, `approve`, `reverse`.

- [ ] **Step 2: Verify syntax**

Run: `node -c models/transferModel.js`
Expected: no output, exit code 0.

- [ ] **Step 3: Add `cancelTransfer` and `rejectTransfer` to `controllers/transferController.js`**

Insert after `exports.approveTransfer`'s closing `};` (after line 141):

```js

exports.cancelTransfer = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.body;
        const companyId = req.session.companyId;

        const [rows] = await connection.query('SELECT * FROM stock_transfers WHERE id = ? AND company_id = ?', [id, companyId]);
        if (rows.length === 0) throw new Error('Transfer tidak ditemukan.');

        const transfer = rows[0];
        if (transfer.status !== 'In Transit') {
            throw new Error('Transfer sudah selesai diproses sebelumnya.');
        }

        // Keamanan: Hanya cabang asal atau owner yang boleh membatalkan
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && parseInt(transfer.from_branch_id) !== parseInt(effectiveBranchId)) {
            throw new Error('Akses ditolak: Hanya cabang asal yang dapat membatalkan transfer ini.');
        }

        await Transfer.reverse(companyId, id, 'Cancelled', connection);

        const [prodRows] = await connection.query('SELECT model_name, variant FROM products WHERE id = ? AND company_id = ?', [transfer.product_id, companyId]);
        const prod = prodRows[0];

        await connection.commit();

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Transfer Cancelled',
            `Membatalkan transfer ${transfer.quantity} unit ${prod.model_name} (${prod.variant}) dari Cabang ID ${transfer.from_branch_id} ke Cabang ID ${transfer.to_branch_id}`,
            req.ip,
            companyId
        );

        res.redirect('/finance/transfers');
    } catch (error) {
        await connection.rollback();
        res.status(500).send("Gagal membatalkan transfer stok: " + error.message);
    } finally {
        connection.release();
    }
};

exports.rejectTransfer = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.body;
        const companyId = req.session.companyId;

        const [rows] = await connection.query('SELECT * FROM stock_transfers WHERE id = ? AND company_id = ?', [id, companyId]);
        if (rows.length === 0) throw new Error('Transfer tidak ditemukan.');

        const transfer = rows[0];
        if (transfer.status !== 'In Transit') {
            throw new Error('Transfer sudah selesai diproses sebelumnya.');
        }

        // Keamanan: Hanya cabang tujuan atau owner yang boleh menolak
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && parseInt(transfer.to_branch_id) !== parseInt(effectiveBranchId)) {
            throw new Error('Akses ditolak: Hanya cabang tujuan yang dapat menolak transfer ini.');
        }

        await Transfer.reverse(companyId, id, 'Rejected', connection);

        const [prodRows] = await connection.query('SELECT model_name, variant FROM products WHERE id = ? AND company_id = ?', [transfer.product_id, companyId]);
        const prod = prodRows[0];

        await connection.commit();

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Transfer Rejected',
            `Menolak transfer ${transfer.quantity} unit ${prod.model_name} (${prod.variant}) dari Cabang ID ${transfer.from_branch_id} ke Cabang ID ${transfer.to_branch_id}`,
            req.ip,
            companyId
        );

        res.redirect('/finance/transfers');
    } catch (error) {
        await connection.rollback();
        res.status(500).send("Gagal menolak transfer stok: " + error.message);
    } finally {
        connection.release();
    }
};
```

- [ ] **Step 4: Register the two routes**

In `routes/transferRoutes.js`, insert after line 9 (`router.post('/transfers/approve', ...)`):

```js
router.post('/transfers/:id/cancel', isAuthenticated, requirePermission('transfers.manage'), transferController.cancelTransfer);
router.post('/transfers/:id/reject', isAuthenticated, requirePermission('transfers.manage'), transferController.rejectTransfer);
```

Note the controller functions read `id` from `req.body` (matching `approveTransfer`'s existing pattern of reading `id` from a hidden form field), not `req.params` — the `:id` in the route path is unused by the handler but keeps the URL RESTful for the button's `action` attribute; the actual value submitted is the hidden `id` input in the form body, exactly like the existing "Setujui" button.

- [ ] **Step 5: Verify syntax**

Run: `node -c controllers/transferController.js && node -c routes/transferRoutes.js`
Expected: no output, exit code 0.

- [ ] **Step 6: Add "Batalkan"/"Tolak" buttons to `views/transfers.ejs`**

Replace the status cell block at lines 113-132:

```html
                                <td class="py-3.5 text-center">
                                    <% if (t.status === 'In Transit') { %>
                                        <% if (user.role === 'owner' || parseInt(t.to_branch_id) === parseInt(user.branchId)) { %>
                                            <form action="/finance/transfers/approve" method="POST" class="inline">
                                                <input type="hidden" name="id" value="<%= t.id %>">
                                                <button type="submit" class="bg-amber-500 hover:bg-amber-600 text-white font-bold px-2.5 py-1 rounded-lg border border-amber-600 transition text-[9px] cursor-pointer font-outfit uppercase">
                                                    Terima Barang
                                                </button>
                                            </form>
                                        <% } else { %>
                                            <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold bg-indigo-500/10 text-indigo-600 border border-indigo-500/20 uppercase tracking-wider font-outfit animate-pulse">
                                                In Transit
                                            </span>
                                        <% } %>
                                    <% } else { %>
                                        <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 uppercase tracking-wider font-outfit">
                                            <%= t.status %>
                                        </span>
                                    <% } %>
                                </td>
```

with:

```html
                                <td class="py-3.5 text-center">
                                    <% if (t.status === 'In Transit') { %>
                                        <div class="flex items-center justify-center gap-1.5 flex-wrap">
                                            <% if (user.role === 'owner' || parseInt(t.to_branch_id) === parseInt(user.branchId)) { %>
                                                <form action="/finance/transfers/approve" method="POST" class="inline">
                                                    <input type="hidden" name="id" value="<%= t.id %>">
                                                    <button type="submit" class="bg-amber-500 hover:bg-amber-600 text-white font-bold px-2.5 py-1 rounded-lg border border-amber-600 transition text-[9px] cursor-pointer font-outfit uppercase">
                                                        Terima Barang
                                                    </button>
                                                </form>
                                                <form action="/finance/transfers/<%= t.id %>/reject" method="POST" class="inline" onsubmit="return confirm('Tolak transfer ini? Stok akan dikembalikan ke cabang asal.')">
                                                    <input type="hidden" name="id" value="<%= t.id %>">
                                                    <button type="submit" class="bg-rose-500 hover:bg-rose-600 text-white font-bold px-2.5 py-1 rounded-lg border border-rose-600 transition text-[9px] cursor-pointer font-outfit uppercase">
                                                        Tolak
                                                    </button>
                                                </form>
                                            <% } %>
                                            <% if (user.role === 'owner' || parseInt(t.from_branch_id) === parseInt(user.branchId)) { %>
                                                <form action="/finance/transfers/<%= t.id %>/cancel" method="POST" class="inline" onsubmit="return confirm('Batalkan transfer ini? Stok akan dikembalikan ke cabang asal.')">
                                                    <input type="hidden" name="id" value="<%= t.id %>">
                                                    <button type="submit" class="bg-slate-500 hover:bg-slate-600 text-white font-bold px-2.5 py-1 rounded-lg border border-slate-600 transition text-[9px] cursor-pointer font-outfit uppercase">
                                                        Batalkan
                                                    </button>
                                                </form>
                                            <% } %>
                                            <% if (user.role !== 'owner' && parseInt(t.to_branch_id) !== parseInt(user.branchId) && parseInt(t.from_branch_id) !== parseInt(user.branchId)) { %>
                                                <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold bg-indigo-500/10 text-indigo-600 border border-indigo-500/20 uppercase tracking-wider font-outfit animate-pulse">
                                                    In Transit
                                                </span>
                                            <% } %>
                                        </div>
                                    <% } else { %>
                                        <span class="inline-block px-2.5 py-0.5 rounded-lg text-[9px] font-bold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 uppercase tracking-wider font-outfit">
                                            <%= t.status %>
                                        </span>
                                    <% } %>
                                </td>
```

- [ ] **Step 7: Verify syntax**

Run: `node -e "require('ejs').compile(require('fs').readFileSync('views/transfers.ejs', 'utf8'))"`
Expected: no output, exit code 0.

- [ ] **Step 8: Static verification (no live mutation per Global Constraints)**

Trace through the code by hand (or have a fresh subagent trace it) to confirm:
1. `Transfer.reverse` rejects with `'Transaksi transfer ini sudah selesai diproses.'` when `transfer.status !== 'In Transit'` — so a `Completed`, already-`Cancelled`, or already-`Rejected` transfer can never be reversed twice.
2. `cancelTransfer` checks `transfer.from_branch_id` against `getEffectiveBranchId(req)`; `rejectTransfer` checks `transfer.to_branch_id` — a manager from an unrelated branch (neither source nor destination) gets rejected by both.
3. `Transfer.reverse` restores `products.stock` and moves `product_items` back to `'Available'` at the source, mirroring `Transfer.create`'s decrement/mark-`'Transferred'` logic in reverse.
4. `routes/transferRoutes.js`'s new routes both require `transfers.manage`, matching every other route in that file.

Live end-to-end verification (create a transfer, cancel it, create another, reject it, confirm stock/IMEI restored each time) is deferred to Task 6 of this plan, run by the user.

- [ ] **Step 9: Commit**

```bash
git add models/transferModel.js controllers/transferController.js routes/transferRoutes.js views/transfers.ejs
git commit -m "feat(transfers): add cancel (source branch) and reject (destination branch) actions"
```

---

## Task 4: Real dashboard health check (super_admin)

**Files:**
- Modify: `controllers/superAdminController.js:56-63` (`getDashboard`'s hardcoded `dbStatus`)
- Modify: `views/super-admin/dashboard.ejs:187-190` (the "DB Master" badge)

**Interfaces:**
- Produces: `diagnostics.dbStatus` (`'Online'` | `'Degraded'` | `'Offline'`) and `diagnostics.dbLatencyMs` (`number | null`), passed into the `super-admin/dashboard` view.

- [ ] **Step 1: Replace the hardcoded `dbStatus` with a real check**

In `controllers/superAdminController.js`, replace lines 55-63:

```js
        const memoryUsage = process.memoryUsage();
        const diagnostics = {
            nodeVersion: process.version,
            platform: process.platform,
            memoryRss: (memoryUsage.rss / 1024 / 1024).toFixed(2) + ' MB',
            memoryHeap: (memoryUsage.heapUsed / 1024 / 1024).toFixed(2) + ' MB',
            dbStatus: 'Online',
            isolatedDbs: isolatedDbCount
        };
```

with:

```js
        const memoryUsage = process.memoryUsage();

        let dbStatus = 'Online';
        let dbLatencyMs = null;
        try {
            const dbCheckStart = Date.now();
            await db.query('SELECT 1');
            dbLatencyMs = Date.now() - dbCheckStart;
            dbStatus = dbLatencyMs > 500 ? 'Degraded' : 'Online';
        } catch (dbErr) {
            dbStatus = 'Offline';
        }

        const diagnostics = {
            nodeVersion: process.version,
            platform: process.platform,
            memoryRss: (memoryUsage.rss / 1024 / 1024).toFixed(2) + ' MB',
            memoryHeap: (memoryUsage.heapUsed / 1024 / 1024).toFixed(2) + ' MB',
            dbStatus,
            dbLatencyMs,
            isolatedDbs: isolatedDbCount
        };
```

- [ ] **Step 2: Verify syntax**

Run: `node -c controllers/superAdminController.js`
Expected: no output, exit code 0.

- [ ] **Step 3: Render the real status + latency in the view**

In `views/super-admin/dashboard.ejs`, replace lines 187-190:

```html
            <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200/50">
                <p class="text-[9px] font-black text-slate-400 uppercase tracking-widest font-outfit mb-1">DB Master</p>
                <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-600 text-[10px] font-black font-outfit"><%= diagnostics.dbStatus %></span>
            </div>
```

with:

```html
            <div class="p-4 rounded-2xl bg-slate-50 border border-slate-200/50">
                <p class="text-[9px] font-black text-slate-400 uppercase tracking-widest font-outfit mb-1">DB Master</p>
                <% const dbBadgeClass = diagnostics.dbStatus === 'Online' ? 'bg-emerald-50 border-emerald-200 text-emerald-600' : (diagnostics.dbStatus === 'Degraded' ? 'bg-amber-50 border-amber-200 text-amber-600' : 'bg-rose-50 border-rose-200 text-rose-600'); %>
                <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-[10px] font-black font-outfit <%= dbBadgeClass %>">
                    <%= diagnostics.dbStatus %><% if (diagnostics.dbLatencyMs !== null) { %> (<%= diagnostics.dbLatencyMs %>ms)<% } %>
                </span>
            </div>
```

- [ ] **Step 4: Verify syntax**

Run: `node -e "require('ejs').compile(require('fs').readFileSync('views/super-admin/dashboard.ejs', 'utf8'))"`
Expected: no output, exit code 0.

- [ ] **Step 5: Live read-only verification**

```bash
cat /tmp/rbac-test/super_sid.txt 2>/dev/null || /tmp/rbac-test/login.sh super@ifinance.com super123 > /tmp/rbac-test/super_sid.txt
/tmp/rbac-test/check.sh /tmp/rbac-test/super_sid.txt /super-admin/dashboard
```

Expected: `200`. Then fetch the page body to confirm the badge renders a plausible value:

```bash
curl -s -H "X-Forwarded-Proto: https" -H "Cookie: $(cat /tmp/rbac-test/super_sid.txt)" http://localhost:3000/super-admin/dashboard | grep -A1 "DB Master"
```

Expected: a line containing `Online (` followed by a small millisecond number and `ms)` — confirms the real `SELECT 1` round-trip against the co-located MySQL instance is fast (single-digit-to-low-double-digit ms), not the old hardcoded string.

- [ ] **Step 6: Commit**

```bash
git add controllers/superAdminController.js views/super-admin/dashboard.ejs
git commit -m "fix(super-admin): replace hardcoded DB health badge with a real SELECT 1 check"
```

---

## Task 5: Email dunning reminders

**Files:**
- Modify: `package.json` (add `resend`, `node-cron`)
- Create: `utils/mailer.js`
- Create: `jobs/expiryReminders.js`
- Modify: `app.js` (register the daily cron job)
- Modify: `controllers/superAdminController.js` (add `postTestEmail`)
- Modify: `routes/superAdminRoutes.js` (add test-email route)
- Modify: `views/super-admin/dashboard.ejs` (add "Kirim Test Email" button + result banner)

**Interfaces:**
- Produces: `utils/mailer.js` exports `{ isConfigured(): boolean, sendMail({ to, subject, html }): Promise<{ skipped: boolean }> }`.
- Produces: `jobs/expiryReminders.js` exports `{ runExpiryReminders(): Promise<void> }`.
- Produces: `POST /super-admin/settings/test-email`, permission `super_admin.settings`.
- Consumes: `companies.sub_expires_at` (`TIMESTAMP`, nullable — confirmed exact column name via `schema.sql:8`, not `subscription_expiry`) and `companies.sub_status` (`ENUM(...)`, confirmed via `schema.sql:7`). Consumes `process.env.RESEND_API_KEY` and `process.env.RESEND_FROM_EMAIL` — both already present in `.env` (added by the project owner directly, real Resend account, sender `onboarding@resend.dev`). Config presence must still be checked defensively (`isConfigured()`) so the app never crashes if the key is ever removed.

**Important — real credentials are already live:** Unlike a from-scratch SMTP setup, `.env` already has a working `RESEND_API_KEY`. This means `mailer.isConfigured()` will return `true` in this environment, and any call to `mailer.sendMail(...)` will attempt (and likely succeed at) a real external send via the Resend API. The implementer must NOT trigger a live send during this task's own verification — no hitting `/super-admin/settings/test-email` over curl, no calling `runExpiryReminders()` directly, no manually invoking `mailer.sendMail(...)` from a `node -e` one-liner. Verify everything statically (syntax checks, code tracing, and a config-presence check that stops short of actually sending). Live send verification is explicitly deferred to Task 6, run by the user, who already has a validated working Resend snippet.

- [ ] **Step 1: Add the new dependency**

In `package.json`, replace the `dependencies` block:

```json
  "dependencies": {
    "bcryptjs": "^3.0.3",
    "body-parser": "^1.20.2",
    "dotenv": "^16.4.5",
    "ejs": "^3.1.10",
    "exceljs": "^4.4.0",
    "express": "^4.19.2",
    "express-mysql-session": "^3.0.3",
    "express-rate-limit": "^8.5.2",
    "express-session": "^1.19.0",
    "helmet": "^8.2.0",
    "multer": "^2.2.0",
    "mysql2": "^3.9.7"
  },
```

with:

```json
  "dependencies": {
    "bcryptjs": "^3.0.3",
    "body-parser": "^1.20.2",
    "dotenv": "^16.4.5",
    "ejs": "^3.1.10",
    "exceljs": "^4.4.0",
    "express": "^4.19.2",
    "express-mysql-session": "^3.0.3",
    "express-rate-limit": "^8.5.2",
    "express-session": "^1.19.0",
    "helmet": "^8.2.0",
    "multer": "^2.2.0",
    "mysql2": "^3.9.7",
    "resend": "^4.0.1",
    "node-cron": "^3.0.3"
  },
```

Then run: `npm install`
Expected: `node_modules/resend` and `node_modules/node-cron` exist afterward, `package-lock.json` updated, no error output.

- [ ] **Step 2: Create `utils/mailer.js`**

```js
const { Resend } = require('resend');

function isConfigured() {
    return !!process.env.RESEND_API_KEY;
}

function getClient() {
    return new Resend(process.env.RESEND_API_KEY);
}

async function sendMail({ to, subject, html }) {
    if (!isConfigured()) {
        console.warn('[mailer] RESEND_API_KEY tidak dikonfigurasi, melewati pengiriman ke', to);
        return { skipped: true };
    }
    const resend = getClient();
    const { error } = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev',
        to,
        subject,
        html
    });
    if (error) {
        throw new Error(error.message || 'Gagal mengirim email melalui Resend.');
    }
    return { skipped: false };
}

module.exports = { isConfigured, sendMail };
```

Note: this uses CommonJS `require('resend')`, not the ESM `import { Resend } from 'resend'` form — the rest of this codebase is 100% CommonJS (every file uses `require`/`module.exports`, `package.json` has no `"type": "module"`), and the `resend` npm package supports both; using `require` here matches every other file in the repo.

- [ ] **Step 3: Verify syntax**

Run: `node -c utils/mailer.js`
Expected: no output, exit code 0.

- [ ] **Step 4: Create `jobs/expiryReminders.js`**

```js
const db = require('../config/db');
const mailer = require('../utils/mailer');

const MILESTONES = [7, 3, 1];

async function runExpiryReminders() {
    for (const daysLeft of MILESTONES) {
        let companies;
        try {
            const [rows] = await db.query(
                `SELECT id, name FROM companies
                 WHERE sub_status = 'active'
                 AND sub_expires_at IS NOT NULL
                 AND DATE(sub_expires_at) = DATE(NOW() + INTERVAL ? DAY)`,
                [daysLeft]
            );
            companies = rows;
        } catch (queryErr) {
            console.error(`[expiryReminders] Gagal mengambil daftar perusahaan untuk milestone H-${daysLeft}:`, queryErr.message);
            continue;
        }

        console.log(`[expiryReminders] Milestone H-${daysLeft}: ${companies.length} perusahaan cocok.`);

        for (const company of companies) {
            try {
                const [ownerRows] = await db.query(
                    "SELECT email FROM users WHERE company_id = ? AND role = 'owner' LIMIT 1",
                    [company.id]
                );
                if (ownerRows.length === 0) {
                    console.warn(`[expiryReminders] Tidak ada owner terdaftar untuk perusahaan ID ${company.id}, dilewati.`);
                    continue;
                }

                const ownerEmail = ownerRows[0].email;
                const result = await mailer.sendMail({
                    to: ownerEmail,
                    subject: `Langganan iFinance Pro Anda akan berakhir dalam ${daysLeft} hari`,
                    html: `<p>Halo,</p><p>Langganan perusahaan <strong>${company.name}</strong> akan berakhir dalam <strong>${daysLeft} hari</strong>. Silakan perpanjang langganan Anda melalui halaman Billing untuk menghindari gangguan layanan.</p>`
                });
                console.log(`[expiryReminders] ${result.skipped ? 'Dilewati (RESEND_API_KEY belum dikonfigurasi)' : 'Terkirim'} untuk perusahaan ID ${company.id} (${ownerEmail}), milestone H-${daysLeft}.`);
            } catch (sendErr) {
                console.error(`[expiryReminders] Gagal memproses pengingat untuk perusahaan ID ${company.id}:`, sendErr.message);
            }
        }
    }
}

module.exports = { runExpiryReminders };
```

- [ ] **Step 5: Verify syntax**

Run: `node -c jobs/expiryReminders.js`
Expected: no output, exit code 0.

- [ ] **Step 6: Register the daily cron job in `app.js`**

Insert after the `// Import subscription middleware` block (after line 286, before `// ── 5. Import Routes & Controllers ──`):

```js

// Jadwal pengingat kedaluwarsa langganan (harian jam 08:00 waktu server)
const cron = require('node-cron');
const { runExpiryReminders } = require('./jobs/expiryReminders');
cron.schedule('0 8 * * *', () => {
    runExpiryReminders().catch(err => console.error('[expiryReminders] Gagal menjalankan jadwal harian:', err.message));
});
```

- [ ] **Step 7: Verify syntax**

Run: `node -c app.js`
Expected: no output, exit code 0.

- [ ] **Step 8: Add the test-email endpoint**

In `controllers/superAdminController.js`, add near the top of the file (after the existing `bcrypt`/`AuditLog` requires, before `addMonths`):

```js
const mailer = require('../utils/mailer');
```

Then add a new exported function, after `exports.getAuditLogsPage`'s closing `};` from Task 1 (or, if Task 1 hasn't landed yet in file order, after `exports.getDashboard`'s closing `};`):

```js

exports.postTestEmail = async (req, res) => {
    try {
        const { to } = req.body;
        if (!to) {
            return res.status(400).send('Alamat email tujuan wajib diisi.');
        }
        const result = await mailer.sendMail({
            to,
            subject: 'Test Email — iFinance Pro Platform',
            html: '<p>Ini adalah email uji coba dari panel Super Admin iFinance Pro. Jika Anda menerima email ini, konfigurasi pengiriman email platform berfungsi dengan benar.</p>'
        });
        res.redirect(`/super-admin/dashboard?test_email=${result.skipped ? 'skipped' : 'sent'}`);
    } catch (error) {
        res.redirect('/super-admin/dashboard?test_email=failed');
    }
};
```

- [ ] **Step 9: Register the test-email route**

In `routes/superAdminRoutes.js`, insert after the `/super-admin/settings/update` route (after line 15):

```js
router.post('/super-admin/settings/test-email', isAuthenticated, requirePermission('super_admin.settings'), superAdminController.postTestEmail);
```

- [ ] **Step 10: Verify syntax**

Run: `node -c controllers/superAdminController.js && node -c routes/superAdminRoutes.js`
Expected: no output, exit code 0.

- [ ] **Step 11: Add the "Kirim Test Email" button and result banner to the dashboard view**

In `views/super-admin/dashboard.ejs`, find the "SaaS Platform Settings" card's closing `</form>` (the form ending right before the "Create Voucher" card, i.e. right after the `Simpan Konfigurasi` button's `</form>` — the form starting with `action="/super-admin/settings/update"`). Insert this immediately after that `</form>` tag, still inside the same `<div class="clay-card ...">` card that wraps the settings form:

```html

        <% if (locals.query && query.test_email) { %>
            <div class="mt-3 p-3 rounded-xl text-[10px] font-bold <%= query.test_email === 'sent' ? 'bg-emerald-50 text-emerald-600 border border-emerald-200' : (query.test_email === 'skipped' ? 'bg-amber-50 text-amber-600 border border-amber-200' : 'bg-rose-50 text-rose-600 border border-rose-200') %>">
                <% if (query.test_email === 'sent') { %>Email test berhasil dikirim.<% } %>
                <% if (query.test_email === 'skipped') { %>Pengiriman email belum dikonfigurasi (RESEND_API_KEY kosong) — dilewati, tidak error.<% } %>
                <% if (query.test_email === 'failed') { %>Gagal mengirim email test.<% } %>
            </div>
        <% } %>
        <form action="/super-admin/settings/test-email" method="POST" class="flex items-center gap-2 mt-3">
            <input type="email" name="to" required placeholder="alamat@email-tujuan.com" class="flex-1 p-2.5 rounded-xl clay-input text-[10px]">
            <button type="submit" class="cursor-pointer px-4 py-2.5 bg-slate-700 hover:bg-slate-800 text-white font-black rounded-xl transition-all text-[9px] uppercase font-outfit tracking-wider shadow-sm whitespace-nowrap">
                Kirim Test Email
            </button>
        </form>
```

This uses EJS's `locals.query` (Express's `req.query`, available in every EJS template automatically via `res.render`) to read the `?test_email=` redirect param set by `postTestEmail` — no extra variable needs to be passed from the controller.

- [ ] **Step 12: Verify syntax**

Run: `node -e "require('ejs').compile(require('fs').readFileSync('views/super-admin/dashboard.ejs', 'utf8'))"`
Expected: no output, exit code 0.

- [ ] **Step 13: Verify config detection without sending a real email**

`RESEND_API_KEY` is already set for real in `.env` in this environment, so calling `mailer.sendMail(...)` here would send an actual email — do not do that in this task. Instead, confirm only that `isConfigured()` correctly detects the key's presence, without ever sending:

```bash
node -e "require('dotenv').config(); console.log(require('./utils/mailer').isConfigured())"
```

Expected: `true` (confirms `RESEND_API_KEY` is present and `isConfigured()`'s boolean check works) — this reads only whether the env var exists, never its value, and makes no network call. Do not additionally call `sendMail`, `postTestEmail`, or `runExpiryReminders` in this task; a real send is confirmed later in Task 6 by the user.

- [ ] **Step 14: Verify the cron job doesn't crash on boot with no matching companies**

This requires loading `app.js`, which opens a live DB connection at startup — per the Global Constraints, do not do this by directly requiring the file. Instead, statically confirm `jobs/expiryReminders.js`'s query syntax is valid by checking it parses as a template literal with correct placeholder count (one `?` for `daysLeft`), and confirm `cron.schedule('0 8 * * *', ...)` is syntactically well-formed (checked already by `node -c app.js` in Step 7). Full live-cron verification (confirming the job actually fires and logs `0 companies matched` against the live app) is deferred to Task 6 of this plan, run by the user, since it requires restarting the live app process to load the new `require('node-cron')` and `require('./jobs/expiryReminders')` lines — restarting is out of bounds without fresh explicit confirmation per the Global Constraints.

- [ ] **Step 15: Commit**

```bash
git add package.json package-lock.json utils/mailer.js jobs/expiryReminders.js app.js controllers/superAdminController.js routes/superAdminRoutes.js views/super-admin/dashboard.ejs
git commit -m "feat(super-admin): add Resend-based subscription expiry email reminders (7/3/1 day milestones)"
```

---

## Task 6: Manual end-to-end verification (run by user, not an agent)

**Files:** none (pure verification, no code changes) — mirrors `.superpowers/sdd/task-11-checklist.md`'s format and role from the prior RBAC cleanup.

**Interfaces:** none.

- [ ] **Step 1: Restart the live app (only with your fresh explicit go-ahead at that point)**

The new `node-cron`/`resend` requires in `app.js` and the schema self-migration in Task 2 both need a restart to take effect (the live process has been running since before this round of changes). Confirm with the user immediately before running:

```bash
# Only after explicit confirmation:
pkill -f "node app.js"
nohup node app.js > /tmp/app.log 2>&1 &
```

Expected console output in `/tmp/app.log`: `✅ [Database] Berhasil terhubung ke database utama.`, `✅ iFinance Pro berjalan di http://localhost:3000`, plus the new migration log line `✅ [DB Migration] Kolom status dan created_by_user_id berhasil ditambahkan ke incomes.` (only on the very first boot after this change — subsequent restarts will skip it since the columns now exist).

- [ ] **Step 2: Audit log leak fix (Task 1)**

Log in as `super@ifinance.com` / `super123`. Visit `/super-admin/audit-logs` — confirm rows from multiple companies appear with correct company names, and the filter dropdown narrows to one company when selected. Visit `/auth/audit-logs` — confirm it now returns 403 (previously returned 200 with all tenants' logs interleaved). Log in as `owner@iphonepro.com` / `owner123`, visit `/auth/audit-logs` — confirm it still works and shows only that company's logs.

- [ ] **Step 3: Void-sale (Task 2)**

Log in as `kasir.aceh@iphonepro.com` / `kasir123`. Make a sale via `/finance/cashier`. Confirm the new "Transaksi Saya (15 Menit Terakhir)" panel shows the sale with a "Batalkan" button. Click it — confirm the sale disappears from the dashboard's income totals, the sold IMEI (if any) returns to "Available" status, and `products.stock` is restored by the sold quantity. Try voiding the same sale again — expect an error message about it already being voided. Log in as `kasir.medan@iphonepro.com` / `kasir123` and confirm you cannot see or void the Aceh cashier's sale.

- [ ] **Step 4: Transfer cancel/reject (Task 3)**

Log in as `manager.aceh@iphonepro.com` / `manager123`. Create a transfer to Medan via `/finance/transfers`. Confirm a "Batalkan" button appears (source branch). Click it — confirm the transfer's status becomes "Cancelled" and stock/IMEI are restored at Aceh. Create another transfer to Medan. Log in as `manager.medan@iphonepro.com` / `manager123` — confirm a "Tolak" button appears (destination branch) alongside "Terima Barang". Click "Tolak" — confirm status becomes "Rejected" and stock/IMEI are restored back at Aceh (the source), not Medan. Confirm a `Completed` transfer shows neither button.

- [ ] **Step 5: Dashboard health check (Task 4)**

Log in as `super@ifinance.com` / `super123`, visit `/super-admin/dashboard` — confirm the "DB Master" badge shows "Online" with a plausible millisecond latency number next to it (not a flat hardcoded value).

- [ ] **Step 6: Email dunning (Task 5)**

Still as super_admin on `/super-admin/dashboard`, use the new "Kirim Test Email" field, entering a real address you can check (e.g. your own inbox — `RESEND_API_KEY` is a genuine, live Resend credential, so this WILL send a real email). Confirm the page reloads with a "berhasil dikirim" banner (not "skipped" — `isConfigured()` should be `true`) and that the email actually arrives. Check `/tmp/app.log` around 08:00 server time (or whenever the daily schedule next fires within the 7-day session window) for a log line like `[expiryReminders] Milestone H-7: 0 perusahaan cocok.` confirming the cron job runs without crashing.

- [ ] **Step 7: Report back**

Tell the agent which steps passed as expected, and flag any deviation (unexpected error, wrong stock/IMEI state, missing button, wrong badge color) as a discrepancy for further investigation.
