const express = require('express');
const authController = require('../controllers/authController');
const { auth, isAdministrator } = require('../middlewares/authMiddleware');

const router = express.Router();

router.post('/register', authController.register);
router.post('/login', authController.login);
router.post('/refresh', authController.refresh);

router.post('/logout', auth, authController.logout);
router.get('/me', auth, authController.getMe);

router.put('/users/:id/role', auth, isAdministrator, authController.updateUserRole);

module.exports = router;
