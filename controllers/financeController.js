const Finance = require('../models/financeModel');
const Branch = require('../models/branchModel');
const ExcelJS = require('exceljs');
const db = require('../config/db');
const AuditLog = require('../models/auditModel');
const bcrypt = require('bcryptjs');
const { getEffectiveBranchId, assertBranchOwnership } = require('../utils/scope');

// =========================================================================
// 1. RENDER DASHBOARD UTAMA DENGAN FILTER GRAFIK (HARIAN, BULANAN, TAHUNAN)
// =========================================================================
exports.getDashboardPage = async (req, res) => {
    try {
        const userRole = req.session.userRole;
        const showWelcome = req.session.showWelcome || false;
        if (showWelcome) {
            req.session.showWelcome = false;
        }
        const companyId = req.session.companyId;
        const effectiveBranchId = getEffectiveBranchId(req);

        let branchId = effectiveBranchId;
        if (effectiveBranchId === null) {
            const requested = req.query.branch_id || null;
            branchId = (requested === 'all' || requested === '') ? null : requested;
        }
        const timeFilter = req.query.filter || 'daily';

        // Mengambil metrik ringkasan kartu finansial berjalan
        const summary = await Finance.getSummary(companyId, branchId) || {
            totalCapital: 0, currentCapital: 0, totalIncome: 0, grossProfit: 0, totalExpense: 0, netProfit: 0
        };

        // Mengambil data produk untuk kebutuhan dropdown input kasir
        const products = await Finance.getProductsByBranch(companyId, branchId, true) || [];
        const employees = await Finance.getEmployeesByBranch(companyId, branchId) || [];
        const branches = await Branch.getAll(companyId) || [];

        // Menyusun kueri SQL bersyarat berdasarkan jenis filter yang dipilih
        let incomeSql = '';
        let expenseSql = '';
        const incomeParams = [companyId];
        const expenseParams = [companyId];

        if (timeFilter === 'yearly') {
            incomeSql = `
                SELECT DATE_FORMAT(transaction_date, '%Y') AS periode, SUM(total_selling_price) AS total
                FROM incomes WHERE company_id = ? AND status = 'Completed' ${branchId ? 'AND branch_id = ?' : ''}
                GROUP BY DATE_FORMAT(transaction_date, '%Y') ORDER BY MIN(transaction_date) ASC LIMIT 5`;
            expenseSql = `
                SELECT DATE_FORMAT(expense_date, '%Y') AS periode, SUM(amount) AS total 
                FROM expenses WHERE company_id = ? ${branchId ? 'AND branch_id = ?' : ''} 
                GROUP BY DATE_FORMAT(expense_date, '%Y') ORDER BY MIN(expense_date) ASC LIMIT 5`;
        } else if (timeFilter === 'monthly') {
            incomeSql = `
                SELECT DATE_FORMAT(transaction_date, '%b %Y') AS periode, SUM(total_selling_price) AS total
                FROM incomes WHERE company_id = ? AND status = 'Completed' ${branchId ? 'AND branch_id = ?' : ''}
                GROUP BY DATE_FORMAT(transaction_date, '%b %Y'), YEAR(transaction_date), MONTH(transaction_date) ORDER BY MIN(transaction_date) ASC LIMIT 6`;
            expenseSql = `
                SELECT DATE_FORMAT(expense_date, '%b %Y') AS periode, SUM(amount) AS total 
                FROM expenses WHERE company_id = ? ${branchId ? 'AND branch_id = ?' : ''} 
                GROUP BY DATE_FORMAT(expense_date, '%b %Y'), YEAR(expense_date), MONTH(expense_date) ORDER BY MIN(expense_date) ASC LIMIT 6`;
        } else {
            // Default Skala Harian (daily)
            incomeSql = `
                SELECT DATE_FORMAT(transaction_date, '%d %b') AS periode, SUM(total_selling_price) AS total
                FROM incomes WHERE company_id = ? AND status = 'Completed' ${branchId ? 'AND branch_id = ?' : ''}
                GROUP BY DATE_FORMAT(transaction_date, '%d %b'), DATE(transaction_date) ORDER BY MIN(transaction_date) ASC LIMIT 7`;
            expenseSql = `
                SELECT DATE_FORMAT(expense_date, '%d %b') AS periode, SUM(amount) AS total 
                FROM expenses WHERE company_id = ? ${branchId ? 'AND branch_id = ?' : ''} 
                GROUP BY DATE_FORMAT(expense_date, '%d %b'), DATE(expense_date) ORDER BY MIN(expense_date) ASC LIMIT 7`;
        }

        if (branchId) {
            incomeParams.push(branchId);
            expenseParams.push(branchId);
        }

        // Eksekusi Query ke database MySQL
        const incomeResult = await db.query(incomeSql, incomeParams);
        const expenseResult = await db.query(expenseSql, expenseParams);

        const incRows = (incomeResult && incomeResult[0] && Array.isArray(incomeResult[0])) ? incomeResult[0] : [];
        const expRows = (expenseResult && expenseResult[0] && Array.isArray(expenseResult[0])) ? expenseResult[0] : [];

        const mergedLabels = Array.from(new Set([
            ...incRows.map(d => d && d.periode ? d.periode : null),
            ...expRows.map(d => d && d.periode ? d.periode : null)
        ])).filter(Boolean);

        // Parse period labels chronologically instead of simple alphabetical sort
        const parsePeriodToDate = (label, filter) => {
            const months = {
                Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
                Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11
            };
            if (filter === 'yearly') {
                return new Date(parseInt(label), 0, 1);
            } else if (filter === 'monthly') {
                const parts = label.split(' ');
                const m = months[parts[0]] || 0;
                const y = parseInt(parts[1]) || new Date().getFullYear();
                return new Date(y, m, 1);
            } else {
                // daily: '%d %b' (e.g., '30 Jun')
                const parts = label.split(' ');
                const d = parseInt(parts[0]) || 1;
                const m = months[parts[1]] || 0;
                return new Date(new Date().getFullYear(), m, d);
            }
        };

        mergedLabels.sort((a, b) => parsePeriodToDate(a, timeFilter) - parsePeriodToDate(b, timeFilter));

        const finalIncomeData = mergedLabels.map(label => {
            const found = incRows.find(d => d.periode === label);
            return found ? parseFloat(found.total) : 0;
        });

        const finalExpenseData = mergedLabels.map(label => {
            const found = expRows.find(d => d.periode === label);
            return found ? parseFloat(found.total) : 0;
        });

        const chartData = {
            labels: mergedLabels.length > 0 ? mergedLabels : (timeFilter === 'daily' ? ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'] : ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun']),
            income: finalIncomeData.length > 0 ? finalIncomeData : [0, 0, 0, 0, 0, 0, 0],
            expense: finalExpenseData.length > 0 ? finalExpenseData : [0, 0, 0, 0, 0, 0, 0]
        };

        // Kueri alokasi pengeluaran per kategori (breakdown untuk Doughnut Chart)
        const [breakdownRows] = await db.query(`
            SELECT category, SUM(amount) AS total 
            FROM expenses 
            WHERE company_id = ? ${branchId ? 'AND branch_id = ?' : ''} 
            GROUP BY category
        `, branchId ? [companyId, branchId] : [companyId]);
        
        const expenseBreakdown = breakdownRows.map(r => ({
            category: r.category.charAt(0).toUpperCase() + r.category.slice(1),
            total: parseFloat(r.total)
        }));

        // Kueri kontribusi penjualan per kategori produk (breakdown untuk Doughnut Chart)
        const categoryBreakdownQuery = `
            SELECT p.category, SUM(i.total_selling_price) as total_selling_price, SUM(i.profit) as total_profit
            FROM incomes i
            JOIN products p ON i.product_id = p.id
            WHERE i.company_id = ? AND i.status = 'Completed'${branchId ? ' AND i.branch_id = ?' : ''}
            GROUP BY p.category
            ORDER BY total_selling_price DESC
        `;
        const categoryBreakdownParams = branchId ? [companyId, branchId] : [companyId];
        const [categoryBreakdown] = await db.query(categoryBreakdownQuery, categoryBreakdownParams);

        // Kueri detail penjualan per produk (top 10 barang terlaris, untuk grafik batang realtime)
        const productBreakdownQuery = `
            SELECT p.id, p.model_name, p.variant, p.category,
                   SUM(i.quantity) as total_quantity,
                   SUM(i.total_selling_price) as total_selling_price
            FROM incomes i
            JOIN products p ON i.product_id = p.id
            WHERE i.company_id = ? AND i.status = 'Completed'${branchId ? ' AND i.branch_id = ?' : ''}
            GROUP BY p.id, p.model_name, p.variant, p.category
            ORDER BY total_selling_price DESC
            LIMIT 10
        `;
        const productBreakdownParams = branchId ? [companyId, branchId] : [companyId];
        const [productBreakdownRows] = await db.query(productBreakdownQuery, productBreakdownParams);
        const productBreakdown = productBreakdownRows.map(r => ({
            name: r.variant ? `${r.model_name} - ${r.variant}` : r.model_name,
            category: r.category,
            quantity: parseInt(r.total_quantity) || 0,
            total: parseFloat(r.total_selling_price) || 0
        }));

        if (req.xhr) {
            return res.json({ chartData, expenseBreakdown, categoryBreakdown, productBreakdown });
        }

        res.render('dashboard', {
            summary,
            chartData,
            expenseBreakdown,
            categoryBreakdown,
            productBreakdown,
            products,
            employees,
            branches,
            selectedBranch: branchId,
            currentFilter: timeFilter,
            showWelcome
        });
    } catch (error) {
        res.status(500).send("Gagal memproses pengolahan data analitika dasbor: " + error.message);
    }
};

