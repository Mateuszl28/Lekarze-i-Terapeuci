const express = require('express');
const ctrl = require('../controllers/salesStructureController');
const { auth, isAdministrator, isSalesOrAdmin } = require('../middlewares/authMiddleware');

const router = express.Router();

// Budowanie struktury (tworzenie i przenoszenie wezlow) - tylko administrator.
router.post('/members', auth, isAdministrator, ctrl.createMember);
router.post('/members-with-account', auth, isAdministrator, ctrl.createMemberWithAccount);
router.put('/members/:id', auth, isAdministrator, ctrl.updateMember);
router.post('/members/:id/reassign', auth, isAdministrator, ctrl.reassignMember);

router.post('/placowki', auth, isAdministrator, ctrl.createPlacowka);
router.post('/placowki/:id/reassign', auth, isAdministrator, ctrl.reassignPlacowka);

// Podglad struktury - administrator i handlowcy.
router.get('/tree', auth, isSalesOrAdmin, ctrl.getStructureTree);
router.get('/members', auth, isSalesOrAdmin, ctrl.listMembers);

// Rola strukturalna zalogowanego (admin / dyrektor / przedstawiciel) - do UI.
router.get('/my-structure-role', auth, isSalesOrAdmin, ctrl.getMyStructureRole);

// Raport prowizji - tylko administrator.
router.get('/commissions', auth, isAdministrator, ctrl.getCommissions);

// KPI zalogowanego handlowca (obrot, placowki, dochod prognozowany).
router.get('/my-summary', auth, isSalesOrAdmin, ctrl.getMySalesSummary);

// Wnioski dyrektora o dodanie (wymagaja zatwierdzenia administratora).
router.post('/requests', auth, isSalesOrAdmin, ctrl.createRequest);          // dyrektor sklada
router.get('/requests', auth, isSalesOrAdmin, ctrl.listRequests);            // admin: wszystkie; dyrektor: swoje
router.post('/requests/:id/approve', auth, isAdministrator, ctrl.approveRequest);
router.post('/requests/:id/reject', auth, isAdministrator, ctrl.rejectRequest);

module.exports = router;
