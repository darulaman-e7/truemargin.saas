const db = require('../config/db');
const bcrypt = require('bcryptjs');
const AuditLog = require('../models/auditModel');
const mailer = require('../utils/mailer');

// Helper to add months to a date
function addMonths(date, months) {
    const d = new Date(date);
    d.setMonth(d.getMonth() + parseInt(months));
    return d;
}

exports.getDashboard = async (req, res) => {
    try {
        // 1. Total Pendapatan SaaS (dari invoice approved)
        const [revRows] = await db.query("SELECT SUM(amount) AS total FROM invoices WHERE status = 'approved'");
        const revenue = revRows[0].total || 0;

        // 2. Jumlah Perusahaan
        const [compRows] = await db.query("SELECT COUNT(*) AS total FROM companies");
        const companiesCount = compRows[0].total || 0;

        // 3. Jumlah Invoice Pending
        const [pendRows] = await db.query("SELECT COUNT(*) AS total FROM invoices WHERE status = 'pending'");
        const pendingInvoicesCount = pendRows[0].total || 0;

        // 4. List Invoice Pending
        const [pendingInvoices] = await db.query(`
            SELECT i.*, c.name AS company_name 
            FROM invoices i 
            JOIN companies c ON i.company_id = c.id 
            WHERE i.status = 'pending' 
            ORDER BY i.created_at ASC
        `);

        // 5. Ambil Pengaturan SaaS Global
        const [settingsRows] = await db.query("SELECT * FROM saas_settings WHERE id = 1");
        const saasSettings = settingsRows.length > 0 ? settingsRows[0] : { trial_days_default: 30, price_per_month: 250000.00, bank_account_info: 'BCA 8837-2911-3006 a/n PT TrueMargin Solusindo' };

        // 6. Ambil Semua Kode Promo
        const [promoCodes] = await db.query("SELECT * FROM promo_codes ORDER BY created_at DESC");

        // 7. Sebaran Paket Langganan (SaaS Plan Tiers Distribution)
        const [tierRows] = await db.query("SELECT plan_tier, COUNT(*) AS count FROM companies GROUP BY plan_tier");
        const planDistribution = { trial: 0, basic: 0, pro: 0, enterprise: 0 };
        tierRows.forEach(r => {
            if (planDistribution[r.plan_tier] !== undefined) {
                planDistribution[r.plan_tier] = r.count;
            }
        });

        // 8. Diagnostik Kesehatan & Data Multi-Tenant Platform
        const [isolatedDbRows] = await db.query("SELECT COUNT(*) AS total FROM companies WHERE db_host IS NOT NULL AND db_name IS NOT NULL");
        const isolatedDbCount = isolatedDbRows[0].total || 0;
        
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

        res.render('super-admin/dashboard', {
            revenue,
            companiesCount,
            pendingInvoicesCount,
            pendingInvoices,
            saasSettings,
            promoCodes,
            planDistribution,
            diagnostics,
            query: req.query
        });
    } catch (error) {
        res.status(500).send('Gagal memuat dasbor Super Admin: ' + error.message);
    }
};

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

exports.postTestEmail = async (req, res) => {
    try {
        const { to } = req.body;
        if (!to) {
            return res.status(400).send('Alamat email tujuan wajib diisi.');
        }
        const result = await mailer.sendMail({
            to,
            subject: 'Test Email — TrueMargin Platform',
            html: '<p>Ini adalah email uji coba dari panel Super Admin TrueMargin. Jika Anda menerima email ini, konfigurasi pengiriman email platform berfungsi dengan benar.</p>'
        });
        res.redirect(`/super-admin/dashboard?test_email=${result.skipped ? 'skipped' : 'sent'}`);
    } catch (error) {
        console.error('[postTestEmail]', error.message);
        res.redirect('/super-admin/dashboard?test_email=failed');
    }
};

