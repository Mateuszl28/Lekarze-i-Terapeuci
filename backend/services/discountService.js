const DiscountCode = require('../models/DiscountCode');

// Zniżka dla osoby korzystającej z kodu/linku polecającego. Kod polecający
// (User.referralCode) dziala w kasie jak wielokrotny kod procentowy - polecony
// dostaje ten rabat, a polecajacy osobno punkty (po oplaceniu, przez referredBy).
const REFERRAL_DISCOUNT_PERCENT = parseInt(process.env.REFERRAL_DISCOUNT_PERCENT, 10) || 10;

// Czy kod handlowca wymaga akceptacji administratora, zanim zadziała w kasie.
// Czytane przy każdym wywołaniu, nie raz przy starcie - dzięki temu przełączenie
// nie wymaga restartu procesu.
const wymagaAkceptacji = () =>
  String(process.env.DISCOUNT_REQUIRE_APPROVAL || '').toLowerCase() === 'true';

// Sprawdza, czy podany kod to czyjs kod polecajacy i - jesli tak - zwraca rabat
// procentowy. Zwraca null, gdy to nie kod polecajacy (wtedy leci dalej "nie istnieje").
async function referralDiscount(code, baseAmount, ctx) {
  const User = require('../models/User');
  const owner = await User.findOne({ referralCode: code }).select('_id');
  if (!owner) return null;

  // Wlasnego kodu polecajacego nie mozna uzyc na wlasne zamowienie.
  if (ctx.userId && String(owner._id) === String(ctx.userId)) {
    return { ok: false, message: 'Nie możesz użyć własnego kodu polecającego.' };
  }

  const discountAmount = Math.round(baseAmount * (REFERRAL_DISCOUNT_PERCENT / 100));
  const finalAmount = Math.max(0, baseAmount - discountAmount);
  return {
    ok: true,
    code,
    discountId: null,
    type: 'percentage',
    value: REFERRAL_DISCOUNT_PERCENT,
    baseAmount,
    discountAmount,
    finalAmount,
    isReferral: true
  };
}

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
    // Nie ma takiego kodu rabatowego - sprawdzamy jeszcze kody polecajace (10%).
    const ref = await referralDiscount(code, baseAmount, ctx);
    if (ref) return ref;
    return { ok: false, message: 'Podany kod rabatowy nie istnieje.' };
  }
  if (!discount.isActive) {
    return { ok: false, message: 'Ten kod rabatowy jest nieaktywny.' };
  }

  // Obieg akceptacji kodów handlowca jest domyślnie WYŁĄCZONY.
  //
  // Włączony domyślnie okazał się pułapką: kody zakładane przez handlowców
  // przestawały działać w checkoucie, a nikt nie wiedział dlaczego - komunikat
  // widział wyłącznie pacjent przy zamówieniu, nie autor kodu. Kto chce tej
  // kontroli, włącza ją świadomie przez DISCOUNT_REQUIRE_APPROVAL=true.
  if (wymagaAkceptacji() && discount.approved === false) {
    return { ok: false, message: 'Ten kod rabatowy nie został jeszcze zatwierdzony.' };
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
  if (!discount) {
    // Najczestszy przypadek: uzyto kodu POLECAJACEGO (User.referralCode), ktory
    // dziala jak rabat, ale nie ma dokumentu DiscountCode - wiec nie ma czego
    // naliczac. Wczesniej wychodzilo to bez sladu i wygladalo na zgubione uzycie.
    console.log(`Discount redemption: "${code}" nie jest kodem rabatowym (prawdopodobnie kod polecajacy) - brak licznika uzyc, submission ${submissionId}`);
    return false;
  }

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

module.exports = { applyDiscount, redeemDiscount, wymagaAkceptacji };