// =========================================================================
// 2. RENDER HALAMAN GUDANG INPUT LOGISTIK & OPERASIONAL
// =========================================================================
exports.getFinancePage = async (req, res) => {
    try {
        const companyId = req.session.companyId;
        const effectiveBranchId = getEffectiveBranchId(req);
        const branchId = effectiveBranchId;

        let branches = [];
        if (effectiveBranchId === null) {
            branches = await Branch.getAll(companyId) || [];
        } else {
            const allBranches = await Branch.getAll(companyId) || [];
            branches = allBranches.filter(b => b.id === effectiveBranchId);
        }
        const products = await Finance.getProductsByBranch(companyId, branchId, true) || [];
        const expenseLogs = await Finance.getExpenseLogs(companyId, branchId) || [];
        const [categoryRows] = await db.query('SELECT DISTINCT category FROM products WHERE company_id = ? ORDER BY category ASC', [companyId]);
        const categoryList = categoryRows.map(r => r.category);

        const [[company]] = await db.query('SELECT plan_tier FROM companies WHERE id = ?', [companyId]);
        const planTier = company ? company.plan_tier : 'trial';

        res.render('finance', {
            branches, products, expenseLogs, categoryList, planTier
        });
    } catch (error) {
        res.status(500).send("Gagal memuat halaman finansial: " + error.message);
    }
};

