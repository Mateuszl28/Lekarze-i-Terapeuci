const mongoose = require('mongoose');
const Placowka = require('../models/Placowka');
const Doctor = require('../models/Doctor');
const DiscountCode = require('../models/DiscountCode');
const PatientSubmission = require('../models/PatientSubmission');
const AuditLog = require('../models/AuditLog');
const { logActivity, policzZmiany } = require('../services/auditService');

// Nazwy kolekcji bierzemy z modeli zamiast wpisywac je recznie - inaczej
// zmiana nazwy modelu cicho rozbija $lookup (agregacja zwroci puste tablice
// zamiast bledu).
const KOL_PLACOWKI = Placowka.collection.name;
const KOL_LEKARZE = Doctor.collection.name;
const KOL_KODY = DiscountCode.collection.name;
const KOL_ZGLOSZENIA = PatientSubmission.collection.name;

// Pola firmy, ktore wolno ustawic z zewnatrz. Bialalista, nie czarna -
// inaczej klient moglby podeslac np. commissionRate albo usageCount.
const POLA_EDYTOWALNE = [
  'name', 'type', 'nip', 'address', 'parent',
  'contactPerson', 'email', 'phone', 'acquiredBy', 'isActive', 'approved'
];

function wybierzDozwolone(body) {
  const out = {};
  for (const pole of POLA_EDYTOWALNE) {
    if (body[pole] !== undefined) out[pole] = body[pole];
  }
  return out;
}

/**
 * GET /api/companies
 *
 * Lista firm glownych z licznikami: oddzialy, lekarze, konsultacje i obrot.
 *
 * Konsultacje przypisujemy do firmy przez kod rabatowy: DiscountCode.placowka
 * wskazuje firme, a PatientSubmission.discountCode trzyma uzyty kod (string).
 * To jedyne istniejace polaczenie zamowienia z partnerem - zgloszenia nie maja
 * pola firmy. Liczymy wylacznie zamowienia oplacone (paymentStatus 'paid'),
 * bo obrot z nieoplaconych jest fikcyjny.
 */
exports.listCompanies = async (req, res) => {
  try {
    const { search, type, acquiredBy, includeInactive } = req.query;

    const dopasowanie = { parent: null };
    if (!includeInactive || includeInactive === 'false') dopasowanie.isActive = true;
    if (type) dopasowanie.type = type;
    if (acquiredBy && mongoose.isValidObjectId(acquiredBy)) {
      dopasowanie.acquiredBy = new mongoose.Types.ObjectId(acquiredBy);
    }
    // Handlowiec widzi tylko placowki swojej sieci (pozyskane przez niego lub jego
    // przedstawicieli). Administrator - wszystkie.
    if (req.user.role === 'sales') {
      const { salesScope } = require('../services/salesScope');
      const { memberIds } = await salesScope(req.user.id);
      dopasowanie.acquiredBy = { $in: memberIds };
    }
    if (search) {
      // Escapujemy metaznaki - nazwa firmy bywa wpisywana z nawiasami i kropkami,
      // a surowy input w RegExp to zarowno bledy, jak i ryzyko ReDoS.
      const bezpieczny = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(bezpieczny, 'i');
      dopasowanie.$or = [{ name: rx }, { nip: rx }, { contactPerson: rx }];
    }

    const firmy = await Placowka.aggregate([
      { $match: dopasowanie },
      { $sort: { name: 1 } },

      // Oddzialy tej firmy.
      {
        $lookup: {
          from: KOL_PLACOWKI,
          localField: '_id',
          foreignField: 'parent',
          as: 'oddzialy'
        }
      },
      // Firma + jej oddzialy - lekarze i kody moga wisiec na jednym i drugim.
      { $addFields: { wszystkieId: { $concatArrays: [['$_id'], '$oddzialy._id'] } } },

      {
        $lookup: {
          from: KOL_LEKARZE,
          let: { ids: '$wszystkieId' },
          pipeline: [
            { $match: { $expr: { $in: ['$placowka', '$$ids'] } } },
            { $count: 'n' }
          ],
          as: 'lekarze'
        }
      },

      // Kody rabatowe firmy - potrzebujemy samych stringow `code`.
      {
        $lookup: {
          from: KOL_KODY,
          let: { ids: '$wszystkieId' },
          pipeline: [
            { $match: { $expr: { $in: ['$placowka', '$$ids'] } } },
            { $project: { _id: 0, code: 1 } }
          ],
          as: 'kody'
        }
      },

      // Konsultacje oplacone kodami tej firmy.
      {
        $lookup: {
          from: KOL_ZGLOSZENIA,
          let: { kody: '$kody.code' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $in: ['$discountCode', '$$kody'] },
                    { $eq: ['$paymentStatus', 'paid'] }
                  ]
                }
              }
            },
            {
              $group: {
                _id: null,
                liczba: { $sum: 1 },
                obrot: { $sum: '$finalAmount' }
              }
            }
          ],
          as: 'konsultacje'
        }
      },

      {
        $project: {
          name: 1, type: 1, nip: 1, address: 1,
          contactPerson: 1, email: 1, phone: 1,
          acquiredBy: 1, isActive: 1, approved: 1, createdAt: 1,
          liczbaOddzialow: { $size: '$oddzialy' },
          liczbaLekarzy: { $ifNull: [{ $first: '$lekarze.n' }, 0] },
          liczbaKodow: { $size: '$kody' },
          liczbaKonsultacji: { $ifNull: [{ $first: '$konsultacje.liczba' }, 0] },
          // W groszach - tak jak wszedzie w tym projekcie.
          obrot: { $ifNull: [{ $first: '$konsultacje.obrot' }, 0] },
          liczbaNotatek: { $size: { $ifNull: ['$notes', []] } }
        }
      }
    ]);

    // Handlowiec odpowiedzialny za firme - punkt 2 wymagan.
    await Placowka.populate(firmy, {
      path: 'acquiredBy',
      select: 'level user',
      populate: { path: 'user', select: 'firstName lastName email' }
    });

    res.json({ companies: firmy, total: firmy.length });
  } catch (err) {
    console.error('[companies] listCompanies:', err);
    res.status(500).json({ message: 'Nie udało się pobrać listy firm.' });
  }
};

