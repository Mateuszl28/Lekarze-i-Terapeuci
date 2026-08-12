const SalesMember = require('../models/SalesMember');
const Placowka = require('../models/Placowka');
const DiscountCode = require('../models/DiscountCode');

// Zakres "sieci" handlowca do filtrowania danych panelu:
//  - przedstawiciel: on sam,
//  - dyrektor: on + wszyscy jego przedstawiciele.
// Zwraca ID czlonkow, ID placowek tej sieci i kody rabatowe przypisane do tych
// placowek (przez kody laczymy zamowienia z siecia handlowca). Gdy uzytkownik nie
// jest czlonkiem struktury - puste zakresy (nic nie zobaczy poza wlasnymi zerami).
async function salesScope(userId) {
  const me = await SalesMember.findOne({ user: userId }).select('_id level parent').lean();
  if (!me) return { member: null, memberIds: [], placowkaIds: [], codes: [] };

  let memberIds = [me._id];
  if (me.level === 'director') {
    const reps = await SalesMember.find({ parent: me._id }).select('_id').lean();
    memberIds = memberIds.concat(reps.map(r => r._id));
  }

  const placowki = await Placowka.find({ acquiredBy: { $in: memberIds } }).select('_id').lean();
  const placowkaIds = placowki.map(p => p._id);

  // Konta logowania czlonkow sieci - po nich znajdujemy kody wlasne handlowcow.
  const konta = await SalesMember.find({ _id: { $in: memberIds } }).select('user').lean();
  const userIds = konta.map(k => k.user).filter(Boolean);

  // Kody sieci to DWA zbiory, nie jeden:
  //  - kody przypisane do placowek tej sieci,
  //  - kody NALEZACE do handlowcow tej sieci (salesOwner albo, gdy go brak, createdBy).
  // Wczesniej brany byl tylko pierwszy zbior, wiec handlowiec widzial w panelu
  // prowizje z wlasnych kodow, ale nie widzial zamowien, ktore ja wygenerowaly.
  const warunki = [];
  if (placowkaIds.length) warunki.push({ placowka: { $in: placowkaIds } });
  if (userIds.length) {
    warunki.push({ salesOwner: { $in: userIds } });
    // `createdBy` tylko dla kodow bez jawnego wlasciciela - inaczej kod przepisany
    // innemu handlowcowi wracalby takze do tego, kto go zalozyl.
    warunki.push({ salesOwner: null, createdBy: { $in: userIds } });
  }

  const codes = warunki.length
    ? (await DiscountCode.find({ $or: warunki }).select('code salesOwner createdBy assignedToUser placowka').lean())
      // Kody z programu polecen (tworca = adresat) to wlasna znizka uzytkownika,
      // a nie sprzedaz - tak samo jak przy liczeniu obrotu.
      .filter(c => c.placowka || c.salesOwner ||
        !(c.assignedToUser && String(c.assignedToUser) === String(c.createdBy)))
      .map(c => c.code)
    : [];

  return { member: me, memberIds, placowkaIds, codes };
}

module.exports = { salesScope };
