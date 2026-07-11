const db = require('../config/db');
const bcrypt = require('bcryptjs');
const AuditLog = require('../models/auditModel');
const crypto = require('crypto');
const mailer = require('../utils/mailer');

// Self-migration for premium plan limits
(async () => {
    try {
        const [columns] = await db.query("SHOW COLUMNS FROM companies LIKE 'plan_tier'");
        if (columns.length === 0) {
            console.log('📦 [DB Migration] Menambahkan kolom plan_tier, max_branches, dan max_employees ke tabel companies...');
            await db.query(`
                ALTER TABLE companies 
                ADD COLUMN plan_tier ENUM('trial', 'basic', 'pro', 'enterprise') DEFAULT 'trial',
                ADD COLUMN max_branches INT DEFAULT 1,
                ADD COLUMN max_employees INT DEFAULT 2
            `);
            console.log('✅ [DB Migration] Kolom premium limits berhasil ditambahkan ke tabel companies.');
        }
    } catch (err) {
        console.error('❌ [DB Migration] Gagal menjalankan migrasi premium limits:', err.message);
    }
})();

// GET /welcome — Halaman selamat datang (hanya untuk tamu/belum login)
exports.getWelcome = (req, res) => {
    if (req.session && req.session.userId) {
        return res.redirect('/');
    }
    res.render('welcome');
};

// GET /auth/login — Form login (hanya untuk tamu)
exports.getLogin = (req, res) => {
    if (req.session && req.session.userId) {
        return res.redirect('/');
    }
    res.render('login', { error: null });
};

// POST /auth/login — Proses login
exports.postLogin = async (req, res) => {
    try {
        const { email, password } = req.body;

        // Sanitasi input dasar
        if (!email || !password) {
            return res.render('login', { error: 'Email dan password wajib diisi.' });
        }

        const [rows] = await db.query('SELECT * FROM users WHERE email = ?', [email.trim().toLowerCase()]);
        if (rows.length === 0) {
            return res.render('login', { error: 'Email atau password tidak valid.' });
        }

        const user = rows[0];
        const isMatch = await bcrypt.compare(password, user.password);

        if (!isMatch) {
            return res.render('login', { error: 'Email atau password tidak valid.' });
        }

        // Regenerate session untuk mencegah session fixation attack
        req.session.regenerate((err) => {
            if (err) return res.render('login', { error: 'Terjadi kesalahan sistem. Coba lagi.' });

            req.session.userId   = user.id;
            req.session.userName = user.name;
            req.session.userRole = user.role;
            req.session.branchId = user.branch_id;
            req.session.companyId = user.company_id;
            req.session.showWelcome = true;

            // Audit Log
            AuditLog.log(user.id, user.name, user.role, 'User Login', `Berhasil masuk ke sistem. Peran: ${user.role}`, req.ip, user.company_id);

            res.redirect('/');
        });

    } catch (error) {
        console.error('[postLogin Error]', error.message);
        res.status(500).render('error', {
            code: '500',
            title: 'Kesalahan Server',
            message: 'Terjadi kesalahan internal. Tim teknis kami telah diberitahu. Silakan coba beberapa saat lagi.',
            backUrl: '/auth/login',
            backLabel: 'Kembali ke Login'
        });
    }
};

// GET /auth/logout — Logout & hapus session
exports.logout = (req, res) => {
    const userId = req.session.userId;
    const userName = req.session.userName;
    const userRole = req.session.userRole;
    
    AuditLog.log(userId, userName, userRole, 'User Logout', 'Keluar dari sistem.', req.ip, req.session.companyId);

    req.session.destroy(() => {
        res.clearCookie('connect.sid');
        res.redirect('/welcome');
    });
};

// GET /auth/register-tenant - Registrasi mandiri tenant baru
exports.getRegisterTenant = (req, res) => {
    if (req.session && req.session.userId) {
        return res.redirect('/');
    }
    res.render('register-tenant', { error: null });
};