exports.getCompaniesPage = async (req, res) => {
    try {
        // Ambil semua perusahaan
        const [companies] = await db.query('SELECT * FROM companies ORDER BY created_at DESC');
        
        // Fetch branch counts
        const [branchCounts] = await db.query('SELECT company_id, COUNT(*) AS count FROM branches GROUP BY company_id');
        const branchMap = {};
        branchCounts.forEach(r => { branchMap[r.company_id] = r.count; });

        // Fetch employee counts
        const [employeeCounts] = await db.query('SELECT company_id, COUNT(*) AS count FROM employees GROUP BY company_id');
        const employeeMap = {};
        employeeCounts.forEach(r => { employeeMap[r.company_id] = r.count; });

        // Fetch total transactions count (excludes voided sales)
        const [trxCounts] = await db.query("SELECT company_id, COUNT(*) AS count FROM incomes WHERE status = 'Completed' GROUP BY company_id");
        const trxMap = {};
        trxCounts.forEach(r => { trxMap[r.company_id] = r.count; });

        // Fetch total sales revenue (excludes voided sales)
        const [revenueSums] = await db.query("SELECT company_id, SUM(total_selling_price) AS total FROM incomes WHERE status = 'Completed' GROUP BY company_id");
        const revenueMap = {};
        revenueSums.forEach(r => { revenueMap[r.company_id] = parseFloat(r.total || 0); });

        // Merge stats into companies list
        const enrichedCompanies = companies.map(comp => ({
            ...comp,
            branchCount: branchMap[comp.id] || 0,
            employeeCount: employeeMap[comp.id] || 0,
            trxCount: trxMap[comp.id] || 0,
            revenueSum: revenueMap[comp.id] || 0
        }));

        res.render('super-admin/companies', { companies: enrichedCompanies });
    } catch (error) {
        res.status(500).send('Gagal memuat halaman manajemen perusahaan: ' + error.message);
    }
};

exports.postAddCompany = async (req, res) => {
    try {
        const { company_name, owner_name, email, password, billing_period } = req.body;

        // 1. Validasi keunikan email secara global
        const [existingUser] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
        if (existingUser.length > 0) {
            return res.status(400).send('Gagal: Email sudah digunakan oleh pengguna lain di sistem SaaS.');
        }

        // 2. Buat perusahaan
        const expiresAt = addMonths(new Date(), billing_period);
        const graceUntil = new Date(expiresAt);
        graceUntil.setDate(graceUntil.getDate() + 3); // 3 Hari masa tenggang

        const periodMonths = parseInt(billing_period) || 1;
        const plan_tier = periodMonths === 12 ? 'enterprise' : 'pro';
        const max_branches = periodMonths === 12 ? 999 : 5;
        const max_employees = periodMonths === 12 ? 999 : 10;

        const [compResult] = await db.query(
            "INSERT INTO companies (name, sub_status, sub_expires_at, grace_period_until, plan_tier, max_branches, max_employees) VALUES (?, 'active', ?, ?, ?, ?, ?)",
            [company_name, expiresAt, graceUntil, plan_tier, max_branches, max_employees]
        );
        const companyId = compResult.insertId;

        // Auto-Create default branch for manually added companies
        await db.query(
            "INSERT INTO branches (company_id, name, location, address) VALUES (?, 'Cabang Utama', 'Pusat', 'Alamat Kantor Utama')",
            [companyId]
        );

        // 3. Enkripsi Password & Buat User Owner Ruko
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        await db.query(
            "INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, 'owner', NULL)",
            [companyId, owner_name, email, hashedPassword]
        );

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Company Created',
            `Menambahkan ruko/perusahaan baru: ${company_name} dengan owner ${owner_name}`,
            req.ip,
            null
        );

        res.redirect('/super-admin/companies');
    } catch (error) {
        res.status(500).send('Gagal menambahkan toko baru: ' + error.message);
    }
};

exports.postExtendCompany = async (req, res) => {
    try {
        const { id, months } = req.body;

        const [compRows] = await db.query('SELECT * FROM companies WHERE id = ?', [id]);
        if (compRows.length === 0) return res.status(404).send('Perusahaan tidak ditemukan.');

        const company = compRows[0];
        let currentExpiry = new Date(company.sub_expires_at);
        const now = new Date();

        // Jika sudah mati atau trial, perpanjang dari hari ini
        if (!company.sub_expires_at || currentExpiry < now) {
            currentExpiry = now;
        }

        const newExpiry = addMonths(currentExpiry, months);
        const newGrace = new Date(newExpiry);
        newGrace.setDate(newGrace.getDate() + 3);

        const periodMonths = parseInt(months) || 1;
        let plan_tier = company.plan_tier || 'pro';
        let max_branches = company.max_branches || 5;
        let max_employees = company.max_employees || 10;

        if (periodMonths === 12) {
            plan_tier = 'enterprise';
            max_branches = 999;
            max_employees = 999;
        } else if (company.plan_tier === 'trial') {
            plan_tier = 'pro';
            max_branches = 5;
            max_employees = 10;
        }

        await db.query(
            "UPDATE companies SET sub_expires_at = ?, grace_period_until = ?, sub_status = 'active', plan_tier = ?, max_branches = ?, max_employees = ? WHERE id = ?",
            [newExpiry, newGrace, plan_tier, max_branches, max_employees, id]
        );

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform License Extended',
            `Memperpanjang lisensi perusahaan ID ${id} selama ${months} bulan`,
            req.ip,
            null
        );

        res.redirect('/super-admin/companies');
    } catch (error) {
        res.status(500).send('Gagal memperpanjang lisensi: ' + error.message);
    }
};

