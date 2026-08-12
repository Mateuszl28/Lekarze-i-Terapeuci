/**
 * Wczytanie sekretow ze srodowiska.
 *
 * Kazdy z tych sekretow mial wczesniej wartosc domyslna zapisana w kodzie
 * (np. JWT_SECRET = 'your-super-secret-jwt-key-change-in-production'). Poniewaz
 * repozytorium bylo publiczne, klucz podpisujacy tokeny byl powszechnie znany -
 * dowolna osoba mogla wystawic token administratora.
 *
 * Zasada: brak sekretu zatrzymuje aplikacje przy starcie. Lepiej, zeby wdrozenie
 * nie wystartowalo, niz zeby wystartowalo na kluczu z repozytorium.
 */

const REQUIRED = ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'ENCRYPTION_KEY'];

// Minimalna dlugosc sekretu. Sama kontrola "czy niepuste" przepuszczala wartosc
// jednoznakowa, ktora podpisywalaby tokeny administratora rownie chetnie.
const MIN_SECRET_LENGTH = 32;

// Wartosci, ktore kiedys byly wpisane w kodzie albo wyciekly do publicznej
// historii repozytorium. Sprawdzamy je we WSZYSTKICH zmiennych, nie tylko
// wymaganych - klucz bramki platnosci i haslo poczty rowniez wyciekly.
const KNOWN_LEAKED = [
  'your-super-secret-jwt-key-change-in-production',
  'your-super-secret-refresh-key-change-in-production',
  '12345678901234567890123456789012',
  'sk_test_your_stripe_secret_key'
];

// Prefiksy kluczy, ktore wyciekly w calosci. Pelnych wartosci nie zapisujemy
// w repozytorium - porownujemy poczatek, ktory wystarczy do rozpoznania.
const LEAKED_PREFIXES = [
  { zmienna: 'STRIPE_SECRET_KEY', prefiks: 'sk_live_51Tgrjh' },
  { zmienna: 'STRIPE_SECRET_KEY', prefiks: 'sk_test_51Tgrjh' },
  { zmienna: 'STRIPE_SECRET_KEY', prefiks: 'sk_test_51NCef' },
];

