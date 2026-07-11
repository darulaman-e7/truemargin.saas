const db = require('./config/db');
const bcrypt = require('bcryptjs');

async function seedDemo() {
    try {
        console.log('Starting demo database seeding...');
        
        // 1. Disable FK checks and truncate
        await db.query('SET FOREIGN_KEY_CHECKS = 0');
        await db.query('TRUNCATE TABLE incomes');
        await db.query('TRUNCATE TABLE expenses');
        await db.query('TRUNCATE TABLE capitals');
        await db.query('TRUNCATE TABLE purchase_orders');
        await db.query('TRUNCATE TABLE stock_transfers');
        await db.query('TRUNCATE TABLE products');
        await db.query('TRUNCATE TABLE employees');
        await db.query('TRUNCATE TABLE users');
        await db.query('TRUNCATE TABLE branches');
        await db.query('TRUNCATE TABLE suppliers');
        await db.query('TRUNCATE TABLE product_items');
        await db.query('TRUNCATE TABLE audit_logs');
        await db.query('SET FOREIGN_KEY_CHECKS = 1');
        console.log('All existing tables truncated.');

        // 2. Insert Branches
        const [branch1] = await db.query("INSERT INTO branches (name, location, address) VALUES ('iFinance Store - Banda Aceh', 'Banda Aceh', 'Jl. T. Nyak Arief No. 45, Banda Aceh')");
        const [branch2] = await db.query("INSERT INTO branches (name, location, address) VALUES ('iFinance Store - Medan', 'Medan', 'Jl. Putri Hijau No. 10, Medan')");
        const [branch3] = await db.query("INSERT INTO branches (name, location, address) VALUES ('iFinance Store - Pekanbaru', 'Pekanbaru', 'Jl. Sudirman No. 120, Pekanbaru')");
        
        const b1Id = branch1.insertId;
        const b2Id = branch2.insertId;
        const b3Id = branch3.insertId;
        console.log('Branches created.');

        // 3. Encrypt passwords
        const salt = await bcrypt.genSalt(10);
        const passOwner = await bcrypt.hash('owner123', salt);
        const passManager = await bcrypt.hash('manager123', salt);
        const passKasir = await bcrypt.hash('kasir123', salt);

        // 4. Insert Users
        // Owner (Global)
        await db.query("INSERT INTO users (name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?)", 
            ['Owner Utama iFinance', 'owner@iphonepro.com', passOwner, 'owner', null]);
        
        // Managers
        await db.query("INSERT INTO users (name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?)", 
            ['Manager Aceh', 'manager.aceh@iphonepro.com', passManager, 'manager', b1Id]);
        await db.query("INSERT INTO users (name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?)", 
            ['Manager Medan', 'manager.medan@iphonepro.com', passManager, 'manager', b2Id]);
            
        // Employees
        await db.query("INSERT INTO users (name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?)", 
            ['Ahmad Dani', 'kasir.aceh@iphonepro.com', passKasir, 'employee', b1Id]);
        await db.query("INSERT INTO users (name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?)", 
            ['Budi Santoso', 'kasir.medan@iphonepro.com', passKasir, 'employee', b2Id]);
        console.log('User logins registered.');

        // 5. Insert Employees (Retail staff for Payroll & Commission)
        const [emp1] = await db.query("INSERT INTO employees (branch_id, name, position, salary, salary_status) VALUES (?, 'Ahmad Dani', 'Sales Associate', 4000000, 'Belum Dibayar')", [b1Id]);
        const [emp2] = await db.query("INSERT INTO employees (branch_id, name, position, salary, salary_status) VALUES (?, 'Riska Amelia', 'Cashier Specialist', 3500000, 'Belum Dibayar')", [b1Id]);
        const [emp3] = await db.query("INSERT INTO employees (branch_id, name, position, salary, salary_status) VALUES (?, 'Budi Santoso', 'Senior Sales', 4200000, 'Belum Dibayar')", [b2Id]);
        const [emp4] = await db.query("INSERT INTO employees (branch_id, name, position, salary, salary_status) VALUES (?, 'Siti Nurhaliza', 'Cashier Specialist', 3600000, 'Belum Dibayar')", [b2Id]);
        
        const e1Id = emp1.insertId;
        const e2Id = emp2.insertId;
        const e3Id = emp3.insertId;
        const e4Id = emp4.insertId;
        console.log('Employees added.');

        // 6. Insert Products (iPhone stock per branch)
        // Banda Aceh Products
        const [p1] = await db.query("INSERT INTO products (branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, 'iPhone 15 Pro Max', '256GB Natural Titanium', 18000000, 22500000, 12)", [b1Id]);
        const [p2] = await db.query("INSERT INTO products (branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, 'iPhone 15 Pro', '128GB Black Titanium', 16000000, 19999000, 8)", [b1Id]);
        const [p3] = await db.query("INSERT INTO products (branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, 'iPhone 14', '128GB Blue', 10000000, 12499000, 4)", [b1Id]);
        
        // Medan Products
        const [p4] = await db.query("INSERT INTO products (branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, 'iPhone 15 Pro Max', '256GB Natural Titanium', 18000000, 22500000, 15)", [b2Id]);
        const [p5] = await db.query("INSERT INTO products (branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, 'iPhone 15 Pro', '128GB Blue Titanium', 16000000, 19999000, 10)", [b2Id]);
        const [p6] = await db.query("INSERT INTO products (branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, 'iPhone 13', '128GB Midnight', 8000000, 9999000, 5)", [b2Id]);
        
        const p1Id = p1.insertId;
        const p2Id = p2.insertId;
        const p3Id = p3.insertId;
        const p4Id = p4.insertId;
        const p5Id = p5.insertId;
        const p6Id = p6.insertId;
        console.log('iPhone products registered.');

        // 6.5. Insert Product Items (IMEIs)
        // Banda Aceh iPhone 15 Pro Max (p1Id)
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15PM-001', 'Available', null)", [p1Id]);
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15PM-002', 'Available', null)", [p1Id]);
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15PM-003', 'Available', null)", [p1Id]);
        
        // Banda Aceh iPhone 15 Pro (p2Id)
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15P-001', 'Available', null)", [p2Id]);
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15P-002', 'Available', null)", [p2Id]);
        
        // Banda Aceh iPhone 14 (p3Id)
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-14-001', 'Available', null)", [p3Id]);
        
        // Medan iPhone 15 Pro Max (p4Id)
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15PM-M01', 'Available', null)", [p4Id]);
        
        // Medan iPhone 15 Pro (p5Id)
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15P-M01', 'Available', null)", [p5Id]);
        
        // Medan iPhone 13 (p6Id)
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-13-M01', 'Available', null)", [p6Id]);
        console.log('Sample product IMEI serial items registered.');

        // 7. Insert Suppliers
        const [sup1] = await db.query("INSERT INTO suppliers (name, contact, address) VALUES ('PT Apple Indonesia Distributor', '021-5050888', 'Gedung Wisma Mulia Lt. 32, Jakarta Selatan')");
        const [sup2] = await db.query("INSERT INTO suppliers (name, contact, address) VALUES ('PT Multi Media Cell', '0811-9999-8888', 'Kawasan Industri Medan III, Medan')");
        
        const s1Id = sup1.insertId;
        const s2Id = sup2.insertId;
        console.log('Suppliers registered.');

        // 8. Insert Purchase Orders (Restock History)
        await db.query("INSERT INTO purchase_orders (branch_id, product_id, supplier_id, quantity, cost_price, purchase_date) VALUES (?, ?, ?, 5, 18000000, '2026-06-15 10:00:00')", [b1Id, p1Id, s1Id]);
        await db.query("INSERT INTO purchase_orders (branch_id, product_id, supplier_id, quantity, cost_price, purchase_date) VALUES (?, ?, ?, 4, 16000000, '2026-06-20 14:30:00')", [b2Id, p5Id, s2Id]);
        console.log('Purchase orders logs populated.');

        // 9. Insert Stock Transfers
        await db.query("INSERT INTO stock_transfers (product_id, from_branch_id, to_branch_id, quantity, status, transfer_date) VALUES (?, ?, ?, 2, 'Completed', '2026-06-28 16:00:00')", [p4Id, b2Id, b1Id]);
        console.log('Stock transfer logs populated.');

        // 10. Insert Capital Logs
        await db.query("INSERT INTO capitals (branch_id, amount, description) VALUES (?, 200000000, 'Modal Awal Kas Banda Aceh')", [b1Id]);
        await db.query("INSERT INTO capitals (branch_id, amount, description) VALUES (?, 250000000, 'Modal Awal Kas Medan')", [b2Id]);
        console.log('Initial branch capitals recorded.');

        // 11. Insert Sales (Income)
        // Sale 1: Banda Aceh - June
        await db.query("INSERT INTO incomes (branch_id, product_id, quantity, total_selling_price, total_cost_price, profit, employee_id, transaction_date) VALUES (?, ?, 2, 45000000, 36000000, 9000000, ?, '2026-06-10 11:15:00')", [b1Id, p1Id, e1Id]);
        // Sale 2: Banda Aceh - June
        await db.query("INSERT INTO incomes (branch_id, product_id, quantity, total_selling_price, total_cost_price, profit, employee_id, transaction_date) VALUES (?, ?, 1, 19999000, 16000000, 3999000, ?, '2026-06-12 15:40:00')", [b1Id, p2Id, e1Id]);
        // Sale 3: Banda Aceh - June
        await db.query("INSERT INTO incomes (branch_id, product_id, quantity, total_selling_price, total_cost_price, profit, employee_id, transaction_date) VALUES (?, ?, 1, 12499000, 10000000, 2499000, ?, '2026-06-18 09:20:00')", [b1Id, p3Id, e2Id]);
        
        // Sale 4: Medan - June
        await db.query("INSERT INTO incomes (branch_id, product_id, quantity, total_selling_price, total_cost_price, profit, employee_id, transaction_date) VALUES (?, ?, 2, 45000000, 36000000, 9000000, ?, '2026-06-22 13:00:00')", [b2Id, p4Id, e3Id]);
        // Sale 5: Medan - June
        await db.query("INSERT INTO incomes (branch_id, product_id, quantity, total_selling_price, total_cost_price, profit, employee_id, transaction_date) VALUES (?, ?, 1, 9999000, 8000000, 1999000, ?, '2026-06-25 18:10:00')", [b2Id, p6Id, e4Id]);
        
        // Sale 6: Banda Aceh - July
        await db.query("INSERT INTO incomes (branch_id, product_id, quantity, total_selling_price, total_cost_price, profit, employee_id, transaction_date) VALUES (?, ?, 1, 22500000, 18000000, 4500000, ?, '2026-07-01 10:30:00')", [b1Id, p1Id, e1Id]);
        // Sale 7: Medan - July
        await db.query("INSERT INTO incomes (branch_id, product_id, quantity, total_selling_price, total_cost_price, profit, employee_id, transaction_date) VALUES (?, ?, 1, 19999000, 16000000, 3999000, ?, '2026-07-02 12:45:00')", [b2Id, p5Id, e3Id]);
        console.log('Income logs (sales) populated.');

        // 12. Insert Expense Logs
        await db.query("INSERT INTO expenses (branch_id, category, amount, description, expense_date) VALUES (?, 'operasional', 1500000, 'Pembayaran Tagihan Listrik & WiFi Kantor', '2026-06-05 17:00:00')", [b1Id]);
        await db.query("INSERT INTO expenses (branch_id, category, amount, description, expense_date) VALUES (?, 'inventaris', 3000000, 'Pengadaan Display Meja Kayu Jati iPhone Baru', '2026-06-08 14:00:00')", [b1Id]);
        await db.query("INSERT INTO expenses (branch_id, category, amount, description, expense_date) VALUES (?, 'operasional', 800000, 'Beli Kuota Router Internet Ruko Medan', '2026-06-11 11:00:00')", [b2Id]);
        await db.query("INSERT INTO expenses (branch_id, category, amount, description, employee_name, period_month, expense_date) VALUES (?, 'gaji', 4000000, 'Pembayaran Gaji Ahmad Dani (Juni 2026)', 'Ahmad Dani', 'Juni 2026', '2026-06-30 18:00:00')", [b1Id]);
        console.log('Expense logs populated.');

        console.log('SUCCESS: Full enterprise demo database seeded successfully!');
        process.exit(0);
    } catch (e) {
        console.error('Seeding failed:', e.message);
        process.exit(1);
    }
}

seedDemo();
