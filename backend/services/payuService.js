const crypto = require('crypto');
const axios = require('axios');

/**
 * Integracja z bramka PayU (REST API v2.1).
 *
 * Podzial odpowiedzialnosci jest taki sam jak przy Stripe: tutaj jest wylacznie
 * rozmowa z bramka (token, zalozenie zamowienia, weryfikacja podpisu powiadomienia),
 * a decyzja "co to znaczy dla zgloszenia" zapada w paymentController.
 *
 * Zmienne srodowiskowe:
 *   PAYU_CLIENT_ID      - client_id z panelu PayU (OAuth)
 *   PAYU_CLIENT_SECRET  - client_secret z panelu PayU (OAuth)
 *   PAYU_POS_ID         - identyfikator punktu platnosci (merchantPosId)
 *   PAYU_MD5_KEY        - drugi klucz (MD5) - WYLACZNIE do weryfikacji podpisu
 *                         powiadomien. Bez niego powiadomienia sa odrzucane.
 *   PAYU_ENV            - 'production' albo 'sandbox' (domyslnie sandbox)
 *
 * Kwoty: PayU przyjmuje najmniejsza jednostke waluty jako TEKST ("1000" = 10,00 zl).
 * W systemie trzymamy grosze, wiec przekazujemy je bez przeliczania - tylko jako string.
 */

const SANDBOX_URL = 'https://secure.snd.payu.com';
const PRODUCTION_URL = 'https://secure.payu.com';

const baseUrl = () =>
  (process.env.PAYU_ENV || '').toLowerCase() === 'production' ? PRODUCTION_URL : SANDBOX_URL;

// Bramka jest skonfigurowana dopiero, gdy komplet danych jest obecny. Braki
// zglaszamy jawnie, zeby blad konfiguracji nie ujawnial sie dopiero pacjentowi
// w trakcie platnosci - tak jak przy Stripe (patrz paymentController).
function isConfigured() {
  return Boolean(
    process.env.PAYU_CLIENT_ID &&
    process.env.PAYU_CLIENT_SECRET &&
    process.env.PAYU_POS_ID
  );
}

function brakujaceZmienne() {
  return ['PAYU_CLIENT_ID', 'PAYU_CLIENT_SECRET', 'PAYU_POS_ID', 'PAYU_MD5_KEY']
    .filter(k => !process.env[k]);
}

// --- Token OAuth ------------------------------------------------------------
//
// Token zyje ok. 12 godzin. Trzymamy go w pamieci procesu i odnawiamy z zapasem
// 60 sekund - bez tego kazde zamowienie kosztowalo dodatkowe zadanie do bramki,
// a token przeterminowany dokladnie w locie wywracal platnosc.
let cache = { token: null, expiresAt: 0 };

async function getAccessToken() {
  if (cache.token && Date.now() < cache.expiresAt) return cache.token;

  const params = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: process.env.PAYU_CLIENT_ID,
    client_secret: process.env.PAYU_CLIENT_SECRET
  });

  const { data } = await axios.post(
    `${baseUrl()}/pl/standard/user/oauth/authorize`,
    params.toString(),
    {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 10000
    }
  );

  if (!data?.access_token) throw new Error('PayU: brak access_token w odpowiedzi OAuth.');

  cache = {
    token: data.access_token,
    expiresAt: Date.now() + Math.max(0, (Number(data.expires_in) || 43200) - 60) * 1000
  };
  return cache.token;
}

// Token bywa odrzucony wczesniej, niz wynikaloby z expires_in (np. po zmianie
// klucza w panelu). Czyscimy cache, zeby kolejna proba pobrala swiezy.
function invalidateToken() {
  cache = { token: null, expiresAt: 0 };
}

// --- Zalozenie zamowienia ---------------------------------------------------

/**
 * Zaklada zamowienie w PayU i zwraca adres przekierowania pacjenta.
 *
 * @param {object} p
 * @param {string} p.extOrderId   identyfikator zgloszenia po naszej stronie
 * @param {string} p.description  opis widoczny dla pacjenta
 * @param {number} p.amount       kwota w GROSZACH
 * @param {string} p.continueUrl  adres powrotu po platnosci
 * @param {string} p.notifyUrl    adres, na ktory PayU wysle powiadomienie
 * @param {string} p.customerIp   adres IP platnika (wymagany przez PayU)
 * @param {object} [p.buyer]      { email, firstName, lastName }
 * @returns {Promise<{orderId: string, redirectUri: string}>}
 */
