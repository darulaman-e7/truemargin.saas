const db = require('../config/db');

const Branch = {
    getAll: async (companyId, connection = null) => {
        const executor = connection || db;
        const [rows] = await executor.query('SELECT * FROM branches WHERE company_id = ?', [companyId]);
        return rows;
    },
    create: async (companyId, name, location, connection = null) => {
        const executor = connection || db;
        const [result] = await executor.query(
            'INSERT INTO branches (company_id, name, location, address) VALUES (?, ?, ?, ?)',
            [companyId, name, location, location]
        );
        return result.insertId;
    },

    // Memperbarui Informasi Nama dan Alamat Lokasi Cabang Toko
    updateBranch: async (companyId, id, name, location, connection = null) => {
        const executor = connection || db;
        return await executor.query(
            'UPDATE branches SET name = ?, location = ? WHERE id = ? AND company_id = ?',
            [name, location, id, companyId]
        );
    },

    // Menghapus Cabang Toko dari Sistem Manajemen Ritel
    deleteBranch: async (companyId, id, connection = null) => {
        const executor = connection || db;
        return await executor.query('DELETE FROM branches WHERE id = ? AND company_id = ?', [id, companyId]);
    },
};

module.exports = Branch;