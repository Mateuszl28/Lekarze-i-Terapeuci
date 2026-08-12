/**
 * Testy integracyjne kluczowych przeplywow: rabaty, statusy platnosci, terminy.
 *
 * Uruchomienie:  node test-integration.js
 *
 * Testy dzialaja na bazie w pamieci (mongodb-memory-server), wiec nie wymagaja
 * zainstalowanego MongoDB ani polaczenia z siecia po pierwszym pobraniu binarki.
 * Nie dotykaja zadnego srodowiska produkcyjnego.
 */

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'test-key-only-for-local-tests-32b';

// Testy nie wychodza do sieci. Klient ProAssist czyta adres raz, przy zaladowaniu
// modulu, wiec ustawienie musi byc przed pierwszym require - kierujemy go na
// zamkniety port, zeby proby wysylki konczyly sie natychmiastowa odmowa polaczenia
// zamiast zapytaniem do prawdziwego API.
process.env.PROASSIST_API_URL = 'http://127.0.0.1:1';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`  OK   ${name}`);
  } else {
    failed++;
    failures.push(`${name}${detail ? ' :: ' + detail : ''}`);
    console.log(`  BLAD ${name}${detail ? ' :: ' + detail : ''}`);
  }
}

function section(title) {
  console.log(`\n=== ${title} ===`);
}

