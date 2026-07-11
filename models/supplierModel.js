const db = require('../config/db');

const Supplier = {
    // Supplier CRUD
    // Supplier CRUD
    getAllSuppliers: async (companyId, connection = null) => {
        const executor = connection || db;
        const [rows] = await executor.query('SELECT * FROM suppliers WHERE company_id = ? ORDER BY name ASC', [companyId]);
        return rows;
    },

    createSupplier: async (companyId, name, contact, address, connection = null) => {
        const executor = connection || db;
        const [result] = await executor.query(
            'INSERT INTO suppliers (company_id, name, contact, address) VALUES (?, ?, ?, ?)',
            [companyId, name, contact, address]
        );
        return result.insertId;
    },

    updateSupplier: async (companyId, id, name, contact, address, connection = null) => {
        const executor = connection || db;
        return await executor.query(
            'UPDATE suppliers SET name = ?, contact = ?, address = ? WHERE id = ? AND company_id = ?',
            [name, contact, address, id, companyId]
        );
    },

    deleteSupplier: async (companyId, id, connection = null) => {
        const executor = connection || db;
        return await executor.query('DELETE FROM suppliers WHERE id = ? AND company_id = ?', [id, companyId]);
    },

    // Purchase Orders (Restocking)
    getAllPurchaseOrders: async (companyId, branchId = null, connection = null) => {
        const executor = connection || db;
        let query = `
            SELECT po.*, p.model_name, p.variant, s.name as supplier_name, b.name as branch_name
            FROM purchase_orders po
            JOIN products p ON po.product_id = p.id
            JOIN suppliers s ON po.supplier_id = s.id
            JOIN branches b ON po.branch_id = b.id
            WHERE po.company_id = ?
        `;
        const params = [companyId];
        if (branchId) {
            query += ' AND po.branch_id = ?';
            params.push(branchId);
        }
        query += ' ORDER BY po.purchase_date DESC';
        const [rows] = await executor.query(query, params);
        return rows;
    },

    createPurchaseOrder: async (companyId, branchId, productId, supplierId, quantity, costPrice, imeis = '', connection = null) => {
        const executor = connection || db;
        // 1. Insert purchase order
        await executor.query(
            'INSERT INTO purchase_orders (company_id, branch_id, product_id, supplier_id, quantity, cost_price) VALUES (?, ?, ?, ?, ?, ?)',
            [companyId, branchId, productId, supplierId, quantity, costPrice]
        );

        // 2. Increase stock of the product
        await executor.query(
            'UPDATE products SET stock = stock + ? WHERE id = ? AND company_id = ?',
            [quantity, productId, companyId]
        );

        // 3. Auto-capitalize to capital log
        const totalValue = parseFloat(costPrice) * parseInt(quantity);
        const [prod] = await executor.query('SELECT model_name, variant FROM products WHERE id = ? AND company_id = ?', [productId, companyId]);
        const details = prod.length > 0 ? `${prod[0].model_name} ${prod[0].variant}` : 'iPhone';
        
        await executor.query(
            'INSERT INTO capitals (company_id, branch_id, amount, description) VALUES (?, ?, ?, ?)',
            [companyId, branchId, totalValue, `Restok barang dari supplier otomatis: ${details} (${quantity} unit)`]
        );

        // 4. Record IMEIs in product_items
        if (imeis && imeis.trim().length > 0) {
            const imeiList = imeis.split(',').map(i => i.trim()).filter(i => i.length > 0);
            if (imeiList.length > 0) {
                const values = imeiList.map(imei => [productId, imei, 'Available', null]);
                await executor.query(
                    'INSERT INTO product_items (product_id, imei, status, income_id) VALUES ?',
                    [values]
                );
            }
        }
    }
};

module.exports = Supplier;
