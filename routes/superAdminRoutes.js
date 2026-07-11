const express = require('express');
const router = express.Router();
const superAdminController = require('../controllers/superAdminController');
const { isAuthenticated, requirePermission, requireImpersonating } = require('../middleware/authMiddleware');

// Kunci rute super-admin hanya untuk pengguna dengan role 'super_admin'
router.get('/super-admin/dashboard', isAuthenticated, requirePermission('super_admin.dashboard'), superAdminController.getDashboard);
router.get('/super-admin/audit-logs', isAuthenticated, requirePermission('super_admin.audit'), superAdminController.getAuditLogsPage);
router.get('/super-admin/companies', isAuthenticated, requirePermission('super_admin.companies'), superAdminController.getCompaniesPage);
router.post('/super-admin/companies/add', isAuthenticated, requirePermission('super_admin.companies'), superAdminController.postAddCompany);
router.post('/super-admin/companies/extend', isAuthenticated, requirePermission('super_admin.companies'), superAdminController.postExtendCompany);
router.post('/super-admin/companies/suspend', isAuthenticated, requirePermission('super_admin.companies'), superAdminController.postSuspendCompany);
router.post('/super-admin/companies/unsuspend', isAuthenticated, requirePermission('super_admin.companies'), superAdminController.postUnsuspendCompany);
router.post('/super-admin/invoices/approve', isAuthenticated, requirePermission('super_admin.invoices'), superAdminController.postApproveInvoice);
router.post('/super-admin/invoices/reject', isAuthenticated, requirePermission('super_admin.invoices'), superAdminController.postRejectInvoice);
router.post('/super-admin/settings/update', isAuthenticated, requirePermission('super_admin.settings'), superAdminController.postUpdateSettings);
router.post('/super-admin/settings/test-email', isAuthenticated, requirePermission('super_admin.settings'), superAdminController.postTestEmail);
router.post('/super-admin/promos/add', isAuthenticated, requirePermission('super_admin.promos'), superAdminController.postAddPromo);
router.post('/super-admin/promos/toggle', isAuthenticated, requirePermission('super_admin.promos'), superAdminController.postTogglePromo);

// Pengumuman Global (Broadcasts)
router.get('/super-admin/broadcasts', isAuthenticated, requirePermission('super_admin.broadcasts'), superAdminController.getBroadcastsPage);
router.post('/super-admin/broadcasts/add', isAuthenticated, requirePermission('super_admin.broadcasts'), superAdminController.postAddBroadcast);
router.post('/super-admin/broadcasts/toggle', isAuthenticated, requirePermission('super_admin.broadcasts'), superAdminController.postToggleBroadcast);

// Tiket Bantuan (Support Tickets)
router.get('/super-admin/tickets', isAuthenticated, requirePermission('super_admin.tickets'), superAdminController.getTicketsPage);
router.post('/super-admin/tickets/reply', isAuthenticated, requirePermission('super_admin.tickets'), superAdminController.postReplyTicket);

// Impersonasi Toko (Login Sebagai Owner)
router.post('/super-admin/companies/impersonate', isAuthenticated, requirePermission('super_admin.impersonate'), superAdminController.postImpersonateCompany);
router.get('/super-admin/impersonate/stop', isAuthenticated, requireImpersonating, superAdminController.stopImpersonating);

module.exports = router;
