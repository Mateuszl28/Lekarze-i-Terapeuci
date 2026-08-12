const express = require('express');
const ctrl = require('../controllers/companyController');
const { auth, isAdministrator, isSalesOrAdmin } = require('../middlewares/authMiddleware');

const router = express.Router();

// Podglad firm - administrator i handlowcy (handlowiec musi widziec swoich klientow).
router.get('/', auth, isSalesOrAdmin, ctrl.listCompanies);
router.get('/:id', auth, isSalesOrAdmin, ctrl.getCompany);

// Dodanie firmy/placowki moze zglosic takze handlowiec, ale rekord powstaje
// jako niezatwierdzony (approved:false) i czeka na akceptacje administratora -
// samo zatwierdzenie i edycja pozostaja po stronie admina (PUT nizej).
router.post('/', auth, isSalesOrAdmin, ctrl.createCompany);
router.put('/:id', auth, isAdministrator, ctrl.updateCompany);

// Notatki po rozmowie z klientem - takze handlowiec.
router.post('/:id/notes', auth, isSalesOrAdmin, ctrl.addNote);
router.delete('/:id/notes/:noteId', auth, isSalesOrAdmin, ctrl.deleteNote);

module.exports = router;
