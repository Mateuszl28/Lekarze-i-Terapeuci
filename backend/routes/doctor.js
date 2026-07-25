const express = require('express');
const doctorController = require('../controllers/doctorController');
const { auth, isAdministrator, isDoctorOrAdmin } = require('../middlewares/authMiddleware');
const cvUpload = require('../middlewares/cvUploadMiddleware');

const router = express.Router();

router.get('/specializations', doctorController.getSpecializations);
router.get('/available-slots', doctorController.getAvailableSlots);
router.post('/apply', cvUpload, doctorController.submitApplication);

router.get('/my-submissions/stats', auth, isDoctorOrAdmin, doctorController.getMyStats);

// Wlasny profil lekarza (panel /panel-lekarza). Przed trasami z :userId, zeby
// "me" nie zostalo potraktowane jako identyfikator.
router.get('/me', auth, isDoctorOrAdmin, doctorController.getMyProfile);
router.put('/me', auth, isDoctorOrAdmin, doctorController.updateMyProfile);
router.get('/settlements', auth, isDoctorOrAdmin, doctorController.getMySettlements);
router.get('/my-submissions', auth, isDoctorOrAdmin, doctorController.getMySubmissions);
router.post('/my-submissions/:id/release', auth, isDoctorOrAdmin, doctorController.releaseSubmission);

router.get('/pool/submissions', auth, isDoctorOrAdmin, doctorController.getPoolSubmissions);
router.post('/pool/submissions/:id/claim', auth, isDoctorOrAdmin, doctorController.claimPoolSubmission);

// Zgloszenia kandydatow i ich zyciorysy - wylacznie administrator.
// Pliki lezą poza katalogiem serwowanym statycznie, wiec to jedyna droga do nich.
router.get('/applications', auth, isAdministrator, doctorController.getDoctorApplications);
router.get('/applications/:id/cv', auth, isAdministrator, doctorController.getApplicationCv);

router.put('/upsert', auth, isAdministrator, doctorController.upsertDoctor);
router.post('/sync', auth, isAdministrator, doctorController.syncWithProassist);
router.get('/', auth, isAdministrator, doctorController.getAllDoctors);
router.post('/reassign-submission', auth, isAdministrator, doctorController.reassignSubmission);
router.delete('/:userId', auth, isAdministrator, doctorController.deleteDoctor);
router.get('/:userId', auth, isAdministrator, doctorController.getDoctorByUserId);

module.exports = router;