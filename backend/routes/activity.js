const express = require('express');
const ctrl = require('../controllers/companyController');
const { auth, isAdministrator } = require('../middlewares/authMiddleware');

const router = express.Router();

// Historia aktywnosci - tylko administrator. Log pokazuje dzialania wszystkich
// uzytkownikow (takze innych handlowcow i lekarzy), wiec nie udostepniamy go
// roli sales.
router.get('/', auth, isAdministrator, ctrl.listActivity);

module.exports = router;
