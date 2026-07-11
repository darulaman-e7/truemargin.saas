# RBAC / Permission Cleanup — Design Spec

**Date**: 2026-07-07
**Status**: Approved by user, pending implementation plan

## Problem

The app has 4 roles (`super_admin`, `owner`, `manager`, `employee` — UI label "Karyawan/Kasir") enforced via a `hasRole(allowedRoles)` middleware. The mechanism itself is consistent, but its usage is messy:

- Role arrays like `['owner','manager']` are hardcoded as string literals at 20+ call sites across route files, with no central definition.
- Several controllers (`branchController.js`, `userController.js`) re-check the same role condition already enforced by the route's `hasRole()` — dead redundancy that can silently drift out of sync.
- Dead code: `isOwner` and `isOwnerOrManager` in `middleware/authMiddleware.js` are defined but never used anywhere.
- Security gap: `GET /super-admin/impersonate/stop` (`routes/superAdminRoutes.js:30`) has no route-level role check at all — it relies on `req.session.originalSuperAdmin` being checked inside `superAdminController.stopImpersonating`, unlike every other super-admin route.
- Branch-scoping (managers/employees restricted to their own branch) is re-implemented ad hoc, inline, per controller method (`financeController.js`, `branchController.js`, 8+ call sites) instead of through a shared helper.
- View-level role conditionals (`<% if (user.role === 'owner') %>`) are scattered across ~10 EJS files with no shared helper, so each view independently re-derives what a role can see.

## Goal

Reorganize authorization into a centralized, permission-based model without changing any existing access behavior (this is a structural cleanup, not a policy change), while fixing the one confirmed security gap and adding audit logging for denied access attempts.

## Non-goals

- No per-tenant/per-company customizable permissions. The permission matrix is fixed and global across all companies (confirmed decision — can be revisited later without architectural rework).
- No new product features (analytics, plan-tier management, company profile pages, etc.) — a separate list of feature gaps per role was identified during discussion and is deferred to a future brainstorming session, not part of this spec.
- No automated test suite exists in this project; verification will be manual.

## Architecture

### 1. `config/permissions.js` (new)

Defines `ROLE_PERMISSIONS`, a map of role → list of permission strings in `"resource.action"` form.

**`super_admin`'s bypass is scoped, not universal.** Pre-refactor, `super_admin` did NOT have direct (non-impersonated) access to tenant routes like `/finance`, `/branches`, `/auth/users`, `/finance/billing` — those routes' `hasRole([...])` arrays never included `super_admin`. A blanket "super_admin bypasses every permission check" design would silently grant `super_admin` new direct access to all of these, breaking the "no behavior change" goal. So `hasPermission` bypasses ONLY for permission strings in the `super_admin.*` namespace (super_admin's own platform-management routes); every other permission (tenant-scoped: `finance.*`, `branches.*`, `users.*`, `billing.*`, `suppliers.*`, `transfers.*`) is resolved against `ROLE_PERMISSIONS` exactly like any other role, with NO entry for `super_admin` — meaning `super_admin` is denied those permissions directly, exactly matching current behavior (it must impersonate an owner to reach them, same as today).

**One exception, exactly matching current behavior:** `routes/auditRoutes.js:6` already grants `super_admin` direct (non-impersonated) access via `hasRole(['owner', 'super_admin'])`. To preserve this, `ROLE_PERMISSIONS` gets an explicit `super_admin: ['audit.view']` entry — the only tenant-scoped permission `super_admin` is directly granted, matching the one existing route that already allows it.

Permission matrix (derived 1:1 from current effective behavior — see Appendix for source routes):

| Permission | owner | manager | employee | super_admin (direct, non-impersonated) |
|---|---|---|---|---|
| `dashboard.view` | ✅ | ✅ | ✅ | ❌ |
| `finance.cashier` | ✅ | ✅ | ✅ | ❌ |
| `finance.view` | ✅ | ✅ | ❌ | ❌ |
| `finance.manage` | ✅ | ✅ | ❌ | ❌ |
| `suppliers.manage` | ✅ | ✅ | ❌ | ❌ |
| `transfers.manage` | ✅ | ✅ | ❌ | ❌ |
| `branches.view` | ✅ | ✅ | ❌ | ❌ |
| `branches.manage` | ✅ | ❌ | ❌ | ❌ |
| `users.manage` | ✅ | ❌ | ❌ | ❌ |
| `billing.manage` | ✅ | ❌ | ❌ | ❌ |
| `audit.view` | ✅ | ❌ | ❌ | ✅ |

`super_admin.*` permissions (company management, promos, broadcasts, tickets, settings, impersonation) are exclusively super_admin's domain via the scoped namespace bypass — never granted to any other role. All other tenant-scoped access for `super_admin` only happens through impersonation (at which point `req.session.userRole` becomes the impersonated owner's role, and normal owner permissions apply).

### 2. `requirePermission(...permissions)` middleware (in `middleware/authMiddleware.js`)

Replaces `hasRole([...])` as the guard used on routes. Resolves `req.session.userRole` against `ROLE_PERMISSIONS`; super_admin always passes. On failure: writes an `AuditLog.log(...)` entry with action `'Access Denied'` (including attempted permission, method, and path) via the existing `models/auditModel.js`, then responds 403.

`hasRole()` itself is kept as the low-level primitive `requirePermission` builds on; it is not called directly from route files anymore.

### 3. `res.locals.can(permission)` view helper