// POST /auth/register-tenant - Proses registrasi tenant baru
exports.postRegisterTenant = async (req, res) => {
    const connection = await db.getConnection();
    try {
        const { company_name, owner_name, email, password, promo_code } = req.body;

        // 1. Cek keunikan email secara global
        const [existingUser] = await connection.query('SELECT id FROM users WHERE email = ?', [email.trim().toLowerCase()]);
        if (existingUser.length > 0) {
            connection.release();
            return res.render('register-tenant', { error: 'Email sudah terdaftar di sistem. Harap gunakan email lain.' });
        }

        // Mulai transaksi database
        await connection.beginTransaction();

        // 2. Buat perusahaan dengan status 'pending_payment'
        const [compResult] = await connection.query(
            "INSERT INTO companies (name, sub_status, sub_expires_at, grace_period_until, trial_claimed) VALUES (?, 'pending_payment', NULL, NULL, 0)",
            [company_name.trim()]
        );
        const companyId = compResult.insertId;

        // 2.5. Buat Cabang Utama secara otomatis (Auto-Provisioning default branch)
        await connection.query(
            "INSERT INTO branches (company_id, name, location, address) VALUES (?, 'Cabang Utama', 'Pusat', 'Alamat Kantor Utama')",
            [companyId]
        );

        // 3. Enkripsi Password & Buat User Owner (dengan status is_verified = 0)
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);
        const verificationToken = crypto.randomBytes(32).toString('hex');

        const [userResult] = await connection.query(
            "INSERT INTO users (company_id, name, email, password, role, branch_id, is_verified, email_verification_token) VALUES (?, ?, ?, ?, 'owner', NULL, 0, ?)",
            [companyId, owner_name.trim(), email.trim().toLowerCase(), hashedPassword, verificationToken]
        );
        const userId = userResult.insertId;

        await connection.commit();
        connection.release();

        // 3.5 Kirim Email Verifikasi via SMTP
        const baseUrl = process.env.APP_URL || 'https://truemargin.space/';
        const verificationLink = `${baseUrl}auth/verify?token=${verificationToken}`;

        const htmlContent = `
            <div style="font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; padding: 40px 20px; text-align: center;">
                <!-- Logo di atas card secara minimalis -->
                <div style="margin-bottom: 24px; text-align: center;">
                    <img src="${baseUrl}logoweb.png" alt="TrueMargin Logo" style="width: 44px; height: 44px; object-fit: contain; display: inline-block;">
                    <h2 style="font-size: 20px; font-weight: 800; color: #0f172a; margin: 8px 0 0 0; letter-spacing: -0.5px;">TrueMargin<span style="color: #0ea5e9;">Pro</span></h2>
                </div>

                <!-- White Clean Card -->
                <div style="max-width: 480px; margin: 0 auto; background: #ffffff; border-radius: 24px; border: 1px solid #e2e8f0; box-shadow: 0 10px 25px rgba(15, 23, 42, 0.03); text-align: left; overflow: hidden;">
                    <div style="padding: 40px 35px;">
                        <!-- Title -->
                        <h3 style="font-size: 18px; font-weight: 800; color: #0f172a; margin-top: 0; margin-bottom: 16px; letter-spacing: -0.3px;">Verifikasi Alamat Email Anda</h3>
                        
                        <!-- Message -->
                        <p style="font-size: 13px; color: #475569; line-height: 1.6; margin-bottom: 30px; font-weight: 500;">
                            Halo <strong>${owner_name.trim()}</strong>,<br><br>
                            Terima kasih telah mendaftarkan toko <strong>${company_name.trim()}</strong> di platform TrueMargin. Langkah terakhir untuk mengaktifkan akun Anda adalah dengan memverifikasi alamat email Anda.
                        </p>
                        
                        <!-- Action Button -->
                        <div style="margin-bottom: 35px; text-align: center;">
                            <a href="${verificationLink}" style="display: inline-block; padding: 14px 32px; background-color: #0ea5e9; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 700; border-radius: 14px; box-shadow: 0 6px 20px rgba(14, 165, 233, 0.15); letter-spacing: 0.2px;">Verifikasi Email Sekarang</a>
                        </div>
                        
                        <!-- Help Footer inside Card -->
                        <div style="border-top: 1px solid #f1f5f9; padding-top: 25px;">
                            <p style="font-size: 11px; color: #94a3b8; line-height: 1.6; margin: 0;">
                                Jika tombol di atas tidak berfungsi, salin dan tempel link berikut ke browser Anda:<br>
                                <a href="${verificationLink}" style="color: #0ea5e9; text-decoration: none; font-weight: 600; word-break: break-all;">${verificationLink}</a>
                            </p>
                        </div>
                    </div>
                    
                    <!-- Bottom Footer inside card -->
                    <div style="background-color: #fafafa; padding: 20px 35px; font-size: 10px; color: #94a3b8; text-align: center; border-top: 1px solid #f1f5f9; font-weight: 500;">
                        &copy; 2026 PT TrueMargin Solusindo. Hak Cipta Dilindungi.
                    </div>
                </div>
            </div>
        `;

        try {
            await mailer.sendMail({
                to: email.trim().toLowerCase(),
                subject: 'Verifikasi Email Akun TrueMargin Anda',
                html: htmlContent
            });
        } catch (mailErr) {
            console.error('[mailer Register Error]', mailErr.message);
            // Tetap izinkan registrasi selesai, user bisa resend verification dari UI nanti
        }

        // 4. Regenerasi sesi untuk mencegah Session Fixation Attack
        req.session.regenerate((err) => {
            if (err) {
                return res.render('register-tenant', { error: 'Terjadi kesalahan sistem saat mendaftarkan sesi. Silakan coba lagi.' });
            }

            req.session.userId = userId;
            req.session.userName = owner_name.trim();
            req.session.userRole = 'owner';
            req.session.branchId = null;
            req.session.companyId = companyId;
            req.session.showWelcome = true;
            req.session.isVerified = 0; // 0 = belum terverifikasi
            
            if (promo_code) {
                req.session.promoCode = promo_code.trim().toUpperCase();
            }

            // Redirect ke halaman instruksi verifikasi
            res.redirect('/auth/verify-email-instructions');
        });
    } catch (error) {
        try {
            await connection.rollback();
        } catch (rollErr) {
            // Ignore rollback errors
        }
        connection.release();
        console.error('[postRegisterTenant Error]', error.message);
        res.render('register-tenant', { error: 'Terjadi kesalahan internal saat mendaftarkan toko Anda: ' + error.message });
    }
};

