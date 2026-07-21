const express = require('express');
const paymentController = require('../controllers/paymentController');
const { optionalAuth } = require('../middlewares/authMiddleware');

const router = express.Router();

// Uwaga: pacjent moze placic bez zalozenia konta, wiec te trasy nie moga wymagac
// pelnego logowania. Zabezpieczenie opiera sie na tym, ze kazda z nich weryfikuje
// powiazanie danych platnosci ze zgloszeniem (patrz paymentController).
router.post('/create-payment-intent', optionalAuth, paymentController.createPaymentIntent);

router.post('/confirm', optionalAuth, paymentController.confirmPayment);

router.post('/abandon', optionalAuth, paymentController.markPaymentAbandoned);

router.get('/status/:submissionId', optionalAuth, paymentController.getPaymentStatus);

// Link ponowienia platnosci z maila z przypomnieniem. Celowo bez zadnego
// middleware autoryzacyjnego: pacjent bez konta takze musi moc z niego skorzystac.
// Dostepu pilnuje podpisany token w sciezce (utils/paymentToken.js).
router.get('/retry/:token', paymentController.retryPaymentByToken);

module.exports = router;
