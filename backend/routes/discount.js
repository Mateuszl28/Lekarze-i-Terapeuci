const express = require('express');
const { auth, optionalAuth, isAdministrator, isSalesOrAdmin } = require('../middlewares/authMiddleware');
const DiscountCode = require('../models/DiscountCode');
const { logActivity, policzZmiany } = require('../services/auditService');
const { wymagaAkceptacji } = require('../services/discountService');

const router = express.Router();

// Pola kodu rabatowego, ktorych zmiany trafiaja do historii aktywnosci.
// Bialalista - `redemptions` i `usageCount` sa pomijane celowo: to dane
// narastajace, ktore zasmiecalyby log przy kazdym uzyciu kodu.
const POLA_KODU = ['code', 'type', 'value', 'usageType', 'maxUses', 'validFrom',
  'validUntil', 'maxDiscountAmount', 'minOrderAmount', 'isActive',
  'assignedToUser', 'assignedToEmail', 'placowka', 'salesOwner'];

router.get('/', auth, isSalesOrAdmin, async (req, res) => {
  try {
    // Handlowiec widzi kody, ktore sam utworzyl ORAZ te, ktore administrator
    // wystawil i przypisal mu jako wlascicielowi (salesOwner). Wczesniej byl tu
    // sam `createdBy`, wiec kod wydany handlowcowi przez administratora nie
    // pojawial sie u niego w panelu.
    const filtr = req.user.role === 'administrator'
      ? {}
      : { $or: [{ createdBy: req.user.id }, { salesOwner: req.user.id }] };
    // Kody influencerow maja wlasna zakladke - tu ich nie pokazujemy.
    // `null` w Mongo obejmuje tez dokumenty bez tego pola (starsze kody).
    filtr.influencerName = null;
    const discounts = await DiscountCode.find(filtr).sort({ createdAt: -1 });
    res.json({ success: true, data: discounts });
  } catch (error) {
    console.error('Error fetching discounts:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

/**
 * Skladanie dokumentu rabatu ze wspolnych pol.
 *
 * Uwaga na `?? null` zamiast `|| null` przy maxUses - zero jest wartoscia falsy,
 * wiec poprzednia wersja zamieniala limit "0 uzyc" na "bez limitu".
 *
 * Rabaty kwotowe przyjmujemy z panelu w zlotowkach (tak mysli handlowiec),
 * a przechowujemy w groszach, zeby uniknac arytmetyki zmiennoprzecinkowej.
 */
async function buildDiscountPayload(body, adminId, opcje = {}) {
  const {
    code, type, value, maxUses, isActive,
    usageType, assignedToEmail, validFrom, validUntil,
    maxDiscountAmount, minOrderAmount, salesOwner
  } = body;

  const payload = {
    type,
    value: type === 'amount' ? Math.round(Number(value) * 100) : Number(value),
    maxUses: maxUses === '' || maxUses === undefined ? null : (maxUses ?? null),
    isActive: isActive !== undefined ? isActive : true,
    usageType: usageType || 'multi',
    createdBy: adminId || null,
  };

  if (code) payload.code = String(code).toUpperCase().trim();

  // Rabat imienny. Jesli podany adres nalezy do istniejacego konta, wiazemy kod
  // takze z tym kontem - dzieki temu dziala niezaleznie od adresu podanego w formularzu.
  if (assignedToEmail) {
    const email = String(assignedToEmail).toLowerCase().trim();
    payload.assignedToEmail = email;
    const User = require('../models/User');
    const user = await User.findOne({ email });
    payload.assignedToUser = user ? user._id : null;
  } else {
    payload.assignedToEmail = null;
    payload.assignedToUser = null;
  }

  // Wlasciciel kodu (handlowiec). Ustawia go WYLACZNIE administrator - handlowiec
  // nie moze przepisac kodu komus innemu ani sobie. Kod zalozony przez handlowca
  // dostaje go automatycznie, zeby wlasnosc byla zapisana wprost, a nie wnioskowana
  // z `createdBy`.
  if (opcje.isAdmin) {
    if (salesOwner === '' || salesOwner === null) {
      payload.salesOwner = null;
    } else if (salesOwner !== undefined) {
      const User = require('../models/User');
      const handlowiec = await User.findById(salesOwner).select('_id role');
      if (!handlowiec) {
        const e = new Error('Wskazany handlowiec nie istnieje.'); e.status = 400; throw e;
      }
      if (handlowiec.role !== 'sales') {
        const e = new Error('Właścicielem kodu może być wyłącznie konto handlowca.'); e.status = 400; throw e;
      }
      payload.salesOwner = handlowiec._id;
    }
  } else if (opcje.nowy) {
    payload.salesOwner = opcje.actorId || null;
  }

  if (validFrom) payload.validFrom = new Date(validFrom);
  if (validUntil) payload.validUntil = new Date(validUntil);
  else if (validUntil === '') payload.validUntil = null;

  payload.maxDiscountAmount = maxDiscountAmount ? Math.round(Number(maxDiscountAmount) * 100) : null;
  payload.minOrderAmount = minOrderAmount ? Math.round(Number(minOrderAmount) * 100) : 0;

  return payload;
}

router.post('/', auth, isSalesOrAdmin, async (req, res) => {
  try {
    const { code, type, value } = req.body;

    if (!code || !type || value === undefined || value === '') {
      return res.status(400).json({ success: false, message: 'Kod, typ i wartość są wymagane.' });
    }

    const isAdmin = req.user.role === 'administrator';
    const payload = await buildDiscountPayload(req.body, req.user?.id, {
      isAdmin, actorId: req.user?.id, nowy: true
    });
    // Kod handlowca czeka na zatwierdzenie admina TYLKO gdy obieg akceptacji jest
    // wlaczony (DISCOUNT_REQUIRE_APPROVAL=true). Domyslnie kod dziala od razu -
    // patrz komentarz w services/discountService.js.
    payload.approved = isAdmin || !wymagaAkceptacji();
    const discount = new DiscountCode(payload);
    await discount.save();

    logActivity({
      req, action: 'create', entityType: 'DiscountCode',
      entityId: discount._id, entityLabel: discount.code,
      changes: POLA_KODU
        .filter(p => discount[p] !== undefined && discount[p] !== null)
        .map(p => ({ field: p, from: null, to: String(discount[p]) }))
    });

    res.status(201).json({ success: true, data: discount });
  } catch (error) {
    // Duplikat kodu wychodzi jako blad unikalnosci indeksu - wczesniej wpadal
    // do ogolnego catch i wracal jako 500 zamiast czytelnego komunikatu.
    // Blad walidacji wlasciciela kodu niesie wlasny status - inaczej wpadlby
    // do ogolnego catch i wrocil jako 500 zamiast czytelnego komunikatu.
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    if (error.code === 11000) {
      return res.status(400).json({ success: false, message: 'Kod o tej nazwie już istnieje.' });
    }
    if (error.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return res.status(400).json({ success: false, message: first?.message || 'Nieprawidłowe dane rabatu.' });
    }
    console.error('Error creating discount:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

router.post('/bulk', auth, isSalesOrAdmin, async (req, res) => {
  try {
    const { prefix, count, type, value } = req.body;
    const n = parseInt(count, 10);

    if (!n || n < 1 || n > 1000) {
      return res.status(400).json({ success: false, message: 'Liczba kodów musi mieścić się w zakresie 1-1000.' });
    }
    if (!type || value === undefined || value === '') {
      return res.status(400).json({ success: false, message: 'Typ i wartość rabatu są wymagane.' });
    }

    const isAdmin = req.user.role === 'administrator';
    const base = await buildDiscountPayload(req.body, req.user?.id, {
      isAdmin, actorId: req.user?.id, nowy: true
    });
    // Kody masowe sa z zalozenia anonimowe - przypisanie imienne nie ma tu sensu.
    // Wlasciciela (salesOwner) natomiast ZACHOWUJEMY: cala pula ma nalezec do
    // wskazanego handlowca, a to nie ogranicza, kto moze kodow uzyc.
    delete base.code;
    base.assignedToEmail = null;
    base.assignedToUser = null;
    base.approved = isAdmin || !wymagaAkceptacji(); // pula czeka tylko przy wlaczonym obiegu

    const safePrefix = (prefix || 'KOD').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'KOD';

    // Losowosc z crypto, nie z Math.random(). Kody rabatowe maja wartosc pieniezna,
    // a Math.random() jest przewidywalny - dalo sie zgadywac kolejne kody.
    // Alfabet bez znakow mylacych sie przy przepisywaniu (0/O, 1/I/L).
    const crypto = require('crypto');
    const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const randomCode = (len = 8) => {
      const bytes = crypto.randomBytes(len);
      let out = '';
      for (let i = 0; i < len; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
      return out;
    };

    const candidates = new Set();
    // Generujemy z zapasem, bo czesc kodow moze kolidowac z juz istniejacymi.
    let guard = 0;
    while (candidates.size < n && guard < n * 20) {
      candidates.add(`${safePrefix}-${randomCode()}`);
      guard++;
    }

    // Jedno zapytanie zamiast findOne w petli (wczesniej N zapytan do bazy na N kodow).
    const existing = await DiscountCode.find({ code: { $in: [...candidates] } }, { code: 1 }).lean();
    const taken = new Set(existing.map(e => e.code));
    const fresh = [...candidates].filter(c => !taken.has(c)).slice(0, n);

    if (fresh.length === 0) {
      return res.status(500).json({ success: false, message: 'Nie udało się wygenerować unikalnych kodów.' });
    }

    const inserted = await DiscountCode.insertMany(
      fresh.map(code => ({ ...base, code })),
      { ordered: false }
    );

    // Jesli wygenerowano mniej niz zamowiono, mowimy o tym wprost - wczesniej
    // roznica byla przemilczana i panel pokazywal po prostu krotsza liste.
    const message = inserted.length < n
      ? `Wygenerowano ${inserted.length} z ${n} kodów (pozostałe kolidowały z istniejącymi).`
      : `Wygenerowano ${inserted.length} kodów.`;

    res.status(201).json({ success: true, data: inserted, message });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    if (error.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return res.status(400).json({ success: false, message: first?.message || 'Nieprawidłowe dane rabatu.' });
    }
    console.error('Error creating bulk discounts:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

router.put('/:id', auth, isSalesOrAdmin, async (req, res) => {
  try {
    const existing = await DiscountCode.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Nie znaleziono kodu rabatowego.' });
    }

    // Handlowiec zarzadza tylko wlasna pula - moze edytowac kody, ktore sam utworzyl.
    if (req.user.role !== 'administrator' && String(existing.createdBy) !== String(req.user.id)) {
      return res.status(403).json({ success: false, message: 'Możesz edytować tylko własne kody.' });
    }

    // Szybkie przelaczenie aktywnosci bez przesylania calego formularza.
    if (Object.keys(req.body).length === 1 && req.body.isActive !== undefined) {
      const bylo = existing.isActive;
      existing.isActive = req.body.isActive;
      await existing.save();

      if (bylo !== existing.isActive) {
        logActivity({
          req, action: 'update', entityType: 'DiscountCode',
          entityId: existing._id, entityLabel: existing.code,
          changes: [{ field: 'isActive', from: String(bylo), to: String(existing.isActive) }]
        });
      }
      return res.json({ success: true, data: existing });
    }

    // Szybkie zatwierdzenie/cofniecie zatwierdzenia kodu - tylko administrator.
    if (Object.keys(req.body).length === 1 && req.body.approved !== undefined) {
      if (req.user.role !== 'administrator') {
        return res.status(403).json({ success: false, message: 'Zatwierdzać kody może tylko administrator.' });
      }
      const bylo = existing.approved;
      existing.approved = req.body.approved;
      await existing.save();
      if (bylo !== existing.approved) {
        logActivity({
          req, action: 'update', entityType: 'DiscountCode',
          entityId: existing._id, entityLabel: existing.code,
          changes: [{ field: 'approved', from: String(bylo), to: String(existing.approved) }]
        });
      }
      return res.json({ success: true, data: existing });
    }

    const przed = existing.toObject();

    // Typ rabatu wplywa na interpretacje `value` (procent vs grosze), wiec
    // przy przeliczaniu bierzemy typ docelowy, a nie ten zapisany wczesniej.
    // `nowy` celowo nie jest ustawiane: przy edycji nie nadpisujemy wlasciciela
    // domyslna wartoscia. Zmienic go moze wylacznie administrator, jawnie.
    const payload = await buildDiscountPayload(
      { ...req.body, type: req.body.type || existing.type },
      existing.createdBy,
      { isAdmin: req.user.role === 'administrator', actorId: req.user?.id }
    );

    // Licznika uzyc i historii wykorzystan nie nadpisujemy - to dane historyczne.
    delete payload.createdBy;

    Object.assign(existing, payload);
    await existing.save();

    const zmiany = policzZmiany(przed, existing.toObject(), POLA_KODU);
    if (zmiany.length) {
      logActivity({
        req, action: 'update', entityType: 'DiscountCode',
        entityId: existing._id, entityLabel: existing.code, changes: zmiany
      });
    }

    res.json({ success: true, data: existing });
  } catch (error) {
    // Blad walidacji wlasciciela kodu niesie wlasny status - inaczej wpadlby
    // do ogolnego catch i wrocil jako 500 zamiast czytelnego komunikatu.
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    if (error.code === 11000) {
      return res.status(400).json({ success: false, message: 'Kod o tej nazwie już istnieje.' });
    }
    if (error.name === 'ValidationError') {
      const first = Object.values(error.errors)[0];
      return res.status(400).json({ success: false, message: first?.message || 'Nieprawidłowe dane rabatu.' });
    }
    console.error('Error updating discount:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

router.delete('/:id', auth, isAdministrator, async (req, res) => {
  try {
    const discount = await DiscountCode.findById(req.params.id);
    if (!discount) {
      return res.status(404).json({ success: false, message: 'Nie znaleziono kodu rabatowego.' });
    }

    // Kod, ktory byl uzyty, jest czescia historii rozliczen - usuniecie go zerwaloby
    // powiazanie z zamowieniami, w ktorych wystapil. W takim wypadku dezaktywujemy.
    if (discount.usageCount > 0) {
      return res.status(409).json({
        success: false,
        message: `Ten kod został już wykorzystany (${discount.usageCount} raz(y)), więc nie można go usunąć. Dezaktywuj go, aby przestał działać.`
      });
    }

    await discount.deleteOne();

    logActivity({
      req, action: 'delete', entityType: 'DiscountCode',
      entityId: discount._id, entityLabel: discount.code,
      changes: [{ field: 'code', from: discount.code, to: null }]
    });

    res.json({ success: true, message: 'Kod rabatowy został usunięty.' });
  } catch (error) {
    console.error('Error deleting discount:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Walidacja kodu przed zlozeniem zamowienia.
//
// Zwraca kwoty wyliczone przez serwer, zeby formularz nie liczyl rabatu samodzielnie.
// Wczesniej front liczyl cene po swojemu i wysylal ja razem z kodem, a backend
// odejmowal rabat drugi raz - kod 50% dawal w efekcie 75% upustu.
router.get('/validate/:code', optionalAuth, async (req, res) => {
  try {
    const { getServicePrice } = require('../services/pricing');
    const { applyDiscount } = require('../services/discountService');

    // Cena bazowa zawsze z cennika serwerowego, na podstawie nazwy uslugi.
    const baseAmount = getServicePrice(req.query.serviceType).amount;

    const result = await applyDiscount(req.params.code, baseAmount, {
      userId: req.user?.id || null,
      email: req.query.email || null
    });

    if (!result.ok) {
      return res.status(400).json({ success: false, message: result.message });
    }

    res.json({
      success: true,
      data: {
        code: result.code,
        type: result.type,
        value: result.value,
        baseAmount: result.baseAmount,
        discountAmount: result.discountAmount,
        finalAmount: result.finalAmount
      }
    });
  } catch (error) {
    console.error('Error validating discount:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

module.exports = router;
