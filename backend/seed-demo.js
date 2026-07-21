/**
 * Dane przykladowe do prezentacji panelu.
 *
 * Uzycie:  node seed-demo.js  [--force]
 *
 * UWAGA: skrypt zapisuje wylacznie do bazy lokalnej albo o nazwie deklarujacej
 * przeznaczenie demonstracyjne (demo/test/dev/local). Kazdy inny cel jest
 * odrzucany. Kontrola dziala takze przy wywolaniu programowym - patrz sprawdzCel().
 */

require('dotenv').config();
const mongoose = require('mongoose');

const USLUGI = [
  { nazwa: 'Konsultacja lekarska', cena: 7900 },
  { nazwa: 'e-Recepta online', cena: 5900 },
  { nazwa: 'L4 online', cena: 7900 },
  { nazwa: 'Konsultacja psychiatryczna', cena: 25900 },
  { nazwa: 'Konsultacja dermatologiczna', cena: 19900 },
  { nazwa: 'Kontynuacja leczenia', cena: 5900 },
];

const IMIONA = ['Anna', 'Piotr', 'Maria', 'Tomasz', 'Katarzyna', 'Marcin', 'Agnieszka', 'Krzysztof', 'Magdalena', 'Jakub'];
const NAZWISKA = ['Kowalska', 'Nowak', 'Wiśniewski', 'Wójcik', 'Kowalczyk', 'Kamiński', 'Lewandowska', 'Zieliński', 'Szymański', 'Dąbrowska'];

// Rozklad statusow zblizony do realnego: wiekszosc platnosci dochodzi do skutku,
// czesc jest porzucana, pojedyncze sa odrzucane przez bramke.
const ROZKLAD = [
  ...Array(22).fill('paid'),
  ...Array(4).fill('abandoned'),
  ...Array(2).fill('failed'),
  ...Array(3).fill('pending'),
  ...Array(2).fill('created'),
  'expired',
  'refunded',
];

// Hosty uznawane za deweloperskie - baza w pamieci (dev-local.js) i lokalna.
const HOSTY_LOKALNE = /^(127\.0\.0\.1|localhost|::1|0\.0\.0\.0)$/i;
// Nazwa bazy, ktora jednoznacznie deklaruje przeznaczenie demonstracyjne.
const BAZA_DEMO = /(^|[_-])(demo|test|dev|local)([_-]|$)/i;

/**
 * Wyciaga hosta i nazwe bazy z aktywnego polaczenia albo ze zmiennej srodowiskowej.
 * Zywe polaczenie ma pierwszenstwo - to ono decyduje, gdzie faktycznie trafia zapis,
 * a zmienna moze byc juz nieaktualna.
 */
function celZapisu() {
  const polaczenie = mongoose.connection;
  if (polaczenie?.readyState === 1 && polaczenie.host) {
    return { host: polaczenie.host, baza: polaczenie.name || '' };
  }

  const uri = process.env.MONGODB_URI || '';
  if (!uri) return null;

  // Recznie, a nie przez URL() - adres z lista hostow (host1:27017,host2:27017)
  // nie jest poprawnym URL-em i parser by go odrzucil.
  const m = uri.match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)(?:\/([^?]*))?/i);
  if (!m) return null;
  const pierwszyHost = m[1].split(',')[0].split(':')[0];
  return { host: pierwszyHost, baza: decodeURIComponent(m[2] || '') };
}

/**
 * Odmawia zapisu danych przykladowych do bazy, ktora nie jest jednoznacznie
 * deweloperska lub demonstracyjna.
 *
 * Kontrola jest tutaj, a NIE w bloku uruchomienia z wiersza polecen, poniewaz
 * seedDemo() jest wolane takze programowo (start-demo.js, dev-local.js) -
 * zabezpieczenie umieszczone w opakowaniu CLI nie obowiazywalo w tych sciezkach.
 *
 * Regula jest bialalista, nie czarna: dopuszczamy wylacznie host lokalny albo
 * baze o nazwie deklarujacej przeznaczenie (demo/test/dev/local). Poprzednia
 * wersja odrzucala adresy pasujace do wzorca produkcyjnego, wiec kazdy adres
 * nieprzewidziany we wzorcu przechodzil. Tutaj jest odwrotnie - nierozpoznany
 * adres jest odrzucany.
 *
 * UWAGA: NODE_ENV nie moze byc kryterium - srodowisko demonstracyjne dziala
 * z NODE_ENV=production (demo-deploy/docker-compose.yml).
 */
function sprawdzCel({ force = false } = {}) {
  if (force) return;

  const cel = celZapisu();
  if (!cel) {
    throw new Error(
      'ODMOWA: nie udalo sie ustalic bazy docelowej (brak polaczenia i MONGODB_URI). ' +
      'Dane przykladowe nie zostaly utworzone.'
    );
  }

  const lokalny = HOSTY_LOKALNE.test(cel.host);
  const demonstracyjna = BAZA_DEMO.test(cel.baza);

  if (!lokalny && !demonstracyjna) {
    throw new Error(
      `ODMOWA: baza "${cel.baza || '(bez nazwy)'}" na hoscie "${cel.host}" nie wyglada ` +
      'na deweloperska ani demonstracyjna. Skrypt tworzy fikcyjne zamowienia i nie moze ' +
      'dzialac na zywych danych. Aby wymusic, uruchom z flaga --force (wiersz polecen) ' +
      'albo wywolaj seedDemo({ force: true }).'
    );
  }
}

