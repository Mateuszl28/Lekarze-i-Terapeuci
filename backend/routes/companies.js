const express = require('express');
const ctrl = require('../controllers/companyController');
const { auth, isAdministrator, isSalesOrAdmin } = require('../middlewares/authMiddleware');

const router = express.Router();

// Podglad firm - administrator i handlowcy (handlowiec musi widziec swoich klientow).
router.get('/', auth, isSalesOrAdmin, ctrl.listCompanies);
router.get('/:id', auth, isSalesOrAdmin, ctrl.getCompany);

// Zmiana danych firmy i przypisania handlowca - tylko administrator,
// spojnie z reszta budowania struktury sprzedazowej (routes/salesStructure.js).
router.post('/', auth, isAdministrator, ctrl.createCompany);
router.put('/:id', auth, isAdministrator, ctrl.updateCompany);

// Notatki po rozmowie z klientem - takze handlowiec.
router.post('/:id/notes', auth, isSalesOrAdmin, ctrl.addNote);
router.delete('/:id/notes/:noteId', auth, isSalesOrAdmin, ctrl.deleteNote);

module.exports = router;