async function createOrder(p) {
  if (!isConfigured()) throw new Error('PayU nie jest skonfigurowane.');
  if (!Number.isInteger(p.amount) || p.amount <= 0) {
    throw new Error(`PayU: nieprawidlowa kwota (${p.amount}).`);
  }

  const payload = {
    notifyUrl: p.notifyUrl,
    continueUrl: p.continueUrl,
    customerIp: p.customerIp || '127.0.0.1',
    merchantPosId: String(process.env.PAYU_POS_ID),
    description: p.description || 'Usługa medyczna',
    currencyCode: 'PLN',
    totalAmount: String(p.amount),
    extOrderId: String(p.extOrderId),
    products: [{
      name: p.description || 'Usługa medyczna',
      unitPrice: String(p.amount),
      quantity: '1'
    }]
  };

  // Dane kupujacego sa opcjonalne, ale bez adresu e-mail PayU nie wysle pacjentowi
  // potwierdzenia, a czesc metod platnosci go wymaga.
  if (p.buyer?.email) {
    payload.buyer = {
      email: p.buyer.email,
      firstName: p.buyer.firstName || undefined,
      lastName: p.buyer.lastName || undefined,
      language: 'pl'
    };
  }

  const wyslij = async (token) => axios.post(`${baseUrl()}/api/v2_1/orders`, payload, {
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    timeout: 15000,
    // PayU odpowiada 302 z trescia JSON. Domyslne podazanie za przekierowaniem
    // zgubiloby te tresc (a wraz z nia orderId i redirectUri) i wykonalo GET
    // na strone platnosci. Dlatego 3xx traktujemy jak odpowiedz do odczytania.
    maxRedirects: 0,
    validateStatus: (s) => (s >= 200 && s < 400) || s === 401
  });

  let res = await wyslij(await getAccessToken());
  if (res.status === 401) {
    invalidateToken();
    res = await wyslij(await getAccessToken());
  }

  const data = res.data || {};
  if (data.status?.statusCode !== 'SUCCESS' || !data.redirectUri) {
    throw new Error(
      `PayU: zalozenie zamowienia nieudane (${data.status?.statusCode || res.status}) ` +
      `${data.status?.codeLiteral || ''}`.trim()
    );
  }

  return { orderId: data.orderId, redirectUri: data.redirectUri };
}

// --- Powiadomienia (notify) -------------------------------------------------

/**
 * Weryfikuje podpis powiadomienia PayU.
 *
 * Podpis liczony jest z DOKLADNYCH bajtow tresci zadania plus drugi klucz (MD5),
 * wiec trasa powiadomienia musi byc zamontowana na express.raw() - po
 * express.json() tresc jest juz przeparsowana i podpis nigdy sie nie zgodzi.
 * To ta sama zasada, co przy webhooku Stripe (index.js).
 *
 * Naglowek ma postac:
 *   sender=checkout;signature=<md5>;algorithm=MD5;content=DOCUMENT
 *
 * @param {Buffer|string} rawBody surowa tresc zadania
 * @param {string} header         zawartosc naglowka OpenPayU-Signature
 * @returns {{ok: boolean, message?: string}}
 */
function verifyNotificationSignature(rawBody, header) {
  if (!process.env.PAYU_MD5_KEY) {
    return { ok: false, message: 'Brak PAYU_MD5_KEY - nie ma czym zweryfikowac podpisu.' };
  }
  if (!header) return { ok: false, message: 'Brak nagłówka OpenPayU-Signature.' };

  const pola = {};
  for (const czesc of String(header).split(';')) {
    const [k, v] = czesc.split('=');
    if (k && v) pola[k.trim()] = v.trim();
  }

  const podpis = pola.signature;
  if (!podpis) return { ok: false, message: 'Nagłówek bez pola signature.' };

  // PayU domyslnie podpisuje MD5; SHA-256 wystepuje w nowszych konfiguracjach POS.
  const algorytm = (pola.algorithm || 'MD5').toUpperCase();
  const nazwa = algorytm === 'SHA-256' || algorytm === 'SHA256' ? 'sha256' : 'md5';

  const tresc = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const oczekiwany = crypto
    .createHash(nazwa)
    .update(Buffer.concat([tresc, Buffer.from(process.env.PAYU_MD5_KEY, 'utf8')]))
    .digest('hex');

  // Porownanie odporne na pomiar czasu - podpis jest danymi od nieznanego nadawcy.
  const a = Buffer.from(oczekiwany, 'utf8');
  const b = Buffer.from(String(podpis).toLowerCase(), 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, message: 'Podpis powiadomienia nie zgadza się z treścią.' };
  }
  return { ok: true };
}

/**
 * Mapuje status zamowienia PayU na wewnetrzny status platnosci zgloszenia.
 * Zwraca null dla statusow przejsciowych, ktore nie zmieniaja stanu zgloszenia.
 *
 * PayU: NEW, PENDING, WAITING_FOR_CONFIRMATION, COMPLETED, CANCELED
 */
function mapStatus(payuStatus) {
  switch (String(payuStatus || '').toUpperCase()) {
    case 'COMPLETED': return 'paid';
    case 'CANCELED': return 'failed';
    case 'PENDING':
    case 'WAITING_FOR_CONFIRMATION':
    case 'NEW': return 'pending';
    default: return null;
  }
}

// --- Zwrot ------------------------------------------------------------------

/**
 * Zleca zwrot calosci albo czesci zamowienia.
 * @param {string} orderId  identyfikator zamowienia w PayU
 * @param {number} [amount] kwota w groszach; brak = zwrot calosci
 */
async function refundOrder(orderId, amount) {
  if (!isConfigured()) throw new Error('PayU nie jest skonfigurowane.');

  const body = {
    refund: {
      description: 'Zwrot za zamówienie',
      ...(amount ? { amount: String(amount) } : {})
    }
  };

  const { data } = await axios.post(`${baseUrl()}/api/v2_1/orders/${orderId}/refunds`, body, {
    headers: { Authorization: `Bearer ${await getAccessToken()}`, 'Content-Type': 'application/json' },
    timeout: 15000
  });

  if (data?.status?.statusCode !== 'SUCCESS') {
    throw new Error(`PayU: zwrot nieudany (${data?.status?.statusCode || 'brak statusu'}).`);
  }
  return data.refund;
}

module.exports = {
  isConfigured,
  brakujaceZmienne,
  createOrder,
  verifyNotificationSignature,
  mapStatus,
  refundOrder,
  baseUrl
};