exports.postSuspendCompany = async (req, res) => {
    try {
        const { id } = req.body;
        await db.query("UPDATE companies SET sub_status = 'suspended' WHERE id = ?", [id]);

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Company Suspended',
            `Menonaktifkan / memblokir perusahaan ID ${id}`,
            req.ip,
            null
        );

        res.redirect('/super-admin/companies');
    } catch (error) {
        res.status(500).send('Gagal memblokir perusahaan: ' + error.message);
    }
};

exports.postUnsuspendCompany = async (req, res) => {
    try {
        const { id } = req.body;
        await db.query("UPDATE companies SET sub_status = 'active' WHERE id = ?", [id]);

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Company Unsuspended',
            `Mengaktifkan kembali perusahaan ID ${id}`,
            req.ip,
            null
        );

        res.redirect('/super-admin/companies');
    } catch (error) {
        res.status(500).send('Gagal mengaktifkan kembali perusahaan: ' + error.message);
    }
};

exports.postApproveInvoice = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.body;

        // 1. Ambil detail invoice
        const [invRows] = await connection.query('SELECT * FROM invoices WHERE id = ?', [id]);
        if (invRows.length === 0) throw new Error('Invoice tidak ditemukan.');

        const invoice = invRows[0];
        if (invoice.status !== 'pending') throw new Error('Invoice sudah diproses sebelumnya.');

        // 2. Tandai approved
        await connection.query("UPDATE invoices SET status = 'approved', approved_at = CURRENT_TIMESTAMP WHERE id = ?", [id]);

        // 3. Update masa aktif perusahaan
        const [compRows] = await connection.query('SELECT * FROM companies WHERE id = ?', [invoice.company_id]);
        const company = compRows[0];
        
        let baseDate = new Date(company.sub_expires_at);
        const now = new Date();
        if (!company.sub_expires_at || baseDate < now) {
            baseDate = now;
        }

        const newExpiry = addMonths(baseDate, invoice.billing_period);
        const newGrace = new Date(newExpiry);
        newGrace.setDate(newGrace.getDate() + 3);

        const periodMonths = parseInt(invoice.billing_period) || 1;
        let plan_tier = company.plan_tier || 'pro';
        let max_branches = company.max_branches || 5;
        let max_employees = company.max_employees || 10;

        if (periodMonths === 12) {
            plan_tier = 'enterprise';
            max_branches = 999;
            max_employees = 999;
        } else if (company.plan_tier === 'trial') {
            plan_tier = 'pro';
            max_branches = 5;
            max_employees = 10;
        }

        await connection.query(
            "UPDATE companies SET sub_expires_at = ?, grace_period_until = ?, sub_status = 'active', plan_tier = ?, max_branches = ?, max_employees = ? WHERE id = ?",
            [newExpiry, newGrace, plan_tier, max_branches, max_employees, invoice.company_id]
        );

        await connection.commit();

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Invoice Approved',
            `Menyetujui invoice transfer ID ${id} senilai Rp ${invoice.amount.toLocaleString('id-ID')} untuk Perusahaan ID ${invoice.company_id}`,
            req.ip,
            null
        );

        res.redirect('/super-admin/dashboard');
    } catch (error) {
        await connection.rollback();
        res.status(500).send('Gagal memproses persetujuan invoice: ' + error.message);
    } finally {
        connection.release();
    }
};

exports.postRejectInvoice = async (req, res) => {
    try {
        const { id } = req.body;
        await db.query("UPDATE invoices SET status = 'rejected' WHERE id = ?", [id]);

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Invoice Rejected',
            `Menolak bukti transfer untuk invoice ID ${id}`,
            req.ip,
            null
        );

        res.redirect('/super-admin/dashboard');
    } catch (error) {
        res.status(500).send('Gagal menolak bukti transfer: ' + error.message);
    }
};

exports.postUpdateSettings = async (req, res) => {
    try {
        const { trial_days_default, price_per_month, bank_account_info } = req.body;
        await db.query(
            'UPDATE saas_settings SET trial_days_default = ?, price_per_month = ?, bank_account_info = ? WHERE id = 1',
            [trial_days_default, price_per_month, bank_account_info]
        );

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Settings Updated',
            `Memperbarui konfigurasi global SaaS (Trial: ${trial_days_default} hari, Harga: Rp ${price_per_month})`,
            req.ip,
            null
        );

        res.redirect('/super-admin/dashboard');
    } catch (error) {
        res.status(500).send('Gagal memperbarui konfigurasi global: ' + error.message);
    }
};

