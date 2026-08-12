const User = require('../models/User');
const PointsTransaction = require('../models/PointsTransaction');
const DiscountCode = require('../models/DiscountCode');

// --- Konfiguracja programu polecen (wartosci domyslne, nadpisywalne przez env) ---
//
// Model: polecajacy dostaje PROCENT od wartosci kazdego oplaconego zamowienia
// poleconego (nie punkty). Saldo trzymamy w GROSZACH w polu User.points (nazwa
// historyczna) - dla istniejacych kont points=0, wiec nie ma migracji. Saldo
// wymienia sie na kod znizkowy 1:1 (zlotowki -> kwota kodu).
//
// REFERRAL_PERCENT   - procent wartosci zamowienia dla polecajacego.
// MIN_REDEEM_GROSZE  - minimalna kwota (w groszach) do wymiany salda na kod.
const REFERRAL_PERCENT = parseInt(process.env.AFFILIATE_REFERRAL_PERCENT, 10) || 10;
const MIN_REDEEM_GROSZE = parseInt(process.env.AFFILIATE_MIN_REDEEM_GROSZE, 10) || 1000; // 10 zł
const CODE_VALID_DAYS = 90;

const config = { REFERRAL_PERCENT, MIN_REDEEM_GROSZE };

// Starsze konta powstaly przed programem i nie maja kodu - nadajemy go leniwie,
// gdy uzytkownik pierwszy raz wchodzi w panel polecen.
async function ensureReferralCode(user) {
  if (user.referralCode) return user.referralCode;
  user.referralCode = await User.generateUniqueReferralCode();
  await user.save();
  return user.referralCode;
}

// Naliczenie prowizji polecajacemu po oplaceniu zamowienia przez poleconego pacjenta.
// Wolane z markSubmissionPaid - miejsca idempotentnego, wiec jedno zamowienie
// nalicza dokladnie raz. Kwota = REFERRAL_PERCENT% wartosci zamowienia (finalAmount).
async function awardReferralPoints(submission) {
  try {
    if (!submission || !submission.userId || REFERRAL_PERCENT <= 0) return;

    const kwotaGrosze = Math.round((submission.finalAmount || 0) * REFERRAL_PERCENT / 100);
    if (kwotaGrosze <= 0) return;

    const patient = await User.findById(submission.userId).select('referredBy');
    if (!patient || !patient.referredBy) return;

    // Zabezpieczenie przed naliczaniem za samego siebie.
    if (String(patient.referredBy) === String(submission.userId)) return;

    // Atomowe podbicie salda (w groszach) - odporne na rownolegle zdarzenia bramki.
    const referrer = await User.findByIdAndUpdate(
      patient.referredBy,
      { $inc: { points: kwotaGrosze } },
      { new: true }
    ).select('points');
    if (!referrer) return;

    await PointsTransaction.create({
      user: referrer._id,
      delta: kwotaGrosze,
      balanceAfter: referrer.points,
      type: 'earn_referral',
      submission: submission._id,
      referredUser: submission.userId,
      note: `Polecenie: ${REFERRAL_PERCENT}% z zamówienia ${submission.orderNumber || submission._id} (+${(kwotaGrosze / 100).toFixed(2)} zł)`
    });

    console.log(`Program poleceń: +${(kwotaGrosze / 100).toFixed(2)} zł dla ${referrer._id} za zamówienie ${submission.orderNumber || submission._id}`);
  } catch (err) {
    // Blad programu polecen nie moze wywrocic finalizacji platnosci.
    console.error('awardReferralPoints error:', err.message);
  }
}

