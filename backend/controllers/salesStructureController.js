const SalesMember = require('../models/SalesMember');
const Placowka = require('../models/Placowka');
const User = require('../models/User');
const StructureRequest = require('../models/StructureRequest');

// --- Wewnetrzne funkcje tworzenia -------------------------------------------
// Uzywane zarowno przez bezposrednie dodanie administratora, jak i przez
// zatwierdzenie wniosku zlozonego przez dyrektora. Rzucaja Error z .status.
function bledy(msg, status = 400) { const e = new Error(msg); e.status = status; return e; }

async function _createMemberWithAccount(d) {
  const { firstName, lastName, email, phone, password, passwordHash, level, parentId, commissionRate } = d || {};
  if (!firstName || !lastName || !email || (!password && !passwordHash)) throw bledy('Imię, nazwisko, e-mail i hasło są wymagane.');
  if (!passwordHash && String(password).length < 6) throw bledy('Hasło musi mieć co najmniej 6 znaków.');
  if (!['director', 'representative'].includes(level)) throw bledy('Poziom musi być "director" albo "representative".');
  if (level === 'representative' && !parentId) throw bledy('Przedstawiciel musi być przypisany do Dyrektora.');

  const emailLower = String(email).toLowerCase().trim();
  if (await User.findOne({ email: emailLower })) throw bledy('Konto z tym adresem e-mail już istnieje.', 409);

  const hash = passwordHash || await User.hashPassword(password);
  const user = await User.create({ firstName, lastName, email: emailLower, phone: phone || '', password: hash, role: 'sales' });
  try {
    const member = await SalesMember.create({
      user: user._id, level,
      parent: level === 'representative' ? parentId : null,
      commissionRate: level === 'representative' ? (commissionRate ?? null) : null
    });
    return { member, user };
  } catch (e) {
    await User.deleteOne({ _id: user._id }); // nie zostawiamy osieroconego konta
    throw e;
  }
}

async function _createPlacowka(d) {
  const { name, type, nip, address, acquiredBy, commissionRate } = d || {};
  if (!name || !type || !acquiredBy) throw bledy('Nazwa, typ i przedstawiciel są wymagane.');
  return Placowka.create({
    name, type, nip: nip || null, address: address || null, acquiredBy,
    commissionRate: commissionRate ?? undefined,
    assignmentHistory: [{ representative: acquiredBy, from: new Date() }]
  });
}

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
 * Zaklada konto uzytkownika (rola 'sales') i od razu nadaje mu miejsce w strukturze.
 * Wygodne dla admina: "Dodaj handlowca" jednym krokiem, bez wczesniejszej rejestracji.
 */
