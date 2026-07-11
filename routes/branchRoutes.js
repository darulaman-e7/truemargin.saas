const express = require('express');
const router = express.Router();
const branchController = require('../controllers/branchController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

// Pemetaan endpoint manajemen cabang toko (Hanya satu deklarasi controller)
router.get('/', isAuthenticated, requirePermission('branches.view'), branchController.getBranches);
router.post('/add', isAuthenticated, requirePermission('branches.manage'), branchController.createBranch);
router.post('/edit', isAuthenticated, requirePermission('branches.manage'), branchController.editBranch);
router.get('/delete/:id', isAuthenticated, requirePermission('branches.manage'), branchController.removeBranch);

module.exports = router;