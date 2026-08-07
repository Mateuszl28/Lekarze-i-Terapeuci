const PatientSubmission = require('../models/PatientSubmission');
const proassistSyncService = require('./proassistSyncService');

// Kolejka ponowien wysylki wizyt do ProAssist.
//
// Powod istnienia: wysylka odbywala sie wylacznie w momencie zaksiegowania platnosci
// (webhook bramki). Jesli w tej jednej chwili cokolwiek bylo nie tak - API ProAssist
// niedostepne, zgloszenie bez przypisanego lekarza, lekarz jeszcze niezsynchronizowany
// ze specjalistami ProAssist - wizyta nie powstawala i nic jej juz nie tworzylo.
// Pacjent mial oplacona wizyte, ktorej w ProAssist nie bylo.
//
// Ten przebieg dobiera zgloszenia oplacone, ktore nie maja jeszcze wizyty, i ponawia
// probe wedlug rosnacych odstepow zapisanych w proassistSync.nextAttemptAt.
const INTERVAL_MS = 5 * 60 * 1000;   // co 5 minut
const BATCH = 25;                    // ile zgloszen na przebieg

async function przetworzZalegle() {
  try {
    const teraz = new Date();

    const zalegle = await PatientSubmission.find({
      paymentStatus: 'paid',
      proassistVisitId: null,
      'proassistSync.status': 'pending',
      $or: [
        { 'proassistSync.nextAttemptAt': null },
        { 'proassistSync.nextAttemptAt': { $lte: teraz } }
      ]
    }).sort({ paidAt: 1 }).limit(BATCH);

    if (!zalegle.length) return { przetworzone: 0, udane: 0 };

    console.log(`ProAssist: ponawiam wysylke dla ${zalegle.length} zgloszen.`);

    let udane = 0;
    // Sekwencyjnie, nie rownolegle - ProAssist wystawia limity zapytan, a zalegly
    // wsad po dluzszej awarii potrafi byc duzy.
    for (const zgloszenie of zalegle) {
      const wynik = await proassistSyncService.ensureVisit(zgloszenie);
      if (wynik.ok) udane++;
    }

    console.log(`ProAssist: ponowienia zakonczone - ${udane}/${zalegle.length} wizyt utworzonych.`);
    return { przetworzone: zalegle.length, udane };
  } catch (err) {
    console.error('ProAssist retry error:', err.message);
    return { przetworzone: 0, udane: 0, blad: err.message };
  }
}

// Zgloszenia oplacone jeszcze przed wprowadzeniem pola proassistSync maja status
// domyslny 'not_required', wiec kolejka by ich nie zobaczyla. Jednorazowo przy
// starcie wciagamy je do obrobki - te, ktore wizyte juz maja, oznaczamy jako
// zsynchronizowane, reszte kolejkujemy.
async function uzupelnijStanyHistoryczne() {
  try {
    const zWizyta = await PatientSubmission.updateMany(
      { proassistVisitId: { $ne: null }, 'proassistSync.status': { $ne: 'synced' } },
      { $set: { 'proassistSync.status': 'synced' } }
    );

    const bezWizyty = await PatientSubmission.updateMany(
      {
        paymentStatus: 'paid',
        proassistVisitId: null,
        'proassistSync.status': 'not_required'
      },
      { $set: { 'proassistSync.status': 'pending', 'proassistSync.nextAttemptAt': null } }
    );

    if (zWizyta.modifiedCount || bezWizyty.modifiedCount) {
      console.log(
        `ProAssist: uzupelniono stan synchronizacji - ${zWizyta.modifiedCount} oznaczonych jako wyslane, ` +
        `${bezWizyty.modifiedCount} zakolejkowanych do wysylki.`
      );
    }
  } catch (err) {
    console.error('ProAssist backfill error:', err.message);
  }
}

function start() {
  setTimeout(async () => {
    await uzupelnijStanyHistoryczne();
    await przetworzZalegle();
  }, 20 * 1000);

  setInterval(przetworzZalegle, INTERVAL_MS);

  if (!proassistSyncService.isConfigured()) {
    console.warn(
      'ProAssist: brak PROASSIST_USERNAME / PROASSIST_API_KEY - wizyty beda kolejkowane, ' +
      'ale nie trafia do ProAssist do czasu uzupelnienia kluczy.'
    );
  }
  console.log('Kolejka ponowien ProAssist uruchomiona (co 5 min).');
}

module.exports = { start, przetworzZalegle, uzupelnijStanyHistoryczne };
