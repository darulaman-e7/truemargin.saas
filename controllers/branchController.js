const db = require('../config/db');
const Branch = require('../models/branchModel');
const AuditLog = require('../models/auditModel');

// 1. Menampilkan daftar cabang aktif
exports.getBranches = async (req, res) => {
    try {
        const branches = await Branch.getAll(req.session.companyId) || [];
        res.render('branches', { branches });
    } catch (error) {
        res.status(500).send(error.message);
    }
};

// 2. Membuat data cabang baru
exports.createBranch = async (req, res) => {
    try {
        const { name, location } = req.body;

        // Cek kuota cabang ritel premium
        const [[company]] = await db.query('SELECT max_branches FROM companies WHERE id = ?', [req.session.companyId]);
        const [existingBranches] = await db.query('SELECT COUNT(*) AS total FROM branches WHERE company_id = ?', [req.session.companyId]);
        if (company && existingBranches[0].total >= company.max_branches) {
            return res.status(403).send(`Akses ditolak: Batas cabang paket Anda (${company.max_branches}) sudah maksimal. Harap upgrade paket langganan Anda.`);
        }

        const branchId = await Branch.create(req.session.companyId, name, location);

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Branch Created',
            `Meresmikan cabang baru: ${name} (ID: ${branchId}) di ${location}`,
            req.ip,
            req.session.companyId
        );

        res.redirect('/branches');
    } catch (error) {
        res.status(500).send(error.message);
    }
};

// 3. Memproses pengubahan identitas ruko cabang
exports.editBranch = async (req, res) => {
    try {
        const { id, name, location } = req.body;
        const companyId = req.session.companyId;

        // Fetch old branch details
        const [oldBranchRows] = await db.query('SELECT name, location FROM branches WHERE id = ? AND company_id = ?', [id, companyId]);
        if (oldBranchRows.length === 0) {
            return res.status(404).send('Cabang tidak ditemukan.');
        }
        const oldBranch = oldBranchRows[0];

        await Branch.updateBranch(companyId, id, name, location);

        // Generate JSON diff log
        const changes = {};
        if (oldBranch.name !== name) changes.name = { old: oldBranch.name, new: name };
        if (oldBranch.location !== location) changes.location = { old: oldBranch.location, new: location };

        const detailsObj = {
            action: 'UPDATE_BRANCH',
            target_table: 'branches',
            record_id: parseInt(id),
            changes: changes
        };

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Branch Updated',
            JSON.stringify(detailsObj),
            req.ip,
            companyId
        );

        res.redirect('/branches');
    } catch (error) {
        res.status(500).send("Gagal memperbarui informasi cabang: " + error.message);
    }
};

// 4. Memproses penutupan atau penghapusan ruko cabang
exports.removeBranch = async (req, res) => {
    try {
        const { id } = req.params;
        await Branch.deleteBranch(req.session.companyId, id);

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Branch Deleted',
            `Menutup dan menghapus cabang ID ${id}`,
            req.ip,
            req.session.companyId
        );

        res.redirect('/branches');
    } catch (error) {
        res.status(500).send("Gagal menghapus cabang toko: " + error.message);
    }
};