function assertSecrets() {
  const missing = REQUIRED.filter(k => !process.env[k] || process.env[k].trim() === '');
  if (missing.length) {
    console.error('\nBRAK WYMAGANYCH ZMIENNYCH SRODOWISKOWYCH:');
    missing.forEach(k => console.error(`  - ${k}`));
    console.error('\nWygeneruj kazda z nich poleceniem:  openssl rand -hex 32');
    console.error('i ustaw w konfiguracji srodowiska przed uruchomieniem aplikacji.\n');
    process.exit(1);
  }

  const tooShort = REQUIRED.filter(k => process.env[k].trim().length < MIN_SECRET_LENGTH);
  if (tooShort.length) {
    console.error(`\nSEKRET ZBYT KROTKI (wymagane min. ${MIN_SECRET_LENGTH} znakow):`);
    tooShort.forEach(k => console.error(`  - ${k} (${process.env[k].trim().length} znakow)`));
    console.error('\nWygeneruj poprawny:  openssl rand -hex 32\n');
    process.exit(1);
  }

  const leaked = Object.keys(process.env).filter(k => KNOWN_LEAKED.includes(process.env[k]));
  LEAKED_PREFIXES.forEach(({ zmienna, prefiks }) => {
    if (process.env[zmienna] && process.env[zmienna].startsWith(prefiks) && !leaked.includes(zmienna)) {
      leaked.push(zmienna);
    }
  });

  if (leaked.length) {
    console.error('\nUZYTO SEKRETU, KTORY WYCIEKL DO PUBLICZNEGO REPOZYTORIUM:');
    leaked.forEach(k => console.error(`  - ${k}`));
    console.error('\nTe wartosci sa publicznie znane i nie chronia niczego.');
    console.error('Patrz ROTACJA-SEKRETOW.md - wymagana wymiana u dostawcy.\n');
    process.exit(1);
  }

  // Sekrety opcjonalne - brak nie zatrzymuje aplikacji, ale ogranicza funkcje.
  //
  // Ostrzezenia dotycza AKTYWNEJ bramki. Wczesniej byly na sztywno o Stripe, wiec
  // wdrozenie na PayU dostawalo mylacy komunikat "platnosci sa wylaczone" mimo
  // poprawnej konfiguracji - i odwrotnie, brak kluczy PayU przechodzil bez slowa.
  const payuKomplet = Boolean(
    process.env.PAYU_CLIENT_ID && process.env.PAYU_CLIENT_SECRET && process.env.PAYU_POS_ID
  );
  const wybrana = (process.env.PAYMENT_PROVIDER || '').toLowerCase().trim();
  const aktywna = wybrana === 'payu' ? 'payu'
    : wybrana === 'stripe' ? 'stripe'
      : payuKomplet ? 'payu'
        : process.env.STRIPE_SECRET_KEY ? 'stripe' : null;

  if (!aktywna) {
    console.warn('UWAGA: zadna bramka platnosci nie jest skonfigurowana - platnosci sa wylaczone.');
    console.warn('       PayU wymaga PAYU_CLIENT_ID, PAYU_CLIENT_SECRET, PAYU_POS_ID, PAYU_MD5_KEY.');
    console.warn('       Stripe wymaga STRIPE_SECRET_KEY i STRIPE_WEBHOOK_SECRET.');
  } else if (aktywna === 'payu') {
    const braki = ['PAYU_CLIENT_ID', 'PAYU_CLIENT_SECRET', 'PAYU_POS_ID'].filter(k => !process.env[k]);
    if (braki.length) {
      console.warn(`UWAGA: wybrano PayU, ale brakuje: ${braki.join(', ')} - platnosci sa wylaczone.`);
    }
    if (!process.env.PAYU_MD5_KEY) {
      console.warn('UWAGA: brak PAYU_MD5_KEY - powiadomienia PayU beda odrzucane,');
      console.warn('       wiec zadne zamowienie nie zostanie oznaczone jako oplacone.');
    }
    if ((process.env.PAYU_ENV || '').toLowerCase() !== 'production') {
      console.warn('UWAGA: PAYU_ENV != production - platnosci ida do sandboxa PayU.');
    }
    if (!process.env.PUBLIC_API_URL && !process.env.BACKEND_URL) {
      console.warn('UWAGA: brak PUBLIC_API_URL - notifyUrl dla PayU wskaze na localhost,');
      console.warn('       wiec powiadomienia o platnosciach nie dotra.');
    }
    // Przy Stripe dowodem uprawnienia do odczytu statusu bylo session_id doklejane
    // przez bramke do adresu powrotnego. PayU nie doklada nic, wiec te role przejmuje
    // podpisany token - a ten wymaga PAYMENT_LINK_SECRET. Bez niego pacjent BEZ KONTA
    // wraca z bramki na strone, ktora nie moze pokazac mu statusu platnosci.
    if (!process.env.PAYMENT_LINK_SECRET) {
      console.warn('UWAGA: PayU + brak PAYMENT_LINK_SECRET - pacjent bez konta nie zobaczy');
      console.warn('       statusu platnosci po powrocie z bramki. Ustaw PAYMENT_LINK_SECRET.');
    }
  } else {
    if (!process.env.STRIPE_SECRET_KEY) {
      console.warn('UWAGA: brak STRIPE_SECRET_KEY - platnosci sa wylaczone.');
    }
    if (!process.env.STRIPE_WEBHOOK_SECRET) {
      console.warn('UWAGA: brak STRIPE_WEBHOOK_SECRET - webhooki platnosci beda odrzucane,');
      console.warn('       wiec zadne zamowienie nie zostanie oznaczone jako oplacone.');
    }
  }
  if (!process.env.PAYMENT_LINK_SECRET) {
    console.warn('UWAGA: brak PAYMENT_LINK_SECRET - linki do ponowienia platnosci sa wylaczone.');
  }
}

module.exports = { assertSecrets, REQUIRED };
