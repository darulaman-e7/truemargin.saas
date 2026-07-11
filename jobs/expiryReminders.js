const db = require('../config/db');
const mailer = require('../utils/mailer');

const MILESTONES = [7, 3, 1];

async function runExpiryReminders() {
    for (const daysLeft of MILESTONES) {
        let companies;
        try {
            const [rows] = await db.query(
                `SELECT id, name FROM companies
                 WHERE sub_status = 'active'
                 AND sub_expires_at IS NOT NULL
                 AND DATE(sub_expires_at) = DATE(NOW() + INTERVAL ? DAY)`,
                [daysLeft]
            );
            companies = rows;
        } catch (queryErr) {
            console.error(`[expiryReminders] Gagal mengambil daftar perusahaan untuk milestone H-${daysLeft}:`, queryErr.message);
            continue;
        }

        console.log(`[expiryReminders] Milestone H-${daysLeft}: ${companies.length} perusahaan cocok.`);

        for (const company of companies) {
            try {
                const [ownerRows] = await db.query(
                    "SELECT email FROM users WHERE company_id = ? AND role = 'owner' LIMIT 1",
                    [company.id]
                );
                if (ownerRows.length === 0) {
                    console.warn(`[expiryReminders] Tidak ada owner terdaftar untuk perusahaan ID ${company.id}, dilewati.`);
                    continue;
                }

                const ownerEmail = ownerRows[0].email;
                const result = await mailer.sendMail({
                    to: ownerEmail,
                    subject: `Langganan iFinance Pro Anda akan berakhir dalam ${daysLeft} hari`,
                    html: `<p>Halo,</p><p>Langganan perusahaan <strong>${company.name}</strong> akan berakhir dalam <strong>${daysLeft} hari</strong>. Silakan perpanjang langganan Anda melalui halaman Billing untuk menghindari gangguan layanan.</p>`
                });
                console.log(`[expiryReminders] ${result.skipped ? 'Dilewati (RESEND_API_KEY belum dikonfigurasi)' : 'Terkirim'} untuk perusahaan ID ${company.id} (${ownerEmail}), milestone H-${daysLeft}.`);
            } catch (sendErr) {
                console.error(`[expiryReminders] Gagal memproses pengingat untuk perusahaan ID ${company.id}:`, sendErr.message);
            }
        }
    }
}

module.exports = { runExpiryReminders };
