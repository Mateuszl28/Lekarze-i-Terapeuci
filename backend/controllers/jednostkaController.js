const Jednostka = require('../models/Jednostka');

// Synonimy przyjmujemy jako tablice albo string po przecinkach; normalizujemy do
// malych liter i usuwamy puste/duplikaty.
function normSynonyms(input) {
  let arr = [];
  if (Array.isArray(input)) arr = input;
  else if (typeof input === 'string') arr = input.split(',');
  const out = [];
  for (const s of arr) {
    const v = String(s || '').toLowerCase().trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

exports.list = async (req, res) => {
  try {
    const items = await Jednostka.find().sort({ name: 1 }).lean();
    res.json({ success: true, data: items.map(j => ({ id: j._id, name: j.name, specialization: j.specialization, synonyms: j.synonyms || [], isActive: j.isActive })) });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Błąd pobierania jednostek.' });
  }
};

exports.create = async (req, res) => {
  try {
    const { name, specialization, synonyms, isActive } = req.body;
    if (!name || !String(name).trim()) return res.status(400).json({ success: false, message: 'Nazwa jednostki jest wymagana.' });
    if (!specialization || !String(specialization).trim()) return res.status(400).json({ success: false, message: 'Specjalizacja docelowa jest wymagana.' });

    const j = await Jednostka.create({
      name: String(name).trim(),
      specialization: String(specialization).trim(),
      synonyms: normSynonyms(synonyms),
      isActive: isActive !== false
    });
    res.status(201).json({ success: true, data: { id: j._id } });
  } catch (err) {
    console.error('Create jednostka error:', err);
    res.status(500).json({ success: false, message: 'Błąd tworzenia jednostki.' });
  }
};

exports.update = async (req, res) => {
  try {
    const upd = {};
    if (req.body.name !== undefined) upd.name = String(req.body.name).trim();
    if (req.body.specialization !== undefined) upd.specialization = String(req.body.specialization).trim();
    if (req.body.synonyms !== undefined) upd.synonyms = normSynonyms(req.body.synonyms);
    if (req.body.isActive !== undefined) upd.isActive = !!req.body.isActive;

    const j = await Jednostka.findByIdAndUpdate(req.params.id, upd, { new: true });
    if (!j) return res.status(404).json({ success: false, message: 'Nie znaleziono jednostki.' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Błąd zapisu jednostki.' });
  }
};

exports.remove = async (req, res) => {
  try {
    const j = await Jednostka.findByIdAndDelete(req.params.id);
    if (!j) return res.status(404).json({ success: false, message: 'Nie znaleziono jednostki.' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Błąd usuwania jednostki.' });
  }
};
