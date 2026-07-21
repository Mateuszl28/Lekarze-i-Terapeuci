const DiscountCode = require('../models/DiscountCode');

// Logika rabatow byla wczesniej skopiowana w trzech miejscach (routes/discount.js
// oraz dwa razy w patientController.js) i w kazdym miejscu troche inna. Tutaj jest
// jedna implementacja, z ktorej korzysta zarowno walidacja w formularzu, jak i checkout.

/**
 * Sprawdza kod i wylicza cene koncowa. NIE zuzywa kodu.
 *
 * Zuzycie jest rejestrowane dopiero po potwierdzeniu platnosci (redeemDiscount),
 * bo wczesniej licznik rosl w momencie utworzenia sesji platnosci - porzucona
 * platnosc bezpowrotnie palila kod jednorazowy.
 *
 * @param {string} rawCode      kod wpisany przez uzytkownika
 * @param {number} baseAmount   cena bazowa w groszach (z cennika serwerowego)
 * @param {object} ctx          { userId, email } - do rabatow imiennych
 */
async function applyDiscount(rawCode, baseAmount, ctx = {}) {
  if (!rawCode || typeof rawCode !== 'string') {
    return { ok: false, message: 'Nie podano kodu rabatowego.' };
  }

  const code = rawCode.trim().toUpperCase();
  const discount = await DiscountCode.findOne({ code });

  if (!discount) {
    return { ok: false, message: 'Podany kod rabatowy nie istnieje.' };
  }
  if (!discount.isActive) {
    return { ok: false, message: 'Ten kod rabatowy jest nieaktywny.' };
  }

  const now = new Date();
  if (discount.validFrom && now < discount.validFrom) {
    return { ok: false, message: 'Ten kod rabatowy nie jest jeszcze aktywny.' };
  }
  if (discount.validUntil && now > discount.validUntil) {
    return { ok: false, message: 'Ten kod rabatowy stracił ważność.' };
  }

  // Rabat imienny - sprawdzamy, czy nalezy do osoby skladajacej zamowienie.
  if (discount.assignedToUser) {
    if (!ctx.userId || String(discount.assignedToUser) !== String(ctx.userId)) {
      return { ok: false, message: 'Ten kod rabatowy jest przypisany do innego konta.' };
    }
  }
  if (discount.assignedToEmail) {
    const email = (ctx.email || '').trim().toLowerCase();
    if (!email || email !== discount.assignedToEmail) {
      return { ok: false, message: 'Ten kod rabatowy jest przypisany do innego adresu e-mail.' };
    }
  }

  // Limity uzycia.
  const effectiveMaxUses = discount.usageType === 'single' ? 1 : (discount.maxUses ?? null);
  if (effectiveMaxUses !== null && discount.usageCount >= effectiveMaxUses) {
    return { ok: false, message: 'Ten kod rabatowy został już wykorzystany.' };
  }
  if (discount.usageType === 'per_user_single') {
    const already = (discount.redemptions || []).some(r =>
      (ctx.userId && String(r.user) === String(ctx.userId)) ||
      (ctx.email && r.email && r.email.toLowerCase() === ctx.email.trim().toLowerCase())
    );
    if (already) {
      return { ok: false, message: 'Ten kod rabatowy został już przez Ciebie wykorzystany.' };
    }
  }

  if (discount.minOrderAmount && baseAmount < discount.minOrderAmount) {
    return {
      ok: false,
      message: `Ten kod obowiązuje przy zamówieniach od ${(discount.minOrderAmount / 100).toFixed(2)} zł.`
    };
  }

  // Wyliczenie kwoty rabatu. Obie galezie zaokraglamy do pelnych groszy -
  // wczesniej galaz kwotowa nie byla zaokraglana, przez co arytmetyka
  // zmiennoprzecinkowa potrafila wyprodukowac 1999.0000000000002 grosza.
  let discountAmount;
  if (discount.type === 'percentage') {
    discountAmount = Math.round(baseAmount * (discount.value / 100));
    if (discount.maxDiscountAmount !== null && discount.maxDiscountAmount !== undefined) {
      discountAmount = Math.min(discountAmount, discount.maxDiscountAmount);
    }
  } else {
    discountAmount = Math.round(discount.value);
  }

  discountAmount = Math.min(discountAmount, baseAmount);
  const finalAmount = Math.max(0, baseAmount - discountAmount);

  return {
    ok: true,
    code: discount.code,
    discountId: discount._id,
    type: discount.type,
    value: discount.value,
    baseAmount,
    discountAmount,
    finalAmount
  };
}

/**
 * Rejestruje faktyczne wykorzystanie kodu. Wolane po potwierdzeniu platnosci.
 *
 * Inkrementacja jest warunkowa i atomowa ($inc w jednym findOneAndUpdate z warunkiem
 * na usageCount). Poprzednia wersja robila odczyt, modyfikacje w JS i zapis, wiec dwa
 * rownolegle zadania mogly obie przejsc kontrole limitu i uzyc kodu jednorazowego dwa razy.
 */
async function redeemDiscount(code, { userId, email, submissionId, amountOff }) {
  if (!code) return false;

  const discount = await DiscountCode.findOne({ code: code.trim().toUpperCase() });
  if (!discount) return false;

  const effectiveMaxUses = discount.usageType === 'single' ? 1 : (discount.maxUses ?? null);

  const query = { _id: discount._id };
  if (effectiveMaxUses !== null) {
    query.usageCount = { $lt: effectiveMaxUses };
  }

  // Tryb "raz na osobe" sprawdzany byl tylko przy walidacji kodu w formularzu.
  // Dwa rownolegle zamowienia tej samej osoby przechodzily wiec obie kontrole
  // i zapisywaly dwa wykorzystania. Warunek musi byc czescia zapytania.
  if (discount.usageType === 'per_user_single') {
    const warunki = [];
    if (userId) warunki.push({ 'redemptions.user': userId });
    if (email) warunki.push({ 'redemptions.email': String(email).toLowerCase().trim() });
    if (warunki.length) query.$nor = warunki;
  }

  const updated = await DiscountCode.findOneAndUpdate(
    query,
    {
      $inc: { usageCount: 1 },
      $push: {
        redemptions: {
          user: userId || null,
          email: email || null,
          submission: submissionId || null,
          amountOff: amountOff || 0,
          redeemedAt: new Date()
        }
      }
    },
    { new: true }
  );

  if (!updated) {
    // Kod wyczerpal sie miedzy walidacja a platnoscia. Platnosc juz przeszla,
    // wiec nie cofamy zamowienia - odnotowujemy do wyjasnienia.
    console.warn(`Discount ${code} exhausted between validation and payment (submission ${submissionId})`);
    return false;
  }
  return true;
}

module.exports = { applyDiscount, redeemDiscount };
