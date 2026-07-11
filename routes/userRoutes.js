const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const { isAuthenticated, requirePermission } = require('../middleware/authMiddleware');

// Mount on /auth
router.get('/users', isAuthenticated, requirePermission('users.manage'), userController.getUsers);
router.post('/users/add', isAuthenticated, requirePermission('users.manage'), userController.createUser);
router.post('/users/edit', isAuthenticated, requirePermission('users.manage'), userController.editUser);
router.post('/users/change-password', isAuthenticated, requirePermission('users.manage'), userController.changePassword);
router.get('/users/delete/:id', isAuthenticated, requirePermission('users.manage'), userController.removeUser);

module.exports = router;
