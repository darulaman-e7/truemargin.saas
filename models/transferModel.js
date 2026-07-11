const db = require('../config/db');

const Transfer = {
    getAll: async (companyId, branchId = null, connection = null) => {
        const executor = connection || db;
        let query = `
            SELECT t.*, p.model_name, p.variant, b1.name as from_branch_name, b2.name as to_branch_name
            FROM stock_transfers t
            JOIN products p ON t.product_id = p.id
            JOIN branches b1 ON t.from_branch_id = b1.id
            JOIN branches b2 ON t.to_branch_id = b2.id
            WHERE t.company_id = ?
        `;
        const params = [companyId];
        if (branchId) {
            query += ` AND (t.from_branch_id = ? OR t.to_branch_id = ?)`;
            params.push(branchId, branchId);
        }
        query += ' ORDER BY t.transfer_date DESC';
        const [rows] = await executor.query(query, params);
        return rows;
    },

    create: async (companyId, productId, fromBranchId, toBranchId, quantity, connection = null) => {
        const executor = connection || db;
        if (parseInt(fromBranchId) === parseInt(toBranchId)) {
            throw new Error('Cabang asal dan cabang tujuan tidak boleh sama.');
        }

        // 1. Get source product details
        const [sourceProd] = await executor.query('SELECT model_name, variant, cost_price, selling_price, stock, tracks_imei FROM products WHERE id = ? AND company_id = ?', [productId, companyId]);
        if (sourceProd.length === 0) throw new Error('Produk sumber tidak ditemukan');
        if (sourceProd[0].stock < quantity) throw new Error('Stok cabang asal tidak mencukupi untuk transfer ini');

        // 2. Reduce stock at source product
        await executor.query('UPDATE products SET stock = stock - ? WHERE id = ? AND company_id = ?', [quantity, productId, companyId]);

        // 2.5. Pengecekan IMEI jika paketnya Enterprise
        const [[company]] = await executor.query('SELECT plan_tier FROM companies WHERE id = ?', [companyId]);
        const isEnterprise = company && company.plan_tier === 'enterprise';

        const [itemsToTransfer] = await executor.query(
            'SELECT id FROM product_items WHERE product_id = ? AND status = \'Available\' LIMIT ?',
            [productId, parseInt(quantity, 10)]
        );

        if (isEnterprise && sourceProd[0].tracks_imei) {
            if (itemsToTransfer.length !== parseInt(quantity)) {
                throw new Error(`Data IMEI untuk produk ini tidak sinkron di database. Ditemukan ${itemsToTransfer.length} IMEI aktif dari ${quantity} unit yang ingin ditransfer. Mohon hubungi admin.`);
            }
        }

        if (itemsToTransfer.length > 0) {
            const itemIds = itemsToTransfer.map(item => item.id);
            await executor.query(
                'UPDATE product_items SET status = \'Transferred\' WHERE id IN (?)',
                [itemIds]
            );
        }

        // 3. Record stock transfer log as In Transit
        await executor.query(
            'INSERT INTO stock_transfers (company_id, product_id, from_branch_id, to_branch_id, quantity, status) VALUES (?, ?, ?, ?, ?, ?)',
            [companyId, productId, fromBranchId, toBranchId, quantity, 'In Transit']
        );
    },

    approve: async (companyId, transferId, connection = null) => {
        const executor = connection || db;
        // 1. Fetch transfer details
        const [transferRows] = await executor.query('SELECT * FROM stock_transfers WHERE id = ? AND company_id = ?', [transferId, companyId]);
        if (transferRows.length === 0) throw new Error('Transaksi transfer tidak ditemukan.');
        
        const transfer = transferRows[0];
        if (transfer.status !== 'In Transit') throw new Error('Transaksi transfer ini sudah selesai diproses.');

        // 2. Fetch original product details to insert/update at target branch
        const [sourceProdRows] = await executor.query('SELECT model_name, variant, cost_price, selling_price, category, tracks_imei, min_stock FROM products WHERE id = ? AND company_id = ?', [transfer.product_id, companyId]);
        if (sourceProdRows.length === 0) throw new Error('Produk referensi tidak ditemukan.');
        const { model_name, variant, cost_price, selling_price, category, tracks_imei, min_stock } = sourceProdRows[0];

        // 3. Find if product exists at target branch
        const [targetProd] = await executor.query(
            'SELECT id FROM products WHERE branch_id = ? AND model_name = ? AND variant <=> ? AND company_id = ?',
            [transfer.to_branch_id, model_name, variant, companyId]
        );

        let targetProdId;
        if (targetProd.length > 0) {
            targetProdId = targetProd[0].id;
            // Increase stock
            await executor.query('UPDATE products SET stock = stock + ? WHERE id = ? AND company_id = ?', [transfer.quantity, targetProdId, companyId]);
        } else {
            // Create product at target branch
            const [insertResult] = await executor.query(
                'INSERT INTO products (company_id, branch_id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [companyId, transfer.to_branch_id, model_name, variant, cost_price, selling_price, transfer.quantity, category, tracks_imei, min_stock]
            );
            targetProdId = insertResult.insertId;
        }

        // 3.5. Pindahkan unit IMEI ter-transit ke produk cabang tujuan dan ubah status ke 'Available'
        const [[companyApprove]] = await executor.query('SELECT plan_tier FROM companies WHERE id = ?', [companyId]);
        const isEnterpriseApprove = companyApprove && companyApprove.plan_tier === 'enterprise';

        const [transferredItems] = await executor.query(
            'SELECT id FROM product_items WHERE product_id = ? AND status = \'Transferred\' LIMIT ?',
            [transfer.product_id, transfer.quantity]
        );

        if (isEnterpriseApprove && tracks_imei) {
            if (transferredItems.length !== parseInt(transfer.quantity)) {
                throw new Error(`Data IMEI ter-transit tidak sinkron di database. Ditemukan ${transferredItems.length} dari ${transfer.quantity} unit.`);
            }
        }

        if (transferredItems.length > 0) {
            const itemIds = transferredItems.map(item => item.id);
            await executor.query(
                'UPDATE product_items SET product_id = ?, status = \'Available\' WHERE id IN (?)',
                [targetProdId, itemIds]
            );
        }

        // 4. Update transfer status
        await executor.query('UPDATE stock_transfers SET status = \'Completed\' WHERE id = ? AND company_id = ?', [transferId, companyId]);
    },

    reverse: async (companyId, transferId, newStatus, connection = null) => {
        const executor = connection || db;
        const [rows] = await executor.query('SELECT * FROM stock_transfers WHERE id = ? AND company_id = ?', [transferId, companyId]);
        if (rows.length === 0) throw new Error('Transaksi transfer tidak ditemukan.');
        const transfer = rows[0];
        if (transfer.status !== 'In Transit') throw new Error('Transaksi transfer ini sudah selesai diproses.');

        // Restore stock at source
        await executor.query('UPDATE products SET stock = stock + ? WHERE id = ? AND company_id = ?', [transfer.quantity, transfer.product_id, companyId]);

        // Restore IMEI items to Available at source (they were marked 'Transferred' by Transfer.create)
        await executor.query(
            "UPDATE product_items SET status = 'Available' WHERE product_id = ? AND status = 'Transferred' LIMIT ?",
            [transfer.product_id, transfer.quantity]
        );

        await executor.query('UPDATE stock_transfers SET status = ? WHERE id = ? AND company_id = ?', [newStatus, transferId, companyId]);
    }
};

module.exports = Transfer;
