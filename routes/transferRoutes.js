const express = require('express');
const router = express.Router();
const transferController = require('../controllers/transferController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

// Mount on /finance
router.get('/transfers', isAuthenticated, requirePermission('transfers.manage'), transferController.getTransfersPage);
router.post('/transfers/add', isAuthenticated, requirePermission('transfers.manage'), transferController.executeTransfer);
router.post('/transfers/approve', isAuthenticated, requirePermission('transfers.manage'), transferController.approveTransfer);
router.post('/transfers/:id/cancel', isAuthenticated, requirePermission('transfers.manage'), transferController.cancelTransfer);
router.post('/transfers/:id/reject', isAuthenticated, requirePermission('transfers.manage'), transferController.rejectTransfer);

module.exports = router;
