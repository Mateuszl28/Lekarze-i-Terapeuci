const express = require('express');
const ctrl = require('../controllers/jednostkaController');
const { auth, isAdministrator, isSalesOrAdmin } = require('../middlewares/authMiddleware');

const router = express.Router();

// Podglad - admin i handlowiec; edycja - tylko administrator.
router.get('/', auth, isSalesOrAdmin, ctrl.list);
router.post('/', auth, isAdministrator, ctrl.create);
router.put('/:id', auth, isAdministrator, ctrl.update);
router.delete('/:id', auth, isAdministrator, ctrl.remove);

module.exports = router;
