const express = require('express');
const ctrl = require('../controllers/voipController');
const { auth, isDoctorOrAdmin } = require('../middlewares/authMiddleware');

const router = express.Router();

// Lekarz inicjuje polaczenie z pacjentem dla konkretnego zgloszenia.
router.post('/submissions/:id/call', auth, isDoctorOrAdmin, ctrl.callPatient);

// Lekarz ustawia swoj prywatny numer (zapisywany zaszyfrowany).
router.put('/my-phone', auth, isDoctorOrAdmin, ctrl.setMyPhone);

// Historia polaczen (lekarz - swoje, administrator - wszystkie).
router.get('/calls', auth, isDoctorOrAdmin, ctrl.listCalls);

module.exports = router;
