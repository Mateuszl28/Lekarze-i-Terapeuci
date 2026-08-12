const express = require('express');
const ctrl = require('../controllers/skierowanieController');
const { auth, isDoctorOrAdmin } = require('../middlewares/authMiddleware');

const router = express.Router();

// Skierowania wystawia lekarz (administrator ma podglad wszystkich).
router.get('/', auth, isDoctorOrAdmin, ctrl.listMine);
router.post('/', auth, isDoctorOrAdmin, ctrl.create);
router.patch('/:id/cancel', auth, isDoctorOrAdmin, ctrl.cancel);

module.exports = router;
