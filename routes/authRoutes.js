const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');

router.get('/login', authController.getLogin);
router.post('/login', authController.postLogin);
router.get('/logout', authController.logout);
router.get('/register-tenant', authController.getRegisterTenant);
router.post('/register-tenant', authController.postRegisterTenant);
router.get('/check-promo', authController.checkPromo);

module.exports = router;