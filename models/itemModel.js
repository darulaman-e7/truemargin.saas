const db = require('../config/db');

const ProductItem = {
    // Add multiple IMEIs for a product
    createItems: async (productId, imeiList) => {
        if (!imeiList || imeiList.length === 0) return;
        const values = imeiList.map(imei => [productId, imei.trim(), 'Available', null]);
        await db.query(
            'INSERT INTO product_items (product_id, imei, status, income_id) VALUES ?',
            [values]
        );
    },

    // Get all available items for a specific product
    getAvailableByProduct: async (productId) => {
        const [rows] = await db.query(
            'SELECT * FROM product_items WHERE product_id = ? AND status = \'Available\'',
            [productId]
        );
        return rows;
    },

    // Get available items filtered by branch (helper for checkout)
    getAvailableByBranch: async (branchId) => {
        let query = `
            SELECT pi.*, p.model_name, p.variant 
            FROM product_items pi
            JOIN products p ON pi.product_id = p.id
            WHERE pi.status = 'Available'
        `;
        const params = [];
        if (branchId) {
            query += ' AND p.branch_id = ?';
            params.push(branchId);
        }
        const [rows] = await db.query(query, params);
        return rows;
    },

    // Mark an IMEI item as sold
    markAsSold: async (imei, incomeId) => {
        return await db.query(
            'UPDATE product_items SET status = \'Sold\', income_id = ? WHERE imei = ?',
            [incomeId, imei]
        );
    },

    // Mark items sold in bulk under an income ID
    markBulkAsSold: async (imeis, incomeId) => {
        if (!imeis || imeis.length === 0) return;
        return await db.query(
            'UPDATE product_items SET status = \'Sold\', income_id = ? WHERE imei IN (?)',
            [incomeId, imeis]
        );
    },

    // Get IMEIs linked to a specific transaction receipt/income ID
    getItemsByIncome: async (incomeId) => {
        const [rows] = await db.query(
            'SELECT imei FROM product_items WHERE income_id = ?',
            [incomeId]
        );
        return rows.map(r => r.imei);
    }
};

module.exports = ProductItem;