exports.postAddPromo = async (req, res) => {
    try {
        const { code, discount_percent, discount_amount, trial_extension_days, expires_at, target_plan, max_uses } = req.body;

        if (discount_percent && (parseFloat(discount_percent) < 0 || parseFloat(discount_percent) > 100)) {
            return res.status(400).send('Gagal: Persentase diskon harus berada di antara 0% dan 100%.');
        }
        if (discount_amount && parseFloat(discount_amount) < 0) {
            return res.status(400).send('Gagal: Nominal diskon flat tidak boleh bernilai negatif.');
        }
        if (trial_extension_days && parseInt(trial_extension_days) < 0) {
            return res.status(400).send('Gagal: Hari bonus uji coba tidak boleh bernilai negatif.');
        }
        const maxUsesLimit = max_uses ? parseInt(max_uses) : 0;
        if (maxUsesLimit < 0) {
            return res.status(400).send('Gagal: Batas pengguna (quota) tidak boleh bernilai negatif.');
        }

        const expDate = expires_at ? new Date(expires_at) : null;
        await db.query(
            'INSERT INTO promo_codes (code, discount_percent, discount_amount, trial_extension_days, expires_at, target_plan, max_uses, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
            [code.trim().toUpperCase(), discount_percent || 0, discount_amount || 0.00, trial_extension_days || 0, expDate, target_plan || 'all', maxUsesLimit]
        );

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Promo Created',
            `Menerbitkan kode promo baru: ${code.trim().toUpperCase()} (Target Paket: ${target_plan || 'all'}, Quota: ${maxUsesLimit > 0 ? maxUsesLimit : 'Unlimited'}, Diskon: ${discount_percent || 0}%, Flat: Rp ${discount_amount || 0}, Bonus: ${trial_extension_days || 0} hari)`,
            req.ip,
            null
        );

        res.redirect('/super-admin/dashboard');
    } catch (error) {
        res.status(500).send('Gagal membuat kode voucher: ' + error.message);
    }
};

exports.postTogglePromo = async (req, res) => {
    try {
        const { id, is_active } = req.body;
        await db.query('UPDATE promo_codes SET is_active = ? WHERE id = ?', [parseInt(is_active) === 1 ? 1 : 0, id]);

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Promo Toggled',
            `Mengubah status keaktifan promo ID ${id} menjadi ${parseInt(is_active) === 1 ? 'Aktif' : 'Nonaktif'}`,
            req.ip,
            null
        );

        res.redirect('/super-admin/dashboard');
    } catch (error) {
        res.status(500).send('Gagal mengubah status keaktifan voucher: ' + error.message);
    }
};

exports.postImpersonateCompany = async (req, res) => {
    try {
        const { id } = req.body; // Company ID

        // 1. Dapatkan akun owner dari perusahaan ini
        const [ownerRows] = await db.query("SELECT * FROM users WHERE company_id = ? AND role = 'owner' LIMIT 1", [id]);
        if (ownerRows.length === 0) {
            return res.status(404).send('Akun Owner untuk toko ini tidak ditemukan.');
        }

        const owner = ownerRows[0];

        // 2. Simpan kredensial Super Admin sebelum meregenerasi sesi
        const originalSuperAdmin = {
            userId: req.session.userId,
            userName: req.session.userName,
            userRole: req.session.userRole
        };
        const clientIp = req.ip;

        // 3. Regenerasi sesi untuk pertahanan Session Fixation
        req.session.regenerate((err) => {
            if (err) return res.status(500).send('Gagal meregenerasi sesi keamanan.');

            req.session.originalSuperAdmin = originalSuperAdmin;
            req.session.userId = owner.id;
            req.session.userName = owner.name;
            req.session.userRole = owner.role;
            req.session.branchId = owner.branch_id;
            req.session.companyId = owner.company_id;
            req.session.isImpersonating = true;

            AuditLog.log(
                originalSuperAdmin.userId,
                originalSuperAdmin.userName,
                originalSuperAdmin.userRole,
                'Platform Impersonation Started',
                `Memulai mode impersonasi sebagai Owner pada Perusahaan ID ${id}`,
                clientIp,
                null
            );

            res.redirect('/');
        });
    } catch (error) {
        res.status(500).send('Gagal melakukan impersonasi ruko: ' + error.message);
    }
};

