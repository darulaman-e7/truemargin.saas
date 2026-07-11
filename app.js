require('dotenv').config();
const express    = require('express');
const bodyParser = require('body-parser');
const session    = require('express-session');
const path       = require('path');
const fs         = require('fs');
const { AsyncLocalStorage } = require('async_hooks');
const helmet     = require('helmet');
const rateLimit  = require('express-rate-limit');

// ── 0. AsyncLocalStorage untuk Konteks Request Audit ─────────────
const asyncLocalStorage = new AsyncLocalStorage();
global.asyncLocalStorage = asyncLocalStorage;

// ── 1. Inisialisasi App ──────────────────────────────────────
const app  = express();
app.set('trust proxy', 1); // Percayai proxy Nginx di depan (untuk X-Forwarded-For)
const PORT = process.env.PORT || 3000;

// Serve static assets first, bypassing rate limiters and body parsers for performance (Industry-Grade)
app.use(express.static(path.join(__dirname, 'public')));

// ── 1.5. Proteksi Keamanan HTTP Header (Helmet) ─────────────────
app.use(helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: [
                "'self'", 
                "'unsafe-inline'", 
                "'unsafe-eval'", 
                "https://cdn.jsdelivr.net", 
                "https://cdnjs.cloudflare.com", 
                "https://*.midtrans.com",
                "https://*.veritrans.co.id",
                "https://*.cloudfront.net",
                "https://*.mixpanel.com",
                "https://*.google-analytics.com"
            ],
            scriptSrcAttr: ["'unsafe-inline'"],
            styleSrc: [
                "'self'", 
                "'unsafe-inline'", 
                "https://fonts.googleapis.com",
                "https://*.midtrans.com",
                "https://*.veritrans.co.id",
                "https://*.cloudfront.net"
            ],
            fontSrc: [
                "'self'", 
                "https://fonts.gstatic.com"
            ],
            imgSrc: [
                "'self'", 
                "data:", 
                "https://*",
                "https://*.midtrans.com",
                "https://*.veritrans.co.id"
            ],
            connectSrc: [
                "'self'", 
                "https://cdn.jsdelivr.net",
                "https://*.midtrans.com",
                "https://*.veritrans.co.id",
                "https://*.mixpanel.com",
                "https://*.google-analytics.com"
            ],
            frameSrc: [
                "'self'", 
                "https://*.midtrans.com",
                "https://*.veritrans.co.id"
            ]
        }
    },
    hsts: {
        maxAge: 31536000, // 1 tahun
        includeSubDomains: true,
        preload: true
    }
}));

// ── 1.5.5. Tambahan Security Headers (Tingkat Industri) ──────────
app.use((req, res, next) => {
    // Membatasi akses sensor browser/fitur sensitif
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    next();
});

// ── 1.6. Pembatasan Request (Rate Limiter) ──────────────────────
// Strict rate limiter untuk autentikasi sensitif (login, register)
const strictRateLimiter = rateLimit({
    windowMs: 1 * 60 * 1000, // 1 menit
    max: 5, // Batasi maks 5 request per IP per menit
    message: 'Terlalu banyak percobaan akses dari alamat IP Anda (Maksimal 5 kali per menit). Silakan coba lagi beberapa saat lagi.',
    standardHeaders: true,
    legacyHeaders: false,
});

// Operational rate limiter untuk halaman umum & API
const operationalRateLimiter = rateLimit({
    windowMs: 1 * 60 * 1000, // 1 menit
    max: 100, // Batasi maks 100 request per IP per menit
    message: 'Terlalu banyak permintaan dari alamat IP Anda (Maksimal 100 kali per menit). Silakan coba lagi beberapa saat lagi.',
    standardHeaders: true,
    legacyHeaders: false,
});

// Gunakan operational rate limiter secara global
app.use(operationalRateLimiter);

// ── 2. View Engine ───────────────────────────────────────────
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// ── 3. Middleware Dasar ──────────────────────────────────────
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.json());

