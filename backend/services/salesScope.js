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

  const codes = placowkaIds.length
    ? (await DiscountCode.find({ placowka: { $in: placowkaIds } }).select('code').lean()).map(c => c.code)
    : [];

  return { member: me, memberIds, placowkaIds, codes };
}

module.exports = { salesScope };
