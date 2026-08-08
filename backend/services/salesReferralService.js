const DiscountCode = require('../models/DiscountCode');
const SalesMember = require('../models/SalesMember');

/**
 * Kod handlowca podawany przy rejestracji.
 *
 * Kodem handlowca jest po prostu jego kod rabatowy z panelu - ten sam, ktory
 * rozdaje klientom. Dzieki temu nie ma drugiego rodzaju kodu do zarzadzania,
 * a wartosc rabatu (np. 10%) ustawia sam handlowiec przy tworzeniu kodu.
 *
 * Kod robi dwie rzeczy zaleznie od tego, kto sie rejestruje:
 *   placowka      -> zostaje przypisana do handlowca (Placowka.acquiredBy),
 *   osoba prywatna-> zostaje przypisana do handlowca i dostaje jego rabat
 *                    podstawiany automatycznie przy kazdym zamowieniu.
 *
 * Wlascicielem kodu jest `salesOwner`, a gdy go nie ustawiono - tworca kodu
 * (`createdBy`). Ta sama zasada rzadzi liczeniem obrotu, wiec zamowienia
 * pozyskanych klientow trafiaja do tego samego handlowca, do ktorego przypisany
 * jest klient - bez osobnej sciezki rozliczen.
 */

/**
 * @param {string} kod kod podany w formularzu rejestracji
 * @returns {Promise<{ok: boolean, message?: string, discount?, ownerUserId?, member?}>}
 */
async function resolveSalesCode(kod) {
  if (!kod || !String(kod).trim()) return { ok: false, message: 'Nie podano kodu.' };

  const kodNorm = String(kod).trim().toUpperCase();
  const discount = await DiscountCode.findOne({ code: kodNorm })
    .select('code type value isActive approved validFrom validUntil salesOwner createdBy influencerName');

  if (!discount) return { ok: false, message: 'Podany kod handlowca nie istnieje.' };

  // Kody influencerow rozliczaja sie osobno (influencerController) i nie naleza
  // do struktury handlowej - nie moga przypisywac klientow ani placowek.
  if (discount.influencerName) {
    return { ok: false, message: 'Ten kod nie jest kodem handlowca.' };
  }
  if (!discount.isActive) return { ok: false, message: 'Ten kod jest nieaktywny.' };
  if (discount.approved === false) {
    return { ok: false, message: 'Ten kod nie został jeszcze zatwierdzony przez administratora.' };
  }

  const teraz = new Date();
  if (discount.validFrom && teraz < discount.validFrom) {
    return { ok: false, message: 'Ten kod nie jest jeszcze aktywny.' };
  }
  if (discount.validUntil && teraz > discount.validUntil) {
    return { ok: false, message: 'Ten kod stracił ważność.' };
  }

  const ownerUserId = discount.salesOwner || discount.createdBy;
  if (!ownerUserId) return { ok: false, message: 'Ten kod nie jest przypisany do handlowca.' };

  // Kod musi nalezec do kogos, kto faktycznie jest w strukturze handlowej -
  // inaczej "przypisanie do handlowca" nie mialoby do czego prowadzic.
  const member = await SalesMember.findOne({ user: ownerUserId }).select('_id level isActive');
  if (!member) return { ok: false, message: 'Ten kod nie jest przypisany do handlowca.' };

  return { ok: true, discount, ownerUserId, member };
}

module.exports = { resolveSalesCode };
