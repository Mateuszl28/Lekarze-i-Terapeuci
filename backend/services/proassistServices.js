const proassistClient = require('./proassistClient');
const { PRICE_LIST } = require('./pricing');

/**
 * Dobor uslugi ProAssist do zamowionego swiadczenia.
 *
 * Wczesniej trzy miejsca (tworzenie wizyty, wolne terminy, skrypt diagnostyczny)
 * bralo po prostu PIERWSZA usluge z listy specjalisty:
 *
 *     serviceId = parseInt(services[0].id, 10) || 1;
 *
 * Lista z ProAssist nie jest uporzadkowana wedlug niczego istotnego, wiec kazda
 * wizyta trafiala na przypadkowa pozycje - w praktyce na "usluge wdrozenia",
 * ktora u wielu specjalistow jest pierwsza. Do dokumentacji i rozliczen szedl
 * zapis o innym swiadczeniu, niz pacjent kupil.
 *
 * Kolejnosc dopasowania (pierwsze trafienie wygrywa):
 *   1. jawne mapowanie z PROASSIST_SERVICE_MAP,
 *   2. dokladna zgodnosc nazwy,
 *   3. ta sama pozycja cennika (wzorce z services/pricing.js),
 *   4. najlepsze pokrycie slow,
 *   5. pierwsza usluga NIETECHNICZNA (z ostrzezeniem),
 *   6. brak - wolajacy decyduje, co zrobic.
 */

// Pozycje, ktore w ProAssist opisuja obsluge samego systemu, a nie swiadczenie
// dla pacjenta. Nigdy nie moga zostac wybrane automatycznie.
const POZYCJE_TECHNICZNE = /wdro[zż]en|implementac|szkolen|instalac|konfigurac|abonament|serwis|testow|probn|demo|przyk[łl]ad/i;

// Lista uslug specjalisty zmienia sie rzadko, a przy kazdej wizycie i przy kazdym
// odpytaniu o wolne terminy szlo osobne zadanie do ProAssist.
const CACHE_MS = 5 * 60 * 1000;
const cache = new Map();

