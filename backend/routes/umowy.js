const express = require('express');
const ctrl = require('../controllers/umowaController');
const { auth, isAdministrator } = require('../middlewares/authMiddleware');
const umowaUpload = require('../middlewares/umowaUploadMiddleware');

const router = express.Router();

// Umowy przypisane do zalogowanego uzytkownika (zakladka "Umowy" w profilu).
router.get('/mine', auth, ctrl.listMine);

// Zarzadzanie umowami - tylko administrator (wgrywanie, lista wszystkich, usuwanie).
router.post('/', auth, isAdministrator, umowaUpload, ctrl.upload);
router.get('/', auth, isAdministrator, ctrl.listAll);
router.delete('/:id', auth, isAdministrator, ctrl.remove);

// Pobranie pliku - wlasciciel albo administrator (kontrola w kontrolerze).
router.get('/:id/download', auth, ctrl.download);

module.exports = router;
