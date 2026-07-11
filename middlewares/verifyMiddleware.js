const db = require('../config/db');

async function checkVerified(req, res, next) {
    // 1. Jika rute adalah rute pengecualian (auth, verifikasi, dsb), izinkan lewat
    const allowedPaths = [
        '/login', 
        '/logout', 
        '/register-tenant', 
        '/auth/check-promo', 
        '/auth/verify-email-instructions', 
        '/auth/resend-verification', 
        '/auth/verify',
        '/auth/forgot-password',
        '/auth/reset-password',
        '/css',
        '/js',
        '/images',
        '/logoweb.png'
    ];

    const currentPath = req.path;
    const isAllowed = allowedPaths.some(path => currentPath.startsWith(path));
    if (isAllowed) {
        return next();
    }

    // 2. Jika user sudah login
    if (req.session && req.session.userId) {
        // Jika status isVerified di session belum 1, lakukan pengecekan langsung ke DB (sinkronisasi)
        if (req.session.isVerified !== 1) {
            try {
                const [users] = await db.query('SELECT is_verified FROM users WHERE id = ?', [req.session.userId]);
                if (users.length > 0) {
                    const user = users[0];
                    req.session.isVerified = user.is_verified;
                }
            } catch (err) {
                console.error('[checkVerified Middleware Error]', err.message);
            }
        }

        // Jika setelah check DB ternyata status tetap 0 (belum terverifikasi), alihkan ke halaman instruksi
        if (req.session.isVerified === 0) {
            return res.redirect('/auth/verify-email-instructions');
        }
    }

    next();
}

module.exports = checkVerified;
