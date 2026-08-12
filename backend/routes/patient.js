const express = require('express');
const patientController = require('../controllers/patientController');
const { auth, optionalAuth, isAdministrator, isDoctorOrAdmin, isSalesOrAdmin } = require('../middlewares/authMiddleware');

const router = express.Router();

router.get('/submissions/check-availability', patientController.checkAvailability);
router.post('/submissions', optionalAuth, patientController.createSubmission);
router.post('/medical-leave', optionalAuth, patientController.createMedicalLeaveSubmission);
router.get('/submissions/mine', auth, patientController.getMySubmissions);
// optionalAuth, nie auth - pacjent bez konta takze musi moc dokonczyc platnosc.
// Kontrola dostepu jest w kontrolerze: zgloszenia przypisane do konta sa chronione.
router.post('/submissions/:id/pay', optionalAuth, patientController.createPaymentSessionForSubmission);

// Handlowiec widzi liste zgloszen (bez PESEL i telefonu - patrz getSubmissions)
router.get('/submissions', auth, isSalesOrAdmin, patientController.getSubmissions);
router.get('/submissions/stats', auth, isAdministrator, patientController.getSubmissionStats);
// Podsumowanie transakcji dla widoku handlowca. Musi byc przed '/submissions/:id',
// inaczej Express potraktuje "transactions-summary" jako identyfikator zgloszenia.
router.get('/transactions-summary', auth, isSalesOrAdmin, patientController.getTransactionSummary);
router.get('/submissions/:id', auth, isDoctorOrAdmin, patientController.getSubmissionById);
router.put('/submissions/:id/status', auth, isDoctorOrAdmin, patientController.updateSubmissionStatus);

// Reczne ponowienie wysylki wizyty do ProAssist. Dla zgloszen, ktore wyczerpaly
// automatyczne proby i czekaja na usuniecie przyczyny (np. powiazanie lekarza ze
// specjalista ProAssist) - po jej usunieciu obsluga nie musi czekac na kolejny
// przebieg kolejki. Tylko administrator, bo tworzy wpis w dokumentacji medycznej.
router.post('/submissions/:id/proassist-sync', auth, isAdministrator, patientController.retryProassistSync);
// Przeglad zaleglosci integracji - co i dlaczego nie trafilo do ProAssist.
router.get('/proassist/queue', auth, isAdministrator, patientController.getProassistQueue);

module.exports = router;