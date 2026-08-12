const express = require('express');
const ctrl = require('../controllers/influencerController');
const { auth, isAdministrator } = require('../middlewares/authMiddleware');

const router = express.Router();

// Kody rabatowe dla influencerow - w calosci tylko dla administratora.
router.get('/', auth, isAdministrator, ctrl.list);
router.post('/', auth, isAdministrator, ctrl.create);

// Zestawienie tygodniowe - MUSI byc przed trasami /:id (inaczej "weekly" = :id).
router.get('/weekly/report', auth, isAdministrator, ctrl.weeklyReport);
router.get('/weekly', auth, isAdministrator, ctrl.weekly);

router.get('/:id/report', auth, isAdministrator, ctrl.report);
router.put('/:id', auth, isAdministrator, ctrl.update);
router.delete('/:id', auth, isAdministrator, ctrl.remove);

module.exports = router;
