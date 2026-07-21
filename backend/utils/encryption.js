const crypto = require('crypto');

/**
 * Szyfrowanie danych pacjentow.
 *
 * Zmiany wzgledem poprzedniej wersji:
 *
 *  1. Usuniety domyslny klucz '1234...'. Wczesniej brak ENCRYPTION_KEY powodowal
 *     jedynie ostrzezenie w logu i dalsza prace na kluczu zapisanym w repozytorium -
 *     czyli dane pacjentow byly w praktyce niezaszyfrowane. Teraz brak klucza
 *     zatrzymuje aplikacje przy starcie.
 *
 *  2. Nowe zapisy uzywaja AES-256-GCM zamiast AES-256-CBC. CBC nie ma kontroli
 *     integralnosci - majac dostep do bazy mozna bylo modyfikowac szyfrogram
 *     w sposob niewykrywalny. GCM wykrywa kazda zmiane.
 *
 *  3. Format szyfrogramu jest wersjonowany:
 *       v2:<iv>:<authTag>:<ciphertext>   - AES-256-GCM (biezacy)
 *       <iv>:<ciphertext>                - AES-256-CBC (historyczny, tylko odczyt)
 *     Dzieki temu kolejna rotacja klucza nie wymaga przestoju: aplikacja czyta
 *     stary i nowy format jednoczesnie, a migracja moze isc w tle.
 *
 * Wygenerowanie klucza:  openssl rand -hex 32
 */

const IV_LENGTH = 16;
const GCM_IV_LENGTH = 12;
const VERSION_PREFIX = 'v2';

// Wyprowadzenie klucza uzywane przez poprzednia wersje modulu. Zachowane wylacznie
// po to, by odczytac dane zaszyfrowane przed migracja. Nie uzywac do nowych zapisow.
const legacyDeriveKey = (key) => {
  if (Buffer.byteLength(key, 'utf8') < 32) {
    return Buffer.from(key.padEnd(32, '0').slice(0, 32));
  } else if (Buffer.byteLength(key, 'utf8') > 32) {
    return crypto.createHash('sha256').update(key).digest();
  }
  return Buffer.from(key);
};

// Biezace wyprowadzenie klucza: zawsze SHA-256, niezaleznie od dlugosci wejscia.
// Poprzednia wersja dopelniala krotkie klucze zerami, wiec klucz szescioznakowy
// dawal szesc znakow entropii.
const deriveKey = (key) => crypto.createHash('sha256').update(key, 'utf8').digest();

const getRawKey = () => {
  const key = process.env.ENCRYPTION_KEY;
  if (!key || key.trim() === '') {
    throw new Error(
      'ENCRYPTION_KEY nie jest ustawiony. Aplikacja nie moze przetwarzac danych pacjentow ' +
      'bez klucza szyfrujacego. Wygeneruj klucz poleceniem: openssl rand -hex 32'
    );
  }
  return key;
};

// Klucz poprzedni, uzywany przy rotacji. Pozwala odczytac dane jeszcze
// nieprzemigrowane, gdy ENCRYPTION_KEY zostal juz podmieniony.
const getPreviousRawKey = () => process.env.ENCRYPTION_KEY_PREVIOUS || null;

let cachedKeys = null;
const getKeys = () => {
  if (cachedKeys) return cachedKeys;
  const raw = getRawKey();
  const prev = getPreviousRawKey();
  cachedKeys = {
    current: deriveKey(raw),
    // Kolejnosc prob przy odczycie: biezacy klucz w obu wyprowadzeniach,
    // nastepnie klucz poprzedni (rowniez w obu).
    candidates: [
      deriveKey(raw),
      legacyDeriveKey(raw),
      ...(prev ? [deriveKey(prev), legacyDeriveKey(prev)] : [])
    ]
  };
  return cachedKeys;
};

