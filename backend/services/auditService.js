const AuditLog = require('../models/AuditLog');

// Pola, ktorych wartosci NIGDY nie trafiaja do logu. Historia aktywnosci jest
// widoczna dla administratora i handlowcow, a czesc tych pol to dane medyczne,
// sekrety albo dane osobowe podlegajace RODO. Logujemy wtedy sam fakt zmiany
// pola, bez wartosci "przed"/"po".
const POLA_WRAZLIWE = new Set([
  'password',
  'refreshToken',
  'encryptedData',
  'encryptedMedicalInfo',
  'voipPhoneEncrypted',
  'pesel',
  'cvPath'
]);

// Pola techniczne, ktorych zmiana nic nie wnosi do historii.
const POLA_POMIJANE = new Set(['updatedAt', 'createdAt', '__v', '_id']);

// Klucz porownania - sluzy WYLACZNIE do wykrycia, czy wartosc sie zmienila.
// Nigdy nie trafia do bazy. ObjectId i Date sprowadzamy do stringa, zeby te
// same wartosci w roznych instancjach nie dawaly falszywych roznic.
function kluczPorownania(v) {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object' && typeof v.toHexString === 'function') return v.toHexString();
  if (Array.isArray(v) || typeof v === 'object') return JSON.stringify(v);
  return v;
}

// Wartosc faktycznie zapisywana do logu.
//
// Obiektow i tablic NIE serializujemy. Denylista dziala tylko na kluczach
// najwyzszego poziomu, wiec zrzut zagniezdzonej struktury przemycilby do logu
// dane, ktorych ta lista nie widzi - np. tablice notatek albo poddokument
// z PESEL-em. Sam fakt zmiany wystarcza, a diff blobu JSON i tak jest
// nieczytelny.
function wartoscDoZapisu(v) {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object' && typeof v.toHexString === 'function') return v.toHexString();
  if (Array.isArray(v)) return `[lista: ${v.length} poz.]`;
  if (typeof v === 'object') return '[obiekt]';
  return v;
}

/**
 * Porownuje stan encji przed i po zmianie i zwraca liste roznic w formacie
 * `changes` modelu AuditLog.
 *
 * Wartosci pol z denylisty sa maskowane, a wartosci zlozone (obiekty, tablice)
 * nigdy nie sa zrzucane w calosci - patrz `wartoscDoZapisu`.
 *
 * @param {object} przed - stan sprzed zmiany (np. `doc.toObject()`)
 * @param {object} po    - stan po zmianie
 * @param {string[]} [tylkoPola] - jesli podane, porownujemy wylacznie te pola.
 *   Zalecane przy encjach z danymi wrazliwymi (np. PatientSubmission), gdzie
 *   bezpieczniej jest wyliczyc pola dozwolone niz polegac na denyliscie.
 * @returns {Array<{field: string, from: *, to: *}>}
 */
function policzZmiany(przed = {}, po = {}, tylkoPola = null) {
  const zmiany = [];
  const klucze = tylkoPola
    ? new Set(tylkoPola)
    : new Set([...Object.keys(przed || {}), ...Object.keys(po || {})]);

  for (const klucz of klucze) {
    if (POLA_POMIJANE.has(klucz)) continue;

    if (kluczPorownania(przed?.[klucz]) === kluczPorownania(po?.[klucz])) continue;

    if (POLA_WRAZLIWE.has(klucz)) {
      zmiany.push({ field: klucz, from: '[ukryte]', to: '[zmienione]' });
    } else {
      zmiany.push({
        field: klucz,
        from: wartoscDoZapisu(przed?.[klucz]),
        to: wartoscDoZapisu(po?.[klucz])
      });
    }
  }

  return zmiany;
}

/**
 * Zapisuje wpis do historii aktywnosci.
 *
 * Swiadomie nie rzuca wyjatkiem i nie jest awaitowany w kontrolerach: audyt
 * jest funkcja poboczna i awaria zapisu logu nie moze wywrocic operacji
 * biznesowej, ktora juz sie powiodla.
 *
 * @param {object} opcje
 * @param {object} [opcje.req]        - request, zrodlo danych autora i IP
 * @param {string} opcje.action       - jedna z wartosci enum `action`
 * @param {string} opcje.entityType   - jedna z wartosci enum `entityType`
 * @param {*}      [opcje.entityId]
 * @param {string} [opcje.entityLabel] - czytelna nazwa encji, np. nazwa firmy
 * @param {Array}  [opcje.changes]
 * @returns {Promise<void>}
 */
async function logActivity({ req, action, entityType, entityId = null, entityLabel = null, changes = [] }) {
  try {
    const autor = req?.user || null;

    await AuditLog.create({
      // authMiddleware ustawia `id`, nie `_id` - kolejnosc ma znaczenie.
      actor: autor?.id || autor?._id || null,
      actorEmail: autor?.email || null,
      actorRole: autor?.role || null,
      action,
      entityType,
      entityId,
      entityLabel,
      changes,
      ipAddress: req?.ip || req?.headers?.['x-forwarded-for'] || null
    });
  } catch (err) {
    // Log audytu nie moze przerwac operacji biznesowej - patrz komentarz wyzej.
    console.error('[audit] Nie udalo sie zapisac wpisu historii aktywnosci:', err.message);
  }
}

module.exports = { logActivity, policzZmiany };