// =========================================================================
// 3. AKSI INPUT TRANSAKSI BARU VIA KASIR DAN LOGISTIK GUDANG
// =========================================================================
exports.createProduct = async (req, res) => {
    try {
        let { branch_id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock } = req.body;
        const companyId = req.session.companyId;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }

        // Validasi Margin Laba Negatif
        if (parseFloat(selling_price) < parseFloat(cost_price)) {
            return res.status(400).send('Gagal: Harga jual toko tidak boleh lebih rendah dari harga modal beli.');
        }

        // Security check: Verify branch belongs to the company
        if (!(await assertBranchOwnership(db, branch_id, companyId))) {
            return res.status(403).send('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }

        // Kategori: default ke 'Handphone' jika kosong
        category = (category || '').trim() || 'Handphone';

        // Varian wajib diisi hanya untuk kategori Handphone
        const isHandphoneCategory = category.trim().toLowerCase() === 'handphone';
        if (isHandphoneCategory && !(variant || '').trim()) {
            return res.status(400).send('Gagal: Varian wajib diisi untuk kategori Handphone.');
        }
        if (!isHandphoneCategory) {
            variant = (variant || '').trim() || null;
        }

        // Lacak IMEI: hanya boleh true untuk plan Enterprise (atau super_admin)
        const [[company]] = await db.query('SELECT plan_tier FROM companies WHERE id = ?', [companyId]);
        const planTier = company ? company.plan_tier : 'trial';
        const isEnterprise = req.session.userRole === 'super_admin' || planTier === 'enterprise';
        const wantsTracksImei = tracks_imei === 'on' || tracks_imei === '1' || tracks_imei === true;
        if (wantsTracksImei && !isEnterprise) {
            return res.status(403).send('Gagal: Pelacakan IMEI per unit hanya tersedia untuk plan Enterprise.');
        }
        const tracksImeiValue = wantsTracksImei && isEnterprise;

        const minStockValue = Math.max(0, parseInt(min_stock) || 0);

        await Finance.addProduct(companyId, branch_id, model_name, variant, cost_price, selling_price, stock, category, tracksImeiValue, minStockValue);

        // Audit Log
        AuditLog.log(
            req.session.userId, req.session.userName, req.session.userRole,
            'Product Created',
            `Menambahkan produk baru: ${model_name} ${variant || ''} kategori ${category} (${stock} unit) dengan harga modal Rp ${parseFloat(cost_price).toLocaleString('id-ID')} dan harga jual Rp ${parseFloat(selling_price).toLocaleString('id-ID')}`,
            req.ip, companyId
        );

        res.redirect('/finance');
    } catch (error) {
        res.status(500).send("Gagal menambah data produk gudang: " + error.message);
    }
};

exports.addIncome = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        let { branch_id, employee_id, cart_data } = req.body;
        const companyId = req.session.companyId;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }

        // Security check: Verify branch belongs to the company
        if (!(await assertBranchOwnership(connection, branch_id, companyId))) {
            throw new Error('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }

        let items = [];
        if (cart_data) {
            items = JSON.parse(cart_data);
        } else {
            items = [{
                product_id: req.body.product_id,
                quantity: req.body.quantity || 1,
                imei: req.body.imei || ''
            }];
        }

        if (items.length === 0) {
            throw new Error('Keranjang belanja kosong.');
        }

        const invoiceNumber = `INV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

        // Verify all items first before writing to database (transactional safety)
        for (const item of items) {
            const { product_id } = item;
            const [prodRows] = await connection.query('SELECT branch_id FROM products WHERE id = ? AND company_id = ?', [product_id, companyId]);
            if (prodRows.length === 0 || prodRows[0].branch_id !== parseInt(branch_id)) {
                throw new Error(`Akses ditolak: Produk ID ${product_id} tidak terdaftar di cabang tersebut.`);
            }
        }

        // Process checkout items
        for (const item of items) {
            const { product_id, quantity, imei } = item;
            
            const [prodRows] = await connection.query('SELECT stock, cost_price, selling_price, model_name, variant FROM products WHERE id = ? AND company_id = ?', [product_id, companyId]);
            if (prodRows.length === 0) {
                throw new Error(`Produk tidak ditemukan di database.`);
            }
            const product = prodRows[0];

            // 1. Validasi kecukupan stok fisik
            if (product.stock < parseInt(quantity)) {
                throw new Error(`Stok produk ${product.model_name} (${product.variant}) tidak mencukupi. Stok saat ini: ${product.stock} unit.`);
            }

            // 2. Validasi keunikan dan ketersediaan IMEI jika diinput
            if (imei && imei.trim().length > 0) {
                const imeiList = imei.split(',').map(i => i.trim()).filter(i => i.length > 0);
                
                if (imeiList.length !== parseInt(quantity)) {
                    throw new Error(`Jumlah IMEI yang dimasukkan (${imeiList.length}) tidak sesuai dengan jumlah unit pembelian (${quantity}) untuk tipe ${product.model_name} (${product.variant}).`);
                }

                for (const singleImei of imeiList) {
                    const [imeiCheck] = await connection.query(
                        'SELECT id FROM product_items WHERE imei = ? AND product_id = ? AND status = \'Available\'',
                        [singleImei, product_id]
                    );
                    if (imeiCheck.length === 0) {
                        throw new Error(`Nomor IMEI ${singleImei} tidak terdaftar di sistem cabang ini atau statusnya tidak tersedia (sudah terjual/transit).`);
                    }
                }
            }

            const totalSellingPrice = product.selling_price * quantity;
            const totalCostPrice = product.cost_price * quantity;
            const profit = totalSellingPrice - totalCostPrice;

            // Hitung PPN 11% secara inklusif (DPP = total / 1.11, PPN = total - DPP)
            const taxAmount = parseFloat((totalSellingPrice - (totalSellingPrice / 1.11)).toFixed(2));

            // Insert single income record linked by invoiceNumber
            const [incomeResult] = await connection.query(
                `INSERT INTO incomes (company_id, branch_id, product_id, invoice_number, quantity, total_selling_price, total_cost_price, profit, employee_id, tax_amount, created_by_user_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [companyId, branch_id, product_id, invoiceNumber, quantity, totalSellingPrice, totalCostPrice, profit, employee_id || null, taxAmount, req.session.userId]
            );

            const incomeId = incomeResult.insertId;

            // Decrement stock
            await connection.query('UPDATE products SET stock = stock - ? WHERE id = ? AND company_id = ?', [quantity, product_id, companyId]);

            // Update IMEI items
            if (imei && imei.trim().length > 0) {
                const imeiList = imei.split(',').map(i => i.trim()).filter(i => i.length > 0);
                for (const singleImei of imeiList) {
                    await connection.query(
                        'UPDATE product_items SET status = \'Sold\', income_id = ? WHERE imei = ? AND product_id = ?',
                        [incomeId, singleImei, product_id]
                    );
                }
            }

            // Write audit log
            AuditLog.log(
                req.session.userId,
                req.session.userName,
                req.session.userRole,
                'Sales Transaction',
                `Penjualan ${quantity} unit ${product.model_name} (${product.variant}) [IMEI: ${imei || 'Tidak Ada'}] dengan No Invoice ${invoiceNumber}`,
                req.ip,
                companyId
            );
        }

        await connection.commit();
        res.redirect(req.session.userRole === 'employee' ? '/finance/cashier' : '/'); 
    } catch (error) { 
        await connection.rollback();
        console.error('[addIncome Error]', error.message);
        res.status(500).send("Gagal input nota penjualan kasir: " + error.message); 
    } finally {
        connection.release();
    }
};

