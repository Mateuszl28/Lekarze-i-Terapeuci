const rateLimit = require('express-rate-limit');
const helmet = require('helmet');

/**
 * Zabezpieczenia warstwy aplikacyjnej.
 *
 * Przed zmiana nie bylo zadnego z ponizszych: logowanie mozna bylo probowac
 * bez ograniczen, kody rabatowe zgadywac hurtowo, a odpowiedzi nie zawieraly
 * naglowkow bezpieczenstwa.
 */

// ---------------------------------------------------------------------------
// Ograniczenie liczby zadan
// ---------------------------------------------------------------------------

// Klucz liczenia zadan zostawiamy domyslny. Wlasny `(req) => req.ip` grupowalby
// adresy IPv6 pojedynczo, a uzytkownik takiej sieci dysponuje cala pula adresow -
// limit dalo sie obejsc zmieniajac ostatni segment. Domyslny generator biblioteki
// grupuje IPv6 po prefiksie /64. Poprawny odczyt adresu za posrednikiem zapewnia
// `app.set('trust proxy', 1)` w index.js.

const komunikat = (sekundy) => ({
  success: false,
  message: `Zbyt wiele prób. Prosimy spróbować ponownie za ${Math.ceil(sekundy / 60)} min.`
});

/** Logowanie i rejestracja - najczestszy cel prob odgadniecia hasla. */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  // Udane logowanie nie powinno zuzywac limitu - inaczej osoba pracujaca
  // na kilku urzadzeniach zostanie zablokowana mimo poprawnego hasla.
  skipSuccessfulRequests: true,
  message: komunikat(15 * 60)
});

/** Weryfikacja kodow rabatowych - zabezpieczenie przed zgadywaniem kodow. */
const discountLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: komunikat(10 * 60)
});

/** Formularze publiczne - zgloszenia pacjentow i kontakt. */
const publicFormLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: komunikat(60 * 60)
});

/** Ogolny limit dla calego API - zabezpieczenie przed zalewem zadan. */
const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: komunikat(60)
});

// ---------------------------------------------------------------------------
// Naglowki bezpieczenstwa
// ---------------------------------------------------------------------------

const securityHeaders = helmet({
  // API nie serwuje stron HTML poza katalogiem /uploads, wiec polityka
  // moze byc restrykcyjna.
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'none'"]
    }
  },
  // Zasoby z /uploads pobiera frontend z innej domeny.
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  referrerPolicy: { policy: 'no-referrer' },
  // HSTS ma sens WYLACZNIE za HTTPS. Wyslany na srodowisku dzialajacym po HTTP
  // (np. demo) instruuje przegladarke, by wymuszala HTTPS na calym hoscie, gdzie
  // TLS nie istnieje - efektem jest "Failed to fetch". Sterowane zmienna DISABLE_HSTS.
  hsts: process.env.DISABLE_HSTS === 'true'
    ? false
    : { maxAge: 31536000, includeSubDomains: true }
});

// ---------------------------------------------------------------------------
// Ochrona przed wstrzyknieciem operatorow zapytan
// ---------------------------------------------------------------------------

/**
 * Usuwa z danych wejsciowych klucze zaczynajace sie od '$' oraz zawierajace kropke.
 *
 * Bez tego tresc typu {"email": {"$gt": ""}} trafiala prosto do zapytania i wybierala
 * dowolnego uzytkownika. Samo logowanie i tak wymagalo poprawnego hasla, ale inne
 * sciezki konczyly sie bledem 500, a czesc zapytan mogla zwrocic cudze dane.
 *
 * Napisane recznie zamiast biblioteki: express-mongo-sanitize modyfikuje req.query,
 * ktory w Express 5 jest tylko do odczytu.
 */
function stripOperators(value, depth = 0) {
  // Po przekroczeniu glebokosci ODRZUCAMY poddrzewo zamiast przepuszczac je bez
  // sprawdzenia. Wczesniejsze `return value` sprawialo, ze operator zagniezdzony
  // glebiej niz limit przechodzil nietkniety - czyli dokladnie tak, jak chcialby
  // to zrobic atakujacy.
  if (depth > 8) return undefined;
  if (value === null || typeof value !== 'object') return value;

  if (Array.isArray(value)) return value.map(v => stripOperators(v, depth + 1));

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (k.startsWith('$') || k.includes('.')) continue;
    out[k] = stripOperators(v, depth + 1);
  }
  return out;
}

const sanitizeInput = (req, res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = stripOperators(req.body);
  }
  // req.query w Express 5 ma tylko getter - nadpisujemy wlasciwosc na obiekcie zadania.
  if (req.query && typeof req.query === 'object') {
    const oczyszczone = stripOperators(req.query);
    Object.defineProperty(req, 'query', {
      value: oczyszczone,
      writable: true,
      configurable: true
    });
  }
  if (req.params && typeof req.params === 'object') {
    req.params = stripOperators(req.params);
  }
  next();
};

module.exports = {
  authLimiter,
  discountLimiter,
  publicFormLimiter,
  globalLimiter,
  securityHeaders,
  sanitizeInput,
  stripOperators
};
