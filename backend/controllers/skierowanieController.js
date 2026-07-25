const Skierowanie = require('../models/Skierowanie');
const { encrypt, decrypt } = require('../utils/encryption');

const TYP_LABEL = { do_specjalisty: 'Do specjalisty', na_badania: 'Na badania' };

function odszyfruj(val) {
  if (!val) return '';
  try { return decrypt(val); } catch { return ''; }
}

// Lista skierowan wystawionych przez zalogowanego lekarza (administrator widzi wszystkie).
exports.listMine = async (req, res) => {
  try {
    const filter = req.user.role === 'administrator' ? {} : { doctor: req.user.id };
    const items = await Skierowanie.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    const data = items.map(s => ({
      id: s._id,
      type: s.type,
      typeLabel: TYP_LABEL[s.type] || s.type,
      target: s.target,
      patientName: odszyfruj(s.patientNameEncrypted),
      diagnosis: odszyfruj(s.diagnosisEncrypted),
      notes: odszyfruj(s.notesEncrypted),
      status: s.status,
      createdAt: s.createdAt,
      submission: s.submission || null
    }));
    res.json({ success: true, data });
  } catch (err) {
    console.error('listMine skierowania error:', err);
    res.status(500).json({ success: false, message: 'Błąd pobierania skierowań.' });
  }
};

// Wystawienie skierowania.
exports.create = async (req, res) => {
  try {
    const { type, target, patientName, diagnosis, notes, submissionId } = req.body;

    if (!['do_specjalisty', 'na_badania'].includes(type)) {
      return res.status(400).json({ success: false, message: 'Wybierz rodzaj skierowania.' });
    }
    if (!target || !String(target).trim()) {
      return res.status(400).json({ success: false, message: type === 'na_badania' ? 'Podaj zakres badań.' : 'Podaj specjalistę.' });
    }
    if (!patientName || !String(patientName).trim()) {
      return res.status(400).json({ success: false, message: 'Podaj pacjenta.' });
    }

    const s = await Skierowanie.create({
      doctor: req.user.id,
      submission: submissionId || null,
      type,
      target: String(target).trim().slice(0, 300),
      patientNameEncrypted: encrypt(String(patientName).trim()),
      diagnosisEncrypted: diagnosis ? encrypt(String(diagnosis).trim()) : null,
      notesEncrypted: notes ? encrypt(String(notes).trim()) : null
    });

    res.status(201).json({ success: true, message: 'Skierowanie wystawione.', data: { id: s._id } });
  } catch (err) {
    console.error('create skierowanie error:', err);
    res.status(500).json({ success: false, message: 'Błąd wystawiania skierowania.' });
  }
};

// Anulowanie wlasnego skierowania.
exports.cancel = async (req, res) => {
  try {
    const filter = req.user.role === 'administrator' ? { _id: req.params.id } : { _id: req.params.id, doctor: req.user.id };
    const s = await Skierowanie.findOneAndUpdate(filter, { status: 'anulowane' }, { new: true });
    if (!s) return res.status(404).json({ success: false, message: 'Nie znaleziono skierowania.' });
    res.json({ success: true, message: 'Skierowanie anulowane.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Błąd anulowania skierowania.' });
  }
};
