const crypto = require('crypto');

// Podpisany token linku do dokonczenia platnosci.
//
// Pacjent moze zlozyc zgloszenie bez zakladania konta, wiec link z przypomnienia
// musi dzialac bez logowania. Samo ObjectId zgloszenia sie do tego nie nadaje:
// jest przewidywalne (rosnaca czesc czasowa + licznik), wiec podanie go w URL-u
// pozwalaloby wyliczac cudze zamowienia i tworzyc dla nich sesje platnosci.
//
// Dlatego token niesie identyfikator zgloszenia razem z data waznosci i jest
// podpisany HMAC-SHA256 sekretem serwera. Bez sekretu nie da sie ani podrobic
// tokenu, ani przedluzyc jego waznosci.
//
// Format: base64url("<submissionId>.<expSeconds>") + "." + base64url(hmac)

const TOKEN_VERSION_SEPARATOR = '.';
const DEFAULT_TTL_DAYS = 14;

/**
 * Sekret do podpisywania linkow platnosci.
 *
 * Celowo NIE ma tu wartosci domyslnej. Zaszyty w kodzie fallback (jak w
 * utils/encryption.js czy dawnym JWT_SECRET) oznacza, ze kazdy, kto zna
 * repozytorium, potrafi wygenerowac wazny link do dowolnego zgloszenia.
 * Brak konfiguracji ma sie ujawnic natychmiast i glosno.
 */
function getSecret() {
  const secret = process.env.PAYMENT_LINK_SECRET;
  if (!secret || String(secret).trim().length < 16) {
    throw new Error(
      'PAYMENT_LINK_SECRET is not configured (min. 16 characters) - refusing to sign or verify payment links'
    );
  }
  return String(secret);
}

/**
 * Sprawdza konfiguracje bez rzucania wyjatku - do uzycia przy starcie procesu.
 */
function isConfigured() {
  try {
    getSecret();
    return true;
  } catch {
    return false;
  }
}

function base64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(str) {
  return Buffer.from(String(str).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function sign(payload) {
  return base64url(crypto.createHmac('sha256', getSecret()).update(payload).digest());
}

/**
 * Tworzy token dla zgloszenia.
 *
 * @param {string|object} submissionId identyfikator zgloszenia
 * @param {object} [options] { ttlDays } - domyslnie PAYMENT_LINK_TTL_DAYS lub 14 dni
 * @returns {string} token do umieszczenia w URL-u
 */
function createPaymentToken(submissionId, options = {}) {
  const id = String(submissionId || '');
  if (!id) throw new Error('createPaymentToken: submissionId is required');

  const ttlDays = Number(options.ttlDays || process.env.PAYMENT_LINK_TTL_DAYS || DEFAULT_TTL_DAYS);
  const safeTtlDays = Number.isFinite(ttlDays) && ttlDays > 0 ? ttlDays : DEFAULT_TTL_DAYS;

  const expSeconds = Math.floor(Date.now() / 1000) + Math.round(safeTtlDays * 24 * 60 * 60);
  const payload = `${id}.${expSeconds}`;

  return `${base64url(payload)}${TOKEN_VERSION_SEPARATOR}${sign(payload)}`;
}

/**
 * Weryfikuje token. Nie dotyka bazy danych - sprawdza wylacznie podpis i waznosc.
 *
 * @param {string} token
 * @returns {{ ok: boolean, submissionId?: string, expiresAt?: Date, reason?: string }}
 */
function verifyPaymentToken(token) {
  if (!token || typeof token !== 'string') {
    return { ok: false, reason: 'missing' };
  }

  const parts = token.split(TOKEN_VERSION_SEPARATOR);
  if (parts.length !== 2) {
    return { ok: false, reason: 'malformed' };
  }

  const [encodedPayload, providedSignature] = parts;

  let payload;
  try {
    payload = fromBase64url(encodedPayload).toString('utf8');
  } catch {
    return { ok: false, reason: 'malformed' };
  }

  let expectedSignature;
  try {
    expectedSignature = sign(payload);
  } catch (err) {
    // Brak sekretu - blad konfiguracji, nie blad uzytkownika.
    return { ok: false, reason: 'not_configured' };
  }

  // Porownanie w stalym czasie, zeby nie dalo sie odgadywac podpisu bajt po bajcie.
  const a = Buffer.from(expectedSignature);
  const b = Buffer.from(String(providedSignature));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: 'bad_signature' };
  }

  const separatorIndex = payload.lastIndexOf('.');
  if (separatorIndex <= 0) {
    return { ok: false, reason: 'malformed' };
  }

  const submissionId = payload.slice(0, separatorIndex);
  const expSeconds = Number(payload.slice(separatorIndex + 1));

  if (!submissionId || !Number.isFinite(expSeconds)) {
    return { ok: false, reason: 'malformed' };
  }
  if (expSeconds * 1000 <= Date.now()) {
    return { ok: false, reason: 'expired' };
  }

  return { ok: true, submissionId, expiresAt: new Date(expSeconds * 1000) };
}

/**
 * Pelny adres linku ponowienia platnosci, gotowy do wstawienia w e-mail.
 * Link prowadzi do backendu, bo to on waliduje token i tworzy nowa sesje platnosci.
 */
function buildPaymentRetryUrl(submissionId, options = {}) {
  const base = (process.env.PUBLIC_API_URL || process.env.BACKEND_URL || 'http://localhost:4000').replace(/\/+$/, '');
  return `${base}/api/payments/retry/${createPaymentToken(submissionId, options)}`;
}

module.exports = {
  createPaymentToken,
  verifyPaymentToken,
  buildPaymentRetryUrl,
  isConfigured,
};
