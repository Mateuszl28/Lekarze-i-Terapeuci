const express = require('express');
const authController = require('../controllers/authController');
const { auth, isAdministrator } = require('../middlewares/authMiddleware');

const router = express.Router();

router.post('/register', authController.register);
router.post('/register-placowka', authController.registerPlacowka);
router.post('/login', authController.login);
router.post('/refresh', authController.refresh);

// Odzyskiwanie hasla (bez logowania).
router.post('/forgot-password', authController.forgotPassword);
router.post('/reset-password', authController.resetPassword);

router.post('/logout', auth, authController.logout);
router.get('/me', auth, authController.getMe);
router.post('/change-password', auth, authController.changePassword);

router.get('/users', auth, isAdministrator, authController.listUsers);
router.put('/users/:id/role', auth, isAdministrator, authController.updateUserRole);
// Administrator resetuje haslo dowolnego konta (ustawia nowe).
router.put('/users/:id/password', auth, isAdministrator, authController.adminResetPassword);

module.exports = router;
