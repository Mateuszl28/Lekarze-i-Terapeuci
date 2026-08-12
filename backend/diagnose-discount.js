/**
 * Diagnostyka naliczania kodow rabatowych.
 *
 *   node diagnose-discount.js            # 20 ostatnich zamowien z kodem
 *   node diagnose-discount.js KOD123     # tylko wskazany kod
 *
 * Odpowiada na pytanie "dlaczego uzycie kodu sie nie naliczylo", pokazujac dla
 * kazdego zamowienia z kodem: status platnosci, czy istnieje dokument
 * DiscountCode o tej nazwie oraz czy zamowienie jest odnotowane w `redemptions`.
 * Skrypt tylko czyta - niczego nie zmienia.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const PatientSubmission = require('./models/PatientSubmission');
const DiscountCode = require('./models/DiscountCode');
const User = require('./models/User');

const zl = (g) => `${((g || 0) / 100).toFixed(2)} zł`;

async function main() {
  const filtrKodu = process.argv[2] ? String(process.argv[2]).toUpperCase().trim() : null;

  if (!process.env.MONGODB_URI) {
    console.error('Brak MONGODB_URI - uruchom w katalogu backend z wypelnionym .env');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);

  const zapytanie = filtrKodu ? { discountCode: filtrKodu } : { discountCode: { $ne: null } };
  const zgloszenia = await PatientSubmission.find(zapytanie)
    .select('orderNumber discountCode paymentStatus paidAt submittedAt finalAmount discountAmount')
    .sort({ submittedAt: -1 })
    .limit(filtrKodu ? 100 : 20)
    .lean();

  if (!zgloszenia.length) {
    console.log('Brak zamowien z kodem rabatowym' + (filtrKodu ? ` "${filtrKodu}"` : '') + '.');
    console.log('=> Kod nie dotarl do zamowienia. Sprawdz, czy formularz wysyla pole discountCode.');
    return;
  }

  // Kody uzyte w tych zamowieniach - pobieramy raz.
  const nazwy = [...new Set(zgloszenia.map(z => z.discountCode))];
  const kody = await DiscountCode.find({ code: { $in: nazwy } })
    .select('code usageCount usageType maxUses isActive approved redemptions placowka createdBy')
    .lean();
  const wgNazwy = Object.fromEntries(kody.map(k => [k.code, k]));

  // Kody polecajace (User.referralCode) - nie maja dokumentu DiscountCode.
  const brakujace = nazwy.filter(n => !wgNazwy[n]);
  const polecajacy = brakujace.length
    ? await User.find({ referralCode: { $in: brakujace } }).select('referralCode email').lean()
    : [];
  const wgPolecenia = Object.fromEntries(polecajacy.map(u => [u.referralCode, u.email]));

  console.log(`\nZamowienia z kodem rabatowym (${zgloszenia.length}):\n`);
  const problemy = [];

  for (const z of zgloszenia) {
    const kod = wgNazwy[z.discountCode];
    const oplacone = z.paymentStatus === 'paid';
    const odnotowane = kod
      ? (kod.redemptions || []).some(r => String(r.submission) === String(z._id))
      : false;

    console.log(`  ${z.orderNumber || z._id}`);
    console.log(`    kod:        ${z.discountCode}${kod ? '' : (wgPolecenia[z.discountCode] ? '  << KOD POLECAJACY, nie kod rabatowy' : '  << BRAK takiego kodu w bazie')}`);
    console.log(`    platnosc:   ${z.paymentStatus}${z.paidAt ? ` (${z.paidAt.toISOString()})` : ''}`);
    console.log(`    kwota:      ${zl(z.finalAmount)} (rabat ${zl(z.discountAmount)})`);
    if (kod) {
      const limit = kod.usageType === 'single' ? 1 : (kod.maxUses ?? null);
      console.log(`    licznik:    ${kod.usageCount}/${limit ?? '∞'}  aktywny=${kod.isActive} zatwierdzony=${kod.approved}`);
      console.log(`    w historii: ${odnotowane ? 'TAK' : 'NIE'}`);
    }
    console.log('');

    if (!oplacone) {
      problemy.push(`${z.orderNumber}: status "${z.paymentStatus}", nie "paid" - uzycie nalicza sie dopiero po potwierdzeniu platnosci przez webhook bramki.`);
    } else if (!kod) {
      problemy.push(wgPolecenia[z.discountCode]
        ? `${z.orderNumber}: uzyto kodu POLECAJACEGO (${wgPolecenia[z.discountCode]}) - taki kod nie ma licznika uzyc, bo nie jest kodem rabatowym.`
        : `${z.orderNumber}: kod "${z.discountCode}" nie istnieje juz w kolekcji DiscountCode (usuniety?).`);
    } else if (!odnotowane) {
      problemy.push(`${z.orderNumber}: zamowienie OPLACONE, kod istnieje, ale brak wpisu w redemptions - to blad naliczania, sprawdz logi "Discount redemption failed" / "exhausted between validation and payment".`);
    }
  }

  console.log('---');
  if (!problemy.length) {
    console.log('Wszystkie oplacone zamowienia maja poprawnie naliczone uzycie kodu.');
  } else {
    console.log(`Znalezione problemy (${problemy.length}):\n`);
    for (const p of problemy) console.log(`  - ${p}`);
  }

  // Podsumowanie po stronie kodow.
  console.log('\nStan kodow uzytych w powyzszych zamowieniach:');
  for (const k of kody) {
    const oplaconeZKodem = zgloszenia.filter(z => z.discountCode === k.code && z.paymentStatus === 'paid').length;
    const zgodne = k.usageCount === oplaconeZKodem;
    console.log(`  ${k.code}: usageCount=${k.usageCount}, oplaconych zamowien=${oplaconeZKodem} ${zgodne ? 'OK' : '<< ROZJAZD'}`);
  }
}

main()
  .catch(err => { console.error('Blad diagnostyki:', err); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
