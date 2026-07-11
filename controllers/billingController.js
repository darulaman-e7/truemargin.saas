const db = require('../config/db');
const crypto = require('crypto');
const AuditLog = require('../models/auditModel');

// Konfigurasi Midtrans (Ditrim untuk mencegah eror whitespace/carriage return dari file .env)
const MIDTRANS_SERVER_KEY = (process.env.MIDTRANS_SERVER_KEY || 'SB-Mid-server-Dlh_P5g4Xk7D7g4S9X2Z-U5w').trim();
const MIDTRANS_CLIENT_KEY = (process.env.MIDTRANS_CLIENT_KEY || 'SB-Mid-client-yU_Z2L1h-Y_3zR-c').trim();
const MIDTRANS_IS_PRODUCTION = (process.env.MIDTRANS_IS_PRODUCTION || 'false').trim() === 'true';

const MIDTRANS_API_URL = MIDTRANS_IS_PRODUCTION
    ? 'https://app.midtrans.com/snap/v1/transactions'
    : 'https://app.sandbox.midtrans.com/snap/v1/transactions';

const MIDTRANS_JS_URL = MIDTRANS_IS_PRODUCTION
    ? 'https://app.midtrans.com/snap/snap.js'
    : 'https://app.sandbox.midtrans.com/snap/snap.js';

// Mapping Limitasi Paket
const PLAN_LIMITS = {
    trial:      { max_branches: 1, max_employees: 2 },
    basic:      { max_branches: 2, max_employees: 5 },
    pro:        { max_branches: 5, max_employees: 15 },
    enterprise: { max_branches: 9999, max_employees: 9999 } // 9999 merepresentasikan Unlimited
};

const TIER_WEIGHTS = {
    trial: 1,
    basic: 2,
    pro: 3,
    enterprise: 4
};

const PLAN_PRICES = {
    basic:      150000.00,
    pro:        300000.00,
    enterprise: 600000.00
};

