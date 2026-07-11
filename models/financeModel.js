const db = require('../config/db');

const Finance = {
    getSummary: async (companyId, branchId = null, connection = null) => {
        const executor = connection || db;
        try {
            let branchQueryTotal = ' WHERE company_id = ?';
            let branchQueryIncome = " WHERE company_id = ? AND status = 'Completed'";
            let branchQueryExpense = ' WHERE company_id = ?';
            const paramsTotal = [companyId];
            const paramsIncome = [companyId];
            const paramsExpense = [companyId];

            if (branchId) {
                branchQueryTotal += ' AND branch_id = ?';
                branchQueryIncome += ' AND branch_id = ?';
                branchQueryExpense += ' AND branch_id = ?';
                paramsTotal.push(branchId);
                paramsIncome.push(branchId);
                paramsExpense.push(branchId);
            }

            const [capitalRow] = await executor.query('SELECT SUM(amount) as total_capital FROM capitals' + branchQueryTotal, paramsTotal);
            const [incomeRow] = await executor.query('SELECT SUM(total_selling_price) as total_income, SUM(profit) as gross_profit FROM incomes' + branchQueryIncome, paramsIncome);
            const [expenseRow] = await executor.query('SELECT SUM(amount) as total_expense FROM expenses' + branchQueryExpense, paramsExpense);

            // Memberikan nilai default 0 jika hasil query NULL / Kosong
            const totalCapital = capitalRow[0] && capitalRow[0].total_capital ? parseFloat(capitalRow[0].total_capital) : 0;
            const totalIncome = incomeRow[0] && incomeRow[0].total_income ? parseFloat(incomeRow[0].total_income) : 0;
            const grossProfit = incomeRow[0] && incomeRow[0].gross_profit ? parseFloat(incomeRow[0].gross_profit) : 0;
            const totalExpense = expenseRow[0] && expenseRow[0].total_expense ? parseFloat(expenseRow[0].total_expense) : 0;
            
            const netProfit = grossProfit - totalExpense;
            const currentCapital = totalCapital - totalExpense + grossProfit;

            return { totalCapital, currentCapital, totalIncome, grossProfit, totalExpense, netProfit };
        } catch (error) {
            console.error('[financeModel getSummary Error]', error.message);
            return { totalCapital: 0, currentCapital: 0, totalIncome: 0, grossProfit: 0, totalExpense: 0, netProfit: 0 };
        }
    },

    getMonthlyChartData: async (companyId, branchId = null, connection = null) => {
        const executor = connection || db;
        let branchFilter = " WHERE company_id = ? AND status = 'Completed'";
        const params = [companyId];
        if (branchId) {
            branchFilter += ' AND branch_id = ?';
            params.push(branchId);
        }
        const query = `
            SELECT 
                DATE_FORMAT(transaction_date, '%M %Y') as month,
                SUM(total_selling_price) as income,
                SUM(profit) as profit
            FROM incomes
            ${branchFilter}
            GROUP BY DATE_FORMAT(transaction_date, '%M %Y'), YEAR(transaction_date), MONTH(transaction_date)
            ORDER BY MIN(transaction_date) ASC
        `;
        const [rows] = await executor.query(query, params);
        return rows;
    },

    getProductsByBranch: async (companyId, branchId = null, includeEmpty = false, connection = null) => {
        const executor = connection || db;
        const stockFilter = includeEmpty ? '' : ' AND p.stock > 0';
        const stockFilterSingle = includeEmpty ? '' : ' AND stock > 0';

        if (branchId) {
            const [rows] = await executor.query(`SELECT p.*, b.name as branch_name FROM products p JOIN branches b ON p.branch_id = b.id WHERE p.company_id = ? AND p.branch_id = ?${stockFilter}`, [companyId, branchId]);
            return rows;
        }
        const [rows] = await executor.query(`SELECT p.*, b.name as branch_name FROM products p JOIN branches b ON p.branch_id = b.id WHERE p.company_id = ?${stockFilter}`, [companyId]);
        return rows;
    },

    addProduct: async (companyId, branchId, modelName, variant, costPrice, sellingPrice, stock, category, tracksImei, minStock, connection = null) => {
        const executor = connection || db;
        const [result] = await executor.query(
            'INSERT INTO products (company_id, branch_id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [companyId, branchId, modelName, variant, costPrice, sellingPrice, stock, category, tracksImei ? 1 : 0, minStock]
        );
        const totalCostValue = parseFloat(costPrice) * parseInt(stock);
        await executor.query(
            'INSERT INTO capitals (company_id, branch_id, amount, description) VALUES (?, ?, ?, ?)',
            [companyId, branchId, totalCostValue, `Kapitalisasi modal awal otomatis untuk stok barang: ${modelName} ${variant || ''} (${stock} unit)`]
        );
        return result.insertId;
    },

    addIncome: async (companyId, branchId, productId, quantity, employeeId = null, connection = null) => {
        const executor = connection || db;
        const [product] = await executor.query('SELECT cost_price, selling_price, stock FROM products WHERE id = ? AND company_id = ?', [productId, companyId]);
        if (product.length === 0) throw new Error('Produk iPhone tidak ditemukan');
        if (product[0].stock < quantity) throw new Error('Stok iPhone tidak mencukupi untuk transaksi ini');

        const cost = product[0].cost_price;
        const sell = product[0].selling_price;
        const totalCost = cost * quantity;
        const totalSell = sell * quantity;
        const profit = totalSell - totalCost;

        // Hitung PPN 11% secara inklusif (DPP = total / 1.11, PPN = total - DPP)
        const taxAmount = parseFloat((totalSell - (totalSell / 1.11)).toFixed(2));

        const [result] = await executor.query(
            'INSERT INTO incomes (company_id, branch_id, product_id, quantity, total_selling_price, total_cost_price, profit, employee_id, tax_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [companyId, branchId, productId, quantity, totalSell, totalCost, profit, employeeId || null, taxAmount]
        );
        await executor.query('UPDATE products SET stock = stock - ? WHERE id = ? AND company_id = ?', [quantity, productId, companyId]);
        return result.insertId;
    },

    addExpense: async (companyId, branchId, category, amount, description, connection = null) => {
        const executor = connection || db;
        await executor.query(
            'INSERT INTO expenses (company_id, branch_id, category, amount, description) VALUES (?, ?, ?, ?, ?)',
            [companyId, branchId, category, amount, description]
        );
    },

    getEmployeesByBranch: async (companyId, branchId = null, periodMonth = null, connection = null) => {
        const executor = connection || db;
        if (!periodMonth) {
            periodMonth = new Date().toLocaleString('id-ID', { month: 'long', year: 'numeric' });
        }

        let query = `
            SELECT e.*, b.name as branch_name,
            COALESCE(ph.commission, 0) as commission_earnings,
            e.salary + COALESCE(ph.commission, 0) as total_salary,
            CASE WHEN ph.id IS NOT NULL THEN 'Sudah Dibayar' ELSE 'Belum Dibayar' END as salary_status
            FROM employees e
            JOIN branches b ON e.branch_id = b.id
            LEFT JOIN payroll_history ph ON e.id = ph.employee_id AND ph.period_month = ?
            WHERE e.company_id = ?
        `;
        const params = [periodMonth, companyId];
        if (branchId) {
            query += ' AND e.branch_id = ?';
            params.push(branchId);
        }
        const [rows] = await executor.query(query, params);
        return rows;
    },

    payEmployeeSalary: async (companyId, employeeId, periodMonth, commission, userId, connection = null) => {
        const executor = connection || db;

        const [emp] = await executor.query(
            'SELECT * FROM employees WHERE id = ? AND company_id = ?',
            [employeeId, companyId]
        );
        if (emp.length === 0) throw new Error('Data karyawan ritel tidak ditemukan.');
        const employee = emp[0];

        const [existing] = await executor.query(
            'SELECT id FROM payroll_history WHERE employee_id = ? AND period_month = ?',
            [employeeId, periodMonth]
        );
        if (existing.length > 0) {
            const err = new Error(`Gaji ${employee.name} untuk periode ${periodMonth} sudah pernah dibayarkan sebelumnya.`);
            err.code = 'ALREADY_PAID';
            throw err;
        }

        const baseSalary = parseFloat(employee.salary);
        const commissionAmount = parseFloat(commission || 0);
        const totalAmount = baseSalary + commissionAmount;
        const description = `Pembayaran gaji staf atas nama ${employee.name} (${employee.position}) untuk periode bulan ${periodMonth} (Gaji Pokok: Rp ${baseSalary.toLocaleString('id-ID')} + Komisi: Rp ${commissionAmount.toLocaleString('id-ID')})`;

        const [expenseResult] = await executor.query(
            'INSERT INTO expenses (company_id, branch_id, category, amount, description, employee_name, period_month) VALUES (?, ?, \'gaji\', ?, ?, ?, ?)',
            [companyId, employee.branch_id, totalAmount, description, employee.name, periodMonth]
        );

        try {
            await executor.query(
                `INSERT INTO payroll_history
                 (company_id, branch_id, employee_id, period_month, base_salary, commission, total_amount, expense_id, processed_by_user_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [companyId, employee.branch_id, employeeId, periodMonth, baseSalary, commissionAmount, totalAmount, expenseResult.insertId, userId || null]
            );
        } catch (err) {
            if (err.code === 'ER_DUP_ENTRY') {
                const dupErr = new Error(`Gaji ${employee.name} untuk periode ${periodMonth} sudah pernah dibayarkan sebelumnya.`);
                dupErr.code = 'ALREADY_PAID';
                throw dupErr;
            }
            throw err;
        }

        await executor.query(
            'UPDATE employees SET salary_status = \'Sudah Dibayar\', last_paid_period = ? WHERE id = ? AND company_id = ?',
            [periodMonth, employeeId, companyId]
        );
    },

    getPayrollHistory: async (companyId, branchId = null, limit = 50, connection = null) => {
        const executor = connection || db;
        let query = `
            SELECT ph.*, e.name as employee_name, e.position as employee_position, b.name as branch_name
            FROM payroll_history ph
            JOIN employees e ON ph.employee_id = e.id
            JOIN branches b ON ph.branch_id = b.id
            WHERE ph.company_id = ?
        `;
        const params = [companyId];
        if (branchId) {
            query += ' AND ph.branch_id = ?';
            params.push(branchId);
        }
        query += ' ORDER BY ph.paid_at DESC LIMIT ?';
        params.push(limit);
        const [rows] = await executor.query(query, params);
        return rows;
    },

    getIncomeLogs: async (companyId, branchId = null, filters = {}, connection = null) => {
        const executor = connection || db;
        let query = `
            SELECT i.*, b.name as branch_name, p.model_name, p.variant,
                   emp.name AS seller_name, emp.position AS seller_position
            FROM incomes i
            JOIN branches b ON i.branch_id = b.id
            JOIN products p ON i.product_id = p.id
            LEFT JOIN employees emp ON i.employee_id = emp.id
            WHERE i.company_id = ?
        `;
        const params = [companyId];
        if (branchId) {
            query += ' AND i.branch_id = ?';
            params.push(branchId);
        }
        if (filters && filters.date) {
            query += ' AND DATE(i.transaction_date) = ?';
            params.push(filters.date);
        }
        if (filters && filters.month) {
            query += ' AND MONTH(i.transaction_date) = ?';
            params.push(parseInt(filters.month));
        }
        if (filters && filters.year) {
            query += ' AND YEAR(i.transaction_date) = ?';
            params.push(parseInt(filters.year));
        }
        query += ' ORDER BY i.transaction_date DESC';
        const [rows] = await executor.query(query, params);
        return rows;
    },

    getExpenseLogs: async (companyId, branchId = null, filters = {}, connection = null) => {
        const executor = connection || db;
        let query = `
            SELECT e.*, b.name as branch_name 
            FROM expenses e
            JOIN branches b ON e.branch_id = b.id
            WHERE e.company_id = ?
        `;
        const params = [companyId];
        if (branchId) {
            query += ' AND e.branch_id = ?';
            params.push(branchId);
        }
        if (filters && filters.date) {
            query += ' AND DATE(e.expense_date) = ?';
            params.push(filters.date);
        }
        if (filters && filters.month) {
            query += ' AND MONTH(e.expense_date) = ?';
            params.push(parseInt(filters.month));
        }
        if (filters && filters.year) {
            query += ' AND YEAR(e.expense_date) = ?';
            params.push(parseInt(filters.year));
        }
        query += ' ORDER BY e.expense_date DESC';
        const [rows] = await executor.query(query, params);
        return rows;
    },

    updateProduct: async (companyId, id, model_name, variant, cost_price, selling_price, stock, category, tracks_imei, min_stock, connection = null) => {
        const executor = connection || db;
        return await executor.query(
            'UPDATE products SET model_name = ?, variant = ?, cost_price = ?, selling_price = ?, stock = ?, category = ?, tracks_imei = ?, min_stock = ? WHERE id = ? AND company_id = ?',
            [model_name, variant, cost_price, selling_price, stock, category, tracks_imei ? 1 : 0, min_stock, id, companyId]
        );
    },

    deleteProduct: async (companyId, id, connection = null) => {
        const executor = connection || db;
        return await executor.query('DELETE FROM products WHERE id = ? AND company_id = ?', [id, companyId]);
    },

    updateExpense: async (companyId, id, category, amount, description, connection = null) => {
        const executor = connection || db;
        return await executor.query(
            'UPDATE expenses SET category = ?, amount = ?, description = ? WHERE id = ? AND company_id = ?',
            [category, amount, description, id, companyId]
        );
    },

    deleteExpense: async (companyId, id, connection = null) => {
        const executor = connection || db;
        return await executor.query('DELETE FROM expenses WHERE id = ? AND company_id = ?', [id, companyId]);
    },

    updateEmployee: async (companyId, id, branch_id, name, position, salary, connection = null) => {
        const executor = connection || db;
        return await executor.query(
            'UPDATE employees SET branch_id = ?, name = ?, position = ?, salary = ? WHERE id = ? AND company_id = ?',
            [branch_id, name, position, salary, id, companyId]
        );
    },

    deleteEmployee: async (companyId, id, connection = null) => {
        const executor = connection || db;
        return await executor.query('DELETE FROM employees WHERE id = ? AND company_id = ?', [id, companyId]);
    },
};

module.exports = Finance;