/**
 * Wypelnia baze danymi przykladowymi.
 * Zaklada istniejace polaczenie mongoose - nie nawiazuje ani nie zamyka wlasnego,
 * dzieki czemu moze byc wolana takze z dev-local.js bez ubijania serwera.
 *
 * @param {object} [opcje]
 * @param {boolean} [opcje.force] - pomija kontrole bazy docelowej.
 */
async function seedDemo(opcje = {}) {
  sprawdzCel(opcje);

  const PatientSubmission = require('./models/PatientSubmission');
  const DiscountCode = require('./models/DiscountCode');
  const { encryptObject } = require('./utils/encryption');

  const kod = await DiscountCode.findOneAndUpdate(
    { code: 'LATO20' },
    { code: 'LATO20', type: 'percentage', value: 20, usageType: 'multi', isActive: true },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  let utworzone = 0;
  const teraz = Date.now();

  for (let i = 0; i < ROZKLAD.length; i++) {
    const status = ROZKLAD[i];
    const usluga = USLUGI[i % USLUGI.length];
    const imie = IMIONA[i % IMIONA.length];
    const nazwisko = NAZWISKA[(i * 3) % NAZWISKA.length];

    // Rozrzut w czasie: od teraz wstecz do 20 dni, zeby dzialalo filtrowanie po dacie.
    // Odejmujemy od biezacej chwili, a nie ustawiamy godziny na sztywno - inaczej
    // przy uruchomieniu w nocy czesc zamowien miala date z przyszlosci.
    const godzinWstecz = Math.floor(i / 2) * 24 + (i % 11) * 2 + 1;
    const zlozone = new Date(teraz - godzinWstecz * 3600000);

    const zRabatem = i % 5 === 0;
    const rabat = zRabatem ? Math.round(usluga.cena * 0.2) : 0;
    const doZaplaty = usluga.cena - rabat;

    await PatientSubmission.create({
      submissionType: usluga.nazwa.includes('L4') ? 'medical_leave' : 'consultation',
      serviceType: usluga.nazwa,
      encryptedData: encryptObject({
        contact: {
          firstName: imie,
          lastName: nazwisko,
          email: `${imie.toLowerCase()}.${nazwisko.toLowerCase().replace(/[^a-z]/g, '')}@przyklad.pl`,
          pesel: '44051401359',
          phone: '500' + String(100000 + i * 137).slice(0, 6),
        }
      }),
      paymentStatus: status,
      paymentProvider: 'stripe',
      baseAmount: usluga.cena,
      discountAmount: rabat,
      finalAmount: doZaplaty,
      discountCode: zRabatem ? kod.code : null,
      // Co siodme zamowienie oznaczamy jako testowe, zeby bylo widac dzialanie filtra.
      isTestTransaction: i % 7 === 6,
      paidAt: status === 'paid' ? new Date(zlozone.getTime() + 240000) : null,
      paymentFailureReason: status === 'failed' ? 'Karta odrzucona przez bank wydawcy' : null,
      submittedAt: zlozone,
      status: status === 'paid' ? (i % 3 === 0 ? 'completed' : 'pending') : 'pending',
    });
    utworzone++;
  }

  const podsumowanie = await PatientSubmission.aggregate([
    { $group: { _id: '$paymentStatus', ile: { $sum: 1 } } },
    { $sort: { ile: -1 } }
  ]);

  console.log(`\nUtworzono ${utworzone} przykladowych zamowien.\n`);
  console.log('Rozklad statusow:');
  podsumowanie.forEach(r => console.log(`  ${String(r._id).padEnd(12)} ${r.ile}`));
  console.log('\nDane sa fikcyjne i sluza wylacznie do prezentacji panelu.\n');

  return utworzone;
}

// sprawdzCel eksportujemy, bo tej samej kontroli potrzebuje start-demo.js przed
// zalozeniem kont demonstracyjnych. Konta sa grozniejsze niz fikcyjne zamowienia:
// daja dostep do panelu.
module.exports = { seedDemo, sprawdzCel };

// Uruchomienie samodzielne: nawiazuje wlasne polaczenie i je zamyka.
if (require.main === module) {
  (async () => {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      console.error('BLAD: brak MONGODB_URI.');
      process.exit(1);
    }

    // Kontrola bazy docelowej siedzi juz w seedDemo() i obowiazuje niezaleznie
    // od sposobu wywolania - tutaj przekazujemy tylko jawne wymuszenie.
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    await seedDemo({ force: process.argv.includes('--force') });
    await mongoose.disconnect();
  })().catch(err => {
    console.error('Nie udalo sie utworzyc danych przykladowych:', err.message);
    process.exit(1);
  });
}