async function run() {
  // Na wolniejszym dysku pierwszy start binarki potrafi przekroczyc domyslny limit 10 s.
  const mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongod.getUri());
  console.log('Baza testowa w pamieci uruchomiona.\n');

  const DiscountCode = require('./models/DiscountCode');
  const PatientSubmission = require('./models/PatientSubmission');
  const { applyDiscount, redeemDiscount } = require('./services/discountService');
  const { validateAppointmentSlot } = require('./services/bookingService');
  const { getServicePrice } = require('./services/pricing');

  // ------------------------------------------------------------------
  section('Cennik serwerowy');

  check('e-Recepta kosztuje 59 zl', getServicePrice('e-Recepta online').amount === 5900);
  check('konsultacja psychiatryczna kosztuje 259 zl', getServicePrice('Konsultacja psychiatryczna').amount === 25900);
  check('nieznana usluga dostaje cene domyslna 79 zl', getServicePrice('cokolwiek innego').amount === 7900);
  check('brak nazwy uslugi nie wywraca cennika', getServicePrice(null).amount === 7900);
  check('cennik ignoruje kwote podana przez klienta',
    getServicePrice('e-Recepta online').amount !== 1,
    'cena musi pochodzic z cennika, nie z zadania');

  // ------------------------------------------------------------------
  section('Numer zamowienia');

  const s1 = await PatientSubmission.create({ encryptedData: { a: 'x' }, serviceType: 'e-Recepta online' });
  const s2 = await PatientSubmission.create({ encryptedData: { a: 'y' }, serviceType: 'L4 online' });

  check('numer nadawany automatycznie', !!s1.orderNumber, String(s1.orderNumber));
  check('numer ma format LT-ROK-NNNNNN', /^LT-\d{4}-\d{6}$/.test(s1.orderNumber || ''), s1.orderNumber);
  check('kolejne zamowienia dostaja rozne numery', s1.orderNumber !== s2.orderNumber);
  check('numery rosna sekwencyjnie', s2.orderNumber > s1.orderNumber, `${s1.orderNumber} -> ${s2.orderNumber}`);
  check('domyslny status platnosci to "created"', s1.paymentStatus === 'created', s1.paymentStatus);

  // Rownolegle tworzenie - licznik musi byc atomowy.
  const concurrent = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      PatientSubmission.create({ encryptedData: { i } })
    )
  );
  const numbers = new Set(concurrent.map(c => c.orderNumber));
  check('20 rownoleglych zamowien = 20 unikalnych numerow', numbers.size === 20, `unikalnych: ${numbers.size}`);

  // ------------------------------------------------------------------
  section('Rabaty - wyliczanie');

  const base = 7900; // konsultacja 79 zl

  await DiscountCode.create({ code: 'PROC20', type: 'percentage', value: 20 });
  let r = await applyDiscount('PROC20', base, {});
  check('rabat 20% z 79 zl daje 63,20 zl', r.ok && r.finalAmount === 6320, `finalAmount=${r.finalAmount}`);

  await DiscountCode.create({ code: 'KWOTA20', type: 'amount', value: 2000 });
  r = await applyDiscount('KWOTA20', base, {});
  check('rabat 20 zl z 79 zl daje 59 zl', r.ok && r.finalAmount === 5900, `finalAmount=${r.finalAmount}`);

  r = await applyDiscount('proc20', base, {});
  check('kod dziala niezaleznie od wielkosci liter', r.ok && r.finalAmount === 6320);

  r = await applyDiscount('  PROC20  ', base, {});
  check('kod dziala mimo spacji wokol', r.ok && r.finalAmount === 6320);

  r = await applyDiscount('NIE_MA_TAKIEGO', base, {});
  check('nieistniejacy kod jest odrzucany', !r.ok);

  await DiscountCode.create({ code: 'CAP50', type: 'percentage', value: 50, maxDiscountAmount: 1000 });
  r = await applyDiscount('CAP50', base, {});
  check('gorny limit rabatu jest respektowany (50% ale max 10 zl)', r.ok && r.finalAmount === 6900, `finalAmount=${r.finalAmount}`);

  await DiscountCode.create({ code: 'OGROMNY', type: 'amount', value: 999999 });
  r = await applyDiscount('OGROMNY', base, {});
  check('rabat wiekszy od ceny nie daje kwoty ujemnej', r.ok && r.finalAmount === 0, `finalAmount=${r.finalAmount}`);

  // ------------------------------------------------------------------
  section('Rabaty - walidacja wartosci');

  let err = null;
  try { await DiscountCode.create({ code: 'ZLY101', type: 'percentage', value: 101 }); }
  catch (e) { err = e; }
  check('rabat 101% jest odrzucany przez model', !!err);

  err = null;
  try { await DiscountCode.create({ code: 'ZLY0', type: 'percentage', value: 0 }); }
  catch (e) { err = e; }
  check('rabat 0% jest odrzucany przez model', !!err);

  err = null;
  try { await DiscountCode.create({ code: 'PROC20', type: 'percentage', value: 10 }); }
  catch (e) { err = e; }
  check('duplikat kodu jest odrzucany', !!err && err.code === 11000);

  // ------------------------------------------------------------------
  section('Rabaty - limity uzycia');

  await DiscountCode.create({ code: 'JEDNORAZ', type: 'percentage', value: 10, usageType: 'single' });
  r = await applyDiscount('JEDNORAZ', base, {});
  check('kod jednorazowy dziala za pierwszym razem', r.ok);

  await redeemDiscount('JEDNORAZ', { submissionId: s1._id, amountOff: 790 });
  r = await applyDiscount('JEDNORAZ', base, {});
  check('kod jednorazowy odrzucony po wykorzystaniu', !r.ok, r.message);

  // maxUses: 0 musi oznaczac "wyczerpany", nie "bez limitu"
  await DiscountCode.create({ code: 'ZEROLIMIT', type: 'percentage', value: 10, maxUses: 0 });
  r = await applyDiscount('ZEROLIMIT', base, {});
  check('maxUses=0 oznacza wyczerpany, nie "bez limitu"', !r.ok, r.message);

  // Wyscig: 10 rownoleglych prob wykorzystania kodu jednorazowego
  await DiscountCode.create({ code: 'WYSCIG', type: 'percentage', value: 50, usageType: 'single' });
  const attempts = await Promise.all(
    Array.from({ length: 10 }, () => redeemDiscount('WYSCIG', { submissionId: s1._id, amountOff: 100 }))
  );
  const successes = attempts.filter(Boolean).length;
  const raceDoc = await DiscountCode.findOne({ code: 'WYSCIG' });
  check('10 rownoleglych prob = dokladnie 1 wykorzystanie', successes === 1, `udanych: ${successes}`);
  check('licznik uzyc nie przekroczyl limitu', raceDoc.usageCount === 1, `usageCount=${raceDoc.usageCount}`);

  // ------------------------------------------------------------------
  section('Rabaty - waznosc i przypisanie do osoby');

  await DiscountCode.create({
    code: 'WYGASLY', type: 'percentage', value: 10,
    validUntil: new Date(Date.now() - 86400000)
  });
  r = await applyDiscount('WYGASLY', base, {});
  check('kod po dacie waznosci jest odrzucany', !r.ok, r.message);

  await DiscountCode.create({
    code: 'PRZYSZLY', type: 'percentage', value: 10,
    validFrom: new Date(Date.now() + 86400000)
  });
  r = await applyDiscount('PRZYSZLY', base, {});
  check('kod jeszcze nieaktywny jest odrzucany', !r.ok, r.message);

  await DiscountCode.create({ code: 'IMIENNY', type: 'percentage', value: 30, assignedToEmail: 'jan@example.com' });
  r = await applyDiscount('IMIENNY', base, { email: 'jan@example.com' });
  check('rabat imienny dziala dla wlasciwej osoby', r.ok && r.finalAmount === 5530, `finalAmount=${r.finalAmount}`);

  r = await applyDiscount('IMIENNY', base, { email: 'ktos.inny@example.com' });
  check('rabat imienny odrzucony dla obcego adresu', !r.ok, r.message);

  r = await applyDiscount('IMIENNY', base, {});
  check('rabat imienny odrzucony bez podania adresu', !r.ok, r.message);

  r = await applyDiscount('IMIENNY', base, { email: 'JAN@EXAMPLE.COM' });
  check('rabat imienny ignoruje wielkosc liter w adresie', r.ok);

  await DiscountCode.create({ code: 'RAZNAOSOBE', type: 'percentage', value: 10, usageType: 'per_user_single' });
  await redeemDiscount('RAZNAOSOBE', { email: 'ala@example.com', submissionId: s1._id, amountOff: 790 });
  r = await applyDiscount('RAZNAOSOBE', base, { email: 'ala@example.com' });
  check('"raz na osobe" blokuje druga probe tej samej osoby', !r.ok, r.message);
  r = await applyDiscount('RAZNAOSOBE', base, { email: 'ola@example.com' });
  check('"raz na osobe" przepuszcza inna osobe', r.ok);

  await DiscountCode.create({ code: 'MINKWOTA', type: 'percentage', value: 10, minOrderAmount: 10000 });
  r = await applyDiscount('MINKWOTA', base, {});
  check('kod z progiem minimalnym odrzucony przy nizszej kwocie', !r.ok, r.message);
  r = await applyDiscount('MINKWOTA', 15000, {});
  check('kod z progiem minimalnym dziala powyzej progu', r.ok);

  // ------------------------------------------------------------------
  section('Rabaty - historia wykorzystan');

  const histDoc = await DiscountCode.findOne({ code: 'RAZNAOSOBE' });
  check('wykorzystanie zapisane w historii', histDoc.redemptions.length === 1);
  check('historia zawiera adres e-mail', histDoc.redemptions[0].email === 'ala@example.com');
  check('historia zawiera kwote rabatu', histDoc.redemptions[0].amountOff === 790);

  // ------------------------------------------------------------------
  section('Terminy wizyt');

  const pad = n => String(n).padStart(2, '0');
  const tomorrow = new Date(Date.now() + 86400000);
  const tomorrowStr = `${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`;
  const todayStr = new Date().toISOString().slice(0, 10);

  check('termin jutro jest przyjmowany', validateAppointmentSlot(tomorrowStr, '10:00').ok);
  check('termin w przeszlosci jest odrzucany', !validateAppointmentSlot('2020-01-01', '10:00').ok);
  check('dzisiejsza godzina 00:01 jest odrzucana', !validateAppointmentSlot(todayStr, '00:01').ok);
  check('termin za 5 lat jest odrzucany', !validateAppointmentSlot('2031-01-01', '10:00').ok);
  check('niepoprawna godzina jest odrzucana', !validateAppointmentSlot(tomorrowStr, '99:99').ok);
  check('niepoprawny format daty jest odrzucany', !validateAppointmentSlot('01-01-2027', '10:00').ok);
  check('puste wartosci sa odrzucane', !validateAppointmentSlot('', '').ok);
  check('wstrzykniecie obiektu jest odrzucane', !validateAppointmentSlot({ $ne: null }, '10:00').ok);

  // ------------------------------------------------------------------
  section('Strefa czasowa Europe/Warsaw');

  const dt = require('./utils/datetime');
  check('czas letni: 14:30 w Warszawie = 12:30 UTC',
    dt.warsawToUtc('2026-07-19', '14:30').toISOString() === '2026-07-19T12:30:00.000Z');
  check('czas zimowy: 14:30 w Warszawie = 13:30 UTC',
    dt.warsawToUtc('2026-01-15', '14:30').toISOString() === '2026-01-15T13:30:00.000Z');
  check('poczatek doby warszawskiej to 22:00 UTC dnia poprzedniego (lato)',
    dt.startOfWarsawDay('2026-07-19').toISOString() === '2026-07-18T22:00:00.000Z');
  check('koniec doby warszawskiej',
    dt.endOfWarsawDay('2026-07-19').toISOString() === '2026-07-19T21:59:59.999Z');

  // ------------------------------------------------------------------
  section('Statusy platnosci');

  const paid = await PatientSubmission.create({ encryptedData: { a: 1 }, paymentStatus: 'paid' });
  check('status "paid" jest dozwolony', paid.paymentStatus === 'paid');

  err = null;
  try { await PatientSubmission.create({ encryptedData: { a: 1 }, paymentStatus: 'unpaid' }); }
  catch (e) { err = e; }
  check('stary status "unpaid" jest odrzucany (wymaga migracji)', !!err);

  for (const st of ['created', 'pending', 'failed', 'abandoned', 'expired', 'refunded']) {
    const doc = await PatientSubmission.create({ encryptedData: { a: 1 }, paymentStatus: st });
    check(`status "${st}" jest dozwolony`, doc.paymentStatus === st);
  }

  const testTx = await PatientSubmission.create({ encryptedData: { a: 1 }, isTestTransaction: true });
  const realCount = await PatientSubmission.countDocuments({ isTestTransaction: { $ne: true } });
  const testCount = await PatientSubmission.countDocuments({ isTestTransaction: true });
  check('transakcje testowe da sie odfiltrowac', testCount === 1 && realCount > 0, `test=${testCount}, realne=${realCount}`);

  // ------------------------------------------------------------------
  section('ProAssist - blokada zgloszen nieoplaconych');

  const proassist = require('./services/proassistSyncService');

  for (const st of ['created', 'pending', 'failed', 'abandoned', 'expired']) {
    const unpaidSub = await PatientSubmission.create({ encryptedData: { a: 1 }, paymentStatus: st });
    const visitId = await proassist.createVisitForSubmission(unpaidSub, 'PATIENT-123');
    check(`wizyta NIE powstaje dla statusu "${st}"`, visitId === null, `zwrocono: ${visitId}`);
  }

  // ------------------------------------------------------------------
  section('ProAssist - kolejka ponowien');

  // Zgloszenie nieoplacone nie moze trafic do kolejki - nie ma czego wysylac.
  const nieoplacone = await PatientSubmission.create({ encryptedData: { a: 1 }, paymentStatus: 'pending' });
  const wynikNieoplacone = await proassist.ensureVisit(nieoplacone);
  const poNieoplaconym = await PatientSubmission.findById(nieoplacone._id);
  check('zgloszenie nieoplacone nie trafia do kolejki ProAssist',
    wynikNieoplacone.ok === false && poNieoplaconym.proassistSync.status === 'not_required',
    `status=${poNieoplaconym.proassistSync.status}`);

  // Zgloszenie oplacone bez przypisanego lekarza: wysylka sie nie udaje, ale
  // zgloszenie zostaje w kolejce z zaplanowana kolejna proba - wczesniej w tym
  // miejscu ginelo bezpowrotnie.
  const bezLekarza = await PatientSubmission.create({
    encryptedData: { a: 1 }, paymentStatus: 'paid', finalAmount: 9900
  });
  const poprzedniUser = process.env.PROASSIST_USERNAME;
  const poprzedniKlucz = process.env.PROASSIST_API_KEY;
  process.env.PROASSIST_USERNAME = 'test';
  process.env.PROASSIST_API_KEY = 'test';

  const wynikBezLekarza = await proassist.ensureVisit(bezLekarza);
  const poBezLekarza = await PatientSubmission.findById(bezLekarza._id);
  check('nieudana wysylka zostawia zgloszenie w kolejce z kolejna proba',
    wynikBezLekarza.ok === false &&
    poBezLekarza.proassistSync.status === 'pending' &&
    poBezLekarza.proassistSync.attempts === 1 &&
    poBezLekarza.proassistSync.nextAttemptAt instanceof Date,
    `status=${poBezLekarza.proassistSync.status}, prob=${poBezLekarza.proassistSync.attempts}`);
  check('przyczyna niepowodzenia jest zapisana przy zgloszeniu',
    typeof poBezLekarza.proassistSync.lastError === 'string' && poBezLekarza.proassistSync.lastError.length > 0,
    String(poBezLekarza.proassistSync.lastError));

  // Po wyczerpaniu prob zgloszenie przechodzi w stan wymagajacy reakcji obslugi,
  // zamiast bez konca odpytywac ProAssist.
  await PatientSubmission.updateOne({ _id: bezLekarza._id }, { $set: { 'proassistSync.attempts': 7 } });
  const przedWyczerpaniem = await PatientSubmission.findById(bezLekarza._id);
  await proassist.ensureVisit(przedWyczerpaniem);
  const poWyczerpaniu = await PatientSubmission.findById(bezLekarza._id);
  check('po wyczerpaniu prob zgloszenie czeka na reakcje obslugi',
    poWyczerpaniu.proassistSync.status === 'failed' && poWyczerpaniu.proassistSync.nextAttemptAt === null,
    `status=${poWyczerpaniu.proassistSync.status}`);

  // Brak kluczy API to problem srodowiska, nie zgloszenia - proby nie licza sie
  // do limitu, zeby po ich uzupelnieniu zaleglosci nie byly juz "wyczerpane".
  delete process.env.PROASSIST_USERNAME;
  delete process.env.PROASSIST_API_KEY;
  const bezKluczy = await PatientSubmission.create({ encryptedData: { a: 1 }, paymentStatus: 'paid' });
  await proassist.ensureVisit(bezKluczy);
  const poBezKluczy = await PatientSubmission.findById(bezKluczy._id);
  check('bez kluczy API zgloszenie czeka w kolejce i nie zuzywa prob',
    poBezKluczy.proassistSync.status === 'pending' && poBezKluczy.proassistSync.attempts === 0,
    `status=${poBezKluczy.proassistSync.status}, prob=${poBezKluczy.proassistSync.attempts}`);
  check('brak konfiguracji ProAssist jest wykrywany', proassist.isConfigured() === false);

  // Zgloszenia sprzed wprowadzenia pola proassistSync takze musza trafic do kolejki.
  const historyczne = await PatientSubmission.create({ encryptedData: { a: 1 }, paymentStatus: 'paid' });
  await PatientSubmission.updateOne({ _id: historyczne._id }, { $set: { 'proassistSync.status': 'not_required' } });
  await require('./services/proassistRetryService').uzupelnijStanyHistoryczne();
  const poBackfillu = await PatientSubmission.findById(historyczne._id);
  check('zalegle zgloszenia sprzed zmiany sa wciagane do kolejki',
    poBackfillu.proassistSync.status === 'pending',
    `status=${poBackfillu.proassistSync.status}`);

  if (poprzedniUser) process.env.PROASSIST_USERNAME = poprzedniUser;
  if (poprzedniKlucz) process.env.PROASSIST_API_KEY = poprzedniKlucz;

  // ------------------------------------------------------------------
  section('Szyfrowanie danych pacjenta');

  const { encrypt, decrypt, looksEncrypted, encryptObject, decryptObject } = require('./utils/encryption');

  const pesel = '44051401359';
  const cipher = encrypt(pesel);
  check('szyfrogram uzywa biezacego formatu (v2/GCM)', cipher.startsWith('v2:'));
  check('odczyt zwraca oryginalna wartosc', decrypt(cipher) === pesel);
  check('to samo wejscie daje rozne szyfrogramy', encrypt(pesel) !== encrypt(pesel));

  let tamperCaught = false;
  const cp = cipher.split(':');
  try { decrypt(`v2:${cp[1]}:${cp[2]}:${cp[3].slice(0, -2)}ff`); } catch { tamperCaught = true; }
  check('modyfikacja szyfrogramu jest wykrywana', tamperCaught);

  check('godzina "10:30" nie jest brana za szyfrogram', looksEncrypted('10:30') === false);
  const roundTrip = decryptObject(encryptObject({ imie: 'Jan', pesel, godzina: '10:30', wiek: 42 }));
  check('szyfrowanie obiektu zachowuje dane', roundTrip.imie === 'Jan' && roundTrip.pesel === pesel);
  check('liczby przechodza bez zmian', roundTrip.wiek === 42);

  // ------------------------------------------------------------------
  section('Kontrola sekretow przy starcie');

  const { REQUIRED } = require('./config/secrets');
  check('wymagane sa JWT_SECRET, JWT_REFRESH_SECRET i ENCRYPTION_KEY',
    REQUIRED.includes('JWT_SECRET') && REQUIRED.includes('JWT_REFRESH_SECRET') && REQUIRED.includes('ENCRYPTION_KEY'));

  // ------------------------------------------------------------------
  await mongoose.disconnect();
  await mongod.stop();

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Wynik: ${passed} przeszlo, ${failed} nie przeszlo`);
  if (failed > 0) {
    console.log('\nNieudane testy:');
    failures.forEach(f => console.log(`  - ${f}`));
  }
  console.log('='.repeat(50));
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(err => {
  console.error('\nTesty przerwane bledem:', err);
  process.exit(1);
});