/**
 * GET /api/companies/:id
 * Karta firmy: dane, oddzialy, lekarze, kody rabatowe ze statystykami, notatki.
 */
exports.getCompany = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Nieprawidłowy identyfikator firmy.' });
    }

    const firma = await Placowka.findById(id)
      .populate({
        path: 'acquiredBy',
        select: 'level user',
        populate: { path: 'user', select: 'firstName lastName email' }
      })
      .populate('notes.author', 'firstName lastName email');

    if (!firma) return res.status(404).json({ message: 'Firma nie została znaleziona.' });

    // Handlowiec moze zobaczyc tylko firme ze swojej sieci.
    if (req.user.role === 'sales') {
      const { salesScope } = require('../services/salesScope');
      const { memberIds } = await salesScope(req.user.id);
      const acqId = firma.acquiredBy?._id || firma.acquiredBy;
      if (!acqId || !memberIds.some(m => String(m) === String(acqId))) {
        return res.status(403).json({ message: 'Brak dostępu do tej firmy.' });
      }
    }

    const oddzialy = await Placowka.find({ parent: firma._id }).select('name type address isActive');
    const wszystkieId = [firma._id, ...oddzialy.map(o => o._id)];

    const [lekarze, kody] = await Promise.all([
      Doctor.find({ placowka: { $in: wszystkieId } })
        .populate('userId', 'firstName lastName email')
        .select('userId specializations isActive placowka'),
      DiscountCode.find({ placowka: { $in: wszystkieId } })
        .select('code type value usageCount maxUses isActive validUntil redemptions')
    ]);

    // Statystyki kodow - punkt 3 wymagan. Obrot liczymy z oplaconych zamowien,
    // ktore uzyly danego kodu; `redemptions` zapisuje sie dopiero po platnosci,
    // ale trzyma tylko kwote rabatu, nie wartosc zamowienia.
    const statystykiKodow = await Promise.all(kody.map(async (kod) => {
      const [agg] = await PatientSubmission.aggregate([
        { $match: { discountCode: kod.code, paymentStatus: 'paid' } },
        {
          $group: {
            _id: null,
            liczbaUzyc: { $sum: 1 },
            obrot: { $sum: '$finalAmount' },
            udzieloneRabaty: { $sum: '$discountAmount' }
          }
        }
      ]);

      return {
        _id: kod._id,
        code: kod.code,
        type: kod.type,
        value: kod.value,
        isActive: kod.isActive,
        validUntil: kod.validUntil,
        maxUses: kod.maxUses,
        usageCount: kod.usageCount,
        liczbaUzyc: agg?.liczbaUzyc || 0,
        obrot: agg?.obrot || 0,
        udzieloneRabaty: agg?.udzieloneRabaty || 0
      };
    }));

    res.json({
      company: firma,
      oddzialy,
      lekarze,
      kody: statystykiKodow,
      podsumowanie: {
        liczbaOddzialow: oddzialy.length,
        liczbaLekarzy: lekarze.length,
        liczbaKonsultacji: statystykiKodow.reduce((s, k) => s + k.liczbaUzyc, 0),
        obrot: statystykiKodow.reduce((s, k) => s + k.obrot, 0)
      }
    });
  } catch (err) {
    console.error('[companies] getCompany:', err);
    res.status(500).json({ message: 'Nie udało się pobrać danych firmy.' });
  }
};