exports.stopImpersonating = (req, res) => {
    try {
        if (req.session.originalSuperAdmin) {
            const originalSuperAdmin = req.session.originalSuperAdmin;
            const clientIp = req.ip;

            AuditLog.log(
                originalSuperAdmin.userId,
                originalSuperAdmin.userName,
                originalSuperAdmin.userRole,
                'Platform Impersonation Stopped',
                'Menghentikan mode impersonasi dan kembali ke dashboard Super Admin',
                clientIp,
                null
            );

            // Regenerasi sesi saat menghentikan impersonasi untuk mengembalikan hak akses penuh super_admin secara aman
            req.session.regenerate((err) => {
                if (err) return res.status(500).send('Gagal meregenerasi sesi keamanan.');

                req.session.userId = originalSuperAdmin.userId;
                req.session.userName = originalSuperAdmin.userName;
                req.session.userRole = originalSuperAdmin.userRole;
                req.session.branchId = null;
                req.session.companyId = null;
                
                return res.redirect('/super-admin/dashboard');
            });
            return;
        }
        res.redirect('/auth/logout');
    } catch (error) {
        res.status(500).send('Gagal menghentikan mode penyamaran: ' + error.message);
    }
};

exports.getBroadcastsPage = async (req, res) => {
    try {
        const [broadcasts] = await db.query('SELECT * FROM system_broadcasts ORDER BY created_at DESC');
        res.render('super-admin/broadcasts', { broadcasts });
    } catch (error) {
        res.status(500).send('Gagal memuat pengumuman sistem: ' + error.message);
    }
};

exports.postAddBroadcast = async (req, res) => {
    try {
        const { 
            title, 
            message, 
            category,
            theme_preset, 
            bg_color, 
            text_color, 
            border_color, 
            icon, 
            cta_text, 
            cta_url, 
            cta_copy_text,
            target_roles 
        } = req.body;
        
        let rolesStr = 'owner,manager';
        if (target_roles) {
            if (Array.isArray(target_roles)) {
                rolesStr = target_roles.join(',');
            } else {
                rolesStr = target_roles;
            }
        }

        await db.query(
            `INSERT INTO system_broadcasts (
                title, message, category, is_active, theme_preset, bg_color, text_color, border_color, icon, cta_text, cta_url, cta_copy_text, target_roles
            ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                title, 
                message, 
                category || null,
                theme_preset || 'amber', 
                theme_preset === 'custom' ? (bg_color || null) : null, 
                theme_preset === 'custom' ? (text_color || null) : null, 
                theme_preset === 'custom' ? (border_color || null) : null, 
                icon || 'megaphone', 
                cta_text || null, 
                cta_url || null, 
                cta_copy_text || null, 
                rolesStr
            ]
        );

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Broadcast Created',
            `Membuat pengumuman siaran global baru dengan tema "${theme_preset || 'amber'}": "${title}"`,
            req.ip,
            null
        );

        res.redirect('/super-admin/broadcasts');
    } catch (error) {
        res.status(500).send('Gagal membuat pengumuman baru: ' + error.message);
    }
};

exports.postToggleBroadcast = async (req, res) => {
    try {
        const { id, is_active } = req.body;
        await db.query('UPDATE system_broadcasts SET is_active = ? WHERE id = ?', [parseInt(is_active) === 1 ? 1 : 0, id]);

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Broadcast Toggled',
            `Mengubah status keaktifan siaran global ID ${id} menjadi ${parseInt(is_active) === 1 ? 'Aktif' : 'Nonaktif'}`,
            req.ip,
            null
        );

        res.redirect('/super-admin/broadcasts');
    } catch (error) {
        res.status(500).send('Gagal mengubah status pengumuman: ' + error.message);
    }
};

exports.getTicketsPage = async (req, res) => {
    try {
        const [tickets] = await db.query(`
            SELECT t.*, c.name AS company_name 
            FROM support_tickets t 
            JOIN companies c ON t.company_id = c.id 
            ORDER BY t.status ASC, t.created_at DESC
        `);
        res.render('super-admin/tickets', { tickets });
    } catch (error) {
        res.status(500).send('Gagal memuat tiket bantuan: ' + error.message);
    }
};

exports.postReplyTicket = async (req, res) => {
    try {
        const { id, reply_message } = req.body;
        await db.query(
            "UPDATE support_tickets SET reply_message = ?, status = 'resolved', replied_at = CURRENT_TIMESTAMP WHERE id = ?",
            [reply_message, id]
        );

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Platform Ticket Replied',
            `Menjawab tiket bantuan pelanggan ID ${id}`,
            req.ip,
            null
        );

        res.redirect('/super-admin/tickets');
    } catch (error) {
        res.status(500).send('Gagal menanggapi tiket bantuan: ' + error.message);
    }
};
