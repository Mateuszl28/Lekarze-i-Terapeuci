const SalesMember = require('../models/SalesMember');
const Placowka = require('../models/Placowka');
const User = require('../models/User');

// Zarzadzanie struktura handlowa (zaleznosci ze schematu klienta).
//
// Ten kontroler obsluguje BUDOWANIE i PODGLAD struktury: Dyrektorzy,
// Przedstawiciele, placowki i powiazania miedzy nimi. Naliczanie prowizji to
// osobny etap - zalezy od ustalenia zrodla obrotu (specyfikacja, pkt 3.1) i tu
// go nie ma.

// ---------------------------------------------------------------------------
// Dyrektorzy i Przedstawiciele (osoby w strukturze)
// ---------------------------------------------------------------------------

/**
 * Tworzy czlonka struktury na podstawie istniejacego konta uzytkownika.
 * Konto (User) musi istniec wczesniej - tu tylko nadajemy mu miejsce w strukturze.
 */
exports.createMember = async (req, res) => {
  try {
    const { userId, level, parentId, commissionRate } = req.body;

    if (!userId || !level) {
      return res.status(400).json({ success: false, message: 'userId oraz level są wymagane.' });
    }
    if (!['director', 'representative'].includes(level)) {
      return res.status(400).json({ success: false, message: 'Poziom musi być "director" albo "representative".' });
    }

    const user = await User.findById(userId).select('_id firstName lastName email');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Nie znaleziono konta użytkownika.' });
    }

    if (await SalesMember.findOne({ user: userId })) {
      return res.status(409).json({ success: false, message: 'To konto jest już członkiem struktury.' });
    }

    // Pierwsze przypisanie do historii zapisuje sam model (pre-save). Walidacja
    // zaleznosci (Przedstawiciel -> Dyrektor) rowniez dzieje sie w modelu.
    const member = await SalesMember.create({
      user: userId,
      level,
      parent: level === 'representative' ? (parentId || null) : null,
      commissionRate: level === 'representative' ? (commissionRate ?? null) : null
    });

    res.status(201).json({ success: true, data: member });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return res.status(400).json({ success: false, message: first?.message || 'Nieprawidłowe dane członka struktury.' });
    }
    console.error('Create sales member error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Przenosi Przedstawiciela pod innego Dyrektora, zachowujac historie przypisania.
 */
exports.reassignMember = async (req, res) => {
  try {
    const { id } = req.params;
    const { parentId } = req.body;

    const member = await SalesMember.findById(id);
    if (!member) return res.status(404).json({ success: false, message: 'Nie znaleziono członka struktury.' });
    if (member.level !== 'representative') {
      return res.status(400).json({ success: false, message: 'Tylko Przedstawiciela można przypisać do Dyrektora.' });
    }

    // Zamykamy biezacy wpis historii i otwieramy nowy. Modyfikacje pola w
    // poddokumencie tablicy Mongoose nie zawsze wykrywa samoczynnie - dlatego
    // jawne markModified, inaczej zamkniecie poprzedniego wpisu nie zapisuje sie.
    const teraz = new Date();
    const otwarty = (member.assignmentHistory || []).find(h => !h.to);
    if (otwarty) otwarty.to = teraz;
    member.assignmentHistory.push({ parent: parentId, from: teraz });
    member.parent = parentId;
    member.markModified('assignmentHistory');

    await member.save(); // walidacja "parent musi byc Dyrektorem" w modelu
    res.json({ success: true, data: member });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return res.status(400).json({ success: false, message: first?.message || 'Nieprawidłowe dane.' });
    }
    console.error('Reassign member error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

exports.updateMember = async (req, res) => {
  try {
    const { id } = req.params;
    const { commissionRate, isActive } = req.body;

    const member = await SalesMember.findById(id);
    if (!member) return res.status(404).json({ success: false, message: 'Nie znaleziono członka struktury.' });

    if (commissionRate !== undefined) {
      if (member.level !== 'representative') {
        return res.status(400).json({ success: false, message: 'Stawkę prowizji ustawia się tylko dla Przedstawiciela.' });
      }
      member.commissionRate = commissionRate;
    }
    if (isActive !== undefined) member.isActive = isActive;

    await member.save();
    res.json({ success: true, data: member });
  } catch (error) {
    console.error('Update member error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ---------------------------------------------------------------------------
// Placowki (poziom 3)
// ---------------------------------------------------------------------------

exports.createPlacowka = async (req, res) => {
  try {
    const { name, type, nip, address, acquiredBy, commissionRate } = req.body;

    if (!name || !type || !acquiredBy) {
      return res.status(400).json({ success: false, message: 'Nazwa, typ i przedstawiciel są wymagane.' });
    }

    const placowka = await Placowka.create({
      name, type, nip: nip || null, address: address || null,
      acquiredBy,
      commissionRate: commissionRate ?? undefined,
      assignmentHistory: [{ representative: acquiredBy, from: new Date() }]
    });

    res.status(201).json({ success: true, data: placowka });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return res.status(400).json({ success: false, message: first?.message || 'Nieprawidłowe dane placówki.' });
    }
    console.error('Create placowka error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

exports.reassignPlacowka = async (req, res) => {
  try {
    const { id } = req.params;
    const { acquiredBy } = req.body;

    const placowka = await Placowka.findById(id);
    if (!placowka) return res.status(404).json({ success: false, message: 'Nie znaleziono placówki.' });

    const teraz = new Date();
    const otwarty = (placowka.assignmentHistory || []).find(h => !h.to);
    if (otwarty) otwarty.to = teraz;
    placowka.assignmentHistory.push({ representative: acquiredBy, from: teraz });
    placowka.acquiredBy = acquiredBy;
    placowka.markModified('assignmentHistory');

    await placowka.save();
    res.json({ success: true, data: placowka });
  } catch (error) {
    if (error.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return res.status(400).json({ success: false, message: first?.message || 'Nieprawidłowe dane.' });
    }
    console.error('Reassign placowka error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ---------------------------------------------------------------------------
// Podglad struktury
// ---------------------------------------------------------------------------

/**
 * Zwraca strukturę jako drzewo: Dyrektorzy -> Przedstawiciele -> Placówki.
 *
 * Budowane z trzech zapytan i skladane w pamieci - przy skali handlowej
 * (dziesiatki/setki wezlow) jest to tansze niz rekurencyjne zapytania do bazy.
 */
exports.getStructureTree = async (req, res) => {
  try {
    const members = await SalesMember.find()
      .populate('user', 'firstName lastName email')
      .lean();
    const placowki = await Placowka.find().lean();

    // Placowki pogrupowane wg Przedstawiciela.
    const placowkiWgRep = {};
    for (const p of placowki) {
      const key = String(p.acquiredBy);
      (placowkiWgRep[key] = placowkiWgRep[key] || []).push({
        id: p._id, name: p.name, type: p.type, isActive: p.isActive, commissionRate: p.commissionRate
      });
    }

    // Przedstawiciele pogrupowani wg Dyrektora.
    const repsWgDir = {};
    const dyrektorzy = [];
    for (const m of members) {
      const osoba = m.user ? `${m.user.firstName} ${m.user.lastName}` : '(brak konta)';
      const wezel = {
        id: m._id, level: m.level, name: osoba, email: m.user?.email,
        isActive: m.isActive, commissionRate: m.commissionRate
      };
      if (m.level === 'director') {
        dyrektorzy.push(wezel);
      } else {
        wezel.placowki = placowkiWgRep[String(m._id)] || [];
        const key = String(m.parent);
        (repsWgDir[key] = repsWgDir[key] || []).push(wezel);
      }
    }

    for (const d of dyrektorzy) {
      d.przedstawiciele = repsWgDir[String(d.id)] || [];
      d.aktywniPrzedstawiciele = d.przedstawiciele.filter(r => r.isActive).length;
    }

    res.json({
      success: true,
      data: {
        dyrektorzy,
        // Przedstawiciele bez Dyrektora nie powinni istniec (walidacja modelu),
        // ale gdyby dane byly niespojne - pokazujemy je osobno, nie gubimy.
        osieroceni: (repsWgDir['undefined'] || []).concat(repsWgDir['null'] || [])
      }
    });
  } catch (error) {
    console.error('Get structure tree error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/** Płaska lista członków struktury z podstawowymi danymi. */
exports.listMembers = async (req, res) => {
  try {
    const members = await SalesMember.find()
      .populate('user', 'firstName lastName email')
      .populate('parent', 'user')
      .sort({ level: 1, createdAt: 1 })
      .lean();
    res.json({ success: true, data: members });
  } catch (error) {
    console.error('List members error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