exports.voidIncome = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { id } = req.params;
        const companyId = req.session.companyId;

        const [rows] = await connection.query(
            "SELECT *, TIMESTAMPDIFF(MINUTE, transaction_date, NOW()) AS minutes_elapsed FROM incomes WHERE id = ? AND company_id = ?",
            [id, companyId]
        );
        if (rows.length === 0) {
            throw new Error('Transaksi penjualan tidak ditemukan.');
        }
        const income = rows[0];

        if (income.quantity <= 0) {
            throw new Error('Transaksi ini bukan transaksi penjualan yang dapat dibatalkan.');
        }
        if (income.created_by_user_id !== req.session.userId) {
            throw new Error('Akses ditolak: Anda hanya dapat membatalkan transaksi yang Anda buat sendiri.');
        }
        if (income.status !== 'Completed') {
            throw new Error('Transaksi ini sudah dibatalkan sebelumnya.');
        }

        if (income.minutes_elapsed > 15) {
            throw new Error('Batas waktu pembatalan (15 menit) sudah lewat. Silakan gunakan menu Retur untuk mengoreksi transaksi ini.');
        }

        // Cegah pembatalan ganda: jika sebagian/seluruh unit dari transaksi ini sudah diproses via menu Retur
        // (baris penyeimbang berawalan 'REFUND-<invoice>'), stok sudah dikembalikan sebagian oleh proses retur
        // tersebut — membatalkan transaksi ini juga akan mengembalikan stok dua kali (double-restore).
        const [refundRows] = await connection.query(
            "SELECT id FROM incomes WHERE company_id = ? AND invoice_number LIKE CONCAT('REFUND-', ?, '%') LIMIT 1",
            [companyId, income.invoice_number]
        );
        if (refundRows.length > 0) {
            throw new Error('Transaksi ini sudah diproses sebagian/seluruhnya melalui menu Retur dan tidak dapat dibatalkan di sini. Silakan hubungi manajer untuk penyesuaian manual.');
        }

        await connection.query("UPDATE incomes SET status = 'Voided' WHERE id = ?", [id]);

        await connection.query(
            "UPDATE product_items SET status = 'Available', income_id = NULL WHERE income_id = ?",
            [id]
        );

        await connection.query(
            'UPDATE products SET stock = stock + ? WHERE id = ? AND company_id = ?',
            [income.quantity, income.product_id, companyId]
        );

        await connection.commit();

        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Sale Voided',
            `Membatalkan transaksi penjualan No Invoice ${income.invoice_number} (${income.quantity} unit)`,
            req.ip,
            companyId
        );

        res.redirect('/finance/cashier');
    } catch (error) {
        await connection.rollback();
        res.status(500).send('Gagal membatalkan transaksi: ' + error.message);
    } finally {
        connection.release();
    }
};

exports.addExpense = async (req, res) => {
    try {
        let { branch_id, category, amount, description } = req.body;
        const companyId = req.session.companyId;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }

        // Security check: Verify branch belongs to the company
        if (!(await assertBranchOwnership(db, branch_id, companyId))) {
            return res.status(403).send('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }

        await Finance.addExpense(companyId, branch_id, category, amount, description);

        // Audit Log
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Expense Added',
            `Mencatat pengeluaran kategori ${category} senilai Rp ${parseFloat(amount).toLocaleString('id-ID')}: ${description}`,
            req.ip,
            companyId
        );

        res.redirect('/finance');
    } catch (error) { 
        res.status(500).send("Gagal input beban biaya pengeluaran: " + error.message); 
    }
};

// =========================================================================
// 4. LOGIKA MODIFIKASI DAN PENGHAPUSAN CRUD GUDANG
// =========================================================================
exports.editProduct = async (req, res) => {
    try {
        let { id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock } = req.body;
        const companyId = req.session.companyId;

        const [prodRows] = await db.query('SELECT branch_id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock FROM products WHERE id = ? AND company_id = ?', [id, companyId]);
        if (prodRows.length === 0) {
            return res.status(404).send('Produk tidak ditemukan.');
        }
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && prodRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk mengedit produk cabang lain.');
        }

        if (parseFloat(selling_price) < parseFloat(cost_price)) {
            return res.status(400).send('Gagal: Harga jual toko tidak boleh lebih rendah dari harga modal beli.');
        }

        const oldProd = prodRows[0];

        // Kategori: default ke 'Handphone' jika kosong
        category = (category || '').trim() || 'Handphone';

        // Varian wajib diisi hanya untuk kategori Handphone
        const isHandphoneCategory = category.trim().toLowerCase() === 'handphone';
        if (isHandphoneCategory && !(variant || '').trim()) {
            return res.status(400).send('Gagal: Varian wajib diisi untuk kategori Handphone.');
        }
        if (!isHandphoneCategory) {
            variant = (variant || '').trim() || null;
        }

        // Lacak IMEI: hanya boleh true untuk plan Enterprise (atau super_admin)
        const [[company]] = await db.query('SELECT plan_tier FROM companies WHERE id = ?', [companyId]);
        const planTier = company ? company.plan_tier : 'trial';
        const isEnterprise = req.session.userRole === 'super_admin' || planTier === 'enterprise';
        const wantsTracksImei = tracks_imei === 'on' || tracks_imei === '1' || tracks_imei === true;
        if (wantsTracksImei && !isEnterprise) {
            return res.status(403).send('Gagal: Pelacakan IMEI per unit hanya tersedia untuk plan Enterprise.');
        }
        const tracksImeiValue = isEnterprise ? wantsTracksImei : !!oldProd.tracks_imei;

        const minStockValue = Math.max(0, parseInt(min_stock) || 0);

        await Finance.updateProduct(companyId, id, model_name, variant, cost_price, selling_price, stock, category, tracksImeiValue, minStockValue);

        const changes = {};
        if (oldProd.model_name !== model_name) changes.model_name = { old: oldProd.model_name, new: model_name };
        if (oldProd.variant !== variant) changes.variant = { old: oldProd.variant, new: variant };
        if (parseFloat(oldProd.cost_price) !== parseFloat(cost_price)) changes.cost_price = { old: parseFloat(oldProd.cost_price), new: parseFloat(cost_price) };
        if (parseFloat(oldProd.selling_price) !== parseFloat(selling_price)) changes.selling_price = { old: parseFloat(oldProd.selling_price), new: parseFloat(selling_price) };
        if (parseInt(oldProd.stock) !== parseInt(stock)) changes.stock = { old: parseInt(oldProd.stock), new: parseInt(stock) };
        if (oldProd.category !== category) changes.category = { old: oldProd.category, new: category };
        if (!!oldProd.tracks_imei !== tracksImeiValue) changes.tracks_imei = { old: !!oldProd.tracks_imei, new: tracksImeiValue };
        if (parseInt(oldProd.min_stock) !== minStockValue) changes.min_stock = { old: parseInt(oldProd.min_stock), new: minStockValue };

        const detailsObj = {
            action: 'UPDATE_PRODUCT', target_table: 'products', record_id: parseInt(id), changes: changes
        };

        AuditLog.log(
            req.session.userId, req.session.userName, req.session.userRole,
            'Product Updated', JSON.stringify(detailsObj), req.ip, companyId
        );

        res.redirect('/finance');
    } catch (error) {
        res.status(500).send("Gagal memperbarui data produk: " + error.message);
    }
};

exports.removeProduct = async (req, res) => {
    try {
        const { id } = req.params;
        const companyId = req.session.companyId;
        
        const [prodRows] = await db.query('SELECT branch_id FROM products WHERE id = ? AND company_id = ?', [id, companyId]);
        if (prodRows.length === 0) {
            return res.status(404).send('Produk tidak ditemukan.');
        }
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && prodRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk menghapus produk cabang lain.');
        }

        await Finance.deleteProduct(companyId, id);

        // Audit Log
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Product Deleted',
            `Menghapus produk ID ${id}`,
            req.ip,
            companyId
        );

        res.redirect('/finance');
    } catch (error) { 
        res.status(500).send("Gagal menghapus produk gudang: " + error.message); 
    }
};