Set once in `app.js` alongside the existing `res.locals.user` assignment. Allows views to do `<% if (can('branches.manage')) { %>` instead of comparing `user.role` directly. All ~10 EJS files with inline role checks are migrated to this helper.

### 4. `utils/scope.js` (new) — branch scoping

- `getEffectiveBranchId(req)`: returns `null` for `owner` (unscoped — sees all branches in their company), returns `req.session.branchId` for `manager`/`employee`.
- `assertBranchOwnership(branchId, companyId)`: queries `branches` to confirm the branch belongs to the company, consolidating the inline checks currently duplicated in controllers like `financeController.addEmployee`.

All ad hoc `if (userRole !== 'owner') { branchId = req.session.branchId }` blocks in `financeController.js` and `branchController.js` are replaced with calls to these helpers.

### 5. Controller cleanup

Redundant role re-checks in `branchController.js` (`getBranches`, `createBranch`, `editBranch`, `removeBranch`) and `userController.js` (all methods) are removed — once `requirePermission` has passed at the route level, the controller trusts it.

## Security fix

`routes/superAdminRoutes.js:30` (`GET /super-admin/impersonate/stop`) currently has no route-level guard at all — only an inline `if (req.session.originalSuperAdmin)` check inside the controller. Note this route is deliberately hit while `req.session.userRole` holds the **impersonated owner's role** (not `super_admin` — that's the whole point of impersonation), so it cannot be gated with `requirePermission('super_admin.impersonate')` like other super-admin routes; a role check would lock the real super admin out of ending their own impersonation session.

The correct fix is a small dedicated middleware, `requireImpersonating` (added to `middleware/authMiddleware.js`), that checks `req.session && req.session.originalSuperAdmin` and otherwise redirects to `/auth/logout` — i.e. the exact check already inside the controller, promoted to route level so the guard is visible in the route file like every other route, instead of being buried inside the handler. The controller keeps its own check too (defense in depth).

## Migration plan

Ordered so the app is never in a broken state between steps:

1. Add `config/permissions.js`, `requirePermission()`, and `can()` — pure additions, no existing route touched yet.
2. Add `utils/scope.js`.
3. Convert route files one at a time (`financeRoutes.js`, `supplierRoutes.js`, `transferRoutes.js`, `branchRoutes.js`, `userRoutes.js`, `billingRoutes.js`, `superAdminRoutes.js`, `auditRoutes.js`) from `hasRole([...])` to `requirePermission('...')`. Manually verify each file's routes before moving to the next.
4. Remove redundant controller-level role re-checks.
5. Replace inline branch-scoping logic with `utils/scope.js` helpers.
6. Migrate the ~10 EJS views from `user.role === ...` to `can('...')`.
7. Delete dead code: `isOwner`, `isOwnerOrManager` in `middleware/authMiddleware.js`.
8. Apply the impersonate/stop security fix (`requireImpersonating` middleware).
9. Wire up `AuditLog.log(..., 'Access Denied', ...)` inside `requirePermission`.

## Verification

No automated test suite exists in this project. Verification is manual: log in as each of the 4 roles and exercise every route listed in the Appendix, confirming the resulting access (allow/deny) is identical to pre-refactor behavior — with two intentional exceptions: the impersonate/stop gap is now closed, and denied attempts now produce an audit log entry visible on `/auth/audit-logs`.

## Appendix — source routes behind the permission matrix

Full `hasRole(...)` call inventory (file:line → role array → method + path) and the "isAuthenticated-only" routes (open to all logged-in roles, including employee — the cashier flow) that this matrix was derived from is recorded in the exploration notes gathered during brainstorming. Key entries:

- `finance.cashier`: `routes/financeRoutes.js:10` (`GET /finance/cashier`), `:17` (`POST /finance/income`) — currently `isAuthenticated` only, no role restriction.
- `finance.view` / `finance.manage`: `routes/financeRoutes.js:7,13,16,18,21,22,25-29,32-35,38,39,42,43` — all `hasRole(['owner','manager'])`.
- `suppliers.manage`: `routes/supplierRoutes.js:7-11` — `hasRole(['owner','manager'])`.
- `transfers.manage`: `routes/transferRoutes.js:7-9` — `hasRole(['owner','manager'])`.
- `branches.view`: `routes/branchRoutes.js:7` — `hasRole(['owner','manager'])`.
- `branches.manage`: `routes/branchRoutes.js:8-10` — `hasRole(['owner'])`.
- `users.manage`: `routes/userRoutes.js:7-11` — `hasRole(['owner'])`.
- `billing.manage`: `routes/billingRoutes.js:14,15,18,19,22` — `hasRole(['owner'])`.
- `audit.view`: `routes/auditRoutes.js:6` — `hasRole(['owner','super_admin'])`.
- `super_admin.*`: `routes/superAdminRoutes.js:7-29` — `hasRole(['super_admin'])`, plus `:30` (impersonate/stop, currently unguarded — see Security fix above).

## Deferred backlog (not part of this spec)

Identified during discussion as a much larger, separate body of work — a full product feature roadmap per role, not an authorization cleanup:

- **Super admin**: structured plan/tier management UI, business analytics (MRR, churn, active companies), multi-admin sub-roles, suspend reason tracking, system health monitoring.
- **Owner**: company profile/settings page, cross-branch analytics dashboard, user session management (view/force-logout), self-service export/backup.
- **Manager**: branch-specific KPI dashboard, visibility into pending owner approvals.
- **Employee**: personal sales/commission history, attendance/clock-in.
