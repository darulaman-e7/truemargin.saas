// ============================================================
// authMiddleware.js — iFinance Pro Security Layer
// ============================================================

const { hasPermission } = require('../config/permissions');
const AuditLog = require('../models/auditModel');

/**
 * isAuthenticated — Wajib login sebelum mengakses halaman manapun.
 * Jika belum login, redirect ke halaman welcome.
 */
exports.isAuthenticated = (req, res, next) => {
    if (req.session && req.session.userId) {
        return next();
    }
    // Simpan URL yang dituju agar bisa redirect setelah login (opsional)
    req.session.returnTo = req.originalUrl;
    return res.redirect('/welcome');
};

/**
 * isGuest — Mencegah user yang SUDAH login mengakses halaman welcome/login.
 * Jika sudah login, langsung ke dashboard.
 */
exports.isGuest = (req, res, next) => {
    if (req.session && req.session.userId) {
        return res.redirect('/');
    }
    return next();
};

/**
 * hasRole — Role-based guard dinamis.
 * @param {string[]} allowedRoles — daftar role yang diizinkan
 */
exports.hasRole = (allowedRoles) => {
    return (req, res, next) => {
        if (req.session && allowedRoles.includes(req.session.userRole)) {
            return next();
        }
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
