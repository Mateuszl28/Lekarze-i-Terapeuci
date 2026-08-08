const Stripe = require('stripe');
const payu = require('./payuService');

/**
 * Wspolna warstwa nad bramkami platnosci.
 *
 * Powstala przy dokladaniu PayU. Wczesniej tworzenie sesji platnosci bylo wpisane
 * wprost w dwa przeplywy skladania zgloszenia i w ponowienie platnosci - dolozenie
 * drugiej bramki oznaczaloby powielenie tej samej logiki w trzech miejscach.
 *
 * Wybor dostawcy:
 *   PAYMENT_PROVIDER=payu|stripe  - wymusza konkretna bramke,
 *   brak zmiennej                 - PayU, jesli skonfigurowane; inaczej Stripe.
 */

const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

function activeProvider() {
  const wybrany = (process.env.PAYMENT_PROVIDER || '').toLowerCase().trim();
  if (wybrany === 'payu') return payu.isConfigured() ? 'payu' : null;
  if (wybrany === 'stripe') return stripe ? 'stripe' : null;
  if (payu.isConfigured()) return 'payu';
  if (stripe) return 'stripe';
  return null;
}

function isConfigured() {
  return activeProvider() !== null;
}

// Powod braku bramki - do logu i do komunikatu dla obslugi. Nie pokazujemy go
// pacjentowi: tresc mowi o konfiguracji serwera.
function diagnoza() {
  const wybrany = (process.env.PAYMENT_PROVIDER || '').toLowerCase().trim() || '(nieustawione)';
  const braki = payu.brakujaceZmienne();
  return `PAYMENT_PROVIDER=${wybrany}; PayU skonfigurowane=${payu.isConfigured()}` +
    (braki.length ? ` (brakuje: ${braki.join(', ')})` : '') +
    `; Stripe skonfigurowane=${!!stripe}`;
}

/**
 * Zaklada platnosc w aktywnej bramce.
 *
 * @param {object} p
 * @param {object} p.submission   dokument zgloszenia (potrzebne _id i orderNumber)
 * @param {number} p.amount       kwota w GROSZACH
 * @param {string} p.description  nazwa uslugi widoczna dla pacjenta
 * @param {object} [p.buyer]      { email, firstName, lastName }
 * @param {string} [p.customerIp] adres IP platnika (wymagany przez PayU)
 * @returns {Promise<{provider, paymentUrl, sessionId, orderId}>}
 */
async function createCheckout({ submission, amount, description, buyer, customerIp }) {
  const provider = activeProvider();
  if (!provider) {
    const err = new Error('Płatności nie są skonfigurowane.');
    err.status = 500;
    err.detale = diagnoza();
    throw err;
  }

  const frontBase = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const id = String(submission._id);

  if (provider === 'payu') {
    const apiBase = (process.env.PUBLIC_API_URL || process.env.BACKEND_URL || 'http://localhost:4000').replace(/\/+$/, '');

    // PayU nie doklada wlasnych parametrow do adresu powrotnego, wiec strona
    // potwierdzenia nie dostalaby zadnego dowodu uprawnienia do odczytu statusu
    // (przy Stripe te role pelni session_id). Dokladamy podpisany token - ta sama
    // droga, ktorej uzywa link ponowienia platnosci z e-maila.
    let continueUrl = `${frontBase}/payment/success?submissionId=${id}`;
    try {
      const { createPaymentToken, isConfigured: tokenReady } = require('../utils/paymentToken');
      if (tokenReady()) {
        continueUrl += `&token=${encodeURIComponent(createPaymentToken(id))}`;
      } else if (!submission.userId) {
        // Zgloszenie goscia bez tokenu = pacjent wroci z PayU na strone, ktora nie
        // ma czym udowodnic prawa do odczytu statusu (przy Stripe te role pelnilo
        // session_id doklejane przez bramke). Nie blokujemy platnosci, ale to musi
        // byc widoczne w logach - inaczej objawia sie jako "status sie nie pokazuje".
        console.warn(
          'PayU: brak PAYMENT_LINK_SECRET - pacjent bez konta nie zobaczy statusu ' +
          `po powrocie z bramki (zgloszenie ${id}). Ustaw PAYMENT_LINK_SECRET.`
        );
      }
    } catch (e) {
      console.warn('PayU: nie udalo sie dolaczyc tokenu do continueUrl -', e.message);
    }

    const order = await payu.createOrder({
      extOrderId: id,
      description: `${description || 'Usługa medyczna'} (${submission.orderNumber || id})`,
      amount,
      continueUrl,
      notifyUrl: `${apiBase}/api/payments/payu/notify`,
      customerIp,
      buyer
    });

    return {
      provider: 'payu',
      paymentUrl: order.redirectUri,
      sessionId: null,
      orderId: order.orderId
    };
  }

  // --- Stripe Checkout (bez zmian wzgledem poprzedniej implementacji) ---
  const session = await stripe.checkout.sessions.create({
    payment_method_types: ['card', 'blik', 'p24'],
    mode: 'payment',
    line_items: [{
      price_data: {
        currency: 'pln',
        product_data: { name: description || 'Usługa medyczna', description: `${submission.orderNumber || id}` },
        unit_amount: amount
      },
      quantity: 1
    }],
    success_url: `${frontBase}/payment/success?session_id={CHECKOUT_SESSION_ID}&submissionId=${id}`,
    cancel_url: `${frontBase}/payment/cancel?submissionId=${id}&session_id={CHECKOUT_SESSION_ID}`,
    metadata: { submissionId: id, orderNumber: submission.orderNumber },
    // Metadane trzeba powielic na PaymentIntent. Stripe NIE kopiuje metadanych
    // sesji na powiazany PaymentIntent, przez co zdarzenia payment_intent.*
    // przychodzily bez submissionId i byly po cichu ignorowane.
    payment_intent_data: { metadata: { submissionId: id, orderNumber: submission.orderNumber } }
  });

  return {
    provider: 'stripe',
    paymentUrl: session.url,
    sessionId: session.id,
    orderId: null
  };
}

// Adres IP platnika - PayU wymaga go przy zakladaniu zamowienia. Za proxy
// bierzemy pierwszy wpis z X-Forwarded-For, bo req.ip wskazywalby na proxy.
function clientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  const surowy = forwarded
    ? String(forwarded).split(',')[0].trim()
    : String(req.ip || req.socket?.remoteAddress || '');

  // Adres w postaci ::ffff:a.b.c.d to IPv4 opakowany w IPv6 - rozpakowujemy.
  const bez = surowy.replace(/^::ffff:/i, '');

  // Lokalnie Node podaje ::1, ktorego bramka nie przyjmuje jako adresu platnika.
  // Dla czystego IPv6 nie zgadujemy - podstawiamy adres petli zwrotnej, bo pole
  // jest wymagane, a bledny adres wywroci cale zalozenie zamowienia.
  const czyIPv4 = /^(\d{1,3}\.){3}\d{1,3}$/.test(bez) &&
    bez.split('.').every(o => Number(o) <= 255);
  return czyIPv4 ? bez : '127.0.0.1';
}

module.exports = { activeProvider, isConfigured, createCheckout, clientIp, diagnoza, stripe };
