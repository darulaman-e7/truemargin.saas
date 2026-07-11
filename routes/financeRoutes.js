const express = require('express');
const router = express.Router();
const financeController = require('../controllers/financeController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

// Alamat: http://localhost:3000/finance/dashboard
router.get('/dashboard', isAuthenticated, requirePermission('finance.view'), financeController.getDashboardPage);

// Alamat: http://localhost:3000/finance/cashier
router.get('/cashier', isAuthenticated, requirePermission('finance.cashier'), financeController.getCashierPage);

// Alamat: http://localhost:3000/finance
router.get('/', isAuthenticated, requirePermission('finance.view'), financeController.getFinancePage);

// Jalur Aksi Form Input
router.post('/product/add', isAuthenticated, requirePermission('finance.manage'), financeController.createProduct);
router.post('/income', isAuthenticated, requirePermission('finance.cashier'), financeController.addIncome); // Cashier sales allowed for all
router.post('/income/:id/void', isAuthenticated, requirePermission('finance.cashier'), financeController.voidIncome);
router.post('/expense', isAuthenticated, requirePermission('finance.manage'), financeController.addExpense);

// Jalur Log & Excel
router.get('/logs', isAuthenticated, requirePermission('finance.view'), financeController.getLogsPage);
router.get('/export/excel', isAuthenticated, requirePermission('finance.view'), financeController.exportExcel);

// Jalur CRUD Karyawan (Alamat: http://localhost:3000/finance/employees)
router.get('/employees', isAuthenticated, requirePermission('finance.manage'), financeController.getEmployeePage);
router.post('/employees/add', isAuthenticated, requirePermission('finance.manage'), financeController.addEmployee);
router.post('/employees/edit', isAuthenticated, requirePermission('finance.manage'), financeController.editEmployee);
router.get('/employees/delete/:id', isAuthenticated, requirePermission('finance.manage'), financeController.removeEmployee);
router.post('/salary/pay', isAuthenticated, requirePermission('finance.manage'), financeController.processSalary);

// Jalur CRUD Produk Gudang & Biaya Operasional
router.post('/product/edit', isAuthenticated, requirePermission('finance.manage'), financeController.editProduct);
router.get('/product/delete/:id', isAuthenticated, requirePermission('finance.manage'), financeController.removeProduct);
router.post('/expense/edit', isAuthenticated, requirePermission('finance.manage'), financeController.editExpense);
router.get('/expense/delete/:id', isAuthenticated, requirePermission('finance.manage'), financeController.removeExpense);

// Tiket Bantuan / Dukungan Teknis Klien
router.get('/support', isAuthenticated, requirePermission('finance.manage'), financeController.getSupportPage);
router.post('/support/add', isAuthenticated, requirePermission('finance.manage'), financeController.postAddSupportTicket);

// Manajemen Retur Unit & Refund
router.get('/returns', isAuthenticated, requirePermission('finance.manage'), financeController.getReturnsPage);
router.post('/returns/process', isAuthenticated, requirePermission('finance.manage'), financeController.processReturn);

module.exports = router;
