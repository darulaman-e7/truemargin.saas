const express = require('express');
const router = express.Router();
const billingController = require('../controllers/billingController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

const noCache = (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
};

// Halaman Pemilihan Paket & Aktivasi Trial
router.get('/select-plan', isAuthenticated, requirePermission('billing.manage'), noCache, billingController.getSelectPlanPage);
router.post('/billing/select-trial', isAuthenticated, requirePermission('billing.manage'), billingController.postSelectTrial);

// Halaman Billing & Riwayat Transaksi
router.get('/finance/billing', isAuthenticated, requirePermission('billing.manage'), noCache, billingController.getBillingPage);
router.get('/billing/check-status/:id', isAuthenticated, requirePermission('billing.manage'), billingController.getCheckStatus);

// Pembuatan Transaksi Midtrans Snap secara Dinamis (AJAX)
router.post('/billing/create-transaction', isAuthenticated, requirePermission('billing.manage'), billingController.postCreateTransaction);

// Webhook Notifikasi Pembayaran dari Midtrans (Public API, Bypass Auth & CSRF)
router.post('/billing/webhook', billingController.postWebhook);

module.exports = router;