/** POST /api/companies */
exports.createCompany = async (req, res) => {
  try {
    const dane = wybierzDozwolone(req.body);
    // Zatwierdzenie ustala rola, nie klient - inaczej handlowiec podeslalby
    // approved:true i ominal akceptacje. Admin tworzy od razu zatwierdzone.
    dane.approved = req.user.role === 'administrator';
    const firma = await Placowka.create(dane);

    logActivity({
      req, action: 'create', entityType: 'Placowka',
      entityId: firma._id, entityLabel: firma.name,
      changes: Object.entries(dane).map(([field, to]) => ({ field, from: null, to: String(to) }))
    });

    res.status(201).json({ company: firma });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ message: 'Nieprawidłowe dane firmy.', errors: err.errors });
    }
    console.error('[companies] createCompany:', err);
    res.status(500).json({ message: 'Nie udało się utworzyć firmy.' });
  }
};

/** PUT /api/companies/:id */
exports.updateCompany = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Nieprawidłowy identyfikator firmy.' });
    }

    const firma = await Placowka.findById(id);
    if (!firma) return res.status(404).json({ message: 'Firma nie została znaleziona.' });

    // Migawka sprzed zmiany - bez niej nie da sie zbudowac diffu do historii.
    const przed = firma.toObject();
    const dane = wybierzDozwolone(req.body);

    // Zmiana handlowca musi domknac otwarty wpis historii i otworzyc nowy -
    // tak jak reassignPlacowka. Sam `acquiredBy` bez tego zostawia poprzedniego
    // przedstawiciela z `to: null`, wiec rozliczenie wsteczne przypisaloby mu
    // obrot nowego (models/Placowka.js, komentarz przy assignmentHistory).
    if (dane.acquiredBy && !firma.acquiredBy?.equals(dane.acquiredBy)) {
      const teraz = new Date();
      const otwarty = (firma.assignmentHistory || []).find(h => !h.to);
      if (otwarty) otwarty.to = teraz;
      firma.assignmentHistory.push({ representative: dane.acquiredBy, from: teraz });
      firma.markModified('assignmentHistory');
    }

    Object.assign(firma, dane);
    await firma.save();

    const zmiany = policzZmiany(przed, firma.toObject())
      .filter(z => POLA_EDYTOWALNE.includes(z.field));

    if (zmiany.length) {
      logActivity({
        req, action: 'update', entityType: 'Placowka',
        entityId: firma._id, entityLabel: firma.name, changes: zmiany
      });
    }

    res.json({ company: firma });
  } catch (err) {
    if (err.name === 'ValidationError') {
      return res.status(400).json({ message: 'Nieprawidłowe dane firmy.', errors: err.errors });
    }
    console.error('[companies] updateCompany:', err);
    res.status(500).json({ message: 'Nie udało się zaktualizować firmy.' });
  }
};