exports.editExpense = async (req, res) => {
    try {
        const { id, category, amount, description } = req.body;
        const companyId = req.session.companyId;
        
        const [expRows] = await db.query('SELECT branch_id, category, amount, description FROM expenses WHERE id = ? AND company_id = ?', [id, companyId]);
        if (expRows.length === 0) {
            return res.status(404).send('Pengeluaran tidak ditemukan.');
        }
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && expRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk mengubah pengeluaran cabang lain.');
        }

        const oldExp = expRows[0];

        await Finance.updateExpense(companyId, id, category, amount, description);

        // Generate JSON diff log
        const changes = {};
        if (oldExp.category !== category) changes.category = { old: oldExp.category, new: category };
        if (parseFloat(oldExp.amount) !== parseFloat(amount)) changes.amount = { old: parseFloat(oldExp.amount), new: parseFloat(amount) };
        if (oldExp.description !== description) changes.description = { old: oldExp.description, new: description };

        const detailsObj = {
            action: 'UPDATE_EXPENSE',
            target_table: 'expenses',
            record_id: parseInt(id),
            changes: changes
        };

        // Audit Log
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Expense Updated',
            JSON.stringify(detailsObj),
            req.ip,
            companyId
        );

        res.redirect('/finance');
    } catch (error) { 
        res.status(500).send("Gagal memperbarui data pengeluaran: " + error.message); 
    }
};

exports.removeExpense = async (req, res) => {
    try {
        const { id } = req.params;
        const companyId = req.session.companyId;
        
        const [expRows] = await db.query('SELECT branch_id FROM expenses WHERE id = ? AND company_id = ?', [id, companyId]);
        if (expRows.length === 0) {
            return res.status(404).send('Pengeluaran tidak ditemukan.');
        }
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && expRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk menghapus pengeluaran cabang lain.');
        }

        await Finance.deleteExpense(companyId, id);

        // Audit Log
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Expense Deleted',
            `Menghapus pengeluaran ID ${id}`,
            req.ip,
            companyId
        );

        res.redirect('/finance');
    } catch (error) { 
        res.status(500).send("Gagal menghapus data pengeluaran: " + error.message); 
    }
};

// =========================================================================
// 5. MANAJEMEN GAJI STAF KARYAWAN RETAIL (PAYROLL)
// =========================================================================
exports.getEmployeePage = async (req, res) => {
    try {
        const branchId = req.session.branchId || null;
        const companyId = req.session.companyId;

        const effectiveBranchId = getEffectiveBranchId(req);
        let branches = [];
        if (effectiveBranchId === null) {
            branches = await Branch.getAll(companyId) || [];
        } else {
            const allBranches = await Branch.getAll(companyId) || [];
            branches = allBranches.filter(b => b.id === effectiveBranchId);
        }
        const currentMonth = new Date().toLocaleString('id-ID', { month: 'long', year: 'numeric' });
        const employees = await Finance.getEmployeesByBranch(companyId, branchId, currentMonth) || [];
        const payrollHistory = await Finance.getPayrollHistory(companyId, branchId, 50) || [];

        res.render('employees', {
            branches, employees, currentMonth, payrollHistory
        });
    } catch (error) {
        res.status(500).send("Gagal memuat halaman karyawan: " + error.message);
    }
};

exports.addEmployee = async (req, res) => {
    try {
        let { branch_id, name, position, salary, email, password } = req.body;
        const companyId = req.session.companyId;

        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            branch_id = effectiveBranchId;
        }

        // Security check: Verify branch belongs to the company
        const [branchCheck] = await db.query(
            'SELECT id FROM branches WHERE id = ? AND company_id = ?',
            [branch_id, companyId]
        );
        if (branchCheck.length === 0) {
            return res.status(403).send('Akses ditolak: Cabang tidak terdaftar di perusahaan Anda.');
        }

        // Check employee quota based on subscription package
        const [[company]] = await db.query('SELECT max_employees FROM companies WHERE id = ?', [companyId]);
        const [existingEmployees] = await db.query('SELECT COUNT(*) AS total FROM employees WHERE company_id = ?', [companyId]);
        if (company && existingEmployees[0].total >= company.max_employees) {
            return res.status(403).send(`Akses ditolak: Batas karyawan/staf untuk paket Anda (${company.max_employees}) telah tercapai. Harap upgrade paket langganan Anda.`);
        }

        // Jika ada email dan password, daftarkan sebagai user sistem
        if (email && password) {
            // Cek apakah email sudah terdaftar
            const [existingUser] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
            if (existingUser.length > 0) {
                return res.status(400).send('Email sudah terdaftar. Silakan gunakan email lain untuk akses login staf.');
            }

            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(password, salt);
            
            await db.query(
                'INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)',
                [companyId, name, email, hashedPassword, 'employee', branch_id]
            );
        }

        await db.query(
            'INSERT INTO employees (company_id, branch_id, name, position, salary, salary_status) VALUES (?, ?, ?, ?, ?, \'Belum Dibayar\')', 
            [companyId, branch_id, name, position, salary]
        );

        // Audit Log
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Employee Registered',
            `Mendaftarkan staf baru: ${name} (${position}) dengan gaji pokok Rp ${parseFloat(salary).toLocaleString('id-ID')}`,
            req.ip,
            companyId
        );

        res.redirect('/finance/employees');
    } catch (error) { 
        res.status(500).send("Gagal menambah data karyawan baru: " + error.message); 
    }
};

exports.editEmployee = async (req, res) => {
    try {
        let { id, branch_id, name, position, salary } = req.body;
        const companyId = req.session.companyId;
        
        const [empRows] = await db.query('SELECT branch_id FROM employees WHERE id = ? AND company_id = ?', [id, companyId]);
        if (empRows.length === 0) {
            return res.status(404).send('Karyawan tidak ditemukan.');
        }
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null) {
            if (empRows[0].branch_id !== effectiveBranchId) {
                return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk mengedit karyawan cabang lain.');
            }
            branch_id = effectiveBranchId;
        }

        // Pengecekan Keamanan: Pastikan cabang tujuan terdaftar di perusahaan Anda
        const [branchCheck] = await db.query(
            'SELECT id FROM branches WHERE id = ? AND company_id = ?',
            [branch_id, companyId]
        );
        if (branchCheck.length === 0) {
            return res.status(403).send('Akses ditolak: Cabang tujuan tidak terdaftar di perusahaan Anda.');
        }

        await Finance.updateEmployee(companyId, id, branch_id, name, position, salary);

        // Audit Log
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Employee Updated',
            `Memperbarui profil staf ID ${id}: Nama=${name}, Posisi=${position}, Gaji=Rp ${parseFloat(salary).toLocaleString('id-ID')}`,
            req.ip,
            companyId
        );

        res.redirect('/finance/employees');
    } catch (error) { 
        res.status(500).send("Gagal memperbarui data profil staf: " + error.message); 
    }
};

