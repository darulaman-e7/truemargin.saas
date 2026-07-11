const db = require('../config/db');

const User = {
    getAll: async (companyId, connection = null) => {
        const executor = connection || db;
        const query = `
            SELECT u.id, u.name, u.email, u.role, u.branch_id, b.name as branch_name, u.created_at
            FROM users u
            LEFT JOIN branches b ON u.branch_id = b.id
            WHERE u.company_id = ?
            ORDER BY u.role ASC, u.name ASC
        `;
        const [rows] = await executor.query(query, [companyId]);
        return rows;
    },

    create: async (companyId, name, email, hashedPassword, role, branchId, connection = null) => {
        const executor = connection || db;
        const query = `
            INSERT INTO users (company_id, name, email, password, role, branch_id)
            VALUES (?, ?, ?, ?, ?, ?)
        `;
        const [result] = await executor.query(query, [companyId, name, email, hashedPassword, role, branchId || null]);
        return result.insertId;
    },

    update: async (companyId, id, name, email, role, branchId, connection = null) => {
        const executor = connection || db;
        const query = `
            UPDATE users
            SET name = ?, email = ?, role = ?, branch_id = ?
            WHERE id = ? AND company_id = ?
        `;
        return await executor.query(query, [name, email, role, branchId || null, id, companyId]);
    },

    updatePassword: async (companyId, id, hashedPassword, connection = null) => {
        const executor = connection || db;
        const query = `
            UPDATE users
            SET password = ?
            WHERE id = ? AND company_id = ?
        `;
        return await executor.query(query, [hashedPassword, id, companyId]);
    },

    delete: async (companyId, id, connection = null) => {
        const executor = connection || db;
        return await executor.query('DELETE FROM users WHERE id = ? AND company_id = ?', [id, companyId]);
    }
};

module.exports = User;
