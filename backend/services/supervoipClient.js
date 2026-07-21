// Klient REST API SuperVoIP.
//
// Dokumentacja: https://restapi.supervoip.pl/ (OpenAPI/Swagger).
// Uwierzytelnianie: naglowek Authorization: Bearer <token>.
//
// Wykorzystywany endpoint (wariant B - click-to-call / bridge):
//   POST /api/asterisk/do_call_remote
//   Laczy DWA NUMERY ZEWNETRZNE (first_call, second_call) i maskuje prezentacje
//   na obu nogach (presentationNumber / presentationNumber2). Zadna ze stron nie
//   potrzebuje softphona. Limit: 1 zadanie / 1 s.
//
// Kontrakt endpointu (wg dokumentacji):
//   {
//     "sip":  "/api/sips/1290856",      // konto SIP routujace noge 1 (IRI)
//     "sip2": "/api/sips/1290856",      // konto SIP routujace noge 2 (IRI)
//     "first_call":  "<numer lekarza>",
//     "second_call": "<numer pacjenta>",
//     "presentationNumber":  "221228260",  // numer placowki - maskuje noge 1
//     "presentationNumber2": "221228260",  // numer placowki - maskuje noge 2
//     "duration":    2,   // maks. czas rozmowy w minutach (opcjonalnie)
//     "waitingTime": 1,   // sekundy przed zestawieniem drugiej nogi (opcjonalnie)
//     "callId": "<nasz identyfikator korelacyjny>"
//   }
//
// Bez skonfigurowanego tokenu klient NIE wykonuje zadnych polaczen - zglasza to
// jawnie. Zaden numer ani token nie sa nigdzie logowane.

const DEFAULT_BASE_URL = 'https://restapi.supervoip.pl';

function getConfig() {
  // Numer konta SIP (np. 1290856). W zadaniu przekazujemy go jako IRI: /api/sips/<id>.
  const sipId = process.env.SUPERVOIP_SIP || null;
  const sip2Id = process.env.SUPERVOIP_SIP2 || sipId; // domyslnie ten sam SIP na obie nogi
  return {
    baseUrl: (process.env.SUPERVOIP_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    token: process.env.SUPERVOIP_API_TOKEN || null,
    // Numer prezentowany obu stronom (numer placowki). Maskuje numery prywatne.
    presentationNumber: process.env.SUPERVOIP_PRESENTATION_NUMBER || null,
    sipIri: sipId ? `/api/sips/${sipId}` : null,
    sip2Iri: sip2Id ? `/api/sips/${sip2Id}` : null,
    // Maksymalny czas rozmowy (minuty) - zabezpieczenie kosztowe. 0/brak = bez limitu.
    maxDuration: process.env.SUPERVOIP_MAX_DURATION ? Number(process.env.SUPERVOIP_MAX_DURATION) : null
  };
}

function isConfigured() {
  const c = getConfig();
  // do_call_remote wymaga tokenu, numeru prezentacji oraz konta SIP routujacego.
  return !!(c.token && c.presentationNumber && c.sipIri);
}

/**
 * Warstwa HTTP wydzielona, zeby testy mogly podstawic wlasny transport bez
 * wykonywania prawdziwych zadan do SuperVoIP. Domyslnie uzywa globalnego fetch.
 */
async function request(path, body, { fetchImpl = fetch } = {}) {
  const c = getConfig();
  if (!c.token) {
    throw new Error('SUPERVOIP_API_TOKEN nie jest ustawiony - połączenia są wyłączone.');
  }

  const res = await fetchImpl(`${c.baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${c.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });

  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }

  if (!res.ok) {
    const err = new Error(`SuperVoIP API ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/**
 * Zestawia polaczenie miedzy lekarzem a pacjentem, maskujac oba numery numerem
 * placowki. Zwraca dane zwrocone przez SuperVoIP (m.in. identyfikator polaczenia).
 *
 * @param {object} p
 * @param {string} p.doctorNumber  prywatny numer lekarza
 * @param {string} p.patientNumber numer pacjenta
 * @param {string} [p.callId]      wlasny identyfikator korelacyjny
 */
async function bridgeCall({ doctorNumber, patientNumber, callId }, opts = {}) {
  const c = getConfig();
  if (!c.presentationNumber) {
    throw new Error('SUPERVOIP_PRESENTATION_NUMBER nie jest ustawiony - brak numeru maskującego.');
  }
  if (!c.sipIri) {
    throw new Error('SUPERVOIP_SIP nie jest ustawiony - brak konta SIP routującego połączenie.');
  }
  if (!doctorNumber || !patientNumber) {
    throw new Error('bridgeCall: wymagane są numery lekarza i pacjenta.');
  }

  // Uklad parametrow wg dokumentacji do_call_remote. Prezentacja na obu nogach =
  // numer placowki, dzieki czemu zadna strona nie widzi numeru drugiej.
  const body = {
    sip: c.sipIri,
    sip2: c.sip2Iri,
    first_call: doctorNumber,
    second_call: patientNumber,
    presentationNumber: c.presentationNumber,
    presentationNumber2: c.presentationNumber
  };
  if (c.maxDuration) body.duration = c.maxDuration;
  if (callId) body.callId = callId;

  return request('/api/asterisk/do_call_remote', body, opts);
}

/** Rozlaczenie polaczenia po identyfikatorze. */
async function hangup(callId, opts = {}) {
  return request('/api/asterisk/do_hangup_by_call_id', { callId }, opts);
}

module.exports = {
  isConfigured,
  bridgeCall,
  hangup,
  getConfig,
  // eksport na potrzeby testow
  _request: request
};