exports.removeEmployee = async (req, res) => {
    try {
        const { id } = req.params;
        const companyId = req.session.companyId;
        
        const [empRows] = await db.query('SELECT branch_id FROM employees WHERE id = ? AND company_id = ?', [id, companyId]);
        if (empRows.length === 0) {
            return res.status(404).send('Karyawan tidak ditemukan.');
        }
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && empRows[0].branch_id !== effectiveBranchId) {
            return res.status(403).send('Akses ditolak: Anda tidak memiliki wewenang untuk menghapus karyawan cabang lain.');
        }

        await Finance.deleteEmployee(companyId, id);

        // Audit Log
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Employee Removed',
            `Menghapus staf ID ${id} (${empRows[0].name})`,
            req.ip,
            companyId
        );

        res.redirect('/finance/employees');
    } catch (error) { 
        res.status(500).send("Gagal menghapus staf karyawan: " + error.message); 
    }
};

exports.processSalary = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { employee_id, period_month, commission } = req.body;
        const companyId = req.session.companyId;

        const commissionAmount = parseFloat(commission);
        if (commission === undefined || commission === '' || isNaN(commissionAmount) || commissionAmount < 0) {
            throw new Error('Nominal komisi tidak valid. Harap masukkan angka 0 atau lebih.');
        }

        const [empRows] = await connection.query('SELECT branch_id FROM employees WHERE id = ? AND company_id = ?', [employee_id, companyId]);
        if (empRows.length === 0) {
            throw new Error('Karyawan tidak ditemukan.');
        }
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId !== null && empRows[0].branch_id !== effectiveBranchId) {
            throw new Error('Akses ditolak: Anda tidak memiliki wewenang untuk memproses gaji karyawan cabang lain.');
        }

        await Finance.payEmployeeSalary(companyId, employee_id, period_month, commissionAmount, req.session.userId, connection);

        await connection.commit();

        // Audit Log
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Salary Processed',
            `Membayarkan payroll gaji staf ID ${employee_id} untuk periode ${period_month} (Komisi manual: Rp ${commissionAmount.toLocaleString('id-ID')})`,
            req.ip,
            companyId
        );

        res.redirect('/finance/employees');
    } catch (error) {
        await connection.rollback();
        const status = error.code === 'ALREADY_PAID' ? 400 : 500;
        res.status(status).send("Gagal memproses konfirmasi pembayaran gaji: " + error.message);
    } finally {
        connection.release();
    }
};

// =========================================================================
// 6. RENDER LOGS JURNAL, CASHIER VIEW, & EKSPOR EXCEL KOMPREHENSIF
// =========================================================================
exports.getLogsPage = async (req, res) => {
    try {
        const branchId = req.session.branchId || null;
        const companyId = req.session.companyId;

        const { date, month, year } = req.query;
        const filters = { date, month, year };

        const incomeLogs = await Finance.getIncomeLogs(companyId, branchId, filters) || [];
        const expenseLogs = await Finance.getExpenseLogs(companyId, branchId, filters) || [];
        
        res.render('logs', {
            incomeLogs, expenseLogs, filters
        });
    } catch (error) { 
        res.status(500).send("Gagal memuat log riwayat jurnal keuangan: " + error.message); 
    }
};

exports.getCashierPage = async (req, res) => {
    try {
        const companyId = req.session.companyId;
        const effectiveBranchId = getEffectiveBranchId(req);

        let branches = [];
        let branchId;
        if (effectiveBranchId === null) {
            // Owner/manager tidak terikat satu cabang — wajib pilih cabang aktif untuk kasir
            branches = await Branch.getAll(companyId) || [];
            const requested = parseInt(req.query.branch_id) || null;
            const isValidRequest = requested && branches.some(b => b.id === requested);
            branchId = isValidRequest ? requested : (branches[0] ? branches[0].id : null);
        } else {
            branchId = effectiveBranchId;
        }

        const products = await Finance.getProductsByBranch(companyId, branchId, false) || [];
        const employees = await Finance.getEmployeesByBranch(companyId, branchId) || [];
        
        // Fetch available IMEI items
        const [productItems] = await db.query(
            `SELECT pi.*
             FROM product_items pi
             JOIN products p ON pi.product_id = p.id
             WHERE pi.status = 'Available' AND p.company_id = ? ${branchId ? 'AND p.branch_id = ?' : ''}`,
            branchId ? [companyId, branchId] : [companyId]
        );

        // Fetch this cashier's own sales from the last 15 minutes (void-eligibility window)
        const [recentSales] = await db.query(
            `SELECT i.id, i.invoice_number, i.quantity, i.total_selling_price, i.transaction_date, i.status, p.model_name, p.variant
             FROM incomes i
             JOIN products p ON i.product_id = p.id
             WHERE i.company_id = ? AND i.created_by_user_id = ? AND i.quantity > 0 AND i.transaction_date >= (NOW() - INTERVAL 15 MINUTE)
             ORDER BY i.transaction_date DESC`,
            [companyId, req.session.userId]
        );

        res.render('cashier', {
            products,
            employees,
            productItems: productItems || [],
            recentSales: recentSales || [],
            branches,
            selectedBranchId: branchId,
            canSwitchBranch: effectiveBranchId === null
        });
    } catch (error) {
        res.status(500).send("Gagal memuat panel kasir karyawan: " + error.message);
    }
};

