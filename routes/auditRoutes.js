const express = require('express');
const router = express.Router();
const auditController = require('../controllers/auditController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

router.get('/audit-logs', isAuthenticated, requirePermission('audit.view'), auditController.getAuditLogsPage);

module.exports = router;
