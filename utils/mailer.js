const { Resend } = require('resend');

function isConfigured() {
    return !!process.env.RESEND_API_KEY;
}

function getClient() {
    return new Resend(process.env.RESEND_API_KEY);
}

async function sendMail({ to, subject, html }) {
    if (!isConfigured()) {
        console.warn('[mailer] RESEND_API_KEY tidak dikonfigurasi, melewati pengiriman ke', to);
        return { skipped: true };
    }
    const resend = getClient();
    const { error } = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev',
        to,
        subject,
        html
    });
    if (error) {
        throw new Error(error.message || 'Gagal mengirim email melalui Resend.');
    }
    return { skipped: false };
}

module.exports = { isConfigured, sendMail };
