/**
 * Migracja do nowego modelu statusow platnosci i numerow zamowien.
 *
 * Uruchomienie:  node migrate-payment-statuses.js
 * Podglad zmian: node migrate-payment-statuses.js --dry-run
 *
 * Co robi:
 *  1. Mapuje stary slownik statusow na nowy:
 *       'unpaid' -> 'created'   (zgloszenie nigdy nieoplacone)
 *       'paid'   -> 'paid'      (bez zmian)
 *       'failed' -> 'failed'    (bez zmian; w praktyce nigdy nie byl zapisywany)
 *  2. Nadaje numery zamowien (orderNumber) rekordom, ktore ich nie maja.
 *
 * Bez punktu 1 kazda proba zapisu starego rekordu konczylaby sie bledem walidacji,
 * bo 'unpaid' nie nalezy juz do dozwolonych wartosci.
 */

require('dotenv').config();
const mongoose = require('mongoose');

const DRY_RUN = process.argv.includes('--dry-run');

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('BLAD: brak zmiennej MONGODB_URI.');
    process.exit(1);
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  console.log(`Polaczono z baza. Tryb: ${DRY_RUN ? 'PODGLAD (bez zapisu)' : 'ZAPIS'}`);

  // Pracujemy na surowej kolekcji, zeby ominac walidacje schematu -
  // stare wartosci sa wlasnie tym, co chcemy naprawic.
  const col = mongoose.connection.collection('patientsubmissions');

  const unpaidCount = await col.countDocuments({ paymentStatus: 'unpaid' });
  console.log(`Rekordy ze statusem 'unpaid' do przemapowania: ${unpaidCount}`);

  if (!DRY_RUN && unpaidCount > 0) {
    const r = await col.updateMany({ paymentStatus: 'unpaid' }, { $set: { paymentStatus: 'created' } });
    console.log(`  -> zaktualizowano: ${r.modifiedCount}`);
  }

  const missingStatus = await col.countDocuments({ paymentStatus: { $exists: false } });
  console.log(`Rekordy bez pola paymentStatus: ${missingStatus}`);
  if (!DRY_RUN && missingStatus > 0) {
    const r = await col.updateMany({ paymentStatus: { $exists: false } }, { $set: { paymentStatus: 'created' } });
    console.log(`  -> zaktualizowano: ${r.modifiedCount}`);
  }

  // Numery zamowien nadajemy sekwencyjnie wedlug daty zlozenia, zeby kolejnosc
  // numerow odpowiadala kolejnosci zamowien.
  const missingOrderNo = await col.countDocuments({ orderNumber: { $in: [null, ''] } });
  const missingOrderNoAbsent = await col.countDocuments({ orderNumber: { $exists: false } });
  const total = missingOrderNo + missingOrderNoAbsent;
  console.log(`Rekordy bez numeru zamowienia: ${total}`);

  if (!DRY_RUN && total > 0) {
    const cursor = col.find(
      { $or: [{ orderNumber: { $exists: false } }, { orderNumber: null }, { orderNumber: '' }] },
      { projection: { _id: 1, submittedAt: 1, createdAt: 1 } }
    ).sort({ submittedAt: 1 });

    const counters = mongoose.connection.collection('counters');
    let done = 0;

    for await (const doc of cursor) {
      const when = doc.submittedAt || doc.createdAt || new Date();
      const year = new Date(when).getFullYear();
      const c = await counters.findOneAndUpdate(
        { _id: `submission:${year}` },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' }
      );
      const seq = (c.value || c).seq;
      const orderNumber = `LT-${year}-${String(seq).padStart(6, '0')}`;
      await col.updateOne({ _id: doc._id }, { $set: { orderNumber } });
      done++;
      if (done % 100 === 0) console.log(`  ...nadano ${done}/${total}`);
    }
    console.log(`  -> nadano numerow: ${done}`);
  }

  // Kontrola koncowa.
  const remaining = await col.countDocuments({
    paymentStatus: { $nin: ['created', 'pending', 'paid', 'failed', 'abandoned', 'expired', 'refunded'] }
  });
  if (remaining > 0) {
    console.warn(`UWAGA: ${remaining} rekordow nadal ma status spoza slownika. Wymagaja recznego przegladu.`);
  } else {
    console.log('Wszystkie statusy mieszcza sie w nowym slowniku.');
  }

  await mongoose.disconnect();
  console.log(DRY_RUN ? 'Podglad zakonczony - nic nie zapisano.' : 'Migracja zakonczona.');
}

main().catch(err => {
  console.error('Migracja nie powiodla sie:', err);
  process.exit(1);
});
