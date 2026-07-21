const express = require('express');
const ctrl = require('../controllers/dashboardController');
const { auth, isSalesOrAdmin } = require('../middlewares/authMiddleware');

const router = express.Router();

// Wskazniki operacyjne panelu. Administrator i handlowiec - odpowiedz zawiera
// wylacznie liczby zbiorcze, bez danych pacjentow.
router.get('/metrics', auth, isSalesOrAdmin, ctrl.getMetrics);

module.exports = router;
