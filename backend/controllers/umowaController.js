const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
const Umowa = require('../models/Umowa');
const User = require('../models/User');
const { logActivity } = require('../services/auditService');

const KATALOG = path.resolve(__dirname, '../private-uploads/umowy');

function serializuj(u) {
  return {
    id: u._id,
    title: u.title || u.originalName,
    originalName: u.originalName,
    mimeType: u.mimeType,
    size: u.size,
    createdAt: u.createdAt,
    user: u.user && u.user.firstName !== undefined
      ? { id: u.user._id, firstName: u.user.firstName, lastName: u.user.lastName, email: u.user.email }
      : u.user
  };
}

// POST /api/umowy  (admin) - multipart: plik + userId + (opcjonalnie) title
exports.upload = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Nie przesłano pliku.' });
    const { userId, title } = req.body;

    if (!mongoose.isValidObjectId(userId)) {
      fs.unlink(path.join(KATALOG, req.file.filename), () => {});
      return res.status(400).json({ success: false, message: 'Wskaż użytkownika, do którego przypisać umowę.' });
    }
    const user = await User.findById(userId).select('_id firstName lastName email');
    if (!user) {
      fs.unlink(path.join(KATALOG, req.file.filename), () => {});
      return res.status(404).json({ success: false, message: 'Nie znaleziono użytkownika.' });
    }

    const umowa = await Umowa.create({
      user: user._id,
      title: (title || '').trim(),
      originalName: req.file.originalname,
      storedName: req.file.filename,
      mimeType: req.file.mimetype,
      size: req.file.size,
      uploadedBy: req.user.id
    });

    logActivity({
      req, action: 'upload', entityType: 'Umowa',
      entityId: umowa._id, entityLabel: `${umowa.title || umowa.originalName} → ${user.email}`,
      changes: [{ field: 'plik', from: null, to: umowa.originalName }]
    });

    umowa.user = user;
    res.status(201).json({ success: true, data: serializuj(umowa) });
  } catch (err) {
    console.error('[umowy] upload:', err);
    res.status(500).json({ success: false, message: 'Nie udało się zapisać umowy.' });
  }
};

// GET /api/umowy  (admin) - wszystkie, opcjonalny filtr ?userId
exports.listAll = async (req, res) => {
  try {
    const filtr = {};
    if (req.query.userId && mongoose.isValidObjectId(req.query.userId)) filtr.user = req.query.userId;
    const umowy = await Umowa.find(filtr).sort({ createdAt: -1 }).limit(1000)
      .populate('user', 'firstName lastName email');
    res.json({ success: true, data: umowy.map(serializuj) });
  } catch (err) {
    console.error('[umowy] listAll:', err);
    res.status(500).json({ success: false, message: 'Nie udało się pobrać umów.' });
  }
};

// GET /api/umowy/mine  (zalogowany) - umowy przypisane do mnie
exports.listMine = async (req, res) => {
  try {
    const umowy = await Umowa.find({ user: req.user.id }).sort({ createdAt: -1 });
    res.json({ success: true, data: umowy.map(serializuj) });
  } catch (err) {
    console.error('[umowy] listMine:', err);
    res.status(500).json({ success: false, message: 'Nie udało się pobrać umów.' });
  }
};

// GET /api/umowy/:id/download - wlasciciel lub administrator
exports.download = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Nieprawidłowy identyfikator.' });
    }
    const umowa = await Umowa.findById(req.params.id);
    if (!umowa) return res.status(404).json({ success: false, message: 'Nie znaleziono umowy.' });

    const wlasciciel = String(umowa.user) === String(req.user.id);
    if (req.user.role !== 'administrator' && !wlasciciel) {
      return res.status(403).json({ success: false, message: 'Brak dostępu do tej umowy.' });
    }

    // basename odcina wszelkie skladniki sciezki - zostaje sama nazwa pliku.
    const plik = path.resolve(KATALOG, path.basename(umowa.storedName));
    if (!plik.startsWith(KATALOG + path.sep) || !fs.existsSync(plik)) {
      return res.status(404).json({ success: false, message: 'Plik nie istnieje.' });
    }

    const bezpiecznaNazwa = (umowa.originalName || 'umowa').replace(/[^\w.\- ]/g, '_');
    res.setHeader('Content-Type', umowa.mimeType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${bezpiecznaNazwa}"`);
    fs.createReadStream(plik).pipe(res);
  } catch (err) {
    console.error('[umowy] download:', err);
    res.status(500).json({ success: false, message: 'Nie udało się pobrać pliku.' });
  }
};

// DELETE /api/umowy/:id  (admin)
exports.remove = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Nieprawidłowy identyfikator.' });
    }
    const umowa = await Umowa.findById(req.params.id);
    if (!umowa) return res.status(404).json({ success: false, message: 'Nie znaleziono umowy.' });

    const plik = path.resolve(KATALOG, path.basename(umowa.storedName));
    if (plik.startsWith(KATALOG + path.sep)) fs.unlink(plik, () => {});
    await umowa.deleteOne();

    logActivity({
      req, action: 'delete', entityType: 'Umowa',
      entityId: umowa._id, entityLabel: umowa.title || umowa.originalName,
      changes: [{ field: 'plik', from: umowa.originalName, to: null }]
    });

    res.json({ success: true, message: 'Umowa została usunięta.' });
  } catch (err) {
    console.error('[umowy] remove:', err);
    res.status(500).json({ success: false, message: 'Nie udało się usunąć umowy.' });
  }
};