// ── 4. Session dengan MySQL Store ──────────────────────────────
const db = require('./config/db');
const MySQLStore = require('express-mysql-session')(session);
const sessionStore = new MySQLStore({
    clearExpired: true,
    checkExpirationInterval: 900000, // 15 menit
    expiration: 1000 * 60 * 60 * 2, // 2 jam
    createDatabaseTable: true
}, db);

app.use(session({
    secret: process.env.SESSION_SECRET || 'TrueMarginPro_s3cr3t_k3y_2026_v2!',
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: process.env.NODE_ENV === 'production', // true in production
        httpOnly: true,                                // Prevent JS access to cookie
        sameSite: 'lax',                               // Protect against CSRF cookie hijacking
        maxAge: 1000 * 60 * 60 * 2                     // 2 hours
    }
}));

// Bungkus request ke dalam context AsyncLocalStorage
app.use((req, res, next) => {
    asyncLocalStorage.run(req, () => {
        next();
    });
});

// CSRF Protection & Form Auto-Injection Middleware
app.use((req, res, next) => {
    if (!req.session) return next();

    // 1. Generate CSRF token if not exists
    if (!req.session.csrfToken) {
        req.session.csrfToken = require('crypto').randomBytes(24).toString('hex');
    }
    const token = req.session.csrfToken;
    res.locals.csrfToken = token;

    // 2. Validate state-changing methods (POST, PUT, DELETE, PATCH)
    const method = req.method.toUpperCase();
    if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
        // Bypass CSRF check for public Midtrans notification Webhook (Industrial Standard)
        if (req.path === '/billing/webhook') {
            return next();
        }
        
        const clientToken = req.body._csrf || req.headers['x-csrf-token'];
        if (!clientToken || clientToken !== token) {
            return res.status(403).render('error', {
                code:      '403',
                title:     'Akses Ditolak (CSRF)',
                message:   'Sesi validasi form Anda tidak valid atau telah kedaluwarsa. Silakan muat ulang halaman dan coba lagi.',
                backUrl:   req.session.userId ? '/' : '/welcome',
                backLabel: req.session.userId ? 'Kembali ke Dasbor' : 'Kembali ke Beranda'
            });
        }
    }

    // 3. Wrap res.render to auto-inject CSRF hidden input into EJS forms
    const originalRender = res.render;
    res.render = function (view, options, callback) {
        const self = this;
        let done = callback;
        let opts = options || {};

        if (typeof options === 'function') {
            done = options;
            opts = {};
        }

        originalRender.call(self, view, opts, (err, html) => {
            if (err) {
                if (typeof done === 'function') return done(err);
                return next(err);
            }
            // Auto inject csrf input into POST forms
            const modifiedHtml = html.replace(/(<form[^>]*method=["']post["'][^>]*>)/gi, (match) => {
                return `${match}\n<input type="hidden" name="_csrf" value="${token}">`;
            });

            if (typeof done === 'function') {
                done(null, modifiedHtml);
            } else {
                self.send(modifiedHtml);
            }
        });
    };

    next();
});

