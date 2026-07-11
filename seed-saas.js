const db = require('./config/db');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');

async function seedSaaS() {
    try {
        console.log('Memulai migrasi dan seeding database Multi-Tenant SaaS...');

        console.log('Menghapus tabel-tabel lama jika ada...');
        await db.query('SET FOREIGN_KEY_CHECKS = 0');
        await db.query(`
            DROP TABLE IF EXISTS 
                system_broadcasts,
                support_tickets,
                saas_settings,
                promo_codes,
                audit_logs, 
                product_items, 
                expenses, 
                incomes, 
                capitals, 
                stock_transfers, 
                purchase_orders, 
                suppliers, 
                products, 
                employees, 
                users, 
                branches, 
                invoices, 
                companies
        `);
        console.log('Tabel lama berhasil dihapus.');

        // 1. Eksekusi file schema.sql
        console.log('Membaca berkas schema.sql...');
        const sqlFile = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
        // Bersihkan komentar dan split berdasarkan semi-kolon (;)
        const sqlStatements = sqlFile
            .replace(/--.*$/gm, '') // Hapus komentar baris SQL
            .split(';')
            .map(stmt => stmt.trim())
            .filter(stmt => stmt.length > 0);

        console.log('Membuat tabel-tabel baru sesuai schema.sql...');
        for (const statement of sqlStatements) {
            await db.query(statement);
        }
        await db.query('SET FOREIGN_KEY_CHECKS = 1');
        console.log('Reset dan pembuatan seluruh tabel sukses.');

        // 2. Seeding SaaS Settings Global
        console.log('Menanamkan konfigurasi SaaS default...');
        await db.query(
            "INSERT INTO saas_settings (id, trial_days_default, price_per_month, bank_account_info) VALUES (1, 30, 250000.00, 'Bank BCA: 8837-2911-3006 a/n PT iFinance Solusindo')"
        );

        console.log('Menanamkan pengumuman sistem (broadcast) bawaan...');
        await db.query(
            "INSERT INTO system_broadcasts (title, message, is_active) VALUES ('Pemeliharaan Rutin Sistem', 'Pemberitahuan: Pemeliharaan rutin server iFinance Pro dijadwalkan pada hari Minggu pukul 02:00 s.d 04:00 WIB. Selama proses pemeliharaan, sistem tidak dapat diakses sementara waktu. Terima kasih.', 1)"
        );

        // 3. Seeding Kode Promo/Voucher Awal
        console.log('Menanamkan kode voucher promo default...');
        await db.query(
            "INSERT INTO promo_codes (code, discount_percent, discount_amount, trial_extension_days, is_active) VALUES ('TRIAL60', 0, 0, 30, 1)"
        );
        await db.query(
            "INSERT INTO promo_codes (code, discount_percent, discount_amount, trial_extension_days, is_active) VALUES ('PROMO50', 50, 0, 0, 1)"
        );
        await db.query(
            "INSERT INTO promo_codes (code, discount_percent, discount_amount, trial_extension_days, is_active) VALUES ('HEMAT50K', 0, 50000.00, 0, 1)"
        );

        // 4. Buat Perusahaan Demo Utama (company_id = 1)
        console.log('Membuat perusahaan penyewa pertama (Demo Company)...');
        const expiresAt = new Date();
        expiresAt.setFullYear(expiresAt.getFullYear() + 1); // Aktif 1 tahun
        const graceUntil = new Date(expiresAt);
        graceUntil.setDate(graceUntil.getDate() + 3); // Grace period 3 hari

        await db.query(
            "INSERT INTO companies (id, name, sub_status, sub_expires_at, grace_period_until, trial_claimed) VALUES (1, 'iFinance Demo Ritel', 'active', ?, ?, 0)",
            [expiresAt, graceUntil]
        );
        const companyId = 1;

        // 5. Enkripsi Password
        const salt = await bcrypt.genSalt(10);
        const passSuper = await bcrypt.hash('super123', salt);
        const passOwner = await bcrypt.hash('owner123', salt);
        const passManager = await bcrypt.hash('manager123', salt);
        const passKasir = await bcrypt.hash('kasir123', salt);

        // 6. Buat Akun Super Admin
        console.log('Mendaftarkan akun Super Admin platform...');
        await db.query(
            "INSERT INTO users (name, email, password, role, company_id, branch_id) VALUES ('Super Admin iFinance', 'super@ifinance.com', ?, 'super_admin', NULL, NULL)",
            [passSuper]
        );

        // 7. Buat Klien Demo Perusahaan (Owner, Manager, Kasir, Cabang, dll)
        console.log('Membuat data cabang dan lisensi ruko perusahaan...');
        const [branch1] = await db.query("INSERT INTO branches (company_id, name, location, address) VALUES (?, 'iFinance Store - Banda Aceh', 'Banda Aceh', 'Jl. T. Nyak Arief No. 45, Banda Aceh')", [companyId]);
        const [branch2] = await db.query("INSERT INTO branches (company_id, name, location, address) VALUES (?, 'iFinance Store - Medan', 'Medan', 'Jl. Putri Hijau No. 10, Medan')", [companyId]);
        const [branch3] = await db.query("INSERT INTO branches (company_id, name, location, address) VALUES (?, 'iFinance Store - Pekanbaru', 'Pekanbaru', 'Jl. Sudirman No. 120, Pekanbaru')", [companyId]);
        
        const b1Id = branch1.insertId;
        const b2Id = branch2.insertId;
        const b3Id = branch3.insertId;

        console.log('Mendaftarkan akun-akun karyawan perusahaan...');
        // Owner (Company 1)
        await db.query("INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)", 
            [companyId, 'Owner Utama iFinance', 'owner@iphonepro.com', passOwner, 'owner', null]);
        
        // Managers
        await db.query("INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)", 
            [companyId, 'Manager Aceh', 'manager.aceh@iphonepro.com', passManager, 'manager', b1Id]);
        await db.query("INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)", 
            [companyId, 'Manager Medan', 'manager.medan@iphonepro.com', passManager, 'manager', b2Id]);
            
        // Employees
        await db.query("INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)", 
            [companyId, 'Ahmad Dani', 'kasir.aceh@iphonepro.com', passKasir, 'employee', b1Id]);
        await db.query("INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)", 
            [companyId, 'Budi Santoso', 'kasir.medan@iphonepro.com', passKasir, 'employee', b2Id]);

        // Employees payroll reference
        const [emp1] = await db.query("INSERT INTO employees (company_id, branch_id, name, position, salary, salary_status) VALUES (?, ?, ?, 'Sales Associate', 4000000, 'Belum Dibayar')", [companyId, b1Id, 'Ahmad Dani']);
        const [emp2] = await db.query("INSERT INTO employees (company_id, branch_id, name, position, salary, salary_status) VALUES (?, ?, ?, 'Cashier Specialist', 3500000, 'Belum Dibayar')", [companyId, b1Id, 'Riska Amelia']);
        const [emp3] = await db.query("INSERT INTO employees (company_id, branch_id, name, position, salary, salary_status) VALUES (?, ?, ?, 'Senior Sales', 4200000, 'Belum Dibayar')", [companyId, b2Id, 'Budi Santoso']);
        const [emp4] = await db.query("INSERT INTO employees (company_id, branch_id, name, position, salary, salary_status) VALUES (?, ?, ?, 'Cashier Specialist', 3600000, 'Belum Dibayar')", [companyId, b2Id, 'Siti Nurhaliza']);
        
        const e1Id = emp1.insertId;
        const e2Id = emp2.insertId;
        const e3Id = emp3.insertId;
        const e4Id = emp4.insertId;

        // Products
        const [p1] = await db.query("INSERT INTO products (company_id, branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, ?, 'iPhone 15 Pro Max', '256GB Natural Titanium', 18000000, 22500000, 12)", [companyId, b1Id]);
        const [p2] = await db.query("INSERT INTO products (company_id, branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, ?, 'iPhone 15 Pro', '128GB Black Titanium', 16000000, 19999000, 8)", [companyId, b1Id]);
        const [p3] = await db.query("INSERT INTO products (company_id, branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, ?, 'iPhone 14', '128GB Blue', 10000000, 12499000, 4)", [companyId, b1Id]);
        const [p4] = await db.query("INSERT INTO products (company_id, branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, ?, 'iPhone 15 Pro Max', '256GB Natural Titanium', 18000000, 22500000, 15)", [companyId, b2Id]);
        const [p5] = await db.query("INSERT INTO products (company_id, branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, ?, 'iPhone 15 Pro', '128GB Blue Titanium', 16000000, 19999000, 10)", [companyId, b2Id]);
        const [p6] = await db.query("INSERT INTO products (company_id, branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, ?, 'iPhone 13', '128GB Midnight', 8000000, 9999000, 5)", [companyId, b2Id]);
        
        const p1Id = p1.insertId;
        const p2Id = p2.insertId;
        const p3Id = p3.insertId;
        const p4Id = p4.insertId;
        const p5Id = p5.insertId;
        const p6Id = p6.insertId;

        // IMEIs
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15PM-001', 'Available', null)", [p1Id]);
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15PM-002', 'Available', null)", [p1Id]);
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15PM-003', 'Available', null)", [p1Id]);
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15P-001', 'Available', null)", [p2Id]);
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-14-001', 'Available', null)", [p3Id]);
        await db.query("INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, 'IMEI-15PM-M01', 'Available', null)", [p4Id]);

        // Suppliers
        const [sup1] = await db.query("INSERT INTO suppliers (company_id, name, contact, address) VALUES (?, 'PT Apple Indonesia Distributor', '021-5050888', 'Gedung Wisma Mulia Lt. 32, Jakarta Selatan')", [companyId]);
        const s1Id = sup1.insertId;

        // Capitals
        await db.query("INSERT INTO capitals (company_id, branch_id, amount, description) VALUES (?, ?, ?, 'Modal Awal Kas Banda Aceh')", [companyId, b1Id, 200000000]);
        await db.query("INSERT INTO capitals (company_id, branch_id, amount, description) VALUES (?, ?, ?, 'Modal Awal Kas Medan')", [companyId, b2Id, 250000000]);

        console.log('======================================================');
        console.log('SUKSES: Migrasi database SaaS Multi-Tenant Berhasil!');
        console.log('1. Akun Super Admin:');
        console.log('   Email   : super@ifinance.com');
        console.log('   Password: super123');
        console.log('2. Akun Tenant Owner Demo (Company ID: 1):');
        console.log('   Email   : owner@iphonepro.com');
        console.log('   Password: owner123');
        console.log('======================================================');
        
        process.exit(0);
    } catch (error) {
        console.error('GAGAL migrasi dan seeding:', error.message);
        process.exit(1);
    }
}

seedSaaS();
