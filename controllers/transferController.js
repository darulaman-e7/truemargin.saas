const Transfer = require('../models/transferModel');
const Branch = require('../models/branchModel');
const Finance = require('../models/financeModel');
const db = require('../config/db');
const AuditLog = require('../models/auditModel');
const { getEffectiveBranchId } = require('../utils/scope');

exports.getTransfersPage = async (req, res) => {
    try {
        const branchId = req.session.branchId || null;
        const companyId = req.session.companyId;
        
        const transfers = await Transfer.getAll(companyId, branchId) || [];
        const products = await Finance.getProductsByBranch(companyId, branchId) || [];
        const branches = await Branch.getAll(companyId) || [];

        res.render('transfers', {
            transfers,
            products,
            branches
        });
    } catch (error) {
        res.status(500).send("Gagal memuat halaman transfer stok: " + error.message);
    }
};

exports.executeTransfer = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const companyId = req.session.companyId;

        let { product_id, from_branch_id, to_branch_id, quantity } = req.body;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            from_branch_id = effectiveBranchId;
        }

        if (parseInt(from_branch_id) === parseInt(to_branch_id)) {
            throw new Error('Cabang asal dan tujuan tidak boleh sama.');
        }

        // Security check: Verify that product belongs to the source branch and company
        const [prodRows] = await connection.query(
            'SELECT branch_id, model_name, variant FROM products WHERE id = ? AND company_id = ?', 
            [product_id, companyId]
        );
        if (prodRows.length === 0 || prodRows[0].branch_id !== parseInt(from_branch_id)) {
            throw new Error('Akses ditolak: Produk tidak terdaftar di cabang asal.');
        }

        // Security check: Verify that destination branch belongs to this company
        const [destBranchRows] = await connection.query(
            'SELECT id FROM branches WHERE id = ? AND company_id = ?',
            [to_branch_id, companyId]
        );
        if (destBranchRows.length === 0) {
            throw new Error('Akses ditolak: Cabang tujuan tidak terdaftar di perusahaan Anda.');
        }

        await Transfer.create(companyId, product_id, from_branch_id, to_branch_id, quantity, connection);

        await connection.commit();

        // Audit Log
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Stock Transferred',
            `Mentransfer ${quantity} unit ${prodRows[0].model_name} (${prodRows[0].variant}) dari Cabang ID ${from_branch_id} ke Cabang ID ${to_branch_id}`,
            req.ip,
            companyId
        );

        res.redirect('/finance/transfers');
    } catch (error) {
        await connection.rollback();
        res.status(500).send("Gagal memproses transfer stok: " + error.message);
    } finally {
        connection.release();
    }
};

exports.approveTransfer = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.body;
        const companyId = req.session.companyId;

        // 1. Ambil detail transfer
        const [rows] = await connection.query('SELECT * FROM stock_transfers WHERE id = ? AND company_id = ?', [id, companyId]);
        if (rows.length === 0) throw new Error('Transfer tidak ditemukan.');

        const transfer = rows[0];
        if (transfer.status !== 'In Transit') {
            throw new Error('Transfer sudah selesai diproses sebelumnya.');
        }

        // Keamanan: Hanya manager cabang tujuan atau owner yang boleh menyetujui
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && parseInt(transfer.to_branch_id) !== parseInt(effectiveBranchId)) {
            throw new Error('Akses ditolak: Hanya cabang tujuan yang dapat menyetujui penerimaan barang ini.');
        }

        // 2. Jalankan persetujuan transfer di model
        await Transfer.approve(companyId, id, connection);

        // 3. Log Aktivitas Audit
        const [prodRows] = await connection.query('SELECT model_name, variant FROM products WHERE id = ? AND company_id = ?', [transfer.product_id, companyId]);
        const prod = prodRows[0];

        await connection.commit();

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Transfer Approved',
            `Menyetujui penerimaan transfer ${transfer.quantity} unit ${prod.model_name} (${prod.variant}) di Cabang ID ${transfer.to_branch_id}`,
            req.ip,
            companyId
        );

        res.redirect('/finance/transfers');
    } catch (error) {
        await connection.rollback();
        res.status(500).send("Gagal menyetujui transfer stok: " + error.message);
    } finally {
        connection.release();
    }
};

exports.cancelTransfer = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.body;
        const companyId = req.session.companyId;

        const [rows] = await connection.query('SELECT * FROM stock_transfers WHERE id = ? AND company_id = ?', [id, companyId]);
        if (rows.length === 0) throw new Error('Transfer tidak ditemukan.');

        const transfer = rows[0];
        if (transfer.status !== 'In Transit') {
            throw new Error('Transfer sudah selesai diproses sebelumnya.');
        }

        // Keamanan: Hanya cabang asal atau owner yang boleh membatalkan
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && parseInt(transfer.from_branch_id) !== parseInt(effectiveBranchId)) {
            throw new Error('Akses ditolak: Hanya cabang asal yang dapat membatalkan transfer ini.');
        }

        await Transfer.reverse(companyId, id, 'Cancelled', connection);

        const [prodRows] = await connection.query('SELECT model_name, variant FROM products WHERE id = ? AND company_id = ?', [transfer.product_id, companyId]);
        const prod = prodRows[0];

        await connection.commit();

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Transfer Cancelled',
            `Membatalkan transfer ${transfer.quantity} unit ${prod.model_name} (${prod.variant}) dari Cabang ID ${transfer.from_branch_id} ke Cabang ID ${transfer.to_branch_id}`,
            req.ip,
            companyId
        );

        res.redirect('/finance/transfers');
    } catch (error) {
        await connection.rollback();
        res.status(500).send("Gagal membatalkan transfer stok: " + error.message);
    } finally {
        connection.release();
    }
};

exports.rejectTransfer = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.body;
        const companyId = req.session.companyId;

        const [rows] = await connection.query('SELECT * FROM stock_transfers WHERE id = ? AND company_id = ?', [id, companyId]);
        if (rows.length === 0) throw new Error('Transfer tidak ditemukan.');

        const transfer = rows[0];
        if (transfer.status !== 'In Transit') {
            throw new Error('Transfer sudah selesai diproses sebelumnya.');
        }

        // Keamanan: Hanya cabang tujuan atau owner yang boleh menolak
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && parseInt(transfer.to_branch_id) !== parseInt(effectiveBranchId)) {
            throw new Error('Akses ditolak: Hanya cabang tujuan yang dapat menolak transfer ini.');
        }

        await Transfer.reverse(companyId, id, 'Rejected', connection);

        const [prodRows] = await connection.query('SELECT model_name, variant FROM products WHERE id = ? AND company_id = ?', [transfer.product_id, companyId]);
        const prod = prodRows[0];

        await connection.commit();

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Transfer Rejected',
            `Menolak transfer ${transfer.quantity} unit ${prod.model_name} (${prod.variant}) dari Cabang ID ${transfer.from_branch_id} ke Cabang ID ${transfer.to_branch_id}`,
            req.ip,
            companyId
        );

        res.redirect('/finance/transfers');
    } catch (error) {
        await connection.rollback();
        res.status(500).send("Gagal menolak transfer stok: " + error.message);
    } finally {
        connection.release();
    }
};
