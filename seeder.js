const db = require('./config/db');
const bcrypt = require('bcryptjs');

async function seed() {
    console.log('🚀 [Seeder] Memulai pengisian data demo tingkat industri...');
    
    // Nonaktifkan foreign key checks untuk melakukan pembersihan bersih
    await db.query('SET FOREIGN_KEY_CHECKS = 0');
    
    const tables = [
        'system_broadcasts',
        'support_tickets',
        'promo_codes',
        'saas_settings',
        'audit_logs',
        'expenses',
        'product_items',
        'incomes',
        'capitals',
        'stock_transfers',
        'purchase_orders',
        'suppliers',
        'products',
        'employees',
        'users',
        'branches',
        'invoices',
        'companies'
    ];

    for (const table of tables) {
        console.log(`🧹 Truncating table: ${table}`);
        await db.query(`TRUNCATE TABLE ${table}`);
    }

    await db.query('SET FOREIGN_KEY_CHECKS = 1');
    console.log('✅ Pembersihan tabel berhasil.');

    // 1. Hash Sandi Global
    const adminHashed = await bcrypt.hash('admin123', 10);
    const ownerHashed = await bcrypt.hash('owner123', 10);
    const managerHashed = await bcrypt.hash('manager123', 10);
    const cashierHashed = await bcrypt.hash('kasir123', 10);

    // 2. Isi Konfigurasi Global SaaS (SaaS Settings)
    await db.query(`
        INSERT INTO saas_settings (id, trial_days_default, price_per_month, bank_account_info)
        VALUES (1, 30, 250000.00, 'Bank BCA: 809217834 (a/n PT iFinance Solusi Nusantara)')
    `);
    console.log('✅ Konfigurasi SaaS ditambahkan.');

    // 3. Isi Promo Codes
    await db.query(`
        INSERT INTO promo_codes (code, discount_percent, discount_amount, trial_extension_days, is_active, expires_at)
        VALUES 
        ('IFINANCEPRO2026', 15, 0, 0, 1, '2027-12-31 23:59:59'),
        ('SUPERLAUNCHEJS', 0, 50000.00, 0, 1, '2027-12-31 23:59:59'),
        ('FREETRIAL14D', 0, 0, 14, 1, '2027-12-31 23:59:59')
    `);
    console.log('✅ Kode promo ditambahkan.');

    // 4. Isi System Broadcasts
    await db.query(`
        INSERT INTO system_broadcasts (title, message, is_active)
        VALUES 
        ('Pemeliharaan Sistem Terjadwal', 'Kami akan melakukan peningkatan server pada tanggal 10 Juli 2026 pukul 01:00 - 03:00 WIB. Selama waktu ini, aplikasi mungkin mengalami offline singkat.', 1),
        ('Pembaruan Fitur Baru Rilis!', 'Fitur Retur Unit Layak Jual (Returned) dan Cacat Fisik (Defective) lengkap dengan log contra-revenue kini resmi aktif untuk menyeimbangkan laporan finansial bulanan Anda.', 1)
    `);
    console.log('✅ Pengumuman sistem ditambahkan.');

    // 5. Isi Perusahaan (Companies)
    // Company 1: Active & Premium (Pro Plan)
    const [c1] = await db.query(`
        INSERT INTO companies (name, sub_status, sub_expires_at, grace_period_until, trial_claimed, plan_tier, max_branches, max_employees)
        VALUES ('Apple Nusantara Group', 'active', '2027-12-31 23:59:59', NULL, 1, 'pro', 5, 15)
    `);
    const comp1Id = c1.insertId;

    // Company 2: Active & Trial (Basic Plan to match 2 branches, 3 employees)
    const [c2] = await db.query(`
        INSERT INTO companies (name, sub_status, sub_expires_at, grace_period_until, trial_claimed, plan_tier, max_branches, max_employees)
        VALUES ('iBox Authorized Retail', 'active', '2026-08-05 17:00:00', NULL, 1, 'basic', 2, 5)
    `);
    const comp2Id = c2.insertId;

    // Company 3: Expired / Grace Period (Trial Plan - matches 1 branch, 1 employee)
    const [c3] = await db.query(`
        INSERT INTO companies (name, sub_status, sub_expires_at, grace_period_until, trial_claimed, plan_tier, max_branches, max_employees)
        VALUES ('Global Teleshop Ritel', 'expired', '2026-06-01 00:00:00', '2026-06-15 00:00:00', 1, 'trial', 1, 2)
    `);
    const comp3Id = c3.insertId;
    console.log('✅ Data Perusahaan (Tenant) berhasil ditambahkan.');

    // 6. Isi Invoices Langganan (SaaS Invoices)
    await db.query(`
        INSERT INTO invoices (company_id, amount, billing_period, payment_proof, status, approved_at)
        VALUES 
        (?, 3000000.00, 12, 'payment_proof_1.jpg', 'approved', CURRENT_TIMESTAMP),
        (?, 750000.00, 3, 'payment_proof_2.jpg', 'approved', CURRENT_TIMESTAMP),
        (?, 250000.00, 1, 'payment_proof_pending.jpg', 'pending', NULL)
    `, [comp1Id, comp2Id, comp3Id]);
    console.log('✅ Invoice langganan ditambahkan.');

    // 7. Isi Cabang Ritel (Branches)
    // Cabang Company 1
    const branchesData1 = [
        ['Cabang Jakarta Pusat', 'Mall Grand Indonesia Lt. 3', 'Jl. M.H. Thamrin No. 1, Jakarta Pusat'],
        ['Cabang Bandung Dago', 'Dago Plaza Lt. 1', 'Jl. Ir. H. Juanda No. 102, Bandung'],
        ['Cabang Surabaya Tunjungan', 'Tunjungan Plaza 4 Lt. 2', 'Jl. Basuki Rahmat No. 8, Surabaya']
    ];
    const branch1Ids = [];
    for (const b of branchesData1) {
        const [res] = await db.query('INSERT INTO branches (company_id, name, location, address) VALUES (?, ?, ?, ?)', [comp1Id, ...b]);
        branch1Ids.push(res.insertId);
    }

    // Cabang Company 2
    const branchesData2 = [
        ['iBox Central Jakarta', 'Senayan City Lt. 2', 'Jl. Asia Afrika, Jakarta Pusat'],
        ['iBox West Jakarta', 'Central Park Lt. Ground', 'Jl. Letjen S. Parman, Jakarta Barat']
    ];
    const branch2Ids = [];
    for (const b of branchesData2) {
        const [res] = await db.query('INSERT INTO branches (company_id, name, location, address) VALUES (?, ?, ?, ?)', [comp2Id, ...b]);
        branch2Ids.push(res.insertId);
    }

    // Cabang Company 3
    const [b3res] = await db.query('INSERT INTO branches (company_id, name, location, address) VALUES (?, ?, ?, ?)', [comp3Id, 'Cabang Utama Global', 'Gandaria City Lt. 1', 'Jl. Sultan Iskandar Muda, Jakarta Selatan']);
    const branch3Id = b3res.insertId;
    console.log('✅ Cabang ruko berhasil ditambahkan.');

    // 8. Isi Pengguna (Users)
    // Super Admin Global
    await db.query('INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (NULL, ?, ?, ?, ?, NULL)', ['Admin Platform', 'admin@iff.com', adminHashed, 'super_admin']);

    // Users Company 1
    await db.query('INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, NULL)', [comp1Id, 'Budi Santoso', 'owner1@iff.com', ownerHashed, 'owner']);
    await db.query('INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)', [comp1Id, 'Agus Pratama', 'manager1@iff.com', managerHashed, 'manager', branch1Ids[0]]);
    await db.query('INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)', [comp1Id, 'Dewi Lestari', 'manager2@iff.com', managerHashed, 'manager', branch1Ids[1]]);
    await db.query('INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)', [comp1Id, 'Siti Rahma', 'kasir1@iff.com', cashierHashed, 'employee', branch1Ids[0]]);
    await db.query('INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)', [comp1Id, 'Rian Hidayat', 'kasir2@iff.com', cashierHashed, 'employee', branch1Ids[1]]);
    await db.query('INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, ?)', [comp1Id, 'Andi Wijaya', 'kasir3@iff.com', cashierHashed, 'employee', branch1Ids[2]]);

    // Users Company 2
    await db.query('INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, NULL)', [comp2Id, 'Hendra Wijaya', 'owner2@iff.com', ownerHashed, 'owner']);

    // Users Company 3
    await db.query('INSERT INTO users (company_id, name, email, password, role, branch_id) VALUES (?, ?, ?, ?, ?, NULL)', [comp3Id, 'Reza Rahadian', 'owner3@iff.com', ownerHashed, 'owner']);
    console.log('✅ Akun login (Users) berhasil ditambahkan.');

    // 9. Isi Karyawan Ruko (Employees - Master Gaji)
    const employeesData1 = [
        [branch1Ids[0], 'Siti Rahma', 'Kasir POS', 4500000.00, 'Sudah Dibayar', 'Juni 2026'],
        [branch1Ids[0], 'Eko Prasetyo', 'Teknisi Servis', 5500000.00, 'Belum Dibayar', null],
        [branch1Ids[1], 'Rian Hidayat', 'Kasir POS', 4500000.00, 'Sudah Dibayar', 'Juni 2026'],
        [branch1Ids[2], 'Andi Wijaya', 'Kasir POS', 4500000.00, 'Belum Dibayar', null],
        [branch1Ids[2], 'Bambang Tri', 'Sales Associate', 4000000.00, 'Belum Dibayar', null]
    ];
    const employeeIds = [];
    for (const emp of employeesData1) {
        const [res] = await db.query('INSERT INTO employees (company_id, branch_id, name, position, salary, salary_status, last_paid_period) VALUES (?, ?, ?, ?, ?, ?, ?)', [comp1Id, ...emp]);
        employeeIds.push(res.insertId);
    }
    console.log('✅ Data karyawan ruko ditambahkan.');

    // 10. Isi Modal Awal (Capitals)
    for (const bId of branch1Ids) {
        await db.query('INSERT INTO capitals (company_id, branch_id, amount, description) VALUES (?, ?, ?, ?)', [comp1Id, bId, 250000000.00, 'Alokasi Modal Kerja Awal Cabang Resmi']);
    }
    console.log('✅ Aliran modal awal disuntikkan.');

    // 11. Isi Mitra Supplier
    const [sup1] = await db.query('INSERT INTO suppliers (company_id, name, contact, address) VALUES (?, ?, ?, ?)', [comp1Id, 'PT Apple Indonesia Premium', '021-8092711', 'Lippo Tower Lt. 12, Sudirman, Jakarta']);
    const [sup2] = await db.query('INSERT INTO suppliers (company_id, name, contact, address) VALUES (?, ?, ?, ?)', [comp1Id, 'Erajaya Distribution Global', '021-3908811', 'Erajaya Plaza, Roxy, Jakarta Barat']);
    const supplier1Id = sup1.insertId;
    const supplier2Id = sup2.insertId;
    console.log('✅ Mitra supplier ditambahkan.');

    // 12. Isi Master Produk Toko (Products)
    // Produk untuk Company 1 (didistribusikan ke masing-masing 3 cabang)
    const baseProducts = [
        { model_name: 'iPhone 15 Pro Max', variant: '256GB Natural Titanium', cost_price: 18500000.00, selling_price: 23200000.00, stock: 12 },
        { model_name: 'iPhone 15 Pro', variant: '128GB Blue Titanium', cost_price: 16200000.00, selling_price: 20100000.00, stock: 10 },
        { model_name: 'iPhone 15', variant: '128GB Black', cost_price: 12400000.00, selling_price: 15400000.00, stock: 8 },
        { model_name: 'iPhone 14 Pro', variant: '128GB Space Black', cost_price: 14000000.00, selling_price: 17200000.00, stock: 5 },
        { model_name: 'iPhone 13', variant: '128GB Starlight', cost_price: 8800000.00, selling_price: 10900000.00, stock: 15 },
        { model_name: 'iPhone 15 Pro Max', variant: '512GB White Titanium', cost_price: 20500000.00, selling_price: 25900000.00, stock: 0 } // Stok Habis untuk demo restok!
    ];

    const productMap = []; // Array holding { id, branch_id, cost_price, selling_price, model_name, variant }
    for (const bId of branch1Ids) {
        for (const p of baseProducts) {
            const [res] = await db.query(
                'INSERT INTO products (company_id, branch_id, model_name, variant, cost_price, selling_price, stock) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [comp1Id, bId, p.model_name, p.variant, p.cost_price, p.selling_price, p.stock]
            );
            productMap.push({
                id: res.insertId,
                branch_id: bId,
                model_name: p.model_name,
                variant: p.variant,
                cost_price: p.cost_price,
                selling_price: p.selling_price,
                stock: p.stock
            });
        }
    }
    console.log('✅ Katalog produk berhasil dibuat di tiap cabang.');

    // 13. Isi Nomor Seri IMEI (Product Items) untuk Stok yang Tersedia
    let imeiCounter = 359871100000001;
    for (const prod of productMap) {
        if (prod.stock > 0) {
            for (let i = 0; i < prod.stock; i++) {
                await db.query(
                    'INSERT INTO product_items (product_id, imei, status, income_id) VALUES (?, ?, \'Available\', NULL)',
                    [prod.id, imeiCounter.toString()]
                );
                imeiCounter++;
            }
        }
    }
    console.log('✅ Serial IMEI untuk stok produk siap jual disinkronisasikan.');

    // 14. Isi Transaksi Penjualan (Incomes) + Pembelian Stok (Purchase Orders) + IMEI Status Terjual (Sold)
    // Mari tembak 40+ transaksi penjualan historis dari 1 Juni hingga 5 Juli 2026
    console.log('📊 Menembakkan 45 transaksi penjualan ritel historis...');
    
    // Helper untuk rentang tanggal
    const getHistoricalDate = (dayOffset) => {
        const date = new Date('2026-07-05T12:00:00Z');
        date.setDate(date.getDate() - dayOffset);
        return date.toISOString().slice(0, 19).replace('T', ' ');
    };

    let invoiceCounter = 1001;
    for (let day = 1; day <= 34; day++) {
        // Tentukan jumlah transaksi acak per hari (1 sampai 3 transaksi)
        const dailyTransactions = Math.floor(Math.random() * 2) + 1; 
        const dateStr = getHistoricalDate(day);

        for (let t = 0; t < dailyTransactions; t++) {
            // Pilih produk acak dari cabang acak yang memiliki stok
            const activeProds = productMap.filter(p => p.stock > 0);
            if (activeProds.length === 0) continue;
            const randProd = activeProds[Math.floor(Math.random() * activeProds.length)];

            // Buat invoice penjualan
            const sellPrice = randProd.selling_price;
            const costPrice = randProd.cost_price;
            const profitVal = sellPrice - costPrice;
            const taxVal = parseFloat((sellPrice - (sellPrice / 1.11)).toFixed(2));
            const invNum = `INV-2026-${invoiceCounter}`;
            invoiceCounter++;

            // Dapatkan salah satu IMEI yang available untuk diposisikan sebagai Sold
            const [imeiRows] = await db.query(
                'SELECT id, imei FROM product_items WHERE product_id = ? AND status = \'Available\' LIMIT 1',
                [randProd.id]
            );

            if (imeiRows.length > 0) {
                const imeiItem = imeiRows[0];
                
                // Cari karyawan di cabang yang bersangkutan
                const branchEmps = employeeIds.filter(async (id) => {
                    const [rows] = await db.query('SELECT id FROM employees WHERE id = ? AND branch_id = ?', [id, randProd.branch_id]);
                    return rows.length > 0;
                });
                const randEmpId = employeeIds[Math.floor(Math.random() * employeeIds.length)];

                // Insert Income
                const [incRes] = await db.query(`
                    INSERT INTO incomes (company_id, branch_id, product_id, invoice_number, quantity, total_selling_price, total_cost_price, profit, employee_id, tax_amount, transaction_date)
                    VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
                `, [comp1Id, randProd.branch_id, randProd.id, invNum, sellPrice, costPrice, profitVal, randEmpId, taxVal, dateStr]);

                const newIncomeId = incRes.insertId;

                // Update IMEI item status to Sold
                await db.query(
                    'UPDATE product_items SET status = \'Sold\', income_id = ? WHERE id = ?',
                    [newIncomeId, imeiItem.id]
                );

                // Kurangi stok di produk secara langsung
                await db.query(
                    'UPDATE products SET stock = stock - 1 WHERE id = ?',
                    [randProd.id]
                );
            }
        }
    }
    console.log('✅ Data transaksi penjualan ritel historis disuntikkan.');

    // 15. Isi Jurnal Beban & Pengeluaran Toko (Expenses)
    // Tembak pengeluaran operasional per cabang secara berkala
    console.log('💸 Menembakkan 18 log pengeluaran operasional toko...');
    const expenseCategories = [
        { cat: 'Gaji', desc: 'Pembayaran Gaji Karyawan POS Bulan Juni', amount: 4500000.00 },
        { cat: 'Sewa', desc: 'Biaya Sewa Kios Retail Bulanan', amount: 12000000.00 },
        { cat: 'Operasional', desc: 'Pembelian Kertas Struk & ATK Kasir', amount: 350000.00 },
        { cat: 'Promosi', desc: 'Cetak Brosur & Iklan Instagram Ads', amount: 1500000.00 },
        { cat: 'Operasional', desc: 'Tagihan Listrik PLN & AC Ruko', amount: 1800000.00 },
        { cat: 'Operasional', desc: 'Tagihan Internet Biznet Ruko', amount: 650000.00 }
    ];

    for (let i = 0; i < 3; i++) {
        const bId = branch1Ids[i];
        for (const exp of expenseCategories) {
            const dateStr = getHistoricalDate(Math.floor(Math.random() * 30) + 1);
            await db.query(`
                INSERT INTO expenses (company_id, branch_id, category, amount, description, employee_name, period_month, expense_date)
                VALUES (?, ?, ?, ?, ?, 'Budi Santoso', 'Juni 2026', ?)
            `, [comp1Id, bId, exp.cat, exp.amount, exp.desc, dateStr]);
        }
    }
    console.log('✅ Log pengeluaran operasional berhasil diisi.');

    // 16. Isi Transfer Stok Barang (Stock Transfers)
    await db.query(`
        INSERT INTO stock_transfers (company_id, product_id, from_branch_id, to_branch_id, quantity, status, transfer_date)
        VALUES 
        (?, ?, ?, ?, 2, 'Completed', ?),
        (?, ?, ?, ?, 1, 'In Transit', ?),
        (?, ?, ?, ?, 1, 'Cancelled', ?)
    `, [
        comp1Id, productMap[0].id, branch1Ids[0], branch1Ids[1], getHistoricalDate(5),
        comp1Id, productMap[1].id, branch1Ids[1], branch1Ids[2], getHistoricalDate(2),
        comp1Id, productMap[2].id, branch1Ids[2], branch1Ids[0], getHistoricalDate(10)
    ]);
    console.log('✅ Log transfer stok dinamis ditambahkan.');

    // 17. Isi Tiket Bantuan Pelanggan (Support Tickets)
    await db.query(`
        INSERT INTO support_tickets (company_id, user_name, subject, message, status, reply_message, replied_at)
        VALUES 
        (?, 'Budi Santoso', 'Gagal Sinkronisasi IMEI Antar-Ruko', 'Halo admin, saya mengalami kendala saat menyetujui mutasi transfer barang. Nomor seri IMEI tidak muncul otomatis di cabang tujuan.', 'resolved', 'Kendala sudah diperbaiki pada pembaharuan mutasi dynamic mapping IMEI terbaru.', CURRENT_TIMESTAMP),
        (?, 'Budi Santoso', 'Request Metode Pembayaran QRIS Langganan', 'Mohon ditambahkan opsi pembayaran e-wallet QRIS untuk mempermudah perpanjangan lisensi SaaS toko kami.', 'open', NULL, NULL),
        (?, 'Hendra Wijaya', 'Batas Maksimum Karyawan Ruko', 'Bagaimana cara menaikkan batas maksimal input karyawan untuk ruko cabang kedua saya?', 'open', NULL, NULL)
    `, [comp1Id, comp1Id, comp2Id]);
    console.log('✅ Tiket bantuan pelanggan ditambahkan.');

    // 18. Isi Audit Logs dengan JSON Diff Keamanan Lengkap
    await db.query(`
        INSERT INTO audit_logs (company_id, user_id, user_name, user_role, action, details, ip_address)
        VALUES 
        (?, 2, 'Budi Santoso', 'owner', 'Product Created', '{"name": "iPhone 15 Pro Max", "branch": "Cabang Jakarta Pusat", "cost": "Rp 18.500.000"}', '127.00.0.1'),
        (?, 2, 'Budi Santoso', 'owner', 'Branch Added', '{"name": "Cabang Bandung Dago", "location": "Dago Plaza"}', '127.00.0.1'),
        (?, 3, 'Agus Pratama', 'manager', 'Employee Paid', '{"name": "Siti Rahma", "position": "Kasir", "amount": "Rp 4.500.000"}', '192.168.1.5'),
        (?, 2, 'Budi Santoso', 'owner', 'User Password Reset', '{"target_user": "kasir1@iff.com", "action": "Password Reset to default"}', '127.00.0.1'),
        (?, 2, 'Budi Santoso', 'owner', 'Stock Transferred', '{"product": "iPhone 15 Pro Max", "from": "Jakarta", "to": "Bandung", "qty": 2}', '127.00.0.1')
    `, [comp1Id, comp1Id, comp1Id, comp1Id, comp1Id]);
    console.log('✅ Log audit trail disimulasikan.');

    console.log('\n🌟 [Seeder] PENGISIAN DATA DEMO TINGKAT INDUSTRI SELESAI DENGAN SUKSES! 🌟');
    console.log('----------------------------------------------------------------------');
    console.log('Akun Demo yang Siap Digunakan:');
    console.log('- Super Admin: admin@iff.com (password: admin123)');
    console.log('- Tenant Owner 1 (Aktif): owner1@iff.com (password: owner123)');
    console.log('- Tenant Owner 2 (Aktif): owner2@iff.com (password: owner123)');
    console.log('- Tenant Owner 3 (Expired): owner3@iff.com (password: owner123)');
    console.log('- Manager Cabang 1: manager1@iff.com (password: manager123)');
    console.log('- Kasir Cabang 1: kasir1@iff.com (password: kasir123)');
    console.log('----------------------------------------------------------------------');
    
    process.exit(0);
}

seed().catch(err => {
    console.error('❌ [Seeder] Gagal menjalankan pengisian data:', err);
    process.exit(1);
});