function normalizuj(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // usuniecie znakow diakrytycznych
    .replace(/ł/g, 'l')                          // "ł" nie rozklada sie w NFD
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function nazwaUslugi(u) {
  return u?.name || u?.title || u?.serviceName || '';
}

function czasUslugi(u) {
  const n = parseInt(u?.lengthTime, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function idUslugi(u) {
  const id = u?.id ?? u?.serviceId ?? u?.servicesId;
  const n = parseInt(id, 10);
  return Number.isInteger(n) ? n : null;
}

/**
 * Jawne mapowanie nazw naszych uslug na identyfikatory ProAssist.
 * Format: PROASSIST_SERVICE_MAP='{"L4 online": 12, "e-Recepta online": 8}'
 * Klucze porownujemy po normalizacji, wiec wielkosc liter i ogonki nie maja znaczenia.
 */
function mapaZeSrodowiska() {
  const surowa = process.env.PROASSIST_SERVICE_MAP;
  if (!surowa) return null;
  try {
    const obj = JSON.parse(surowa);
    const mapa = new Map();
    for (const [k, v] of Object.entries(obj)) {
      const id = parseInt(v, 10);
      if (Number.isInteger(id)) mapa.set(normalizuj(k), id);
    }
    return mapa.size ? mapa : null;
  } catch (e) {
    console.error('PROASSIST_SERVICE_MAP: nieprawidłowy JSON -', e.message);
    return null;
  }
}

async function pobierzUslugi(specialistId) {
  const klucz = String(specialistId);
  const zapisane = cache.get(klucz);
  if (zapisane && Date.now() < zapisane.expiresAt) return zapisane.uslugi;

  const dane = await proassistClient.getSpecialistServices(specialistId);
  const uslugi = (Array.isArray(dane) ? dane : (dane?.member || []))
    .filter(u => idUslugi(u) !== null);

  // Czas trwania jest tylko w /services-details. Dociagamy go osobno i laczymy po
  // `servicesId` - w tamtej odpowiedzi `id` oznacza przypisanie usluga-specjalista-
  // -placowka, a nie usluge, wiec nie nadaje sie ani do wizyty, ani do laczenia.
  // Brak tych danych nie moze przewrocic doboru uslugi, dlatego bez rzucania bledu.
  try {
    const szczegoly = await proassistClient.getSpecialistServiceDetails(specialistId);
    const lista = Array.isArray(szczegoly) ? szczegoly : (szczegoly?.member || []);
    const czasWgUslugi = new Map();
    for (const s of lista) {
      const sid = parseInt(s?.servicesId, 10);
      const czas = parseInt(s?.lengthTime, 10);
      if (Number.isInteger(sid) && Number.isInteger(czas) && czas > 0) czasWgUslugi.set(sid, czas);
    }
    for (const u of uslugi) {
      const czas = czasWgUslugi.get(idUslugi(u));
      if (czas) u.lengthTime = czas;
    }
  } catch (e) {
    console.warn('ProAssist: nie udalo sie pobrac czasow trwania uslug -', e.message);
  }

  cache.set(klucz, { uslugi, expiresAt: Date.now() + CACHE_MS });
  return uslugi;
}

// Liczba wspolnych slow miedzy szukana nazwa a nazwa uslugi, wazona dlugoscia slowa.
// Slowa krotsze niz 4 znaki pomijamy - "online", "wizyta" czy "i" laczy wszystko
// ze wszystkim i psuloby ranking.
function pokrycie(a, b) {
  const slowaA = new Set(normalizuj(a).split(' ').filter(w => w.length >= 4));
  const slowaB = new Set(normalizuj(b).split(' ').filter(w => w.length >= 4));
  if (!slowaA.size || !slowaB.size) return 0;
  let wspolne = 0;
  for (const w of slowaA) if (slowaB.has(w)) wspolne += w.length;
  return wspolne;
}

/**
 * Dobiera identyfikator uslugi ProAssist do zamowionego swiadczenia.
 *
 * @param {number|string} specialistId  identyfikator specjalisty w ProAssist
 * @param {object} zamowienie           { serviceType, specialization, submissionType }
 * @returns {Promise<{id: number|null, name: string, sposob: string, dostepne: string[]}>}
 *          `sposob` opisuje, na jakiej podstawie zapadl wybor - trafia do logu.
 */
async function resolveServiceId(specialistId, zamowienie = {}) {
  const uslugi = await pobierzUslugi(specialistId);
  const dostepne = uslugi.map(u => `${idUslugi(u)}:${nazwaUslugi(u)}`);

  if (!uslugi.length) {
    return { id: null, name: '', lengthTime: null, sposob: 'brak usług u specjalisty', dostepne };
  }

  // Nazwy, po ktorych szukamy - od najbardziej konkretnej.
  const szukane = [zamowienie.serviceType, zamowienie.specialization].filter(Boolean);

  // 1. Jawne mapowanie z konfiguracji. Ma pierwszenstwo przed heurystyka, bo jest
  //    decyzja operatora, a nie zgadywaniem po nazwie.
  const mapa = mapaZeSrodowiska();
  if (mapa) {
    for (const s of szukane) {
      const id = mapa.get(normalizuj(s));
      if (id != null) {
        const u = uslugi.find(x => idUslugi(x) === id);
        return { id, name: nazwaUslugi(u) || '(spoza listy specjalisty)', lengthTime: czasUslugi(u), sposob: 'PROASSIST_SERVICE_MAP', dostepne };
      }
    }
  }

  // 2. Dokladna zgodnosc nazwy po normalizacji.
  for (const s of szukane) {
    const cel = normalizuj(s);
    const u = uslugi.find(x => normalizuj(nazwaUslugi(x)) === cel);
    if (u) return { id: idUslugi(u), name: nazwaUslugi(u), lengthTime: czasUslugi(u), sposob: 'dokładna nazwa', dostepne };
  }

  // 3. Ta sama pozycja cennika. Jesli zamowienie pasuje do wzorca "l4|zwolnienie",
  //    szukamy uslugi ProAssist, ktora pasuje do tego samego wzorca.
  for (const s of szukane) {
    const pozycja = PRICE_LIST.find(p => p.match.test(s));
    if (!pozycja) continue;
    const u = uslugi.find(x => pozycja.match.test(nazwaUslugi(x)));
    if (u) return { id: idUslugi(u), name: nazwaUslugi(u), lengthTime: czasUslugi(u), sposob: `wzorzec cennika (${pozycja.label})`, dostepne };
  }

  // 4. Najlepsze pokrycie slow - ratuje przypadki w rodzaju
  //    "Konsultacja dermatologiczna" vs "Dermatologia - konsultacja online".
  let najlepsza = null, najlepszyWynik = 0;
  for (const s of szukane) {
    for (const u of uslugi) {
      const w = pokrycie(s, nazwaUslugi(u));
      if (w > najlepszyWynik) { najlepszyWynik = w; najlepsza = u; }
    }
  }
  if (najlepsza && najlepszyWynik >= 5) {
    return { id: idUslugi(najlepsza), name: nazwaUslugi(najlepsza), lengthTime: czasUslugi(najlepsza), sposob: 'zbieżność nazw', dostepne };
  }

  // 5. Nic nie pasuje. Bierzemy pierwsza usluge, ktora NIE jest pozycja techniczna -
  //    to wlasnie one (np. "usługa wdrożenia") trafialy tu wczesniej jako services[0].
  const nietechniczne = uslugi.filter(u => !POZYCJE_TECHNICZNE.test(nazwaUslugi(u)));
  if (nietechniczne.length) {
    return {
      id: idUslugi(nietechniczne[0]),
      name: nazwaUslugi(nietechniczne[0]),
      lengthTime: czasUslugi(nietechniczne[0]),
      sposob: 'awaryjnie: pierwsza usługa nietechniczna',
      dostepne
    };
  }

  // 6. U specjalisty sa wylacznie pozycje techniczne - nie ma czego wybrac.
  return { id: null, name: '', lengthTime: null, sposob: 'tylko pozycje techniczne', dostepne };
}

// Do testow i po zmianie konfiguracji uslug w ProAssist.
function clearCache() {
  cache.clear();
}

module.exports = { resolveServiceId, clearCache, czasUslugi, POZYCJE_TECHNICZNE, normalizuj, pokrycie };
