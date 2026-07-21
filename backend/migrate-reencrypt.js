/**
 * Przeszyfrowanie danych pacjentow na nowy klucz i nowy format (AES-256-GCM).
 *
 * PRZED URUCHOMIENIEM ZRÓB KOPIĘ BAZY. Skrypt modyfikuje dane pacjentow.
 *
 * Uzycie:
 *   ENCRYPTION_KEY=<nowy>  ENCRYPTION_KEY_PREVIOUS=<stary>  node migrate-reencrypt.js --dry-run
 *   ENCRYPTION_KEY=<nowy>  ENCRYPTION_KEY_PREVIOUS=<stary>  node migrate-reencrypt.js
 *
 * Jesli klucz nie byl dotad ustawiony, dane sa zaszyfrowane kluczem domyslnym
 * z repozytorium - wtedy jako ENCRYPTION_KEY_PREVIOUS podaj:
 *   12345678901234567890123456789012
 *
 * Skrypt:
 *   - czyta kazdy rekord, odszyfrowuje starym kluczem, szyfruje nowym,
 *   - dziala idempotentnie: rekordy juz w formacie v2 pod biezacym kluczem sa pomijane,
 *   - przerywa prace przy pierwszym rekordzie, ktorego nie da sie odszyfrowac,
 *     zeby nie zniszczyc danych polowicznie (chyba ze podano --skip-errors),
 *   - w trybie --dry-run niczego nie zapisuje.
 */

require('dotenv').config();
const mongoose = require('mongoose');

const DRY_RUN = process.argv.includes('--dry-run');
const SKIP_ERRORS = process.argv.includes('--skip-errors');

if (!process.env.ENCRYPTION_KEY) {
  console.error('BLAD: ustaw ENCRYPTION_KEY (klucz docelowy).');
  process.exit(1);
}
if (!process.env.ENCRYPTION_KEY_PREVIOUS) {
  console.error('BLAD: ustaw ENCRYPTION_KEY_PREVIOUS (klucz, ktorym dane sa zaszyfrowane obecnie).');
  console.error('      Jesli klucz nigdy nie byl ustawiony, uzyj domyslnego z repozytorium.');
  process.exit(1);
}
if (process.env.ENCRYPTION_KEY === process.env.ENCRYPTION_KEY_PREVIOUS) {
  console.error('BLAD: klucz nowy i poprzedni sa identyczne - nie ma czego migrowac.');
  process.exit(1);
}

const { encrypt, decrypt, looksEncrypted } = require('./utils/encryption');

const stats = { scanned: 0, migrated: 0, skipped: 0, failed: 0, fields: 0 };
const problems = [];

/**
 * Rekurencyjnie przeszyfrowuje wszystkie szyfrogramy w obiekcie.
 * Zwraca { value, changed } - `changed` mowi, czy cokolwiek wymagalo zapisu.
 */
function reencryptTree(node, path, docId) {
  if (node === null || node === undefined) return { value: node, changed: false };

  if (typeof node === 'string') {
    if (!looksEncrypted(node)) return { value: node, changed: false };
    // Rekord juz w formacie biezacym - sprawdzamy, czy czyta sie biezacym kluczem.
    const alreadyCurrent = node.startsWith('v2:');
    let plain;
    try {
      plain = decrypt(node);
    } catch (err) {
      const msg = `${docId} :: ${path} :: ${err.message}`;
      problems.push(msg);
      if (!SKIP_ERRORS) throw new Error(`Nie udalo sie odszyfrowac: ${msg}`);
      return { value: node, changed: false };
    }
    if (alreadyCurrent) {
      // Byl czytelny i juz jest w formacie v2 - nic nie robimy.
      return { value: node, changed: false };
    }
    stats.fields++;
    return { value: encrypt(plain), changed: true };
  }

  if (Array.isArray(node)) {
    let changed = false;
    const out = node.map((v, i) => {
      const r = reencryptTree(v, `${path}[${i}]`, docId);
      if (r.changed) changed = true;
      return r.value;
    });
    return { value: out, changed };
  }

  if (typeof node === 'object') {
    let changed = false;
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      const r = reencryptTree(v, path ? `${path}.${k}` : k, docId);
      if (r.changed) changed = true;
      out[k] = r.value;
    }
    return { value: out, changed };
  }

  return { value: node, changed: false };
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('BLAD: brak MONGODB_URI.');
    process.exit(1);
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  console.log(`Polaczono z baza. Tryb: ${DRY_RUN ? 'PODGLAD (bez zapisu)' : 'ZAPIS'}`);
  if (SKIP_ERRORS) console.log('UWAGA: --skip-errors - rekordy nieodszyfrowywalne beda pomijane.\n');
  else console.log('');

  const col = mongoose.connection.collection('patientsubmissions');
  const total = await col.countDocuments();
  console.log(`Rekordow do przejrzenia: ${total}\n`);

  const cursor = col.find({});

  for await (const doc of cursor) {
    stats.scanned++;
    const label = doc.orderNumber || doc._id;

    try {
      const update = {};
      let changed = false;

      for (const field of ['encryptedData', 'encryptedMedicalInfo']) {
        if (!doc[field]) continue;
        const r = reencryptTree(doc[field], field, label);
        if (r.changed) {
          update[field] = r.value;
          changed = true;
        }
      }

      if (!changed) {
        stats.skipped++;
      } else if (DRY_RUN) {
        stats.migrated++;
      } else {
        await col.updateOne({ _id: doc._id }, { $set: update });
        stats.migrated++;
      }
    } catch (err) {
      stats.failed++;
      console.error(`\nPRZERWANO na rekordzie ${label}: ${err.message}`);
      console.error('Zaden dalszy rekord nie zostal zmieniony. Sprawdz poprawnosc kluczy.');
      console.error('Jesli czesc danych jest trwale nieodczytywalna, uruchom z --skip-errors.');
      await mongoose.disconnect();
      process.exit(1);
    }

    if (stats.scanned % 200 === 0) {
      console.log(`  ...przejrzano ${stats.scanned}/${total}`);
    }
  }

  await mongoose.disconnect();

  console.log(`\n${'='.repeat(52)}`);
  console.log(`Przejrzano rekordow:      ${stats.scanned}`);
  console.log(`Przeszyfrowano:           ${stats.migrated}`);
  console.log(`Pominieto (bez zmian):    ${stats.skipped}`);
  console.log(`Przeszyfrowanych pol:     ${stats.fields}`);
  if (problems.length) {
    console.log(`Problemy:                 ${problems.length}`);
    problems.slice(0, 20).forEach(p => console.log(`  - ${p}`));
    if (problems.length > 20) console.log(`  ... oraz ${problems.length - 20} wiecej`);
  }
  console.log('='.repeat(52));
  console.log(DRY_RUN
    ? '\nPodglad zakonczony - nic nie zapisano. Uruchom bez --dry-run, aby wykonac migracje.'
    : '\nMigracja zakonczona. Usun ENCRYPTION_KEY_PREVIOUS ze srodowiska po weryfikacji.');
}

main().catch(err => {
  console.error('Migracja nie powiodla sie:', err);
  process.exit(1);
});