// GET /auth/check-promo - Memvalidasi voucher/kupon secara asinkron
exports.checkPromo = async (req, res) => {
    try {
        const { code } = req.query;
        if (!code) {
            return res.json({ valid: false, message: 'Kode kupon kosong.' });
        }

        const [rows] = await db.query(
            'SELECT * FROM promo_codes WHERE code = ? AND is_active = 1 AND (expires_at IS NULL OR expires_at > NOW())',
            [code.trim()]
        );

        if (rows.length === 0) {
            return res.json({ valid: false, message: 'Kode kupon tidak aktif atau salah.' });
        }

        const promo = rows[0];

        // Validasi Kuota Pemakaian
        if (promo.max_uses > 0 && promo.used_count >= promo.max_uses) {
            return res.json({ valid: false, message: 'Kuota penggunaan voucher ini telah habis.' });
        }

        return res.json({
            valid: true,
            code: promo.code,
            discount_percent: promo.discount_percent,
            discount_amount: parseFloat(promo.discount_amount),
            trial_extension_days: promo.trial_extension_days,
            target_plan: promo.target_plan || 'all'
        });
    } catch (error) {
        console.error('[checkPromo Error]', error.message);
        res.status(500).json({ valid: false, message: 'Terjadi kesalahan sistem: ' + error.message });
    }
};

// GET /auth/verify-email-instructions - Halaman instruksi verifikasi
exports.getVerifyInstructions = async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const [users] = await db.query('SELECT email, is_verified FROM users WHERE id = ?', [req.session.userId]);
        if (users.length === 0) {
            return res.redirect('/login');
        }

        const user = users[0];
        if (user.is_verified === 1) {
            req.session.isVerified = 1;
            return res.redirect('/select-plan');
        }

        res.render('verify-instructions', { 
            email: user.email,
            resendSuccess: req.query.resend === 'success',
            error: null 
        });
    } catch (error) {
        console.error('[getVerifyInstructions Error]', error.message);
        res.status(500).send('Terjadi kesalahan internal: ' + error.message);
    }
};

