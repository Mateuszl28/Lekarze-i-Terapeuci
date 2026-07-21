const express = require('express');
const ctrl = require('../controllers/salesStructureController');
const { auth, isAdministrator, isSalesOrAdmin } = require('../middlewares/authMiddleware');

const router = express.Router();

// Budowanie struktury (tworzenie i przenoszenie wezlow) - tylko administrator.
router.post('/members', auth, isAdministrator, ctrl.createMember);
router.put('/members/:id', auth, isAdministrator, ctrl.updateMember);
router.post('/members/:id/reassign', auth, isAdministrator, ctrl.reassignMember);

router.post('/placowki', auth, isAdministrator, ctrl.createPlacowka);
router.post('/placowki/:id/reassign', auth, isAdministrator, ctrl.reassignPlacowka);

// Podglad struktury - administrator i handlowcy.
router.get('/tree', auth, isSalesOrAdmin, ctrl.getStructureTree);
router.get('/members', auth, isSalesOrAdmin, ctrl.listMembers);

module.exports = router;
