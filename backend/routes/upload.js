const express = require('express');
const upload = require('../middlewares/uploadMiddleware');
const uploadController = require('../controllers/uploadController');
const { auth, isAdministrator } = require('../middlewares/authMiddleware');

const router = express.Router();

// Import katalogu lekow zaczyna sie od deleteMany({}) na calej kolekcji.
// Bez autoryzacji dowolna osoba z internetu mogla skasowac baze lekow jednym
// zadaniem albo podmienic ja na dowolne dane, na ktorych opieraja sie recepty.
router.post('/upload-xlsx', auth, isAdministrator, upload.single('excelFile'), uploadController.uploadXlsx);
router.get('/products/:id', uploadController.getProductById);
router.get('/search/autocomplete', uploadController.searchAutocomplete);
router.get('/products', uploadController.getProducts);

module.exports = router;
