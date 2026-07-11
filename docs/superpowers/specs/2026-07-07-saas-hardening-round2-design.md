# SaaS Hardening Round 2 — Design

**Context:** Follow-up to the RBAC permission cleanup (see `2026-07-07-rbac-permission-cleanup-design.md`). After that refactor was verified live across all 4 roles, a feature-completeness survey (3 parallel codebase audits covering super_admin, owner/manager, and billing/karyawan) identified 5 concrete gaps standing between the current app and an "industrial-grade" multi-tenant SaaS. This spec covers fixing all 5.

**Goal:** Close 5 independent gaps: a cross-tenant audit-log data leak, a missing sale-void capability for cashiers, a missing cancel/reject path for inter-branch transfers, a fake dashboard health check, and the absence of any expiry-reminder notification system.

**Scope:** All 5 items are independent (different controllers/tables, no shared code path) and are delivered as 5 separate tasks in one implementation plan, executed sequentially via `subagent-driven-development`, directly on `main` (matches the RBAC cleanup's established working pattern — user consent already on file for this mode of working).

**Out of scope:** Payment gateway refund automation, subscription self-service cancellation, 2FA, usage-based billing — these were also flagged during the survey but are larger product decisions deferred for a future round.

---

## Component 1 — Fix cross-tenant audit-log leak (super_admin)

**Problem:** `routes/auditRoutes.js` has a single route, `GET /audit-logs` (permission `audit.view`), shared by both tenant owners and super_admin. `controllers/auditController.js:6` reads `req.session.companyId`, which is `undefined` for a super_admin session. `models/auditModel.js:55` (`getAll(companyId = null)`) receives that `undefined`, and JS default-parameter substitution turns it into `null`, which its own logic (`if (companyId !== null)`) treats as "no filter" — so the query drops the `WHERE company_id = ?` clause entirely and returns **all tenants' audit logs interleaved**, capped at a flat 500 rows with no pagination and no per-company filter.

**Fix:**
- Add a dedicated route `GET /super-admin/audit-logs`, guarded by `requirePermission('super_admin.audit')`. No change needed in `config/permissions.js` for this to work: `hasPermission()`'s existing scoped bypass (`role === 'super_admin' && permission.startsWith('super_admin.')`) already grants any `super_admin.*`-prefixed permission automatically — this just follows the same naming convention as the other routes in `routes/superAdminRoutes.js`.
- New controller function `getAuditLogsPage` in `controllers/superAdminController.js`: accepts a `company_id` query param (optional filter dropdown) and `page` query param (pagination, 50 rows/page).
- Modify `models/auditModel.js`'s `getAll` to accept `{ companyId, page, pageSize }` and always apply `LIMIT ? OFFSET ?` instead of a hardcoded `LIMIT 500`; keep the existing `companyId !== null` filter behavior (tenant callers still pass their own `companyId`, unaffected).
- New view `views/super-admin/audit-logs.ejs`: company filter `<select>` (populated from `companies` table), paginated table, reusing the row layout from `views/audit.ejs`.
- `controllers/auditController.js`'s existing `getAuditLogsPage` (tenant route) stops being reachable by super_admin in practice once the new route exists, but no code change is required there — `audit.view` is not granted to `super_admin` in `ROLE_PERMISSIONS` today apart from the historical grant; **remove `'audit.view'` from `ROLE_PERMISSIONS.super_admin` in `config/permissions.js`** (now redundant/wrong since super_admin gets its own route) and add a link to the new page from `views/super-admin/dashboard.ejs`'s nav.
- Update `routes/auditRoutes.js` comment/route to stay owner/manager-only in practice (already the case once the permission grant above is removed — `requirePermission('audit.view')` will then correctly reject super_admin with 403, matching how every other tenant-only route already behaves for super_admin).

**Testing:** As super_admin, hit the new `/super-admin/audit-logs` route, confirm rows from multiple companies appear with correct `company_name` and the filter dropdown narrows to one company. As super_admin, hit the old `/auth/audit-logs` route, confirm it now 403s. As owner, confirm `/auth/audit-logs` is unaffected (still scoped to their own company, still works).

---

## Component 2 — Void/cancel-sale for cashiers

**Problem:** No route/controller anywhere supports voiding a sale. A cashier's mis-keyed transaction can only be corrected via the `finance.manage`-gated returns flow, which cashiers (`employee` role) cannot access — so a wrong sale is effectively permanent from the cashier's perspective until a manager/owner intervenes manually.

**Important finding from spec self-review:** `employees` has no `user_id` column (see `schema.sql:56-68`) — `incomes.employee_id` is a free-form dropdown selected at checkout for payroll-commission attribution (`views/cashier.ejs:81-85`), and is **not** the same as the logged-in session user. There is no existing column anywhere on `incomes` that records which login/session actually processed the sale. A second column is needed to track that.

**Data model change:** Add two self-migrating columns to `incomes` (same pattern already used in `models/auditModel.js:4-17` and `controllers/authController.js:8-16` — `SHOW COLUMNS ... LIKE`, then `ALTER TABLE` if missing, wrapped in a top-level IIFE in `models/financeModel.js`):
```sql
ALTER TABLE incomes
    ADD COLUMN status ENUM('Completed','Voided') NOT NULL DEFAULT 'Completed',
    ADD COLUMN created_by_user_id INT DEFAULT NULL
```
`addIncome` must be updated to write `req.session.userId` into `created_by_user_id` on every insert (both the main insert and the refund-path insert around `financeController.js:1132-1134` — leave the refund path's value as whatever processed the return, same field, same meaning: who ran this register transaction).

**New endpoint:** `POST /finance/income/:id/void`, permission `finance.cashier` (same permission as creating a sale — every role that can sell can void their own recent sale), registered in `routes/financeRoutes.js`, handled by a new `voidIncome` function in `controllers/financeController.js`.

**Logic (transactional, mirrors `addIncome`'s connection/transaction pattern):**
1. Fetch the income row by `id` + `company_id` (reject if not found → 404-equivalent error message).
2. Check `income.created_by_user_id === req.session.userId`. Reject with 403 if the requester isn't the session that created the sale. Owner/manager are **not** granted a bypass in this version (matches the chosen design: only the original operator can self-void, within the window; anything else still goes through the existing manager-gated returns flow). Rows inserted before this migration will have `created_by_user_id = NULL` and can never match — acceptable, since those predate the void feature entirely and should go through returns.
3. Check `income.status === 'Completed'` (reject double-void) and `NOW() - income.transaction_date <= 15 minutes` (reject with a clear "batas waktu void sudah lewat, gunakan retur" message otherwise).
4. `UPDATE incomes SET status = 'Voided' WHERE id = ?`.
5. `UPDATE product_items SET status = 'Available', income_id = NULL WHERE income_id = ?` (reverses the exact update `addIncome` made).
6. `UPDATE products SET stock = stock + ? WHERE id = ?` using the income's `quantity` (restores stock).
7. Write an audit log entry, action `'Sale Voided'`, detail includes invoice number, product name, quantity.
8. Commit; redirect back to `/finance/cashier` (matches `addIncome`'s existing employee redirect target).

**Reporting impact:** `models/financeModel.js`'s `getSummary` and any other query that sums `incomes.total_selling_price`/`profit` (dashboard, Excel export, logs page) must add `AND status = 'Completed'` (or `!= 'Voided'`) to exclude voided sales from totals. Identify every such query during implementation via `grep -n "FROM incomes" controllers/ models/` and update each one.

**View change:** `views/cashier.ejs` (or wherever the cashier's own recent-sales list is rendered, if one exists) gets a "Void" button next to sales still inside the 15-minute window and still `Completed`; if no such list currently exists in the cashier view, add a minimal "Transaksi Terakhir Saya" panel showing the cashier's own last few sales with the void action — needed for the feature to be usable at all.

**Testing:** As kasir, make a sale, immediately void it — confirm stock/IMEI restored, income shows `Voided`, doesn't appear in dashboard totals. Try voiding a >15-minute-old sale — expect rejection. Try voiding another cashier's sale — expect 403. Try double-voiding — expect rejection.

---

## Component 3 — Transfer cancel/reject

**Problem:** `stock_transfers.status` only ever transitions `In Transit` → `Completed` via `approveTransfer`/`Transfer.approve`. There is no way to reverse a transfer sent to the wrong branch or by mistake — it sits `In Transit` forever unless manually fixed in the database.

**New endpoints**, both permission `transfers.manage`, registered in `routes/transferRoutes.js`:
- `POST /finance/transfers/:id/cancel` — source branch (or owner) only.
- `POST /finance/transfers/:id/reject` — destination branch (or owner) only.

**New model functions** in `models/transferModel.js`, both taking `(companyId, transferId, connection)`, sharing the restore logic already proven in `Transfer.approve`'s IMEI-handling (lines 102-123) but reversing it back to the source instead of moving to a target:
```js
reverse: async (companyId, transferId, newStatus, connection = null) => {
    // newStatus is 'Cancelled' (from cancelTransfer) or 'Rejected' (from rejectTransfer)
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
One shared model function, `Transfer.reverse`, is called by both the cancel and reject controller actions with a different `newStatus` — avoids duplicating the restore logic twice.

**Controller logic** (`controllers/transferController.js`), mirroring `approveTransfer`'s branch-ownership check pattern:
- `cancelTransfer`: fetch transfer, verify `status === 'In Transit'`, verify `getEffectiveBranchId(req)` is either `null` (owner) or matches `transfer.from_branch_id`, call `Transfer.reverse(..., 'Cancelled', ...)`, audit log `'Transfer Cancelled'`.
- `rejectTransfer`: same but verify branch match against `transfer.to_branch_id`, call `Transfer.reverse(..., 'Rejected', ...)`, audit log `'Transfer Rejected'`.

**View change:** `views/transfers.ejs` gets a "Batalkan" button (visible when `transfer.status === 'In Transit'` and the viewer's branch matches `from_branch_id`, or viewer is owner) and a "Tolak" button (visible when `status === 'In Transit'` and viewer's branch matches `to_branch_id`, or viewer is owner) alongside the existing "Setujui" button.

**Testing:** As manager Aceh, create a transfer to Medan, then cancel it as Aceh — confirm stock/IMEI restored at Aceh, status `Cancelled`. Create another transfer, reject it as manager Medan — confirm stock/IMEI restored at Aceh (source), status `Rejected`. Confirm a `Completed` transfer cannot be cancelled/rejected. Confirm a manager from an unrelated branch gets 403 on both actions.

---

## Component 4 — Real dashboard health check (super_admin)

**Problem:** `controllers/superAdminController.js:61` hardcodes `dbStatus: 'Online'` in the dashboard data — it's never actually checked.

**Fix:** In `getDashboard`, replace the hardcoded value with a real check:
```js
let dbStatus = 'Online';
let dbLatencyMs = null;
try {
    const start = Date.now();
    await db.query('SELECT 1');
    dbLatencyMs = Date.now() - start;
    dbStatus = dbLatencyMs > 500 ? 'Degraded' : 'Online';
} catch (err) {
    dbStatus = 'Offline';
}
```
Pass `dbStatus` and `dbLatencyMs` to the view; `views/super-admin/dashboard.ejs` renders a colored badge (green/yellow/red) plus the latency number.

**Testing:** Load the dashboard, confirm it shows `Online` with a plausible latency (single-digit-to-low-double-digit ms against the local co-located MySQL). No way to safely simulate a real DB outage against production for this task — code-review-level verification (confirm the query runs, confirm the try/catch and threshold logic) is sufficient; this is a monitoring nicety, not a security-critical path.

---

## Component 5 — Email dunning reminders

**Problem:** No scheduled job or email exists anywhere for subscription-expiry reminders — only the in-app banner in `middleware/subscriptionMiddleware.js`. For an "industrial-grade" SaaS, proactive email reminders before a subscription lapses are expected.

**New dependencies:** `nodemailer`, `node-cron` — add to `package.json`.

**New config (`.env`, documented in `.env.example` if one exists, or a comment block in `config/` if not):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`. All optional — absence must not crash the app or the cron job.

**New module `utils/mailer.js`:**
```js
const nodemailer = require('nodemailer');

function isConfigured() {
    return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransporter() {
    return nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: parseInt(process.env.SMTP_PORT || '587'),
        secure: process.env.SMTP_PORT === '465',
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    });
}

async function sendMail({ to, subject, html }) {
    if (!isConfigured()) {
        console.warn('[mailer] SMTP not configured, skipping send to', to);
        return { skipped: true };
    }
    const transporter = getTransporter();
    await transporter.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject, html });
    return { skipped: false };
}

module.exports = { isConfigured, sendMail };
```

**New cron job**, registered from `app.js` at startup (guarded so it only schedules once, following the existing pattern of top-level setup calls already in `app.js`):
```js
const cron = require('node-cron');
const { runExpiryReminders } = require('./jobs/expiryReminders');
cron.schedule('0 8 * * *', runExpiryReminders); // daily 08:00 server time
```

**New `jobs/expiryReminders.js`:**
- Query `companies` where `subscription_expiry` falls exactly 7, 3, or 1 day(s) from now (three separate `DATE(subscription_expiry) = DATE(NOW() + INTERVAL N DAY)` checks — send once per milestone, not every day in a range, to avoid spamming).
- For each match, look up the owner's email (`users` table, `role = 'owner'`, matching `company_id`), call `mailer.sendMail(...)` with a template appropriate to N (7/3/1 days), log the result (sent/skipped/failed) — failure for one company must not stop processing the rest (wrap each company's send in its own try/catch).
- Exported as `runExpiryReminders` so it can also be invoked directly for the settings-page test button.

**New endpoint:** `POST /super-admin/settings/test-email`, permission `super_admin.settings`, calls `mailer.sendMail` with a fixed test template to an address from the request body; returns success/failure/`skipped` (SMTP not configured) as a flash message or JSON, rendered as a result banner on `views/super-admin/dashboard.ejs`'s settings section (wherever `postUpdateSettings`'s form already lives).

**Testing:** With no SMTP env vars set, hit the test-email endpoint — confirm it returns "skipped, SMTP not configured" without throwing. Manually invoke `runExpiryReminders()` against the seed data (which likely has no companies within the 7/3/1-day windows) to confirm it runs without error and logs "0 companies matched" or similar — do not attempt a live send without real SMTP credentials, since none exist yet.

---

## Cross-cutting notes

- All 5 components follow the codebase's existing conventions: `requirePermission(...)` route guards, `getEffectiveBranchId`/branch-ownership checks for anything branch-scoped, `AuditLog.log(...)` for every state-changing action, transactional `connection.beginTransaction()/commit()/rollback()` for anything touching more than one table, and the self-migrating `SHOW COLUMNS`/`ALTER TABLE` pattern for schema changes (no formal migration framework exists in this repo).
- No component requires touching `middleware/subscriptionMiddleware.js`, `views/billing.ejs`, `views/layouts/header.ejs`, or `views/lockscreen.ejs` — the 4 files with pre-existing uncommitted WIP from earlier in this project must stay untouched, same constraint as during the RBAC cleanup.
- Same production-DB-safety posture as the RBAC cleanup applies: implementer subagents verify via `node -c` syntax checks and static tracing; no live mutation testing against real tenant data without explicit confirmation, and no restarting the live app process without a fresh explicit confirmation (the live app is still the same bare `node app.js` process with no supervisor, restarted once already this session).
