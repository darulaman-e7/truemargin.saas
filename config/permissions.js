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
    super_admin: []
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