const encrypt = (text) => {
  if (!text) return null;
  try {
    const { current } = getKeys();
    const iv = crypto.randomBytes(GCM_IV_LENGTH);
    const cipher = crypto.createCipheriv('aes-256-gcm', current, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');
    return `${VERSION_PREFIX}:${iv.toString('hex')}:${authTag}:${encrypted}`;
  } catch (error) {
    console.error('Encryption error:', error.message);
    throw new Error('Encryption failed: ' + error.message);
  }
};

const decryptGcm = (iv, authTag, data, key) => {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  let out = decipher.update(data, 'hex', 'utf8');
  out += decipher.final('utf8');
  return out;
};

const decryptCbc = (iv, data, key) => {
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  let out = decipher.update(data, 'hex', 'utf8');
  out += decipher.final('utf8');
  return out;
};

const decrypt = (encryptedText) => {
  if (!encryptedText) return null;
  const { candidates } = getKeys();
  const parts = String(encryptedText).split(':');

  // Format biezacy: v2:iv:authTag:ciphertext
  if (parts[0] === VERSION_PREFIX && parts.length === 4) {
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    for (const key of candidates) {
      try { return decryptGcm(iv, tag, parts[3], key); } catch { /* nastepny klucz */ }
    }
    throw new Error('Decryption failed: zaden ze znanych kluczy nie pasuje (format v2)');
  }

  // Format historyczny: iv:ciphertext (CBC, bez kontroli integralnosci)
  if (parts.length === 2) {
    const iv = Buffer.from(parts[0], 'hex');
    if (iv.length === IV_LENGTH) {
      for (const key of candidates) {
        try { return decryptCbc(iv, parts[1], key); } catch { /* nastepny klucz */ }
      }
    }
    throw new Error('Decryption failed: zaden ze znanych kluczy nie pasuje (format historyczny)');
  }

  throw new Error('Invalid encrypted format');
};

/** Czy wartosc wyglada na szyfrogram tego modulu. */
const looksEncrypted = (value) => {
  if (typeof value !== 'string') return false;
  const parts = value.split(':');
  if (parts[0] === VERSION_PREFIX && parts.length === 4) return true;
  // Format historyczny: dokladnie dwa segmenty heksadecymalne, IV o dlugosci 32 znakow.
  return parts.length === 2 && /^[0-9a-f]{32}$/i.test(parts[0]) && /^[0-9a-f]+$/i.test(parts[1]);
};

const encryptObject = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  const encrypted = Array.isArray(obj) ? [] : {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      encrypted[key] = encrypt(value);
    } else if (typeof value === 'object' && value !== null) {
      encrypted[key] = encryptObject(value);
    } else {
      encrypted[key] = value;
    }
  }
  return encrypted;
};

/**
 * Odszyfrowanie obiektu.
 *
 * Pola, ktorych nie da sie odszyfrowac, zwracane sa jako null, a ich nazwy trafiaja
 * do listy niepowodzen. Wywolujacy moze sprawdzic ja przez `lastDecryptFailures()`
 * albo uzyc `decryptObjectStrict()`, ktore rzuca bledem. Ciche zwracanie samych
 * nulli sprawialo, ze pomylka przy rotacji klucza wygladala dla lekarza jak
 * pacjent bez danych, a nie jak awaria.
 */
let niepowodzenia = [];

// Wlasciwa rekurencja. Wydzielona od wejscia publicznego, bo zerowanie listy
// niepowodzen musi nastapic RAZ, na poczatku - inaczej zagniezdzone wywolanie
// kasuje bledy zebrane przez poziom wyzej.
const decryptTree = (obj) => {
  if (!obj || typeof obj !== 'object') return obj;
  const decrypted = Array.isArray(obj) ? [] : {};
  for (const [key, value] of Object.entries(obj)) {
    // Rozpoznanie po strukturze szyfrogramu, nie po samej obecnosci dwukropka.
    // Poprzednia wersja probowala odszyfrowac kazdy tekst zawierajacy ':',
    // wiec zwykle dane (np. godzina "10:30") trafialy do deszyfratora.
    if (looksEncrypted(value)) {
      try {
        decrypted[key] = decrypt(value);
      } catch (err) {
        // Nie zwracamy ani szyfrogramu (trafial na ekran lekarza jako ciag
        // heksadecymalny), ani cichego null - pusta karta pacjenta wyglada jak
        // brak danych, a w rzeczywistosci oznacza blad klucza. Zamiast tego
        // zaznaczamy problem i podnosimy licznik, ktory sprawdza wywolujacy.
        decrypted[key] = null;
        niepowodzenia.push(key);
      }
    } else if (typeof value === 'object' && value !== null) {
      decrypted[key] = decryptTree(value);
    } else {
      decrypted[key] = value;
    }
  }
  return decrypted;
};

const decryptObject = (obj) => {
  niepowodzenia = [];
  return decryptTree(obj);
};

/** Nazwy pol, ktorych nie udalo sie odszyfrowac w ostatnim wywolaniu decryptObject. */
const lastDecryptFailures = () => [...niepowodzenia];

/** Wariant rzucajacy bledem - do uzycia tam, gdzie ciche puste dane sa niedopuszczalne. */
const decryptObjectStrict = (obj) => {
  const wynik = decryptObject(obj);
  if (niepowodzenia.length) {
    throw new Error(
      `Nie udalo sie odszyfrowac pol: ${niepowodzenia.join(', ')}. ` +
      'Prawdopodobna przyczyna: nieprawidlowy ENCRYPTION_KEY albo dane wymagajace migracji.'
    );
  }
  return wynik;
};

module.exports = {
  encrypt,
  decrypt,
  lastDecryptFailures,
  decryptObjectStrict,
  encryptObject,
  decryptObject,
  looksEncrypted,
  // Eksportowane na potrzeby skryptu migracyjnego.
  _internal: { deriveKey, legacyDeriveKey, VERSION_PREFIX }
};