// GET /auth/verify - Memproses klik link verifikasi dari email
exports.getVerifyEmail = async (req, res) => {
    try {
        const { token } = req.query;
        if (!token) {
            return res.render('login', { error: 'Token verifikasi email kosong atau tidak valid.' });
        }

        // Cari user dengan token tersebut
        const [users] = await db.query('SELECT id, company_id, name, email FROM users WHERE email_verification_token = ?', [token.trim()]);
        if (users.length === 0) {
            return res.render('login', { error: 'Link verifikasi salah, kedaluwarsa, atau sudah pernah digunakan.' });
        }

        const user = users[0];

        // Update status verifikasi
        await db.query(
            'UPDATE users SET is_verified = 1, email_verification_token = NULL WHERE id = ?',
            [user.id]
        );

        // Jika user ini adalah user yang sedang login di browser, update sesinya
        if (req.session.userId && req.session.userId === user.id) {
            req.session.isVerified = 1;
        }

        // Tampilkan halaman login dengan pesan sukses atau langsung redirect jika sudah login
        if (req.session.userId === user.id) {
            return res.redirect('/select-plan?verified=true');
        } else {
            return res.render('login', { error: null, successMessage: 'Email Anda berhasil diverifikasi! Silakan masuk ke akun Anda.' });
        }
    } catch (error) {
        console.error('[getVerifyEmail Error]', error.message);
        res.render('login', { error: 'Terjadi kesalahan sistem saat memproses verifikasi email Anda: ' + error.message });
    }
};

// POST /auth/resend-verification - Kirim ulang link verifikasi email
exports.postResendVerification = async (req, res) => {
    try {
        if (!req.session.userId) {
            return res.redirect('/login');
        }

        const [users] = await db.query(
            'SELECT u.id, u.name, u.email, u.is_verified, c.name AS company_name FROM users u JOIN companies c ON u.company_id = c.id WHERE u.id = ?',
            [req.session.userId]
        );
        if (users.length === 0) {
            return res.redirect('/login');
        }

        const user = users[0];
        if (user.is_verified === 1) {
            req.session.isVerified = 1;
            return res.redirect('/select-plan');
        }

        // Generate token baru
        const newVerificationToken = crypto.randomBytes(32).toString('hex');
        await db.query(
            'UPDATE users SET email_verification_token = ? WHERE id = ?',
            [newVerificationToken, user.id]
        );

        // Kirim email baru via SMTP
        const baseUrl = process.env.APP_URL || 'https://truemargin.space/';
        const verificationLink = `${baseUrl}auth/verify?token=${newVerificationToken}`;

        const htmlContent = `
            <div style="font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; padding: 40px 20px; text-align: center;">
                <!-- Logo di atas card secara minimalis -->
                <div style="margin-bottom: 24px; text-align: center;">
                    <img src="${baseUrl}logoweb.png" alt="TrueMargin Logo" style="width: 44px; height: 44px; object-fit: contain; display: inline-block;">
                    <h2 style="font-size: 20px; font-weight: 800; color: #0f172a; margin: 8px 0 0 0; letter-spacing: -0.5px;">TrueMargin<span style="color: #0ea5e9;">Pro</span></h2>
                </div>

                <!-- White Clean Card -->
                <div style="max-width: 480px; margin: 0 auto; background: #ffffff; border-radius: 24px; border: 1px solid #e2e8f0; box-shadow: 0 10px 25px rgba(15, 23, 42, 0.03); text-align: left; overflow: hidden;">
                    <div style="padding: 40px 35px;">
                        <!-- Title -->
                        <h3 style="font-size: 18px; font-weight: 800; color: #0f172a; margin-top: 0; margin-bottom: 16px; letter-spacing: -0.3px;">Verifikasi Alamat Email Anda</h3>
                        
                        <!-- Message -->
                        <p style="font-size: 13px; color: #475569; line-height: 1.6; margin-bottom: 30px; font-weight: 500;">
                            Halo <strong>${user.name}</strong>,<br><br>
                            Kami mengirimkan ulang tautan verifikasi email untuk akun toko <strong>${user.company_name}</strong> Anda di platform TrueMargin. Klik tombol di bawah untuk memverifikasi alamat email Anda.
                        </p>
                        
                        <!-- Action Button -->
                        <div style="margin-bottom: 35px; text-align: center;">
                            <a href="${verificationLink}" style="display: inline-block; padding: 14px 32px; background-color: #0ea5e9; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 700; border-radius: 14px; box-shadow: 0 6px 20px rgba(14, 165, 233, 0.15); letter-spacing: 0.2px;">Verifikasi Email Sekarang</a>
                        </div>
                        
                        <!-- Help Footer inside Card -->
                        <div style="border-top: 1px solid #f1f5f9; padding-top: 25px;">
                            <p style="font-size: 11px; color: #94a3b8; line-height: 1.6; margin: 0;">
                                Jika tombol di atas tidak berfungsi, salin dan tempel link berikut ke browser Anda:<br>
                                <a href="${verificationLink}" style="color: #0ea5e9; text-decoration: none; font-weight: 600; word-break: break-all;">${verificationLink}</a>
                            </p>
                        </div>
                    </div>
                    
                    <!-- Bottom Footer inside card -->
                    <div style="background-color: #fafafa; padding: 20px 35px; font-size: 10px; color: #94a3b8; text-align: center; border-top: 1px solid #f1f5f9; font-weight: 500;">
                        &copy; 2026 PT TrueMargin Solusindo. Hak Cipta Dilindungi.
                    </div>
                </div>
            </div>
        `;

        await mailer.sendMail({
            to: user.email,
            subject: 'Verifikasi Email Akun TrueMargin Anda (Kirim Ulang)',
            html: htmlContent
        });

        res.redirect('/auth/verify-email-instructions?resend=success');
    } catch (error) {
        console.error('[resendVerification Error]', error.message);
        res.render('verify-instructions', { 
            email: req.body.email || '',
            resendSuccess: false,
            error: 'Gagal mengirim ulang email verifikasi: ' + error.message 
        });
    }
};

