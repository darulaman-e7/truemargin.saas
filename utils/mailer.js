const nodemailer = require('nodemailer');

function isConfigured() {
    // Configured if SMTP credentials are provided, fallback to Resend API key
    return !!(process.env.MAIL_HOST && process.env.MAIL_USERNAME && process.env.MAIL_PASSWORD) || !!process.env.RESEND_API_KEY;
}

async function sendMail({ to, subject, html }) {
    if (!isConfigured()) {
        console.warn('[mailer] Pengiriman email dilewati karena SMTP atau Resend tidak dikonfigurasi.');
        return { skipped: true };
    }

    // 1. Coba gunakan SMTP Nodemailer jika setelan SMTP disetel
    if (process.env.MAIL_HOST && process.env.MAIL_USERNAME && process.env.MAIL_PASSWORD) {
        try {
            const isSecure = process.env.MAIL_PORT === '465' || process.env.MAIL_ENCRYPTION === 'ssl';
            const transporter = nodemailer.createTransport({
                host: process.env.MAIL_HOST,
                port: parseInt(process.env.MAIL_PORT) || 465,
                secure: isSecure,
                auth: {
                    user: process.env.MAIL_USERNAME,
                    pass: process.env.MAIL_PASSWORD
                }
            });

            const fromName = process.env.MAIL_FROM_NAME || 'TrueMargin Support';
            const fromEmail = process.env.MAIL_FROM_ADDRESS || 'suporttruemarginpro@gmail.com';

            const mailOptions = {
                from: `"${fromName}" <${fromEmail}>`,
                to,
                subject,
                html
            };

            const info = await transporter.sendMail(mailOptions);
            console.log('[mailer] Email terkirim via SMTP:', info.messageId);
            return { skipped: false, method: 'smtp', messageId: info.messageId };
        } catch (smtpError) {
            console.error('[mailer] Gagal mengirim email via SMTP:', smtpError.message);
            // Lanjutkan fallback ke Resend jika dikonfigurasi
            if (!process.env.RESEND_API_KEY) {
                throw smtpError;
            }
        }
    }

    // 2. Fallback ke Resend jika API key dikonfigurasi
    if (process.env.RESEND_API_KEY) {
        try {
            const { Resend } = require('resend');
            const resend = new Resend(process.env.RESEND_API_KEY);
            const { error, data } = await resend.emails.send({
                from: process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev',
                to,
                subject,
                html
            });

            if (error) {
                throw new Error(error.message || 'Gagal mengirim email melalui Resend.');
            }

            console.log('[mailer] Email terkirim via Resend API:', data.id);
            return { skipped: false, method: 'resend', messageId: data.id };
        } catch (resendError) {
            console.error('[mailer] Gagal mengirim email via Resend:', resendError.message);
            throw resendError;
        }
    }

    return { skipped: true };
}

module.exports = { isConfigured, sendMail };