/**
 * POST /api/companies/:id/notes
 * Notatka po rozmowie z klientem - punkt 6 wymagan.
 */
exports.addNote = async (req, res) => {
  try {
    const { id } = req.params;
    const text = String(req.body?.text || '').trim();

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Nieprawidłowy identyfikator firmy.' });
    }
    if (!text) return res.status(400).json({ message: 'Treść notatki jest wymagana.' });
    if (text.length > 2000) {
      return res.status(400).json({ message: 'Notatka może mieć maksymalnie 2000 znaków.' });
    }

    const firma = await Placowka.findById(id);
    if (!firma) return res.status(404).json({ message: 'Firma nie została znaleziona.' });

    firma.notes.push({ author: req.user.id, text });
    await firma.save();

    const nowa = firma.notes[firma.notes.length - 1];
    await firma.populate('notes.author', 'firstName lastName email');

    logActivity({
      req, action: 'note_add', entityType: 'Placowka',
      entityId: firma._id, entityLabel: firma.name,
      changes: [{ field: 'notes', from: null, to: text.slice(0, 120) }]
    });

    res.status(201).json({ note: firma.notes.id(nowa._id) });
  } catch (err) {
    console.error('[companies] addNote:', err);
    res.status(500).json({ message: 'Nie udało się dodać notatki.' });
  }
};

/** DELETE /api/companies/:id/notes/:noteId */
exports.deleteNote = async (req, res) => {
  try {
    const { id, noteId } = req.params;
    if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(noteId)) {
      return res.status(400).json({ message: 'Nieprawidłowy identyfikator.' });
    }

    const firma = await Placowka.findById(id);
    if (!firma) return res.status(404).json({ message: 'Firma nie została znaleziona.' });

    const notatka = firma.notes.id(noteId);
    if (!notatka) return res.status(404).json({ message: 'Notatka nie została znaleziona.' });

    // Handlowiec kasuje wylacznie wlasne notatki; administrator dowolne.
    // Bez tego jeden handlowiec moglby usuwac ustalenia innego.
    // Bez `?.` na equals: notatka bez autora ma rzucic blad, a nie cicho
    // przejsc przez kontrole wlasnosci.
    const wlasna = !!notatka.author && notatka.author.equals(req.user.id);
    if (req.user.role !== 'administrator' && !wlasna) {
      return res.status(403).json({ message: 'Możesz usuwać wyłącznie własne notatki.' });
    }

    notatka.deleteOne();
    await firma.save();

    logActivity({
      req, action: 'note_delete', entityType: 'Placowka',
      entityId: firma._id, entityLabel: firma.name,
      changes: [{ field: 'notes', from: notatka.text.slice(0, 120), to: null }]
    });

    res.json({ message: 'Notatka została usunięta.' });
  } catch (err) {
    console.error('[companies] deleteNote:', err);
    res.status(500).json({ message: 'Nie udało się usunąć notatki.' });
  }
};

/**
 * GET /api/activity
 * Historia aktywnosci - punkt 7 wymagan. Filtry: encja, autor, typ akcji.
 */
exports.listActivity = async (req, res) => {
  try {
    const { entityType, entityId, actor, action, limit = 50, page = 1 } = req.query;

    const filtr = {};
    if (entityType) filtr.entityType = entityType;
    if (entityId && mongoose.isValidObjectId(entityId)) filtr.entityId = entityId;
    if (actor && mongoose.isValidObjectId(actor)) filtr.actor = actor;
    if (action) filtr.action = action;

    // Twardy sufit na limit - bez niego ?limit=100000 wciaga cala kolekcje.
    const naStrone = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
    const strona = Math.max(parseInt(page, 10) || 1, 1);

    const [wpisy, total] = await Promise.all([
      AuditLog.find(filtr)
        .sort({ createdAt: -1 })
        .skip((strona - 1) * naStrone)
        .limit(naStrone)
        .populate('actor', 'firstName lastName email role'),
      AuditLog.countDocuments(filtr)
    ]);

    res.json({ activity: wpisy, total, page: strona, pageSize: naStrone });
  } catch (err) {
    console.error('[companies] listActivity:', err);
    res.status(500).json({ message: 'Nie udało się pobrać historii aktywności.' });
  }
};