exports.exportExcel = async (req, res) => {
    try {
        const branchId = req.session.branchId || null;
        const companyId = req.session.companyId;

        const { date, month, year } = req.query;
        const filters = { date, month, year };

        const summary = await Finance.getSummary(companyId, branchId);
        const incomeLogs = await Finance.getIncomeLogs(companyId, branchId, filters) || [];
        const expenseLogs = await Finance.getExpenseLogs(companyId, branchId, filters) || [];
        const products = await Finance.getProductsByBranch(companyId, branchId, true) || [];

        const workbook = new ExcelJS.Workbook();
        
        const applyHeaderStyle = (sheet) => {
            const row = sheet.getRow(1);
            row.font = { name: 'Segoe UI', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
            row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E293B' } }; // Charcoal Navy
            row.alignment = { vertical: 'middle', horizontal: 'center' };
            sheet.properties.defaultRowHeight = 22;
        };

        // ==================== SHEET 1: RINGKASAN ====================
        const sheet1 = workbook.addWorksheet('Ringkasan Finansial');
        sheet1.columns = [
            { header: 'Metrik Keuangan', key: 'metric', width: 35 }, 
            { header: 'Nilai Saldo (Rp)', key: 'value', width: 25 }
        ];
        applyHeaderStyle(sheet1);
        
        sheet1.addRows([
            { metric: 'Total Modal Pokok', value: summary.totalCapital },
            { metric: 'Modal Berjalan (Sisa Kas)', value: summary.currentCapital },
            { metric: 'Total Omset Pemasukan', value: summary.totalIncome },
            { metric: 'Total Biaya & Operasional', value: summary.totalExpense },
            { metric: 'Laba Bersih Akhir', value: summary.netProfit }
        ]);
        
        sheet1.getColumn(2).numFmt = '"Rp"#,##0';
        sheet1.getColumn(2).alignment = { horizontal: 'right' };
        sheet1.getColumn(1).alignment = { horizontal: 'left' };

        // ==================== SHEET 2: JURNAL PEMASUKAN ====================
        const sheet2 = workbook.addWorksheet('Jurnal Pemasukan');
        sheet2.columns = [
            { header: 'Tanggal & Waktu', key: 'date', width: 22 },
            { header: 'Cabang Ritel', key: 'branch', width: 25 },
            { header: 'Model iPhone', key: 'model', width: 22 },
            { header: 'Varian Warna', key: 'variant', width: 18 },
            { header: 'Qty', key: 'qty', width: 10 },
            { header: 'Harga Modal Satuan', key: 'cost_price', width: 22 },
            { header: 'Harga Jual Satuan', key: 'selling_price', width: 22 },
            { header: 'DPP (Harga Net)', key: 'dpp', width: 22 },
            { header: 'PPN 11%', key: 'tax', width: 18 },
            { header: 'Laba Bersih', key: 'profit', width: 22 }
        ];
        applyHeaderStyle(sheet2);
        
        incomeLogs.forEach(log => {
            const qty = parseInt(log.quantity || 1) || 1;
            const totalCost = parseFloat(log.total_cost_price || 0);
            const totalSell = parseFloat(log.total_selling_price || 0);
            const singleCost = totalCost / qty;
            const singleSell = totalSell / qty;
            
            let tax = parseFloat(log.tax_amount || 0);
            if (tax === 0 && totalSell !== 0) {
                tax = totalSell - (totalSell / 1.11);
            }
            const dpp = totalSell - tax;
            const profit = parseFloat(log.profit || 0);
            
            sheet2.addRow({
                date: log.transaction_date ? new Date(log.transaction_date).toLocaleString('id-ID') : '-',
                branch: log.branch_name || 'Kantor Pusat',
                model: log.model_name || '-',
                variant: log.variant || '-',
                qty: qty,
                cost_price: singleCost,
                selling_price: singleSell,
                dpp: dpp / qty,
                tax: tax / qty,
                profit: profit
            });
        });
        
        sheet2.getColumn(5).alignment = { horizontal: 'center' };
        ['cost_price', 'selling_price', 'dpp', 'tax', 'profit'].forEach(colKey => {
            const col = sheet2.getColumn(colKey);
            col.numFmt = '"Rp"#,##0';
            col.alignment = { horizontal: 'right' };
        });

        // ==================== SHEET 3: JURNAL PENGELUARAN ====================
        const sheet3 = workbook.addWorksheet('Jurnal Pengeluaran');
        sheet3.columns = [
            { header: 'Tanggal & Waktu', key: 'date', width: 22 },
            { header: 'Cabang Ritel', key: 'branch', width: 25 },
            { header: 'Kategori Biaya', key: 'category', width: 18 },
            { header: 'Nominal Beban', key: 'amount', width: 22 },
            { header: 'Keterangan Kebutuhan', key: 'description', width: 45 }
        ];
        applyHeaderStyle(sheet3);
        
        expenseLogs.forEach(log => {
            sheet3.addRow({
                date: log.expense_date ? new Date(log.expense_date).toLocaleString('id-ID') : '-',
                branch: log.branch_name || 'Kantor Pusat',
                category: (log.category || '').toUpperCase(),
                amount: parseFloat(log.amount || 0),
                description: log.description || '-'
            });
        });
        
        sheet3.getColumn(4).numFmt = '"Rp"#,##0';
        sheet3.getColumn(4).alignment = { horizontal: 'right' };

        // ==================== SHEET 4: STOK INVENTARIS ====================
        const sheet4 = workbook.addWorksheet('Stok Inventaris');
        sheet4.columns = [
            { header: 'Cabang Ritel', key: 'branch', width: 25 },
            { header: 'Model iPhone', key: 'model', width: 22 },
            { header: 'Varian Warna', key: 'variant', width: 18 },
            { header: 'Sisa Stok', key: 'stock', width: 12 },
            { header: 'Harga Beli (Modal)', key: 'cost_price', width: 22 },
            { header: 'Harga Jual Toko', key: 'selling_price', width: 22 },
            { header: 'Total Nilai Aset', key: 'total_value', width: 22 }
        ];
        applyHeaderStyle(sheet4);
        
        products.forEach(p => {
            const stock = parseInt(p.stock || 0);
            const cost = parseFloat(p.cost_price || 0);
            const sell = parseFloat(p.selling_price || 0);
            sheet4.addRow({
                branch: p.branch_name || 'Kantor Pusat',
                model: p.model_name || '-',
                variant: p.variant || '-',
                stock: stock,
                cost_price: cost,
                selling_price: sell,
                total_value: cost * stock
            });
        });
        
        sheet4.getColumn(4).alignment = { horizontal: 'center' };
        ['cost_price', 'selling_price', 'total_value'].forEach(colKey => {
            const col = sheet4.getColumn(colKey);
            col.numFmt = '"Rp"#,##0';
            col.alignment = { horizontal: 'right' };
        });

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename=Laporan_Komprehensif_TrueMargin_Pro.xlsx');
        
        await workbook.xlsx.write(res);
        res.end();
    } catch (error) { 
        res.status(500).send("Gagal mengekspor laporan excel terformat: " + error.message); 
    }
};

exports.getSupportPage = async (req, res) => {
    try {
        const companyId = req.session.companyId;
        const [tickets] = await db.query(
            'SELECT * FROM support_tickets WHERE company_id = ? ORDER BY created_at DESC',
            [companyId]
        );
        res.render('finance/support', { tickets });
    } catch (error) {
        res.status(500).send("Gagal memuat halaman tiket bantuan: " + error.message);
    }
};

exports.postAddSupportTicket = async (req, res) => {
    try {
        const companyId = req.session.companyId;
        const userName = req.session.userName;
        const { subject, message } = req.body;
        
        await db.query(
            'INSERT INTO support_tickets (company_id, user_name, subject, message, status) VALUES (?, ?, ?, ?, "open")',
            [companyId, userName, subject, message]
        );
        res.redirect('/finance/support');
    } catch (error) {
        res.status(500).send("Gagal mengirimkan tiket bantuan: " + error.message);
    }
};

// =========================================================================
// 6. MANAJEMEN RETUR BARANG & PENGEMBALIAN DANA (RETURNS & REFUNDS)
// =========================================================================
exports.getReturnsPage = async (req, res) => {
    try {
        const companyId = req.session.companyId;
        const effectiveBranchId = getEffectiveBranchId(req);

        // Fetch sold items (items with Sold status) - Filtered by branch for manager
        let soldItemsQuery = `
            SELECT pi.imei, p.model_name, p.variant, i.invoice_number, i.transaction_date
            FROM product_items pi
            JOIN products p ON pi.product_id = p.id
            JOIN incomes i ON pi.income_id = i.id
            WHERE pi.status = 'Sold' AND p.company_id = ?
        `;
        const soldParams = [companyId];
        if (effectiveBranchId) {
            soldItemsQuery += ' AND p.branch_id = ?';
            soldParams.push(effectiveBranchId);
        }
        soldItemsQuery += ' ORDER BY i.transaction_date DESC';
        const [soldItems] = await db.query(soldItemsQuery, soldParams);

        // Fetch return logs (negative quantities or REFUND- invoices) - Filtered by branch for manager
        let returnLogsQuery = `
            SELECT i.*, p.model_name, p.variant, b.name as branch_name
            FROM incomes i
            JOIN products p ON i.product_id = p.id
            JOIN branches b ON i.branch_id = b.id
            WHERE i.company_id = ? AND (i.quantity < 0 OR i.invoice_number LIKE 'REFUND-%')
        `;
        const returnParams = [companyId];
        if (effectiveBranchId) {
            returnLogsQuery += ' AND i.branch_id = ?';
            returnParams.push(effectiveBranchId);
        }
        returnLogsQuery += ' ORDER BY i.transaction_date DESC';
        const [returnLogs] = await db.query(returnLogsQuery, returnParams);

        res.render('finance/returns', {
            soldItems,
            returnLogs
        });
    } catch (error) {
        res.status(500).send("Gagal memuat halaman retur barang: " + error.message);
    }
};

exports.processReturn = async (req, res) => {
    const connection = await db.getConnection();
    try {
        await connection.beginTransaction();

        const { imei, status, notes } = req.body;
        const companyId = req.session.companyId;

        // 1. Dapatkan detail unit terjual dan data penjualannya
        const [itemRows] = await connection.query(`
            SELECT pi.id as item_id, pi.product_id, pi.income_id, p.cost_price, p.selling_price, p.model_name, p.variant, i.invoice_number, i.employee_id, i.branch_id
            FROM product_items pi
            JOIN products p ON pi.product_id = p.id
            JOIN incomes i ON pi.income_id = i.id
            WHERE pi.imei = ? AND p.company_id = ? AND pi.status = 'Sold'
        `, [imei, companyId]);

        if (itemRows.length === 0) {
            throw new Error('Data penjualan unit IMEI tersebut tidak ditemukan atau sudah diproses retur sebelumnya.');
        }

        const item = itemRows[0];

        // Keamanan: Manajer hanya boleh memproses retur barang dari cabang mereka sendiri
        const effectiveBranchId = getEffectiveBranchId(req);
        if (effectiveBranchId && parseInt(item.branch_id) !== parseInt(effectiveBranchId)) {
            throw new Error('Akses ditolak: Anda tidak memiliki wewenang untuk memproses retur barang cabang ruko lain.');
        }

        // 2. Hitung nominal penyeimbang (Contra-Revenue)
        const refundSellingPrice = -1 * parseFloat(item.selling_price);
        const originalTax = parseFloat((item.selling_price - (item.selling_price / 1.11)).toFixed(2));
        const refundTaxAmount = -1 * originalTax;

        let refundCostPrice = 0;
        let refundInvoiceNumber = `REFUND-${item.invoice_number}-DEFECTIVE`;

        if (status === 'Returned') {
            // Jika Returned (Layak Jual), kurangi total_cost_price untuk menyeimbangkan (kembali ke gudang)
            refundCostPrice = -1 * parseFloat(item.cost_price);
            refundInvoiceNumber = `REFUND-${item.invoice_number}`;
        }

        const refundProfit = refundSellingPrice - refundCostPrice;

        // 3. Masukkan transaksi penyeimbang ke tabel incomes
        const [refundResult] = await connection.query(`
            INSERT INTO incomes (company_id, branch_id, product_id, invoice_number, quantity, total_selling_price, total_cost_price, profit, employee_id, tax_amount, created_by_user_id)
            VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, ?, ?)
        `, [companyId, item.branch_id, item.product_id, refundInvoiceNumber, refundSellingPrice, refundCostPrice, refundProfit, item.employee_id || null, refundTaxAmount, req.session.userId]);

        // 4. Update status unit IMEI (Available atau Defective) dan lepas dari invoice lama
        await connection.query(`
            UPDATE product_items 
            SET status = ?, income_id = NULL 
            WHERE id = ?
        `, [status, item.item_id]);

        // 5. Jika status 'Returned' (layak jual kembali), kembalikan unit ke stok cabang
        if (status === 'Returned') {
            await connection.query(`
                UPDATE products 
                SET stock = stock + 1 
                WHERE id = ? AND company_id = ?
            `, [item.product_id, companyId]);
        }

        // 6. Log aktivitas ke audit logs
        AuditLog.log(
            req.session.userId,
            req.session.userName,
            req.session.userRole,
            'Product Returned',
            `Memproses retur IMEI ${imei} (${item.model_name} ${item.variant}). Tipe: ${status}. Alasan: ${notes}. Jurnal refund: Rp ${Math.abs(refundSellingPrice).toLocaleString('id-ID')}`,
            req.ip,
            companyId
        );

        await connection.commit();
        res.redirect('/finance/returns');
    } catch (error) {
        await connection.rollback();
        res.status(500).send("Gagal memproses retur barang: " + error.message);
    } finally {
        connection.release();
    }
};