// Halaman Manajemen Billing Langganan Ruko
exports.getBillingPage = async (req, res) => {
    try {
        const companyId = req.session.companyId;

        // Ambil data ruko
        const [compRows] = await db.query('SELECT * FROM companies WHERE id = ?', [companyId]);
        if (compRows.length === 0) return res.status(404).send('Perusahaan tidak ditemukan.');
        const company = compRows[0];

        // ── AUTO-SYNC PENDING INVOICES DENGAN MIDTRANS (FAIL-SAFE) ──
        const [pendingInvoices] = await db.query(
            'SELECT id, order_id, billing_period FROM invoices WHERE company_id = ? AND status = \'pending\' AND order_id IS NOT NULL',
            [companyId]
        );

        if (pendingInvoices.length > 0) {
            console.log(`🔍 [Billing Auto-Sync] Menemukan ${pendingInvoices.length} transaksi pending untuk Company ID ${companyId}. Sinkronisasi...`);
            const authHeader = Buffer.from(MIDTRANS_SERVER_KEY + ':').toString('base64');
            const successStates = ['settlement', 'capture'];

            for (const inv of pendingInvoices) {
                try {
                    const statusApiUrl = MIDTRANS_IS_PRODUCTION
                        ? `https://api.midtrans.com/v2/${inv.order_id}/status`
                        : `https://api.sandbox.midtrans.com/v2/${inv.order_id}/status`;

                    const response = await fetch(statusApiUrl, {
                        headers: {
                            'Accept': 'application/json',
                            'Authorization': `Basic ${authHeader}`
                        }
                    });

                    if (response.ok) {
                        const data = await response.json();
                        const transaction_status = data.transaction_status;
                        const fraud_status = data.fraud_status;
                        const isSuccess = successStates.includes(transaction_status) && (transaction_status !== 'capture' || fraud_status === 'accept');

                        if (isSuccess) {
                            const parts = inv.order_id.split('-');
                            const planTier = parts[2] || 'pro';
                            const limits = PLAN_LIMITS[planTier] || PLAN_LIMITS.basic;

                            // 1. Tandai Invoice Lunas
                            await db.query('UPDATE invoices SET status = \'approved\', approved_at = CURRENT_TIMESTAMP WHERE id = ?', [inv.id]);

                            // 2. Hitung Ulang Masa Aktif (Ambil masa aktif terbaru)
                            const [currentComp] = await db.query('SELECT sub_status, sub_expires_at FROM companies WHERE id = ?', [companyId]);
                            const c = currentComp[0];

                            let newExpireDate = new Date();
                            if (c.sub_expires_at && c.sub_status === 'active' && new Date(c.sub_expires_at) > new Date()) {
                                newExpireDate = new Date(c.sub_expires_at);
                            }
                            newExpireDate.setMonth(newExpireDate.getMonth() + inv.billing_period);

                            const gracePeriod = new Date(newExpireDate);
                            gracePeriod.setDate(gracePeriod.getDate() + 3);

                            // 3. Perbarui Data Perusahaan (Proteksi Downgrade)
                            const currentWeight = TIER_WEIGHTS[c.plan_tier] || 0;
                            const newWeight = TIER_WEIGHTS[planTier] || 0;
                            const isExpired = !c.sub_expires_at || c.sub_status !== 'active' || new Date(c.sub_expires_at) <= new Date();

                            if (newWeight >= currentWeight || isExpired) {
                                await db.query(
                                    'UPDATE companies SET sub_status = \'active\', sub_expires_at = ?, grace_period_until = ?, plan_tier = ?, max_branches = ?, max_employees = ? WHERE id = ?',
                                    [newExpireDate, gracePeriod, planTier, limits.max_branches, limits.max_employees, companyId]
                                );
                            } else {
                                await db.query(
                                    'UPDATE companies SET sub_status = \'active\', sub_expires_at = ?, grace_period_until = ? WHERE id = ?',
                                    [newExpireDate, gracePeriod, companyId]
                                );
                            }

                            console.log(`✅ [Billing Auto-Sync] Sukses memperbarui paket Company ID ${companyId} ke ${planTier.toUpperCase()} via auto-sync.`);

                            // Audit Log
                            await AuditLog.log(
                                null,
                                'Midtrans System (Auto Sync)',
                                'System Gateway',
                                'Subscription Renewed',
                                `Aktivasi sinkronisasi otomatis paket ${planTier.toUpperCase()} (${inv.billing_period} Bulan) via Midtrans Snap. Berlaku s.d ${newExpireDate.toLocaleDateString('id-ID')}`,
                                null,
                                companyId
                            );
                        } else if (['cancel', 'deny', 'expire'].includes(transaction_status)) {
                            await db.query('UPDATE invoices SET status = \'rejected\' WHERE id = ?', [inv.id]);
                            console.log(`❌ [Billing Auto-Sync] Transaksi ID ${inv.id} ditolak/kedaluwarsa di Midtrans.`);
                        }
                    }
                } catch (syncErr) {
                    console.error(`❌ [Billing Auto-Sync Error] Gagal melakukan auto-sync Invoice ID ${inv.id}:`, syncErr.message);
                }
            }

            // Segarkan referensi data ruko di server memori lokal
            const [newCompRows] = await db.query('SELECT * FROM companies WHERE id = ?', [companyId]);
            if (newCompRows.length > 0) {
                Object.assign(company, newCompRows[0]);
            }
        }

        // Ambil histori invoice/pembayaran terbaru setelah disinkronkan
        const [invoices] = await db.query(
            'SELECT id, amount, billing_period, status, created_at, approved_at, order_id, snap_token, redirect_url FROM invoices WHERE company_id = ? ORDER BY created_at DESC LIMIT 50',
            [companyId]
        );

        // Hitung sisa hari berlangganan aktif
        let remainingDays = 0;
        if (company.sub_expires_at && company.sub_status === 'active' && new Date(company.sub_expires_at) > new Date()) {
            const diffTime = new Date(company.sub_expires_at) - new Date();
            remainingDays = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
        }

        // Hitung masa tenggang (grace warning)
        let showGraceWarning = false;
        let graceDaysLeft = 0;
        if (company.sub_status === 'expired' && company.grace_period_until) {
            const diffGrace = new Date(company.grace_period_until) - new Date();
            graceDaysLeft = Math.max(0, Math.ceil(diffGrace / (1000 * 60 * 60 * 24)));
            if (graceDaysLeft > 0) {
                showGraceWarning = true;
            }
        }

        res.render('billing', {
            company,
            invoices,
            remainingDays,
            PLAN_LIMITS,
            showGraceWarning,
            graceDaysLeft,
            query: req.query
        });
    } catch (error) {
        res.status(500).send('Gagal memuat halaman billing: ' + error.message);
    }
};

