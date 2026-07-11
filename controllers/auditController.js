const db = require('../config/db');
const AuditLog = require('../models/auditModel');

exports.getAuditLogsPage = async (req, res) => {
    try {
        const companyId = req.session.companyId;

        // Validasi apakah paket saat ini mendukung Audit Logs (Hanya Pro dan Enterprise - Super Admin Dikecualikan)
        if (req.session.userRole !== 'super_admin') {
            const [[company]] = await db.query('SELECT plan_tier FROM companies WHERE id = ?', [companyId]);
            if (!company || (company.plan_tier !== 'pro' && company.plan_tier !== 'enterprise')) {
                return res.redirect('/finance/billing?upgrade_needed=audit');
            }
        }

        const { rows: logs } = await AuditLog.getAll({ companyId, pageSize: 500 });
        res.render('audit', {
            logs
        });
    } catch (error) {
        res.status(500).send("Gagal memuat log audit: " + error.message);
    }
};
