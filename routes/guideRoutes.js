const express = require('express');
const router = express.Router();
const guideController = require('../controllers/guideController');
const { isAuthenticated } = require('../middleware/authMiddleware');

router.get('/panduan', isAuthenticated, guideController.getPanduanPage);

module.exports = router;