// Halaman Pemilihan Paket & Aktivasi Trial Perdana
exports.getSelectPlanPage = async (req, res) => {
    try {
        const companyId = req.session.companyId;

        const [compRows] = await db.query('SELECT * FROM companies WHERE id = ?', [companyId]);
        if (compRows.length === 0) return res.status(404).send('Perusahaan tidak ditemukan.');
        const company = compRows[0];

        const savedPromoCode = req.session.promoCode || '';

        res.render('select-plan', {
            company,
            savedPromoCode,
            PLAN_PRICES,
            MIDTRANS_CLIENT_KEY,
            MIDTRANS_JS_URL
        });
    } catch (error) {
        res.status(500).send('Gagal memuat halaman pemilihan paket: ' + error.message);
    }
};

// Proses Pembuatan Token Midtrans Snap secara AJAX
exports.postCreateTransaction = async (req, res) => {
    try {
        const companyId = req.session.companyId;
        const { plan_tier, billing_period, promo_code } = req.body;
        console.log(`💳 [Billing] Incoming transaction request - Company: ${companyId}, Plan: ${plan_tier}, Period: ${billing_period}, Promo: ${promo_code}`);

        if (!PLAN_PRICES[plan_tier]) {
            return res.status(400).json({ error: 'Paket langganan tidak valid.' });
        }

        const periodMonths = parseInt(billing_period) || 1;
        const pricePerMonth = PLAN_PRICES[plan_tier];
        const baseAmount = pricePerMonth * periodMonths;
        let finalAmount = baseAmount;

        // Validasi Voucher Diskon
        let promoIdToIncrement = null;
        if (promo_code && promo_code.trim().length > 0) {
            const [promoRows] = await db.query(
                'SELECT * FROM promo_codes WHERE code = ? AND is_active = 1 AND (expires_at IS NULL OR expires_at > NOW())',
                [promo_code.trim()]
            );
            if (promoRows.length > 0) {
                const promo = promoRows[0];
                
                // Validasi Target Plan
                if (promo.target_plan && promo.target_plan !== 'all' && promo.target_plan !== plan_tier) {
                    return res.status(400).json({ error: `Voucher ini hanya berlaku untuk paket: ${promo.target_plan.toUpperCase()}` });
                }

                // Validasi Kuota Pemakaian
                if (promo.max_uses > 0 && promo.used_count >= promo.max_uses) {
                    return res.status(400).json({ error: 'Kuota penggunaan voucher ini telah habis.' });
                }

                promoIdToIncrement = promo.id;

                if (promo.discount_percent > 0) {
                    finalAmount = baseAmount - (baseAmount * (promo.discount_percent / 100));
                } else if (promo.discount_amount > 0) {
                    finalAmount = Math.max(0, baseAmount - parseFloat(promo.discount_amount));
                }
            }
        }

        // Batalkan transaksi pending yang lama agar riwayat tetap bersih (Standar Industri)
        await db.query(
            'UPDATE invoices SET status = \'rejected\' WHERE company_id = ? AND status = \'pending\'',
            [companyId]
        );

        if (finalAmount <= 0) {
            // Free/100% discounted checkout: skip Midtrans Snap
            const [invRes] = await db.query(
                'INSERT INTO invoices (company_id, amount, billing_period, payment_proof, status, approved_at) VALUES (?, 0, ?, ?, \'approved\', CURRENT_TIMESTAMP)',
                [companyId, periodMonths, `Klaim Voucher: ${promo_code ? promo_code.trim().toUpperCase() : 'FREE'}`]
            );
            const invoiceId = invRes.insertId;
            const orderId = `BILL-${invoiceId}-${plan_tier}-${Date.now()}`;
            await db.query('UPDATE invoices SET order_id = ? WHERE id = ?', [orderId, invoiceId]);

            // Active subscription in DB
            const [compRows] = await db.query('SELECT * FROM companies WHERE id = ?', [companyId]);
            const company = compRows[0];

            let newExpireDate = new Date();
            if (company.sub_expires_at && company.sub_status === 'active' && new Date(company.sub_expires_at) > new Date()) {
                newExpireDate = new Date(company.sub_expires_at);
            }
            newExpireDate.setMonth(newExpireDate.getMonth() + periodMonths);

            const gracePeriod = new Date(newExpireDate);
            gracePeriod.setDate(gracePeriod.getDate() + 3);

            const limits = PLAN_LIMITS[plan_tier] || PLAN_LIMITS.basic;
            const currentWeight = TIER_WEIGHTS[company.plan_tier] || 0;
            const newWeight = TIER_WEIGHTS[plan_tier] || 0;
            const isExpired = !company.sub_expires_at || company.sub_status !== 'active' || new Date(company.sub_expires_at) <= new Date();

            if (newWeight >= currentWeight || isExpired) {
                await db.query(
                    'UPDATE companies SET sub_status = \'active\', sub_expires_at = ?, grace_period_until = ?, plan_tier = ?, max_branches = ?, max_employees = ? WHERE id = ?',
                    [newExpireDate, gracePeriod, plan_tier, limits.max_branches, limits.max_employees, companyId]
                );
            } else {
                await db.query(
                    'UPDATE companies SET sub_status = \'active\', sub_expires_at = ?, grace_period_until = ? WHERE id = ?',
                    [newExpireDate, gracePeriod, companyId]
                );
            }

            // Increment used_count voucher
            if (promoIdToIncrement) {
                await db.query('UPDATE promo_codes SET used_count = used_count + 1 WHERE id = ?', [promoIdToIncrement]);
            }

            return res.json({
                isFree: true,
                redirect_url: '/finance/billing?pay_success=true'
            });
        }

        // 1. Simpan Log Invoice dengan status 'pending' ke database
        // Metadata paket yang dibeli disimpan pada format order_id Midtrans
        const [invRes] = await db.query(
            'INSERT INTO invoices (company_id, amount, billing_period, payment_proof, status) VALUES (?, ?, ?, ?, ?)',
            [companyId, finalAmount, periodMonths, `Midtrans Transaction for ${plan_tier.toUpperCase()}`, 'pending']
        );
        const invoiceId = invRes.insertId;

        // Format unik order_id: BILL-{invoiceId}-{plan_tier}-{timestamp}
        const orderId = `BILL-${invoiceId}-${plan_tier}-${Date.now()}`;

        // 2. Siapkan Payload Transaksi Midtrans Snap
        const [userRows] = await db.query('SELECT name, email FROM users WHERE company_id = ? AND role = \'owner\' LIMIT 1', [companyId]);
        const ownerName = userRows.length > 0 ? userRows[0].name : 'Owner';
        const ownerEmail = userRows.length > 0 ? userRows[0].email : 'owner@example.com';

        const midtransPayload = {
            transaction_details: {
                order_id: orderId,
                gross_amount: Math.round(finalAmount)
            },
            customer_details: {
                first_name: ownerName,
                email: ownerEmail
            },
            item_details: [{
                id: `PLAN-${plan_tier.toUpperCase()}`,
                price: Math.round(finalAmount),
                quantity: 1,
                name: `Paket ${plan_tier.toUpperCase()} (${periodMonths} Bulan)`
            }]
        };

        // 3. Request ke API Midtrans Snap via native fetch
        const authHeader = Buffer.from(MIDTRANS_SERVER_KEY + ':').toString('base64');
        const response = await fetch(MIDTRANS_API_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'Authorization': `Basic ${authHeader}`
            },
            body: JSON.stringify(midtransPayload)
        });

        const midtransData = await response.json();
        console.log('💳 [Billing] Midtrans API Response:', JSON.stringify(midtransData));
        if (!response.ok) {
            throw new Error(midtransData.error_messages ? midtransData.error_messages.join(', ') : 'Midtrans API Error');
        }

        // Simpan orderId, snap_token, dan redirect_url ke database
        await db.query(
            'UPDATE invoices SET order_id = ?, snap_token = ?, redirect_url = ? WHERE id = ?',
            [orderId, midtransData.token, midtransData.redirect_url, invoiceId]
        );

        // Return Snap Token dan URL Pembayaran ke Client
        res.json({
            token: midtransData.token,
            redirect_url: midtransData.redirect_url,
            orderId: orderId
        });
    } catch (error) {
        console.error('❌ [Midtrans Snap Error]:', error.message);
        res.status(500).json({ error: 'Gagal membuat transaksi pembayaran: ' + error.message });
    }
};

