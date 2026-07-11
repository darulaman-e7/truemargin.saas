const Supplier = require('../models/supplierModel');
const Branch = require('../models/branchModel');
const Finance = require('../models/financeModel');
const db = require('../config/db');
const { getEffectiveBranchId, assertBranchOwnership } = require('../utils/scope');

exports.getSuppliersPage = async (req, res) => {
    try {
        const branchId = req.session.branchId || null;
        const companyId = req.session.companyId;
        
        const suppliers = await Supplier.getAllSuppliers(companyId) || [];
        const purchaseOrders = await Supplier.getAllPurchaseOrders(companyId, branchId) || [];
        const products = await Finance.getProductsByBranch(companyId, branchId, true) || [];
        
        const effectiveBranchId = getEffectiveBranchId(req);
        let branches = [];
        if (effectiveBranchId === null) {
            branches = await Branch.getAll(companyId) || [];
        } else {
            const allBranches = await Branch.getAll(companyId) || [];
            branches = allBranches.filter(b => b.id === effectiveBranchId);
        }

        const [[company]] = await db.query('SELECT plan_tier FROM companies WHERE id = ?', [companyId]);
        const planTier = company ? company.plan_tier : 'trial';

        res.render('suppliers', {
            suppliers,
            purchaseOrders,
            products,
            branches,
            planTier
        });
    } catch (error) {
        res.status(500).send("Gagal memuat halaman supplier & restok: " + error.message);
    }
};

exports.addSupplier = async (req, res) => {
    try {
        const { name, contact, address } = req.body;
        await Supplier.createSupplier(req.session.companyId, name, contact, address);
        res.redirect('/finance/suppliers');
    } catch (error) {
        res.status(500).send("Gagal menambah data supplier: " + error.message);
    }
};

exports.editSupplier = async (req, res) => {
    try {
        const { id, name, contact, address } = req.body;
        await Supplier.updateSupplier(req.session.companyId, id, name, contact, address);
        res.redirect('/finance/suppliers');
    } catch (error) {
        res.status(500).send("Gagal mengubah data supplier: " + error.message);
    }
};

exports.removeSupplier = async (req, res) => {
    try {
        const { id } = req.params;
        await Supplier.deleteSupplier(req.session.companyId, id);
        res.redirect('/finance/suppliers');
    } catch (error) {
        res.status(500).send("Gagal menghapus supplier: " + error.message);
    }
};

exports.processRestock = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const userRole = req.session.userRole;
        const companyId = req.session.companyId;
        const AuditLog = require('../models/auditModel');

        let { branch_id, product_id, supplier_id, quantity, cost_price, imeis } = req.body;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }

        // Security check: Verify that branch belongs to this company
        if (!(await assertBranchOwnership(connection, branch_id, companyId))) {
            throw new Error('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }

        // Security check: Verify that supplier belongs to this company
        const [supplierCheck] = await connection.query(
            'SELECT id FROM suppliers WHERE id = ? AND company_id = ?',
            [supplier_id, companyId]
        );
        if (supplierCheck.length === 0) {
            throw new Error('Akses ditolak: Supplier tidak terdaftar di perusahaan Anda.');
        }

        // Security check: Verify product exists and belongs to the selected branch and company
        const [prodRows] = await connection.query(
            'SELECT branch_id, model_name, variant, selling_price, tracks_imei FROM products WHERE id = ? AND branch_id = ? AND company_id = ?',
            [product_id, branch_id, companyId]
        );
        if (prodRows.length === 0) {
            throw new Error('Akses ditolak: Produk tidak terdaftar di cabang tersebut atau terjadi pelanggaran keamanan tenant.');
        }

        // 1. Validasi Margin Keuntungan Negatif
        if (parseFloat(cost_price) > parseFloat(prodRows[0].selling_price)) {
            throw new Error(`Harga modal restok (Rp ${parseFloat(cost_price).toLocaleString('id-ID')}) tidak boleh melebihi harga jual saat ini (Rp ${parseFloat(prodRows[0].selling_price).toLocaleString('id-ID')}).`);
        }

        // Check if plan supports IMEI tracking (Enterprise only - Super Admin Excluded)
        let isEnterprise = false;
        if (userRole === 'super_admin') {
            isEnterprise = true;
        } else {
            const [[compCheck]] = await connection.query('SELECT plan_tier FROM companies WHERE id = ?', [companyId]);
            if (compCheck && compCheck.plan_tier === 'enterprise') {
                isEnterprise = true;
            }
        }

        if (isEnterprise && prodRows[0].tracks_imei) {
            // 2. Validasi Jumlah IMEI sesuai Qty (Hanya untuk Enterprise/Super Admin DAN produk yang melacak IMEI)
            const imeiList = (imeis || '').split(',').map(i => i.trim()).filter(i => i.length > 0);
            if (imeiList.length !== parseInt(quantity)) {
                throw new Error(`Jumlah IMEI yang diinput (${imeiList.length}) harus sama dengan Qty restok (${quantity}).`);
            }
        } else {
            // Non-Enterprise, atau produk yang tidak melacak IMEI: Kosongkan IMEI karena tidak didukung/tidak relevan
            imeis = '';
        }

        await Supplier.createPurchaseOrder(companyId, branch_id, product_id, supplier_id, quantity, cost_price, imeis, connection);

        await connection.commit();

        // Audit Log
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Restock Processed',
            `Menerima pasokan ${quantity} unit ${prodRows[0].model_name} (${prodRows[0].variant}) [IMEI: ${imeis}] dari Supplier ID ${supplier_id}`,
            req.ip,
            companyId
        );

        res.redirect('/finance/suppliers');
    } catch (error) {
        await connection.rollback();
        res.status(500).send("Gagal memproses transaksi restok pasokan: " + error.message);
    } finally {
        connection.release();
    }
};
