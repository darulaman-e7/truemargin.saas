const express = require('express');
const router = express.Router();
const supplierController = require('../controllers/supplierController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

// Mount on /finance
router.get('/suppliers', isAuthenticated, requirePermission('suppliers.manage'), supplierController.getSuppliersPage);
router.post('/suppliers/add', isAuthenticated, requirePermission('suppliers.manage'), supplierController.addSupplier);
router.post('/suppliers/edit', isAuthenticated, requirePermission('suppliers.manage'), supplierController.editSupplier);
router.get('/suppliers/delete/:id', isAuthenticated, requirePermission('suppliers.manage'), supplierController.removeSupplier);
router.post('/suppliers/restock', isAuthenticated, requirePermission('suppliers.manage'), supplierController.processRestock);

module.exports = router;