// Webhook Handler untuk Notifikasi Pembayaran Otomatis dari Midtrans
exports.postWebhook = async (req, res) => {
    try {
        const { order_id, status_code, gross_amount, transaction_status, signature_key, fraud_status } = req.body;

        if (!order_id || !signature_key) {
            return res.status(400).send('Invalid webhook payload structure.');
        }

        // 1. Verifikasi Validitas Tanda Tangan Notifikasi (SHA512 Security)
        const verifyStr = order_id + status_code + gross_amount + MIDTRANS_SERVER_KEY;
        const calculatedHash = crypto.createHash('sha512').update(verifyStr).digest('hex');

        if (calculatedHash !== signature_key) {
            console.error('⚠️ [Midtrans Webhook] Percobaan pemalsuan tanda tangan terdeteksi!');
            return res.status(403).send('Signature verification failed.');
        }

        // Parsing order_id: BILL-{invoiceId}-{plan_tier}-{timestamp}
        const parts = order_id.split('-');
        if (parts.length < 3) {
            return res.status(400).send('Invalid Order ID format.');
        }

        const invoiceId = parseInt(parts[1]);
        const planTier = parts[2];

        // 2. Ambil data Invoice terkait dari basis data
        const [invRows] = await db.query('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
        if (invRows.length === 0) {
            return res.status(404).send('Invoice not found.');
        }
        const invoice = invRows[0];

        // Mencegah duplikasi aktivasi jika sudah di-approve
        if (invoice.status === 'approved') {
            return res.send('OK');
        }

        // 3. Cek Status Transaksi & Proses Upgrade
        const successStates = ['settlement', 'capture'];
        const isSuccess = successStates.includes(transaction_status) && (transaction_status !== 'capture' || fraud_status === 'accept');

        if (isSuccess) {
            console.log(`✅ [Midtrans Webhook] Pembayaran sukses untuk Invoice ID ${invoiceId} (Paket: ${planTier.toUpperCase()})`);

            // Tandai Invoice sebagai Lunas
            await db.query('UPDATE invoices SET status = \'approved\', approved_at = CURRENT_TIMESTAMP WHERE id = ?', [invoiceId]);

            // Ambil profil tenant perusahaan
            const [compRows] = await db.query('SELECT * FROM companies WHERE id = ?', [invoice.company_id]);
            const company = compRows[0];

            // Hitung Tanggal Kadaluwarsa Berlangganan Baru (Prorata)
            let newExpireDate = new Date();
            // Jika status langganan masih aktif, perpanjangan ditambahkan dari tanggal berakhir lama
            if (company.sub_expires_at && company.sub_status === 'active' && new Date(company.sub_expires_at) > new Date()) {
                newExpireDate = new Date(company.sub_expires_at);
            }
            newExpireDate.setMonth(newExpireDate.getMonth() + invoice.billing_period);

            const gracePeriod = new Date(newExpireDate);
            gracePeriod.setDate(gracePeriod.getDate() + 3); // 3 Hari masa tenggang tambahan

            // Cari limitasi cabang dan karyawan berdasarkan jenis paket
            const limits = PLAN_LIMITS[planTier] || PLAN_LIMITS.basic;

            // Perbarui data paket ruko di basis data (Proteksi Downgrade)
            const currentWeight = TIER_WEIGHTS[company.plan_tier] || 0;
            const newWeight = TIER_WEIGHTS[planTier] || 0;
            const isExpired = !company.sub_expires_at || company.sub_status !== 'active' || new Date(company.sub_expires_at) <= new Date();

            if (newWeight >= currentWeight || isExpired) {
                await db.query(
                    'UPDATE companies SET sub_status = \'active\', sub_expires_at = ?, grace_period_until = ?, plan_tier = ?, max_branches = ?, max_employees = ? WHERE id = ?',
                    [newExpireDate, gracePeriod, planTier, limits.max_branches, limits.max_employees, invoice.company_id]
                );
            } else {
                await db.query(
                    'UPDATE companies SET sub_status = \'active\', sub_expires_at = ?, grace_period_until = ? WHERE id = ?',
                    [newExpireDate, gracePeriod, invoice.company_id]
                );
            }

            // Tulis audit log sistem otomatis
            await AuditLog.log(
                null,
                'Midtrans System',
                'System Gateway',
                'Subscription Renewed',
                `Aktivasi otomatis paket ${planTier.toUpperCase()} (${invoice.billing_period} Bulan) via Midtrans Snap. Berlaku s.d ${newExpireDate.toLocaleDateString('id-ID')}`,
                null,
                invoice.company_id
            );

        } else if (['cancel', 'deny', 'expire'].includes(transaction_status)) {
            console.log(`❌ [Midtrans Webhook] Transaksi Invoice ID ${invoiceId} gagal/kedaluwarsa. Status: ${transaction_status}`);
            await db.query('UPDATE invoices SET status = \'rejected\' WHERE id = ?', [invoiceId]);
        }

        res.send('OK');
    } catch (error) {
        console.error('❌ [Midtrans Webhook Error]:', error.message);
        res.status(500).send('Webhook Processing Error: ' + error.message);
    }
};

// Mengaktifkan Uji Coba Gratis 30 Hari
exports.postSelectTrial = async (req, res) => {
    try {
        const companyId = req.session.companyId;

        const [compRows] = await db.query('SELECT trial_claimed FROM companies WHERE id = ?', [companyId]);
        if (compRows.length === 0) return res.status(404).send('Perusahaan tidak ditemukan.');
        if (compRows[0].trial_claimed === 1) {
            return res.status(400).send('Masa uji coba gratis hanya dapat diklaim 1 kali per toko.');
        }

        const [settingsRows] = await db.query('SELECT trial_days_default FROM saas_settings LIMIT 1');
        let trialDays = settingsRows.length > 0 ? settingsRows[0].trial_days_default : 30;

        let trialExtensionDays = 0;
        if (req.session.promoCode) {
            const [promoRows] = await db.query(
                'SELECT trial_extension_days FROM promo_codes WHERE code = ? AND is_active = 1 AND (expires_at IS NULL OR expires_at > NOW())',
                [req.session.promoCode]
            );
            if (promoRows.length > 0) {
                trialExtensionDays = promoRows[0].trial_extension_days;
            }
        }

        const totalTrialDays = trialDays + trialExtensionDays;
        const subExpiresAt = new Date();
        subExpiresAt.setDate(subExpiresAt.getDate() + totalTrialDays);

        const gracePeriod = new Date(subExpiresAt);
        gracePeriod.setDate(gracePeriod.getDate() + 3);

        const limits = PLAN_LIMITS.trial;

        await db.query(
            "UPDATE companies SET sub_status = 'active', sub_expires_at = ?, grace_period_until = ?, trial_claimed = 1, plan_tier = 'trial', max_branches = ?, max_employees = ? WHERE id = ?",
            [subExpiresAt, gracePeriod, limits.max_branches, limits.max_employees, companyId]
        );

        // Hapus promo code dari session setelah diklaim
        delete req.session.promoCode;

        res.redirect('/');
    } catch (error) {
        res.status(500).send('Gagal memproses klaim masa uji coba: ' + error.message);
    }
};

// Mengambil Status Transaksi Midtrans secara Manual (Fail-Safe Webhook)
exports.getCheckStatus = async (req, res) => {
    try {
        const invoiceId = parseInt(req.params.id);
        const companyId = req.session.companyId;

        // 1. Ambil data Invoice terkait dari basis data
        const [invRows] = await db.query('SELECT * FROM invoices WHERE id = ? AND company_id = ?', [invoiceId, companyId]);
        if (invRows.length === 0) {
            return res.status(404).send('Invoice tidak ditemukan atau bukan milik perusahaan Anda.');
        }
        const invoice = invRows[0];

        // Jika sudah disetujui, langsung redirect
        if (invoice.status === 'approved') {
            return res.redirect('/finance/billing?pay_success=true');
        }

        if (!invoice.order_id) {
            return res.status(400).send('Invoice ini dibuat sebelum fitur cek status otomatis tersedia. Silakan hubungi Admin.');
        }

        // 2. Hubungi API Status Midtrans
        const authHeader = Buffer.from(MIDTRANS_SERVER_KEY + ':').toString('base64');
        const statusApiUrl = MIDTRANS_IS_PRODUCTION
            ? `https://api.midtrans.com/v2/${invoice.order_id}/status`
            : `https://api.sandbox.midtrans.com/v2/${invoice.order_id}/status`;

        console.log(`🔍 [Check Status] Memanggil Midtrans API: ${statusApiUrl}`);
        const response = await fetch(statusApiUrl, {
            headers: {
                'Accept': 'application/json',
                'Authorization': `Basic ${authHeader}`
            }
        });

        const data = await response.json();
        console.log(`💳 [Check Status] Midtrans API Response:`, JSON.stringify(data));

        if (!response.ok || data.status_code === '404') {
            return res.redirect('/finance/billing?pay_error=not_found');
        }

        const transaction_status = data.transaction_status;
        const fraud_status = data.fraud_status;

        // 3. Cek Status Transaksi & Proses Upgrade (Sama seperti Webhook)
        const successStates = ['settlement', 'capture'];
        const isSuccess = successStates.includes(transaction_status) && (transaction_status !== 'capture' || fraud_status === 'accept');

        if (isSuccess) {
            // Parsing order_id: BILL-{invoiceId}-{plan_tier}-{timestamp}
            const parts = invoice.order_id.split('-');
            const planTier = parts[2] || 'pro';

            // Tandai Invoice sebagai Lunas
            await db.query('UPDATE invoices SET status = \'approved\', approved_at = CURRENT_TIMESTAMP WHERE id = ?', [invoiceId]);

            // Ambil profil tenant perusahaan
            const [compRows] = await db.query('SELECT * FROM companies WHERE id = ?', [companyId]);
            const company = compRows[0];

            // Hitung Tanggal Kadaluwarsa Berlangganan Baru (Prorata)
            let newExpireDate = new Date();
            if (company.sub_expires_at && company.sub_status === 'active' && new Date(company.sub_expires_at) > new Date()) {
                newExpireDate = new Date(company.sub_expires_at);
            }
            newExpireDate.setMonth(newExpireDate.getMonth() + invoice.billing_period);

            const gracePeriod = new Date(newExpireDate);
            gracePeriod.setDate(gracePeriod.getDate() + 3); // 3 Hari masa tenggang tambahan

            const limits = PLAN_LIMITS[planTier] || PLAN_LIMITS.basic;

            // Perbarui data paket ruko di basis data (Proteksi Downgrade)
            const currentWeight = TIER_WEIGHTS[company.plan_tier] || 0;
            const newWeight = TIER_WEIGHTS[planTier] || 0;
            const isExpired = !company.sub_expires_at || company.sub_status !== 'active' || new Date(company.sub_expires_at) <= new Date();

            if (newWeight >= currentWeight || isExpired) {
                await db.query(
                    'UPDATE companies SET sub_status = \'active\', sub_expires_at = ?, grace_period_until = ?, plan_tier = ?, max_branches = ?, max_employees = ? WHERE id = ?',
                    [newExpireDate, gracePeriod, planTier, limits.max_branches, limits.max_employees, companyId]
                );
            } else {
                await db.query(
                    'UPDATE companies SET sub_status = \'active\', sub_expires_at = ?, grace_period_until = ? WHERE id = ?',
                    [newExpireDate, gracePeriod, companyId]
                );
            }

            // Tulis audit log sistem
            await AuditLog.log(
                null,
                'Midtrans System (Manual Sync)',
                'System Gateway',
                'Subscription Renewed',
                `Aktivasi sinkronisasi manual paket ${planTier.toUpperCase()} (${invoice.billing_period} Bulan) via Midtrans Snap. Berlaku s.d ${newExpireDate.toLocaleDateString('id-ID')}`,
                null,
                companyId
            );

            return res.redirect('/finance/billing?pay_success=true');
        } else if (['cancel', 'deny', 'expire'].includes(transaction_status)) {
            await db.query('UPDATE invoices SET status = \'rejected\' WHERE id = ?', [invoiceId]);
            return res.redirect('/finance/billing?pay_failed=true');
        } else {
            // Transaksi masih pending di Midtrans (menunggu pembayaran)
            return res.redirect('/finance/billing?pay_pending=true');
        }

    } catch (error) {
        console.error('❌ [Manual Sync Error]:', error.message);
        res.status(500).send('Gagal melakukan sinkronisasi pembayaran: ' + error.message);
    }
};