// GET /auth/forgot-password - Render form lupa password
exports.getForgotPassword = async (req, res) => {
    res.render('forgot-password', { successMessage: null, error: null });
};

// POST /auth/forgot-password - Proses kirim link reset password
exports.postForgotPassword = async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) {
            return res.render('forgot-password', { successMessage: null, error: 'Harap masukkan alamat email Anda.' });
        }

        // Cari user berdasarkan email
        const [users] = await db.query('SELECT id, name FROM users WHERE email = ?', [email.trim().toLowerCase()]);
        if (users.length === 0) {
            return res.render('forgot-password', { successMessage: null, error: 'Alamat email tidak ditemukan di sistem.' });
        }

        const user = users[0];

        // Generate token reset password
        const token = crypto.randomBytes(32).toString('hex');
        const expires = new Date();
        expires.setMinutes(expires.getMinutes() + 15); // Kedaluwarsa 15 menit

        // Update token di DB
        await db.query(
            'UPDATE users SET reset_token = ?, reset_token_expires = ? WHERE id = ?',
            [token, expires, user.id]
        );

        // Kirim email via SMTP
        const baseUrl = process.env.APP_URL || 'https://truemargin.space/';
        const resetLink = `${baseUrl}auth/reset-password?token=${token}`;

        const htmlContent = `
            <div style="font-family: 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f8fafc; padding: 40px 20px; text-align: center;">
                <!-- Logo di atas card secara minimalis -->
                <div style="margin-bottom: 24px; text-align: center;">
                    <img src="${baseUrl}logoweb.png" alt="TrueMargin Logo" style="width: 44px; height: 44px; object-fit: contain; display: inline-block;">
                    <h2 style="font-size: 20px; font-weight: 800; color: #0f172a; margin: 8px 0 0 0; letter-spacing: -0.5px;">TrueMargin<span style="color: #0ea5e9;">Pro</span></h2>
                </div>

                <!-- White Clean Card -->
                <div style="max-width: 480px; margin: 0 auto; background: #ffffff; border-radius: 24px; border: 1px solid #e2e8f0; box-shadow: 0 10px 25px rgba(15, 23, 42, 0.03); text-align: left; overflow: hidden;">
                    <div style="padding: 40px 35px;">
                        <!-- Title -->
                        <h3 style="font-size: 18px; font-weight: 800; color: #0f172a; margin-top: 0; margin-bottom: 16px; letter-spacing: -0.3px;">Permintaan Reset Password</h3>
                        
                        <!-- Message -->
                        <p style="font-size: 13px; color: #475569; line-height: 1.6; margin-bottom: 30px; font-weight: 500;">
                            Halo <strong>${user.name}</strong>,<br><br>
                            Kami menerima permintaan untuk menyetel ulang kata sandi akun TrueMargin Anda. Silakan klik tombol di bawah ini untuk mengganti kata sandi. Link pemulihan ini hanya berlaku selama <strong>15 menit</strong> demi keamanan.
                        </p>
                        
                        <!-- Action Button -->
                        <div style="margin-bottom: 35px; text-align: center;">
                            <a href="${resetLink}" style="display: inline-block; padding: 14px 32px; background-color: #0ea5e9; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 700; border-radius: 14px; box-shadow: 0 6px 20px rgba(14, 165, 233, 0.15); letter-spacing: 0.2px;">Atur Ulang Password</a>
                        </div>
                        
                        <!-- Help Footer inside Card -->
                        <div style="border-top: 1px solid #f1f5f9; padding-top: 25px;">
                            <p style="font-size: 11px; color: #94a3b8; line-height: 1.6; margin: 0;">
                                Jika Anda tidak melakukan permintaan ini, silakan abaikan email ini secara aman. Kata sandi Anda tidak akan berubah tanpa persetujuan Anda.
                            </p>
                        </div>
                    </div>
                    
                    <!-- Bottom Footer -->
                    <div style="background-color: #fafafa; padding: 20px 35px; font-size: 10px; color: #94a3b8; text-align: center; border-top: 1px solid #f1f5f9; font-weight: 500;">
                        &copy; 2026 PT TrueMargin Solusindo. Hak Cipta Dilindungi.
                    </div>
                </div>
            </div>
        `;

        await mailer.sendMail({
            to: email.trim().toLowerCase(),
            subject: 'Permintaan Reset Password Akun TrueMargin Anda',
            html: htmlContent
        });

        res.render('forgot-password', {
            successMessage: 'Tautan reset password berhasil dikirim ke email Anda! Silakan periksa kotak masuk.',
            error: null
        });

    } catch (error) {
        console.error('[forgotPassword Error]', error.message);
        res.render('forgot-password', { successMessage: null, error: 'Terjadi kesalahan saat memproses permintaan: ' + error.message });
    }
};