// Database Self-Migrations
(async () => {
    try {
        // 1. Add physical DB connection credentials columns to companies
        const [columnsCompany] = await db.query("SHOW COLUMNS FROM companies LIKE 'db_host'");
        if (columnsCompany.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom isolasi fisik ke tabel companies...');
            await db.query(`
                ALTER TABLE companies 
                ADD COLUMN db_host VARCHAR(255) DEFAULT NULL,
                ADD COLUMN db_port INT DEFAULT NULL,
                ADD COLUMN db_user VARCHAR(255) DEFAULT NULL,
                ADD COLUMN db_password VARCHAR(255) DEFAULT NULL,
                ADD COLUMN db_name VARCHAR(255) DEFAULT NULL
            `);
            console.log('✅ [DB Migration] Kolom isolasi fisik berhasil ditambahkan.');
        }

        // 2. Add tax_amount column to incomes table
        const [columnsIncome] = await db.query("SHOW COLUMNS FROM incomes LIKE 'tax_amount'");
        if (columnsIncome.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom tax_amount ke tabel incomes...');
            await db.query("ALTER TABLE incomes ADD COLUMN tax_amount DECIMAL(15, 2) DEFAULT 0.00");
            console.log('✅ [DB Migration] Kolom tax_amount berhasil ditambahkan.');
        }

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

        // 3. Update status enum in product_items table
        console.log('📦 [DB Migration] Memperbarui status enum di tabel product_items...');
        await db.query(`
            ALTER TABLE product_items 
            MODIFY COLUMN status ENUM('Available', 'Sold', 'Transferred', 'Returned', 'Defective') 
            NOT NULL DEFAULT 'Available'
        `);
        console.log('✅ [DB Migration] Status enum di tabel product_items berhasil diperbarui.');

        // 4. Add category column to products table
        const [columnsProductCategory] = await db.query("SHOW COLUMNS FROM products LIKE 'category'");
        if (columnsProductCategory.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom category ke tabel products...');
            await db.query("ALTER TABLE products ADD COLUMN category VARCHAR(100) NOT NULL DEFAULT 'Handphone'");
            console.log('✅ [DB Migration] Kolom category berhasil ditambahkan ke products.');
        }

        // 5. Add tracks_imei column to products table (with backfill for existing IMEI-tracked products)
        const [columnsProductTracksImei] = await db.query("SHOW COLUMNS FROM products LIKE 'tracks_imei'");
        if (columnsProductTracksImei.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom tracks_imei ke tabel products...');
            await db.query("ALTER TABLE products ADD COLUMN tracks_imei TINYINT(1) NOT NULL DEFAULT 0");
            await db.query(`
                UPDATE products
                SET tracks_imei = 1
                WHERE id IN (SELECT DISTINCT product_id FROM product_items)
            `);
            console.log('✅ [DB Migration] Kolom tracks_imei berhasil ditambahkan dan di-backfill ke products.');
        }

        // 6. Add min_stock column to products table
        const [columnsProductMinStock] = await db.query("SHOW COLUMNS FROM products LIKE 'min_stock'");
        if (columnsProductMinStock.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom min_stock ke tabel products...');
            await db.query("ALTER TABLE products ADD COLUMN min_stock INT NOT NULL DEFAULT 0");
            console.log('✅ [DB Migration] Kolom min_stock berhasil ditambahkan ke products.');
        }

        // 7. Make variant column nullable in products table (non-Handphone products may lack a variant)
        console.log('📦 [DB Migration] Mengubah kolom variant di tabel products menjadi nullable...');
        await db.query('ALTER TABLE products MODIFY COLUMN variant VARCHAR(255) NULL');
        console.log('✅ [DB Migration] Kolom variant di tabel products berhasil diubah menjadi nullable.');

        // 8. Add theme & interaction columns to system_broadcasts table
        const [columnsBroadcastTheme] = await db.query("SHOW COLUMNS FROM system_broadcasts LIKE 'theme_preset'");
        if (columnsBroadcastTheme.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom tema & interaksi ke tabel system_broadcasts...');
            await db.query(`
                ALTER TABLE system_broadcasts 
                ADD COLUMN theme_preset VARCHAR(50) DEFAULT 'amber',
                ADD COLUMN bg_color VARCHAR(50) DEFAULT NULL,
                ADD COLUMN text_color VARCHAR(50) DEFAULT NULL,
                ADD COLUMN border_color VARCHAR(50) DEFAULT NULL,
                ADD COLUMN icon VARCHAR(50) DEFAULT 'megaphone',
                ADD COLUMN cta_text VARCHAR(100) DEFAULT NULL,
                ADD COLUMN cta_url VARCHAR(255) DEFAULT NULL,
                ADD COLUMN cta_copy_text VARCHAR(100) DEFAULT NULL,
                ADD COLUMN target_roles VARCHAR(255) DEFAULT 'owner,manager'
            `);
            console.log('✅ [DB Migration] Kolom tema & interaksi berhasil ditambahkan ke system_broadcasts.');
        }

        // 9. Add category column to system_broadcasts table
        const [columnsBroadcastCategory] = await db.query("SHOW COLUMNS FROM system_broadcasts LIKE 'category'");
        if (columnsBroadcastCategory.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom category ke tabel system_broadcasts...');
            await db.query(`
                ALTER TABLE system_broadcasts 
                ADD COLUMN category VARCHAR(100) DEFAULT NULL
            `);
            console.log('✅ [DB Migration] Kolom category berhasil ditambahkan ke system_broadcasts.');
        }

        // 10. Create payroll_history table (manual commission + payroll ledger)
        await db.query(`
            CREATE TABLE IF NOT EXISTS payroll_history (
                id INT AUTO_INCREMENT PRIMARY KEY,
                company_id INT NOT NULL,
                branch_id INT NOT NULL,
                employee_id INT NOT NULL,
                period_month VARCHAR(50) NOT NULL,
                base_salary DECIMAL(15, 2) NOT NULL,
                commission DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
                total_amount DECIMAL(15, 2) NOT NULL,
                expense_id INT DEFAULT NULL,
                processed_by_user_id INT DEFAULT NULL,
                paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uniq_employee_period (employee_id, period_month),
                INDEX idx_payroll_company_branch (company_id, branch_id),
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
                FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE,
                FOREIGN KEY (employee_id) REFERENCES employees(id) ON DELETE CASCADE,
                FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE SET NULL,
                FOREIGN KEY (processed_by_user_id) REFERENCES users(id) ON DELETE SET NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);
        console.log('✅ [DB Migration] Tabel payroll_history siap digunakan.');
    } catch (err) {
        console.error('❌ [DB Migration] Gagal menjalankan migrasi:', err.message);
    }
})();

// ── 4.5. Global Locals (user tersedia di semua view EJS) ─────
const { hasPermission } = require('./config/permissions');
const { GUIDE_SECTIONS } = require('./config/guideContent');

const STYLE_CSS_PATH = path.join(__dirname, 'public', 'css', 'style.css');

app.use(async (req, res, next) => {
    res.locals.activeBroadcast = null;
    try {
        res.locals.cssVersion = Math.floor(fs.statSync(STYLE_CSS_PATH).mtimeMs);
    } catch (err) {
        res.locals.cssVersion = Date.now();
    }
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
        try {
            const [broadcastRows] = await db.query(
                "SELECT * FROM system_broadcasts WHERE is_active = 1 ORDER BY created_at DESC"
            );
            const userRole = req.session.userRole ? req.session.userRole.toLowerCase() : '';
            const matchingBroadcast = broadcastRows.find(b => {
                if (!b.target_roles) return true;
                const roles = b.target_roles.split(',').map(r => r.trim().toLowerCase());
                return roles.includes(userRole);
            });
            if (matchingBroadcast) {
                res.locals.activeBroadcast = matchingBroadcast;
            }
        } catch (err) {
            console.error('Gagal mengambil pengumuman aktif:', err);
        }
    } else {
        res.locals.user = undefined;
        res.locals.can = () => false;
        res.locals.roleMenuItems = [];
    }
    next();
});

// Import subscription middleware
const subscriptionMiddleware = require('./middleware/subscriptionMiddleware');
app.use(subscriptionMiddleware);

// Jadwal pengingat kedaluwarsa langganan (harian jam 08:00 waktu server)
const cron = require('node-cron');
const { runExpiryReminders } = require('./jobs/expiryReminders');
cron.schedule('0 8 * * *', () => {
    runExpiryReminders().catch(err => console.error('[expiryReminders] Gagal menjalankan jadwal harian:', err.message));
});

// ── 5. Import Routes & Controllers ──────────────────────────
const dashboardRoutes  = require('./routes/dashboardRoutes');
const guideRoutes      = require('./routes/guideRoutes');
const branchRoutes     = require('./routes/branchRoutes');
const financeRoutes    = require('./routes/financeRoutes');
const authRoutes       = require('./routes/authRoutes');
const userRoutes       = require('./routes/userRoutes');
const supplierRoutes   = require('./routes/supplierRoutes');
const transferRoutes   = require('./routes/transferRoutes');
const auditRoutes      = require('./routes/auditRoutes');
const superAdminRoutes = require('./routes/superAdminRoutes');
const billingRoutes    = require('./routes/billingRoutes');
const authController   = require('./controllers/authController');
const checkVerified    = require('./middlewares/verifyMiddleware');

// Pasang middleware verifikasi email global
app.use(checkVerified);

// ── 6. Route Map ─────────────────────────────────────────────

// Halaman Welcome — URL bersih: /welcome
app.get('/welcome', authController.getWelcome);

// Halaman Legal — Publik (tanpa autentikasi)
const legalController = require('./controllers/legalController');
app.get('/legal/privacy', legalController.getPrivacy);
app.get('/legal/terms',   legalController.getTerms);
app.get('/legal/refund',  legalController.getRefund);

// Terapkan Strict Rate Limiter pada rute autentikasi sensitif
app.post('/auth/login', strictRateLimiter);
app.post('/auth/register-tenant', strictRateLimiter);

// Auth routes (/auth/login, /auth/logout, /auth/users, dll.)
app.use('/auth', authRoutes);
app.use('/auth', userRoutes);
app.use('/auth', auditRoutes);

// Super Admin & Billing routes
app.use('/', superAdminRoutes);
app.use('/', billingRoutes);

// App routes (semua dilindungi isAuthenticated di dalamnya)
app.use('/',          dashboardRoutes);
app.use('/',          guideRoutes);
app.use('/branches',  branchRoutes);
app.use('/finance',   financeRoutes);
app.use('/finance',   supplierRoutes);
app.use('/finance',   transferRoutes);

// ── 7. Handler 404 (URL tidak ditemukan) ─────────────────────
app.use((req, res) => {
    res.status(404).render('error', {
        code:      '404',
        title:     'Halaman Tidak Ditemukan',
        message:   `Halaman "${req.originalUrl}" tidak ada atau telah dipindahkan. Pastikan URL yang Anda ketik sudah benar.`,
        backUrl:   req.session && req.session.userId ? '/' : '/welcome',
        backLabel: req.session && req.session.userId ? 'Kembali ke Dasbor' : 'Kembali ke Beranda'
    });
});

// ── 8. Handler 500 (Error Server) ────────────────────────────
app.use((err, req, res, next) => {
    console.error('[Server Error]', err.stack);
    res.status(500).render('error', {
        code:      '500',
        title:     'Kesalahan Server',
        message:   'Terjadi kesalahan internal pada server. Tim kami telah diberitahu. Silakan coba beberapa saat lagi.',
        backUrl:   req.session && req.session.userId ? '/' : '/welcome',
        backLabel: req.session && req.session.userId ? 'Kembali ke Dasbor' : 'Kembali ke Beranda'
    });
});

// ── 9. Jalankan Server ───────────────────────────────────────
// Menguji koneksi database utama sebelum membuka port HTTP (Tingkat Industri)
(async () => {
    try {
        await db.query('SELECT 1');
        console.log('✅ [Database] Berhasil terhubung ke database utama.');
        app.listen(PORT, () => {
            console.log(`✅ TrueMargin berjalan di http://localhost:${PORT}`);
        });
    } catch (err) {
        console.error('❌ [Database Error] Gagal terhubung ke database utama pada saat boot:', err.message);
        process.exit(1);
    }
})();