// Wymiana salda (w groszach) na jednorazowy kod znizkowy przypisany do uzytkownika.
// Saldo jest juz w zlotowkach, wiec kwota kodu = wymieniana kwota 1:1. Korzystamy
// z istniejacego mechanizmu kodow rabatowych - znizka dziala w checkoutcie bez zmian.
async function redeemPointsToDiscount(userId, amountGrosze) {
  const kwota = parseInt(amountGrosze, 10);
  if (!Number.isInteger(kwota) || kwota < MIN_REDEEM_GROSZE) {
    const err = new Error(`Minimalna kwota do wymiany to ${(MIN_REDEEM_GROSZE / 100).toFixed(2)} zł.`);
    err.status = 400;
    throw err;
  }

  // Atomowe pobranie srodkow: warunek points>=kwota gwarantuje, ze przy
  // rownoleglych probach nie zejdziemy ponizej zera.
  const user = await User.findOneAndUpdate(
    { _id: userId, points: { $gte: kwota } },
    { $inc: { points: -kwota } },
    { new: true }
  ).select('points referralCode');

  if (!user) {
    const err = new Error('Za mało środków do wymiany.');
    err.status = 400;
    throw err;
  }

  const wartoscGrosze = kwota; // saldo jest w groszach - kod ma te sama wartosc
  const validUntil = new Date(Date.now() + CODE_VALID_DAYS * 24 * 60 * 60 * 1000);

  // Unikalny kod znizkowy. Prefiks PKT-, zeby latwo odroznic kody z programu polecen.
  let discount = null;
  for (let proba = 0; proba < 8 && !discount; proba++) {
    const kod = 'PKT-' + User.randomCode(6);
    try {
      discount = await DiscountCode.create({
        code: kod,
        type: 'amount',
        value: wartoscGrosze,
        assignedToUser: user._id,
        usageType: 'single',
        maxUses: 1,
        validUntil,
        createdBy: user._id,
        isActive: true
      });
    } catch (e) {
      if (e.code === 11000) continue; // kolizja kodu - probujemy jeszcze raz
      // Zwrot srodkow, gdy nie udalo sie utworzyc kodu.
      await User.findByIdAndUpdate(user._id, { $inc: { points: kwota } });
      throw e;
    }
  }
  if (!discount) {
    await User.findByIdAndUpdate(user._id, { $inc: { points: kwota } });
    const err = new Error('Nie udało się wygenerować kodu. Spróbuj ponownie.');
    err.status = 500;
    throw err;
  }

  await PointsTransaction.create({
    user: user._id,
    delta: -kwota,
    balanceAfter: user.points,
    type: 'redeem',
    discountCode: discount._id,
    note: `Wymiana ${(kwota / 100).toFixed(2)} zł na kod ${discount.code}`
  });

  return {
    code: discount.code,
    valueGrosze: wartoscGrosze,
    valuePln: wartoscGrosze / 100,
    amountSpentGrosze: kwota,
    balance: user.points,
    validUntil
  };
}

// Podsumowanie dla panelu uzytkownika: kod, link, saldo, liczba polecen, historia.
async function getAffiliateSummary(user, frontendUrl) {
  const code = await ensureReferralCode(user);
  const [referredCount, transactions, earnedAgg] = await Promise.all([
    User.countDocuments({ referredBy: user._id }),
    PointsTransaction.find({ user: user._id }).sort({ createdAt: -1 }).limit(30).lean(),
    PointsTransaction.aggregate([
      { $match: { user: user._id, type: 'earn_referral' } },
      { $group: { _id: null, total: { $sum: '$delta' } } }
    ])
  ]);

  const base = (frontendUrl || process.env.FRONTEND_URL || 'https://lekarzeiterapeuci.pl').replace(/\/$/, '');
  const saldoGrosze = user.points || 0;
  const zarobioneGrosze = earnedAgg[0]?.total || 0;
  return {
    referralCode: code,
    referralLink: `${base}/?ref=${code}`,
    // Saldo i zarobki w groszach + zlotowkach (frontend uzywa *Pln).
    balanceGrosze: saldoGrosze,
    balancePln: saldoGrosze / 100,
    referralPercent: REFERRAL_PERCENT,
    minRedeemGrosze: MIN_REDEEM_GROSZE,
    minRedeemPln: MIN_REDEEM_GROSZE / 100,
    referredCount,
    totalEarnedGrosze: zarobioneGrosze,
    totalEarnedPln: zarobioneGrosze / 100,
    history: transactions.map(t => ({
      date: t.createdAt,
      delta: t.delta,
      deltaPln: t.delta / 100,
      balanceAfter: t.balanceAfter,
      balanceAfterPln: t.balanceAfter / 100,
      type: t.type,
      note: t.note
    }))
  };
}

// Ustalenie polecajacego na podstawie kodu podanego przy rejestracji.
// Zwraca _id polecajacego albo null (kod nieznany/nieaktywny/wlasny).
async function resolveReferrer(referralCode, newUserEmail) {
  if (!referralCode) return null;
  const kod = String(referralCode).trim().toUpperCase();
  if (!kod) return null;
  const referrer = await User.findOne({ referralCode: kod }).select('_id email');
  if (!referrer) return null;
  if (newUserEmail && referrer.email === String(newUserEmail).toLowerCase()) return null;
  return referrer._id;
}

module.exports = {
  config,
  ensureReferralCode,
  awardReferralPoints,
  redeemPointsToDiscount,
  getAffiliateSummary,
  resolveReferrer
};