// GET /auth/reset-password - Render form password baru
exports.getResetPassword = async (req, res) => {
    try {
        const { token } = req.query;
        if (!token) {
            return res.render('login', { error: 'Token reset password tidak valid.', successMessage: null });
        }

        // Validasi token dan kedaluwarsanya di database
        const [users] = await db.query(
            'SELECT id FROM users WHERE reset_token = ? AND reset_token_expires > NOW()',
            [token.trim()]
        );

        if (users.length === 0) {
            return res.render('login', { error: 'Tautan reset password salah atau sudah kedaluwarsa.', successMessage: null });
        }

        res.render('reset-password', { token, error: null });
    } catch (error) {
        console.error('[getResetPassword Error]', error.message);
        res.render('login', { error: 'Terjadi kesalahan sistem: ' + error.message, successMessage: null });
    }
};

// POST /auth/reset-password - Proses update password baru
exports.postResetPassword = async (req, res) => {
    try {
        const { token, password, confirmPassword } = req.body;
        if (!token) {
            return res.render('login', { error: 'Token tidak valid.', successMessage: null });
        }

        if (password !== confirmPassword) {
            return res.render('reset-password', { token, error: 'Konfirmasi password baru tidak cocok.' });
        }

        // Cari user yang memiliki token reset aktif & valid
        const [users] = await db.query(
            'SELECT id FROM users WHERE reset_token = ? AND reset_token_expires > NOW()',
            [token.trim()]
        );

        if (users.length === 0) {
            return res.render('login', { error: 'Token reset password sudah kedaluwarsa atau tidak valid.', successMessage: null });
        }

        const user = users[0];

        // Enkripsi password baru
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Update password & hapus token reset di DB
        await db.query(
            'UPDATE users SET password = ?, reset_token = NULL, reset_token_expires = NULL WHERE id = ?',
            [hashedPassword, user.id]
        );

        res.render('login', {
            error: null,
            successMessage: 'Password Anda berhasil diperbarui! Silakan masuk menggunakan password baru Anda.'
        });
    } catch (error) {
        console.error('[postResetPassword Error]', error.message);
        res.render('login', { error: 'Gagal memperbarui password: ' + error.message, successMessage: null });
    }
};