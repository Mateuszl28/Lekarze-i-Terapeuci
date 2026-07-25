const express = require('express');
const ctrl = require('../controllers/affiliateController');
const { auth } = require('../middlewares/authMiddleware');

const router = express.Router();

// Program polecen - tylko dla zalogowanego uzytkownika (kazda rola moze polecac).
router.get('/me', auth, ctrl.getMe);
router.post('/redeem', auth, ctrl.redeem);

module.exports = router;