exports.createMemberWithAccount = async (req, res) => {
  try {
    const { member, user } = await _createMemberWithAccount(req.body);
    res.status(201).json({ success: true, data: { member, user: { id: user._id, email: user.email } } });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    if (error.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return res.status(400).json({ success: false, message: first?.message || 'Nieprawidłowe dane.' });
    }
    console.error('Create member with account error:', error);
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
    const placowka = await _createPlacowka(req.body);
    res.status(201).json({ success: true, data: placowka });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    if (error.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return res.status(400).json({ success: false, message: first?.message || 'Nieprawidłowe dane placówki.' });
    }
    console.error('Create placowka error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// ---------------------------------------------------------------------------
// Wnioski dyrektora (dodanie wymaga zatwierdzenia przez administratora)
// ---------------------------------------------------------------------------

// Rola strukturalna zalogowanego uzytkownika - do sterowania UI (admin/dyrektor/przedstawiciel).
exports.getMyStructureRole = async (req, res) => {
  try {
    const isAdmin = req.user.role === 'administrator';
    const member = await SalesMember.findOne({ user: req.user.id }).select('level').lean();
    res.json({ success: true, data: { isAdmin, level: member ? member.level : null } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Handlowiec (dyrektor LUB przedstawiciel) sklada wniosek o dodanie handlowca/placowki -
// zawsze wymaga zatwierdzenia administratora. Administrator dodaje bezposrednio (inne
// endpointy), wiec tu obslugujemy tylko czlonkow struktury. Poza dodaniem tych dwoch
// rzeczy reszta nie moze robic nic wiecej. Haslo do konta haszujemy od razu.
exports.createRequest = async (req, res) => {
  try {
    const czlonek = await SalesMember.findOne({ user: req.user.id });
    if (!czlonek) return res.status(403).json({ success: false, message: 'Wnioski o dodanie może składać wyłącznie handlowiec przypisany do struktury.' });

    const { kind } = req.body;
    let data = req.body.data || {};
    if (!['member', 'placowka'].includes(kind)) return res.status(400).json({ success: false, message: 'Nieprawidłowy typ wniosku.' });

    if (kind === 'member') {
      if (!data.firstName || !data.lastName || !data.email || !data.password) return res.status(400).json({ success: false, message: 'Uzupełnij imię, nazwisko, e-mail i hasło.' });
      if (String(data.password).length < 6) return res.status(400).json({ success: false, message: 'Hasło musi mieć co najmniej 6 znaków.' });
      if (!['director', 'representative'].includes(data.level)) return res.status(400).json({ success: false, message: 'Wybierz poziom.' });
      if (data.level === 'representative' && !data.parentId) return res.status(400).json({ success: false, message: 'Wybierz dyrektora dla przedstawiciela.' });
      // Haslo od razu haszujemy - jawne nigdy nie trafia do bazy.
      const passwordHash = await User.hashPassword(data.password);
      const { password, ...reszta } = data;
      data = { ...reszta, passwordHash };
    } else {
      if (!data.name || !data.type || !data.acquiredBy) return res.status(400).json({ success: false, message: 'Podaj nazwę, typ i handlowca.' });
    }

    const user = await User.findById(req.user.id).select('firstName lastName');
    await StructureRequest.create({
      kind, data,
      requestedBy: req.user.id,
      requestedByName: user ? `${user.firstName} ${user.lastName}` : '',
      status: 'pending'
    });
    res.status(201).json({ success: true, message: 'Wniosek wysłany. Czeka na zatwierdzenie administratora.' });
  } catch (err) {
    console.error('Create structure request error:', err);
    res.status(500).json({ success: false, message: 'Błąd składania wniosku.' });
  }
};

// Lista wnioskow: administrator widzi wszystkie, dyrektor - tylko swoje. Bez hasel.
exports.listRequests = async (req, res) => {
  try {
    const isAdmin = req.user.role === 'administrator';
    const filter = isAdmin ? {} : { requestedBy: req.user.id };
    const items = await StructureRequest.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    const data = items.map(r => {
      const d = { ...(r.data || {}) };
      delete d.passwordHash; // nigdy nie zwracamy hasza
      return { id: r._id, kind: r.kind, data: d, requestedByName: r.requestedByName, status: r.status, createdAt: r.createdAt, note: r.note };
    });
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Błąd pobierania wniosków.' });
  }
};

// Administrator zatwierdza wniosek -> wykonujemy faktyczne utworzenie.
exports.approveRequest = async (req, res) => {
  try {
    const r = await StructureRequest.findById(req.params.id);
    if (!r) return res.status(404).json({ success: false, message: 'Nie znaleziono wniosku.' });
    if (r.status !== 'pending') return res.status(400).json({ success: false, message: 'Wniosek został już rozpatrzony.' });

    try {
      if (r.kind === 'member') await _createMemberWithAccount(r.data);
      else await _createPlacowka(r.data);
    } catch (e) {
      return res.status(e.status || 500).json({ success: false, message: e.message || 'Nie udało się utworzyć elementu.' });
    }

    r.status = 'approved'; r.processedBy = req.user.id; r.processedAt = new Date();
    await r.save();
    res.json({ success: true, message: 'Wniosek zatwierdzony i wykonany.' });
  } catch (err) {
    console.error('Approve request error:', err);
    res.status(500).json({ success: false, message: 'Błąd zatwierdzania.' });
  }
};

exports.rejectRequest = async (req, res) => {
  try {
    const r = await StructureRequest.findById(req.params.id);
    if (!r) return res.status(404).json({ success: false, message: 'Nie znaleziono wniosku.' });
    if (r.status !== 'pending') return res.status(400).json({ success: false, message: 'Wniosek został już rozpatrzony.' });
    r.status = 'rejected'; r.processedBy = req.user.id; r.processedAt = new Date(); r.note = req.body.note || null;
    await r.save();
    res.json({ success: true, message: 'Wniosek odrzucony.' });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Błąd odrzucania.' });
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

    // Modul "obrot wlasny": realny obrot biezacego miesiaca - z placowek
    // (placowka -> rep -> dyrektor) oraz z wlasnych kodow czlonka struktury.
    const { perPlacowka: obrotMiesiacMap, perMember: obrotKodyMiesiac } =
      await obrotStruktury(poczatekMiesiaca());

    // Placowki pogrupowane wg Przedstawiciela + obrot miesieczny per przedstawiciel.
    const placowkiWgRep = {};
    const obrotRepMiesiac = {};
    for (const p of placowki) {
      const key = String(p.acquiredBy);
      const om = obrotMiesiacMap[String(p._id)] || 0;
      (placowkiWgRep[key] = placowkiWgRep[key] || []).push({
        id: p._id, name: p.name, type: p.type, isActive: p.isActive, commissionRate: p.commissionRate, obrotMiesiac: om
      });
      obrotRepMiesiac[key] = (obrotRepMiesiac[key] || 0) + om;
    }

    // Przedstawiciele pogrupowani wg Dyrektora.
    const repsWgDir = {};
    let dyrektorzy = [];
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
        // Obrot wlasny (biez. miesiac) = placowki + wlasne kody rabatowe.
        wezel.obrotKody = obrotKodyMiesiac[String(m._id)] || 0;
        wezel.obrotWlasny = (obrotRepMiesiac[String(m._id)] || 0) + wezel.obrotKody;
        // Przedstawiciel: 4/6/8% od obrotu wlasnego (placowki + wlasne kody).
        wezel.prognozowanyPrzychod = prowizjaPlacowek(wezel.obrotWlasny);
        wezel.stawkaProwizji = efektywna(wezel.prognozowanyPrzychod, wezel.obrotWlasny);
        const key = String(m.parent);
        (repsWgDir[key] = repsWgDir[key] || []).push(wezel);
      }
    }

    for (const d of dyrektorzy) {
      d.przedstawiciele = repsWgDir[String(d.id)] || [];
      d.aktywniPrzedstawiciele = d.przedstawiciele.filter(r => r.isActive).length;
      // Obrot sieci wlasnej dyrektora = obrot calego zespolu (biezacy miesiac)
      // powiekszony o obrot z kodow, ktore dyrektor wystawil sam.
      d.obrotKody = obrotKodyMiesiac[String(d.id)] || 0;
      d.obrotWlasny = d.przedstawiciele.reduce((s, r) => s + (r.obrotWlasny || 0), 0) + d.obrotKody;
      // Dyrektor: 1/1,5/2% od obrotu zespolu.
      d.prognozowanyPrzychod = prowizjaZespolu(d.obrotWlasny);
      d.stawkaProwizji = efektywna(d.prognozowanyPrzychod, d.obrotWlasny);
    }

    // Przedstawiciele bez Dyrektora nie powinni istniec (walidacja modelu),
    // ale gdyby dane byly niespojne - pokazujemy je osobno, nie gubimy.
    let osieroceni = (repsWgDir['undefined'] || []).concat(repsWgDir['null'] || []);

    // Handlowiec widzi TYLKO swoja siec: dyrektor -> jego karta + jego przedstawiciele;
    // przedstawiciel -> tylko on sam (z placowkami).
    if (req.user.role === 'sales') {
      const me = await SalesMember.findOne({ user: req.user.id }).select('_id level').lean();
      if (!me) { dyrektorzy = []; osieroceni = []; }
      else if (me.level === 'director') {
        dyrektorzy = dyrektorzy.filter(d => String(d.id) === String(me._id));
        osieroceni = [];
      } else {
        const mine = [];
        for (const d of dyrektorzy) {
          const r = d.przedstawiciele.find(p => String(p.id) === String(me._id));
          if (r) mine.push(r);
        }
        dyrektorzy = [];
        osieroceni = mine;
      }
    }

    res.json({ success: true, data: { dyrektorzy, osieroceni } });
  } catch (error) {
    console.error('Get structure tree error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// --- Prowizja wg oferty wspolpracy (plik 111.jpeg) ---
//
// Prowizja naliczana od CALEGO miesiecznego obrotu brutto zespolu/portfela
// (nie progresywnie - po wejsciu w prog cala kwota liczona jest wyzsza stawka):
//   <= 150 000 zl          -> 4%
//   150 001 - 500 000 zl   -> 6%
//   powyzej 500 000 zl     -> 8%
// Podzial prowizji: 0,5% za pozyskanie partnera + reszta (stawka - 0,5%) za obsluge.
// Kwoty w groszach.
// Dwa strumienie prowizji handlowca (progresywnie, marginalnie - kazdy prog od
// swojej czesci obrotu):
//  1) DYREKTOR buduje zespol handlowcow -> 1% / 1,5% / 2% od obrotu ZESPOLU
//     (progi 150 000 / 600 000 zl),
//  2) PRZEDSTAWICIEL pozyskuje wlasne placowki -> 4% / 6% / 8% od obrotu
//     WLASNYCH PLACOWEK (progi 150 000 / 500 000 zl).
// Kwoty w groszach.
const PROG_1 = 150000 * 100;       // 150 000 zl - wspolny pierwszy prog
const PROG_ZESP_2 = 600000 * 100;  // 600 000 zl - drugi prog dla zespolu
const PROG_PLAC_2 = 500000 * 100;  // 500 000 zl - drugi prog dla placowek

// Prowizja dyrektora od obrotu zespolu (sieci handlowcow): 1% / 1,5% / 2%.
function prowizjaZespolu(o) {
  let p = 0;
  p += Math.min(o, PROG_1) * 0.01;
  if (o > PROG_1) p += (Math.min(o, PROG_ZESP_2) - PROG_1) * 0.015;
  if (o > PROG_ZESP_2) p += (o - PROG_ZESP_2) * 0.02;
  return Math.round(p);
}
// Prowizja przedstawiciela od obrotu wlasnych placowek: 4% / 6% / 8%.
function prowizjaPlacowek(o) {
  let p = 0;
  p += Math.min(o, PROG_1) * 0.04;
  if (o > PROG_1) p += (Math.min(o, PROG_PLAC_2) - PROG_1) * 0.06;
  if (o > PROG_PLAC_2) p += (o - PROG_PLAC_2) * 0.08;
  return Math.round(p);
}
// Efektywna stawka (do wyswietlenia) = prowizja / obrot.
function efektywna(prowizja, obrot) {
  return obrot > 0 ? prowizja / obrot : 0;
}

function poczatekMiesiaca() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

// Obrot struktury (grosze) z oplaconych zamowien. Gdy podano `od` (Date),
// liczymy tylko zamowienia z data >= od (data platnosci, fallback zlozenia).
//
// Zrodlem obrotu jest kod rabatowy uzyty w zamowieniu (PatientSubmission.discountCode).
// Kod trafia do rozliczen dwiema drogami - kazdy kod liczy sie DOKLADNIE RAZ:
//   1) kod przypisany do placowki (DiscountCode.placowka) -> obrot tej placowki,
//      a przez `Placowka.acquiredBy` - jej Przedstawiciela,
//   2) kod bez placowki, utworzony przez handlowca (DiscountCode.createdBy) ->
//      obrot wlasny tego handlowca.
// Droga (2) jest tu istotniejsza: kody handlowcow powstaja w panelu rabatow, ktory
// nie ma pola "placowka", wiec bez niej obrot z wlasnego kodu handlowca przepadal.
// Kody utworzone przez administratora nie naleza do zadnego czlonka struktury
// i do rozliczen nie wchodza.
//
// Zwraca { perPlacowka: {placowkaId: grosze}, perMember: {salesMemberId: grosze} }.
async function obrotStruktury(od) {
  const DiscountCode = require('../models/DiscountCode');
  const PatientSubmission = require('../models/PatientSubmission');

  const kody = await DiscountCode.find({
    $or: [{ placowka: { $ne: null } }, { createdBy: { $ne: null } }, { salesOwner: { $ne: null } }]
  }).select('code placowka createdBy salesOwner assignedToUser').lean();
  if (!kody.length) return { perPlacowka: {}, perMember: {} };

  // Wlascicielem obrotu jest `salesOwner` (handlowiec, do ktorego kod nalezy),
  // a gdy go nie ustawiono - tworca kodu. Kolejnosc jest istotna: kod wystawiony
  // przez administratora DLA handlowca ma createdBy=admin, wiec bez salesOwner
  // obrot nie trafilby do nikogo w strukturze.
  const wlascicielKodu = (k) => k.salesOwner || k.createdBy;
  const userIds = kody.filter(k => !k.placowka && wlascicielKodu(k)).map(k => wlascicielKodu(k));
  const czlonkowie = userIds.length
    ? await SalesMember.find({ user: { $in: userIds } }).select('_id user').lean()
    : [];
  const userToMember = {};
  for (const m of czlonkowie) userToMember[String(m.user)] = String(m._id);

  // Przypisanie do placowki ma pierwszenstwo - dzieki temu obrot z jednego kodu
  // nie zostanie policzony jednoczesnie placowce i tworcy kodu.
  const kodDoPlacowki = {}, kodDoCzlonka = {}, codeStrings = [];
  for (const k of kody) {
    if (k.placowka) {
      kodDoPlacowki[k.code] = String(k.placowka);
    } else {
      // Kod z programu polecen (affiliateService) ma tworce = adresata i jest
      // wlasna znizka uzytkownika, a nie sprzedaza - do obrotu nie wchodzi.
      // Jawnie wskazany wlasciciel ma pierwszenstwo przed ta regula.
      if (!k.salesOwner && k.assignedToUser && String(k.assignedToUser) === String(k.createdBy)) continue;
      const memberId = userToMember[String(wlascicielKodu(k))];
      if (!memberId) continue; // kod spoza struktury (np. admina) - pomijamy
      kodDoCzlonka[k.code] = memberId;
    }
    codeStrings.push(k.code);
  }
  if (!codeStrings.length) return { perPlacowka: {}, perMember: {} };

  const pipeline = [
    { $match: { discountCode: { $in: codeStrings }, paymentStatus: 'paid' } },
    { $addFields: { dt: { $ifNull: ['$paidAt', '$submittedAt'] } } }
  ];
  if (od) pipeline.push({ $match: { dt: { $gte: od } } });
  pipeline.push({ $group: { _id: '$discountCode', obrot: { $sum: '$finalAmount' } } });
  const agg = await PatientSubmission.aggregate(pipeline);

  const perPlacowka = {}, perMember = {};
  for (const a of agg) {
    const kwota = a.obrot || 0;
    const pid = kodDoPlacowki[a._id];
    if (pid) { perPlacowka[pid] = (perPlacowka[pid] || 0) + kwota; continue; }
    const mid = kodDoCzlonka[a._id];
    if (mid) perMember[mid] = (perMember[mid] || 0) + kwota;
  }
  return { perPlacowka, perMember };
}

/**
 * GET /api/sales-structure/commissions  (tylko admin)
 *
 * Raport prowizji wg oferty (plik 111). Prowizja zespolu = stawka progowa
 * (4% / 6% / 8%) od CALEGO obrotu zespolu w biezacym miesiacu (nie progresywnie),
 * z podzialem: 0,5% za pozyskanie (przedstawiciele) + reszta za obsluge (dyrektor).
 * Placowka: 5% wlasnego obrotu (osobno). Kwoty w groszach.
 */
exports.getCommissions = async (req, res) => {
  try {
    // laczny (placowki + widok rep) oraz biezacy miesiac (podstawa prowizji)
    const { perPlacowka: obrotPlacowki, perMember: obrotKody } = await obrotStruktury();
    const { perPlacowka: obrotMiesiac, perMember: obrotKodyMiesiac } = await obrotStruktury(poczatekMiesiaca());

    const members = await SalesMember.find().populate('user', 'firstName lastName email').lean();
    const placowki = await Placowka.find().lean();

    // Placowki wg przedstawiciela + prowizja placowki (5% obrotu wlasnego, lacznie).
    const placowkiWgRep = {};
    const obrotMiesiacRep = {}; // repId -> obrot miesieczny (suma placowek)
    for (const p of placowki) {
      const obrot = obrotPlacowki[String(p._id)] || 0;
      const stawka = p.commissionRate ?? 0.05;
      (placowkiWgRep[String(p.acquiredBy)] = placowkiWgRep[String(p.acquiredBy)] || []).push({
        id: p._id, name: p.name, type: p.type, isActive: p.isActive,
        commissionRate: stawka, obrot, prowizja: Math.round(obrot * stawka)
      });
      obrotMiesiacRep[String(p.acquiredBy)] = (obrotMiesiacRep[String(p.acquiredBy)] || 0) + (obrotMiesiac[String(p._id)] || 0);
    }

    const repsWgDir = {};
    const dyrektorzy = [];
    for (const m of members) {
      const osoba = m.user ? `${m.user.firstName} ${m.user.lastName}` : '(brak konta)';
      if (m.level === 'director') {
        dyrektorzy.push({ id: m._id, name: osoba, email: m.user?.email, isActive: m.isActive });
      } else {
        const pl = placowkiWgRep[String(m._id)] || [];
        // Obrot przedstawiciela = jego placowki + jego wlasne kody rabatowe.
        const obrotKodyRep = obrotKody[String(m._id)] || 0;
        const obrot = pl.reduce((s, x) => s + x.obrot, 0) + obrotKodyRep;
        const obrotMies = (obrotMiesiacRep[String(m._id)] || 0) + (obrotKodyMiesiac[String(m._id)] || 0);
        const prowizja = prowizjaPlacowek(obrotMies); // przedstawiciel: 4/6/8% od obrotu wlasnego (mies.)
        (repsWgDir[String(m.parent)] = repsWgDir[String(m.parent)] || []).push({
          id: m._id, name: osoba, email: m.user?.email, isActive: m.isActive,
          obrot, obrotMiesiac: obrotMies, obrotKody: obrotKodyRep,
          prowizja, stawka: efektywna(prowizja, obrotMies),
          placowki: pl
        });
      }
    }

    for (const d of dyrektorzy) {
      const reps = repsWgDir[String(d.id)] || [];
      d.przedstawiciele = reps;
      d.aktywniPrzedstawiciele = reps.filter(r => r.isActive).length;
      // Do obrotu zespolu wchodza tez kody wystawione przez samego dyrektora.
      d.obrotKody = obrotKody[String(d.id)] || 0;
      d.obrotStruktury = reps.reduce((s, r) => s + r.obrot, 0) + d.obrotKody;               // laczny
      d.obrotStrukturyMiesiac = reps.reduce((s, r) => s + r.obrotMiesiac, 0)
        + (obrotKodyMiesiac[String(d.id)] || 0);                                            // biezacy miesiac
      d.prowizjaRazem = prowizjaZespolu(d.obrotStrukturyMiesiac);             // dyrektor: 1/1,5/2% od obrotu zespolu
      d.stawkaProwizji = efektywna(d.prowizjaRazem, d.obrotStrukturyMiesiac); // efektywna
    }

    const wszystkiePlacowki = Object.values(placowkiWgRep).flat();
    const wszyscyRep = Object.values(repsWgDir).flat();
    const podsumowanie = {
      // Placowki i kody wlasne sa rozlaczne (jeden kod liczy sie raz), wiec sumujemy oba.
      obrotCalkowity: wszystkiePlacowki.reduce((s, x) => s + x.obrot, 0)
        + Object.values(obrotKody).reduce((s, x) => s + x, 0),
      prowizjaPrzedstawicieli: wszyscyRep.reduce((s, r) => s + r.prowizja, 0), // 4/6/8% od obrotu wlasnego
      prowizjaDyrektorow: dyrektorzy.reduce((s, d) => s + d.prowizjaRazem, 0),  // 1/1,5/2% od zespolow
      prowizjaPartnerow: wszystkiePlacowki.reduce((s, x) => s + x.prowizja, 0)  // 5% dla placowek (partner)
    };
    podsumowanie.prowizjaRazem = podsumowanie.prowizjaPrzedstawicieli + podsumowanie.prowizjaDyrektorow;

    res.json({ success: true, data: { dyrektorzy, podsumowanie, progi: { prog1: PROG_1, progZesp2: PROG_ZESP_2, progPlac2: PROG_PLAC_2 } } });
  } catch (error) {
    console.error('Get commissions error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * GET /api/sales-structure/my-summary  (handlowiec/admin)
 *
 * KPI zalogowanego handlowca: obrot zrealizowany (laczny), liczba placowek, dochod
 * prognozowany (wg oferty, plik 111):
 *  - przedstawiciel: 0,5% "za pozyskanie" od obrotu jego placowek (biez. miesiac),
 *  - dyrektor: "za obsluge" = (stawka progowa 4/6/8% - 0,5%) od CALEGO obrotu zespolu
 *    w biezacym miesiacu (nie progresywnie).
 * Kwoty w groszach. Bez platnosci obrot = 0.
 */
exports.getMySalesSummary = async (req, res) => {
  try {
    const member = await SalesMember.findOne({ user: req.user.id }).lean();
    if (!member) {
      return res.json({ success: true, data: { level: null, obrotZrealizowany: 0, iloscPlacowek: 0, dochodPrognozowany: 0, obrotMiesiac: 0, stawka: null } });
    }

    const { perPlacowka: obrotPlacowki, perMember: obrotKody } = await obrotStruktury();   // laczny
    const { perPlacowka: obrotMiesiacMap, perMember: obrotKodyMiesiac } =
      await obrotStruktury(poczatekMiesiaca());                                            // biezacy miesiac

    let obrotZrealizowany = 0, iloscPlacowek = 0, dochodPrognozowany = 0, obrotMiesiac = 0, stawka = null;
    let obrotKodyWlasne = 0;

    if (member.level === 'representative') {
      const placowki = await Placowka.find({ acquiredBy: member._id }).select('_id').lean();
      iloscPlacowek = placowki.length;
      for (const p of placowki) {
        obrotZrealizowany += obrotPlacowki[String(p._id)] || 0;
        obrotMiesiac += obrotMiesiacMap[String(p._id)] || 0;
      }
      // Obrot z wlasnych kodow rabatowych handlowca - niezalezny od placowek.
      obrotKodyWlasne = obrotKody[String(member._id)] || 0;
      obrotZrealizowany += obrotKodyWlasne;
      obrotMiesiac += obrotKodyMiesiac[String(member._id)] || 0;
      // Przedstawiciel: 4/6/8% od obrotu wlasnego (biezacy miesiac).
      dochodPrognozowany = prowizjaPlacowek(obrotMiesiac);
      stawka = efektywna(dochodPrognozowany, obrotMiesiac);
    } else if (member.level === 'director') {
      const reps = await SalesMember.find({ parent: member._id }).select('_id').lean();
      const repIds = reps.map(r => r._id);
      const placowki = repIds.length ? await Placowka.find({ acquiredBy: { $in: repIds } }).select('_id').lean() : [];
      iloscPlacowek = placowki.length;
      for (const p of placowki) {
        obrotZrealizowany += obrotPlacowki[String(p._id)] || 0;
        obrotMiesiac += obrotMiesiacMap[String(p._id)] || 0;
      }
      // Kody wlasne calego zespolu + kody wystawione przez samego dyrektora.
      for (const id of [...repIds, member._id]) {
        const kwota = obrotKody[String(id)] || 0;
        obrotZrealizowany += kwota;
        obrotMiesiac += obrotKodyMiesiac[String(id)] || 0;
        if (String(id) === String(member._id)) obrotKodyWlasne = kwota;
      }
      // Dyrektor: 1/1,5/2% od obrotu zespolu (biezacy miesiac).
      dochodPrognozowany = prowizjaZespolu(obrotMiesiac);
      stawka = efektywna(dochodPrognozowany, obrotMiesiac);
    }

    res.json({
      success: true,
      data: { level: member.level, obrotZrealizowany, iloscPlacowek, dochodPrognozowany, obrotMiesiac, stawka, obrotKodyWlasne }
    });
  } catch (error) {
    console.error('Get my sales summary error:', error);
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
