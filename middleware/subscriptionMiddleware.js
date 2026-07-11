const db = require('../config/db');

module.exports = async (req, res, next) => {
    // 1. Bypass untuk tamu, rute billing/invoice upload, select-plan, check-promo, dan auth
    const path = req.path;
    if (!req.session || !req.session.userId) return next();
    if (req.session.userRole === 'super_admin') return next();

    const allowedPaths = [
        '/select-plan',
        '/billing/select-trial',
        '/billing/create-transaction',
        '/billing/webhook',
        '/finance/billing', 
        '/finance/billing/pay', 
        '/auth/check-promo',
        '/auth/logout', 
        '/welcome',
        '/lockscreen'
    ];
    
    // Periksa apakah path saat ini termasuk yang di-bypass
    const isAllowed = allowedPaths.some(p => path === p || path.startsWith(p));
    if (isAllowed) return next();

    const companyId = req.session.companyId;

    try {
        const [rows] = await db.query('SELECT * FROM companies WHERE id = ?', [companyId]);
        if (rows.length === 0) {
            return res.status(403).send('Akses Ditolak: Perusahaan Anda tidak terdaftar di sistem.');
        }

        const company = rows[0];
        const now = new Date();

        // 2. Cek status suspended (diblokir manual oleh Super Admin)
        if (company.sub_status === 'suspended') {
            return res.render('lockscreen', { 
                reason: 'suspended', 
                companyName: company.name,
                user: { name: req.session.userName, role: req.session.userRole } 
            });
        }

        // 3. Cek status pending_payment (baru daftar dan belum pilih plan/masih proses transfer)
        if (company.sub_status === 'pending_payment') {
            if (req.session.userRole === 'owner') {
                return res.redirect('/select-plan');
            } else {
                return res.render('lockscreen', { 
                    reason: 'pending_payment', 
                    companyName: company.name,
                    user: { name: req.session.userName, role: req.session.userRole } 
                });
            }
        }

        // 4. Cek Kedaluwarsa
        if (company.sub_expires_at && new Date(company.sub_expires_at) < now) {
            // Cek apakah masih dalam masa tenggang (Grace Period)
            if (company.grace_period_until && new Date(company.grace_period_until) > now) {
                // Set flag global agar header.ejs bisa menampilkan banner merah
                res.locals.showGraceWarning = true;
                const diffTime = new Date(company.grace_period_until) - now;
                res.locals.graceDaysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                return next();
            } else {
                // Lewat masa tenggang, render lockscreen sebagai popup peringatan perpanjangan
                return res.render('lockscreen', { 
                    reason: 'expired', 
                    companyName: company.name,
                    expiresAt: new Date(company.sub_expires_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
                    user: { name: req.session.userName, role: req.session.userRole } 
                });
            }
        }

        // 5. Cek peringatan mendekati kedaluwarsa (<= 5 Hari)
        if (company.sub_expires_at && new Date(company.sub_expires_at) >= now) {
            const diffTime = new Date(company.sub_expires_at) - now;
            const daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            if (daysLeft <= 5) {
                res.locals.showExpiringWarning = true;
                res.locals.expiringDaysLeft = daysLeft;
            }
        }

        next();
    } catch (error) {
        console.error('[Subscription Middleware Error]', error.message);
        res.status(500).send('Gagal mengecek lisensi langganan perusahaan.');
    }
};
