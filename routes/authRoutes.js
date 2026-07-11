const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');

router.get('/login', authController.getLogin);
router.post('/login', authController.postLogin);
router.get('/logout', authController.logout);
router.get('/register-tenant', authController.getRegisterTenant);
router.post('/register-tenant', authController.postRegisterTenant);
router.get('/check-promo', authController.checkPromo);

// Rute Verifikasi Email
router.get('/verify-email-instructions', authController.getVerifyInstructions);
router.post('/resend-verification', authController.postResendVerification);
router.get('/verify', authController.getVerifyEmail);

// Rute Lupa & Reset Password
router.get('/forgot-password', authController.getForgotPassword);
router.post('/forgot-password', authController.postForgotPassword);
router.get('/reset-password', authController.getResetPassword);
router.post('/reset-password', authController.postResetPassword);

module.exports = router;