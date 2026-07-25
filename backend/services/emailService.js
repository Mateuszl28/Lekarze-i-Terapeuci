const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.EMAIL_PORT || '587'),
  secure: process.env.EMAIL_PORT === '465',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// ---------------------------------------------------------------------------
// Konfiguracja marki i stopki. Wszystko nadpisywalne przez zmienne srodowiskowe,
// zeby dane rejestrowe kliniki nie byly zaszyte w kodzie.
// ---------------------------------------------------------------------------
const BRAND = {
  name: 'Lekarze i Terapeuci',
  color: '#064743',
  colorDark: '#043330',
  colorLight: '#f0f7f5',
  colorBorder: '#dae9e6',
  danger: '#b91c1c',
  success: '#15803d',
  text: '#334155',
  textStrong: '#0f172a',
  textMuted: '#64748b',
  pageBg: '#f1f5f9',
};

// Adres logo. Domyslnie plik z serwisu produkcyjnego - klienci pocztowi wymagaja
// adresu bezwzglednego, wiec sciezka wzgledna sie tu nie nada.
const LOGO_URL = process.env.EMAIL_LOGO_URL || 'https://lekarzeiterapeuci.pl/logo.png';

// Dane placowki do stopki. Wartosci domyslne sa ZASTEPCZE - trzeba ustawic
// zmienne srodowiskowe przed uruchomieniem produkcyjnym, inaczej pacjenci
// dostana maile z adresem "ul. Przykladowa 1" i telefonem +48 000 000 000.
const PLACEHOLDER_ADDRESS = 'ul. Przykładowa 1, 00-001 Warszawa';
const PLACEHOLDER_PHONE = '+48 000 000 000';

const clinic = () => ({
  legalName: process.env.CLINIC_LEGAL_NAME || 'Lekarze i Terapeuci',
  address: process.env.CLINIC_ADDRESS || PLACEHOLDER_ADDRESS,
  email: process.env.CLINIC_CONTACT_EMAIL || process.env.EMAIL_USER || 'kontakt@lekarzeiterapeuci.pl',
  phone: process.env.CLINIC_PHONE || PLACEHOLDER_PHONE,
  site: process.env.FRONTEND_URL || 'https://lekarzeiterapeuci.pl',
});

// Ostrzezenie przy starcie, zeby dane zastepcze nie wyszly do pacjentow niezauwazone.
if (process.env.NODE_ENV === 'production') {
  const c = clinic();
  const brakujace = [];
  if (c.address === PLACEHOLDER_ADDRESS) brakujace.push('CLINIC_ADDRESS');
  if (c.phone === PLACEHOLDER_PHONE) brakujace.push('CLINIC_PHONE');
  if (brakujace.length) {
    console.warn(
      `UWAGA: w stopce wiadomosci uzywane sa dane zastepcze. Ustaw: ${brakujace.join(', ')}`
    );
  }
}

// ---------------------------------------------------------------------------
// Pomocniki
// ---------------------------------------------------------------------------

// Kazda tresc pochodzaca od uzytkownika lub lekarza (adminNotes, numer zamowienia,
// adresy URL) przechodzi przez to escapowanie zanim trafi do szablonu HTML.
const escapeHtml = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

// Do atrybutu href dopuszczamy wylacznie http(s). Wszystko inne (javascript:, data:)
// zamieniamy na pusty link, zeby nie dalo sie wstrzyknac aktywnej tresci.
const safeUrl = (url) => {
  const raw = String(url == null ? '' : url).trim();
  if (!/^https?:\/\//i.test(raw)) return '';
  return escapeHtml(raw);
};

const getTypeName = (type) => {
  switch (type) {
    case 'medical_leave': return 'zwolnienie lekarskie';
    case 'consultation': return 'konsultację lekarską';
    case 'treatment_continuation': return 'kontynuację leczenia';
    case 'prescription':
    default: return 'receptę';
  }
};

// Kwoty w bazie trzymane sa w groszach.
const formatAmount = (grosze) => {
  if (typeof grosze !== 'number' || !isFinite(grosze)) return null;
  return (grosze / 100).toFixed(2).replace('.', ',') + ' zł';
};

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

// ---------------------------------------------------------------------------
// Wspolny layout. Wszystkie szablony buduja liste blokow, a ten helper renderuje
// z niej rownolegle wersje HTML (tabelkowa, inline CSS) i tekstowa.
//
// Obslugiwane bloki:
//   { type: 'p',      html, text }            - akapit
//   { type: 'note',   title, body }           - notatka od lekarza (body escapowane)
//   { type: 'button', label, url }            - CTA
//   { type: 'info',   rows: [[label, value]] } - tabelka szczegolow
// ---------------------------------------------------------------------------

const renderHeader = () => {
  const logoUrl = safeUrl(LOGO_URL);

  // Logo jako obrazek, a pod nim napis tekstowy. Klienci pocztowi czesto blokuja
  // obrazy zewnetrzne az do zgody odbiorcy - wtedy zostaje czytelny naglowek
  // tekstowy zamiast pustego prostokata z krzyzykiem.
  const napis =
    `<span style="display:block;font-family:${FONT};font-size:20px;line-height:26px;font-weight:700;color:#ffffff;letter-spacing:-0.3px;">Lekarze<span style="color:#8fc7bf;">&nbsp;i&nbsp;</span>Terapeuci</span>
     <span style="display:block;font-family:${FONT};font-size:11px;line-height:16px;letter-spacing:2px;text-transform:uppercase;color:#a7d3cc;padding-top:5px;">Konsultacje medyczne online</span>`;

  const obrazek = logoUrl
    ? `<img src="${logoUrl}" width="150" alt="${escapeHtml(BRAND.name)}" style="display:block;margin:0 auto 12px auto;border:0;outline:none;text-decoration:none;max-width:150px;height:auto;" />`
    : '';

  return `<tr>
    <td align="center" bgcolor="${BRAND.color}" style="background-color:${BRAND.color};padding:26px 24px;">
      ${obrazek}${napis}
    </td>
  </tr>`;
};

const renderOrderBadge = (orderNumber) => {
  if (!orderNumber) return '';
  return `<tr>
    <td style="padding:0 32px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">
        <tr>
          <td align="center" bgcolor="${BRAND.colorLight}" style="background-color:${BRAND.colorLight};border:1px solid ${BRAND.colorBorder};border-radius:6px;padding:18px 16px;">
            <span style="display:block;font-family:${FONT};font-size:11px;line-height:16px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#4f807a;padding-bottom:6px;">Numer zamówienia</span>
            <span style="display:block;font-family:'Courier New',Courier,monospace;font-size:24px;line-height:30px;font-weight:700;letter-spacing:1px;color:${BRAND.color};">${escapeHtml(orderNumber)}</span>
          </td>
        </tr>
      </table>
    </td>
  </tr>`;
};

const renderBlock = (block) => {
  if (block.type === 'p') {
    return `<p style="margin:0 0 16px 0;font-family:${FONT};font-size:15px;line-height:24px;color:${BRAND.text};">${block.html}</p>`;
  }

  if (block.type === 'note') {
    const body = escapeHtml(block.body).replace(/\r?\n/g, '<br />');
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin:0 0 20px 0;">
      <tr>
        <td bgcolor="#f8fafc" style="background-color:#f8fafc;border-left:4px solid ${block.accent || BRAND.color};padding:16px 18px;">
          <span style="display:block;font-family:${FONT};font-size:13px;line-height:18px;font-weight:700;color:${BRAND.textStrong};padding-bottom:8px;">${escapeHtml(block.title)}</span>
          <span style="display:block;font-family:${FONT};font-size:14px;line-height:22px;color:#475569;">${body}</span>
        </td>
      </tr>
    </table>`;
  }

  if (block.type === 'info') {
    const rows = block.rows.map(([label, value]) => `<tr>
        <td style="font-family:${FONT};font-size:13px;line-height:20px;color:${BRAND.textMuted};padding:6px 12px 6px 0;">${escapeHtml(label)}</td>
        <td align="right" style="font-family:${FONT};font-size:14px;line-height:20px;font-weight:700;color:${BRAND.textStrong};padding:6px 0;">${escapeHtml(value)}</td>
      </tr>`).join('\n');
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;margin:0 0 20px 0;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0;">
      ${rows}
    </table>`;
  }

  if (block.type === 'button') {
    const url = safeUrl(block.url);
    if (!url) return '';
    const label = escapeHtml(block.label);
    // Przycisk tabelkowy - dziala w Outlooku, ktory ignoruje padding na <a>.
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="border-collapse:collapse;margin:8px auto 20px auto;">
      <tr>
        <td align="center" bgcolor="${BRAND.color}" style="background-color:${BRAND.color};border-radius:6px;">
          <a href="${url}" target="_blank" style="display:inline-block;padding:14px 34px;font-family:${FONT};font-size:15px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:6px;">${label}</a>
        </td>
      </tr>
    </table>
    <p style="margin:0 0 16px 0;font-family:${FONT};font-size:12px;line-height:18px;color:${BRAND.textMuted};text-align:center;">Jeśli przycisk nie działa, skopiuj ten adres do przeglądarki:<br /><span style="color:${BRAND.color};word-break:break-all;">${url}</span></p>`;
  }

  return '';
};

const renderFooter = () => {
  const c = clinic();
  return `<tr>
    <td bgcolor="#f8fafc" style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:24px 32px;">
      <p style="margin:0 0 12px 0;font-family:${FONT};font-size:14px;line-height:20px;color:#475569;">Pozdrawiamy,<br /><strong style="color:${BRAND.color};">Zespół ${escapeHtml(BRAND.name)}</strong></p>
      <p style="margin:0 0 12px 0;font-family:${FONT};font-size:12px;line-height:18px;color:${BRAND.textMuted};">
        ${escapeHtml(c.legalName)}<br />
        ${escapeHtml(c.address)}<br />
        tel. ${escapeHtml(c.phone)} &nbsp;|&nbsp; ${escapeHtml(c.email)}
      </p>
      <p style="margin:0;font-family:${FONT};font-size:11px;line-height:17px;color:#94a3b8;">
        Ta wiadomość została wygenerowana automatycznie w związku z Twoim zamówieniem
        i jest wiadomością transakcyjną &mdash; nie jest to newsletter marketingowy, dlatego nie
        podlega wypisaniu. W sprawach związanych ze zgłoszeniem napisz na ${escapeHtml(c.email)}.
      </p>
    </td>
  </tr>`;
};

const buildHtml = ({ subject, preheader, heading, headingColor, orderNumber, blocks }) => {
  const body = blocks.map(renderBlock).join('\n');

  return `<!DOCTYPE html>
<html lang="pl" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="X-UA-Compatible" content="IE=edge" />
<meta name="x-apple-disable-message-reformatting" />
<meta name="color-scheme" content="light" />
<title>${escapeHtml(subject)}</title>
<!--[if mso]>
<xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml>
<style type="text/css">
  table, td, div, p, a { font-family: Arial, Helvetica, sans-serif !important; }
</style>
<![endif]-->
<style type="text/css">
  body { margin:0; padding:0; width:100% !important; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }
  table { border-collapse:collapse; }
  img { border:0; outline:none; text-decoration:none; -ms-interpolation-mode:bicubic; }
  a { color:${BRAND.color}; }
  @media only screen and (max-width: 620px) {
    .lt-container { width:100% !important; }
    .lt-pad { padding-left:20px !important; padding-right:20px !important; }
    .lt-h1 { font-size:20px !important; line-height:27px !important; }
    .lt-order { font-size:20px !important; }
    .lt-btn a { display:block !important; width:auto !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${BRAND.pageBg};">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${escapeHtml(preheader)}</div>
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;background-color:${BRAND.pageBg};">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <!--[if mso]><table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" width="600"><tr><td><![endif]-->
      <table role="presentation" class="lt-container" cellpadding="0" cellspacing="0" border="0" width="600" style="width:600px;max-width:600px;border-collapse:collapse;background-color:#ffffff;border:1px solid #e2e8f0;">
        ${renderHeader()}
        <tr>
          <td class="lt-pad" style="padding:32px 32px 8px 32px;">
            <h1 class="lt-h1" style="margin:0 0 16px 0;font-family:${FONT};font-size:22px;line-height:29px;font-weight:700;color:${headingColor || BRAND.textStrong};">${escapeHtml(heading)}</h1>
          </td>
        </tr>
        ${renderOrderBadge(orderNumber)}
        <tr>
          <td class="lt-pad" style="padding:24px 32px 24px 32px;">
            ${body}
          </td>
        </tr>
        ${renderFooter()}
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td>
  </tr>
</table>
</body>
</html>`;
};

const buildText = ({ subject, heading, orderNumber, blocks }) => {
  const c = clinic();
  const lines = [BRAND.name.toUpperCase(), '='.repeat(40), '', heading, ''];

  if (orderNumber) lines.push(`NUMER ZAMÓWIENIA: ${orderNumber}`, '');

  blocks.forEach((block) => {
    if (block.type === 'p') {
      lines.push(block.text, '');
    } else if (block.type === 'note') {
      lines.push(`${block.title}:`, block.body, '');
    } else if (block.type === 'info') {
      block.rows.forEach(([label, value]) => lines.push(`${label}: ${value}`));
      lines.push('');
    } else if (block.type === 'button') {
      const url = String(block.url || '').trim();
      if (url) lines.push(`${block.label}: ${url}`, '');
    }
  });

  lines.push(
    '--',
    `Pozdrawiamy, Zespół ${BRAND.name}`,
    c.legalName,
    c.address,
    `tel. ${c.phone} | ${c.email}`,
    '',
    'Wiadomość transakcyjna dotycząca Twojego zamówienia - nie jest to newsletter',
    `marketingowy. W sprawach zgłoszenia napisz na ${c.email}.`
  );

  return lines.join('\n');
};

// Jedno miejsce, w ktorym powstaje kompletna wiadomosc (HTML + tekst).
const renderEmail = (options) => ({
  html: buildHtml(options),
  text: buildText(options),
});

const deliver = async (label, toEmail, subject, options) => {
  const { html, text } = renderEmail({ ...options, subject });
  try {
    // Nadawca to adres "no-reply" (EMAIL_FROM), a odpowiedzi kierujemy na realny
    // adres kontaktowy (replyTo), zeby wiadomosci od pacjentow nie ginely.
    await transporter.sendMail({
      from: `"${BRAND.name}" <${process.env.EMAIL_FROM || process.env.EMAIL_USER}>`,
      to: toEmail,
      replyTo: process.env.EMAIL_REPLY_TO || process.env.CLINIC_CONTACT_EMAIL || undefined,
      subject,
      text,
      html,
    });
    console.log(`${label} email sent to ${toEmail}`);
  } catch (error) {
    console.error(`Error sending ${label} email:`, error.message);
    // Blad musi dotrzec do wywolujacego. Poprzednio byl tu tylko wpis w logu,
    // wiec harmonogram przypomnien (services/reminderService.js) uznawal nieudana
    // wysylke za udana i oznaczal etap jako zamkniety - przypomnienie przepadalo
    // bezpowrotnie. Wywolujacy, ktorzy nie chca przerywac swojej pracy z powodu
    // poczty, tlumia blad u siebie przez .catch().
    throw error;
  }
};

// ---------------------------------------------------------------------------
// Szablony
// ---------------------------------------------------------------------------

// Drugi argument to czytelny numer zamowienia (LT-2026-000123). Starsi wolajacy
// przekazuja tu ObjectId - nadal zadziala, tyle ze wyswietli surowy identyfikator.
exports.sendOrderConfirmation = async (toEmail, orderNumber, submissionType) => {
  if (!toEmail || !process.env.EMAIL_USER) return;

  const typeName = getTypeName(submissionType);
  const subject = `Zgłoszenie ${orderNumber} przyjęte - ${BRAND.name}`;

  await deliver('Order confirmation', toEmail, subject, {
    preheader: `Przyjęliśmy Twoje zgłoszenie ${orderNumber}. Czekamy na płatność.`,
    heading: 'Dziękujemy za zgłoszenie',
    orderNumber,
    blocks: [
      {
        type: 'p',
        html: `Otrzymaliśmy Twoje zgłoszenie na <strong>${escapeHtml(typeName)}</strong>. Zapisz poniższy numer zamówienia &mdash; przyda się w każdym kontakcie z naszą rejestracją.`,
        text: `Otrzymaliśmy Twoje zgłoszenie na ${typeName}. Zapisz numer zamówienia - przyda się w każdym kontakcie z naszą rejestracją.`,
      },
      {
        type: 'p',
        html: 'Zgłoszenie oczekuje obecnie na opłacenie. Płatności możesz dokonać w panelu swoich zamówień na stronie.',
        text: 'Zgłoszenie oczekuje obecnie na opłacenie. Płatności możesz dokonać w panelu swoich zamówień na stronie.',
      },
      {
        type: 'p',
        html: 'Po zaksięgowaniu wpłaty formularz natychmiast trafia do weryfikacji przez lekarza.',
        text: 'Po zaksięgowaniu wpłaty formularz natychmiast trafia do weryfikacji przez lekarza.',
      },
    ],
  });
};

exports.sendPaymentConfirmation = async (toEmail, orderNumber, submissionType) => {
  if (!toEmail || !process.env.EMAIL_USER) return;

  const typeName = getTypeName(submissionType);
  const subject = `Płatność za zamówienie ${orderNumber} zaksięgowana - ${BRAND.name}`;

  await deliver('Payment confirmation', toEmail, subject, {
    preheader: `Płatność za zamówienie ${orderNumber} została zaksięgowana.`,
    heading: 'Płatność zaksięgowana',
    headingColor: BRAND.success,
    orderNumber,
    blocks: [
      {
        type: 'p',
        html: `Potwierdzamy otrzymanie płatności za zgłoszenie na <strong>${escapeHtml(typeName)}</strong>.`,
        text: `Potwierdzamy otrzymanie płatności za zgłoszenie na ${typeName}.`,
      },
      {
        type: 'p',
        html: 'Zgłoszenie zostało przekazane do naszego zespołu medycznego i oczekuje w kolejce na weryfikację przez lekarza.',
        text: 'Zgłoszenie zostało przekazane do naszego zespołu medycznego i oczekuje w kolejce na weryfikację przez lekarza.',
      },
      {
        type: 'p',
        html: 'O decyzji lekarza poinformujemy Cię w kolejnej wiadomości e-mail, niezwłocznie po zakończeniu analizy.',
        text: 'O decyzji lekarza poinformujemy Cię w kolejnej wiadomości e-mail, niezwłocznie po zakończeniu analizy.',
      },
    ],
  });
};

// Link do ustawienia nowego hasla (odzyskiwanie hasla). Nadawca no-reply.
exports.sendPasswordReset = async (toEmail, resetUrl) => {
  if (!toEmail || !process.env.EMAIL_USER) return;
  const subject = `Zmiana hasła - ${BRAND.name}`;
  await deliver('Password reset', toEmail, subject, {
    preheader: 'Link do ustawienia nowego hasła (ważny 1 godzinę).',
    heading: 'Zmiana hasła',
    blocks: [
      {
        type: 'p',
        html: 'Otrzymaliśmy prośbę o zmianę hasła do Twojego konta. Kliknij przycisk poniżej, aby ustawić nowe hasło. Link jest ważny przez <strong>1 godzinę</strong>.',
        text: 'Otrzymaliśmy prośbę o zmianę hasła. Otwórz poniższy link, aby ustawić nowe hasło (ważny 1 godzinę): ' + resetUrl,
      },
      { type: 'button', label: 'Ustaw nowe hasło', url: resetUrl },
      {
        type: 'p',
        html: 'Jeśli to nie Ty prosiłeś o zmianę hasła, zignoruj tę wiadomość — hasło pozostanie bez zmian.',
        text: 'Jeśli to nie Ty prosiłeś o zmianę hasła, zignoruj tę wiadomość.',
      },
    ],
  });
};

// Powiadomienie dla personelu/kliniki o wplacie (osobno od potwierdzenia dla pacjenta).
// Adres: PAYMENT_NOTIFY_EMAIL -> CLINIC_CONTACT_EMAIL -> EMAIL_USER.
exports.sendPaymentNotificationToStaff = async (orderNumber, submissionType, amountGrosze, patientName) => {
  const to = process.env.PAYMENT_NOTIFY_EMAIL || process.env.CLINIC_CONTACT_EMAIL || process.env.EMAIL_USER;
  if (!to || !process.env.EMAIL_USER) return;

  const typeName = getTypeName(submissionType);
  const kwota = ((amountGrosze || 0) / 100).toFixed(2).replace('.', ',') + ' zł';
  const subject = `Nowa płatność: ${orderNumber} (${kwota}) - ${BRAND.name}`;

  await deliver('Payment staff notification', to, subject, {
    preheader: `Nowa opłacona konsultacja ${orderNumber}.`,
    heading: 'Nowa płatność',
    headingColor: BRAND.success,
    orderNumber,
    blocks: [
      {
        type: 'p',
        html: `Wpłynęła płatność za zgłoszenie: <strong>${escapeHtml(typeName)}</strong>.`,
        text: `Wpłynęła płatność za zgłoszenie: ${typeName}.`,
      },
      {
        type: 'p',
        html: `Kwota: <strong>${escapeHtml(kwota)}</strong><br />Pacjent: <strong>${escapeHtml(patientName || '—')}</strong>`,
        text: `Kwota: ${kwota}\nPacjent: ${patientName || '—'}`,
      },
      {
        type: 'p',
        html: 'Zgłoszenie oczekuje na weryfikację przez lekarza.',
        text: 'Zgłoszenie oczekuje na weryfikację przez lekarza.',
      },
    ],
  });
};

exports.sendDoctorDecision = async (toEmail, orderNumber, submissionType, status, adminNotes) => {
  if (!toEmail || !process.env.EMAIL_USER) return;

  const typeName = getTypeName(submissionType);
  const isAccepted = status === 'completed';
  if (!isAccepted && status !== 'cancelled') return;

  const subject = isAccepted
    ? `Zamówienie ${orderNumber} zrealizowane - ${BRAND.name}`
    : `Zamówienie ${orderNumber} - decyzja lekarza - ${BRAND.name}`;

  const blocks = [];

  if (isAccepted) {
    blocks.push({
      type: 'p',
      html: `Z przyjemnością informujemy, że Twoje zgłoszenie na <strong>${escapeHtml(typeName)}</strong> zostało zweryfikowane i zrealizowane przez lekarza.`,
      text: `Z przyjemnością informujemy, że Twoje zgłoszenie na ${typeName} zostało zweryfikowane i zrealizowane przez lekarza.`,
    });
  } else {
    blocks.push({
      type: 'p',
      html: `Po analizie medycznej Twoje zgłoszenie na <strong>${escapeHtml(typeName)}</strong> zostało anulowane przez lekarza.`,
      text: `Po analizie medycznej Twoje zgłoszenie na ${typeName} zostało anulowane przez lekarza.`,
    });
  }

  if (adminNotes) {
    blocks.push({
      type: 'note',
      title: 'Notatka od lekarza',
      body: adminNotes,
      accent: isAccepted ? BRAND.color : BRAND.danger,
    });
  }

  if (isAccepted) {
    blocks.push({
      type: 'p',
      html: 'Wszystkie szczegóły, kody oraz zalecenia znajdziesz w panelu pacjenta w zakładce "Moje konsultacje".',
      text: 'Wszystkie szczegóły, kody oraz zalecenia znajdziesz w panelu pacjenta w zakładce "Moje konsultacje".',
    });
    // Link prowadzi do listy zamowien, a nie do glebokiego linku /orders/<id>.
    // Wolajacy przekazuje teraz orderNumber, a nie ObjectId, wiec stara sciezka
    // szczegolow moglaby sie nie rozwiazac. Numer zamowienia jest widoczny wyzej.
    blocks.push({
      type: 'button',
      label: 'Przejdź do moich konsultacji',
      url: `${process.env.FRONTEND_URL}/orders`,
    });
  } else {
    blocks.push({
      type: 'p',
      html: 'Środki za niezrealizowaną usługę zostaną zwrócone na Twoje konto w ciągu kilku dni roboczych.',
      text: 'Środki za niezrealizowaną usługę zostaną zwrócone na Twoje konto w ciągu kilku dni roboczych.',
    });
  }

  await deliver('Doctor decision', toEmail, subject, {
    preheader: isAccepted
      ? `Zamówienie ${orderNumber} zostało zrealizowane.`
      : `Decyzja lekarza dotycząca zamówienia ${orderNumber}.`,
    heading: isAccepted ? 'Twoja konsultacja dobiegła końca' : 'Zgłoszenie anulowane',
    headingColor: isAccepted ? BRAND.success : BRAND.danger,
    orderNumber,
    blocks,
  });
};

// ---------------------------------------------------------------------------
// Przypomnienia o nieoplaconych zamowieniach (wolane przez serwis przypomnien)
// ---------------------------------------------------------------------------

exports.sendPaymentRetry = async (toEmail, orderNumber, submissionType, payUrl) => {
  if (!toEmail || !process.env.EMAIL_USER) return;

  const typeName = getTypeName(submissionType);
  const subject = `Dokończ płatność za zamówienie ${orderNumber} - ${BRAND.name}`;

  await deliver('Payment retry', toEmail, subject, {
    preheader: `Twoje zgłoszenie ${orderNumber} czeka na opłacenie.`,
    heading: 'Dokończ płatność',
    orderNumber,
    blocks: [
      {
        type: 'p',
        html: `Twoje zgłoszenie na <strong>${escapeHtml(typeName)}</strong> jest gotowe, ale nie odnotowaliśmy jeszcze płatności. Lekarz zacznie weryfikację zaraz po jej zaksięgowaniu.`,
        text: `Twoje zgłoszenie na ${typeName} jest gotowe, ale nie odnotowaliśmy jeszcze płatności. Lekarz zacznie weryfikację zaraz po jej zaksięgowaniu.`,
      },
      { type: 'button', label: 'Opłać zamówienie', url: payUrl },
      {
        type: 'p',
        html: 'Jeśli płatność została wykonana w ciągu ostatnich kilkunastu minut, potraktuj tę wiadomość jako nieaktualną.',
        text: 'Jeśli płatność została wykonana w ciągu ostatnich kilkunastu minut, potraktuj tę wiadomość jako nieaktualną.',
      },
    ],
  });
};

exports.sendPaymentHelpOffer = async (toEmail, orderNumber, submissionType, payUrl) => {
  if (!toEmail || !process.env.EMAIL_USER) return;

  const typeName = getTypeName(submissionType);
  const c = clinic();
  const subject = `Czy możemy pomóc z zamówieniem ${orderNumber}? - ${BRAND.name}`;

  await deliver('Payment help offer', toEmail, subject, {
    preheader: `Zamówienie ${orderNumber} wciąż czeka - chętnie pomożemy dokończyć płatność.`,
    heading: 'Czy możemy w czymś pomóc?',
    orderNumber,
    blocks: [
      {
        type: 'p',
        html: `Zauważyliśmy, że płatność za zgłoszenie na <strong>${escapeHtml(typeName)}</strong> nie została dokończona. Zdarza się, że przeszkadza w tym limit na karcie, przerwana sesja banku albo zwykły brak czasu.`,
        text: `Zauważyliśmy, że płatność za zgłoszenie na ${typeName} nie została dokończona. Zdarza się, że przeszkadza w tym limit na karcie, przerwana sesja banku albo zwykły brak czasu.`,
      },
      {
        type: 'p',
        html: `Jeśli coś poszło nie tak, napisz do nas na <a href="mailto:${escapeHtml(c.email)}" style="color:${BRAND.color};">${escapeHtml(c.email)}</a> lub zadzwoń pod ${escapeHtml(c.phone)} &mdash; pomożemy dokończyć zamówienie albo je anulować, jeśli zmieniło się Twoje zdanie.`,
        text: `Jeśli coś poszło nie tak, napisz do nas na ${c.email} lub zadzwoń pod ${c.phone} - pomożemy dokończyć zamówienie albo je anulować, jeśli zmieniło się Twoje zdanie.`,
      },
      { type: 'button', label: 'Wróć do płatności', url: payUrl },
    ],
  });
};

exports.sendPaymentFinalReminder = async (toEmail, orderNumber, submissionType, payUrl) => {
  if (!toEmail || !process.env.EMAIL_USER) return;

  const typeName = getTypeName(submissionType);
  const subject = `Ostatnie przypomnienie - zamówienie ${orderNumber} - ${BRAND.name}`;

  await deliver('Payment final reminder', toEmail, subject, {
    preheader: `To ostatnie przypomnienie o zamówieniu ${orderNumber}.`,
    heading: 'Ostatnie przypomnienie',
    headingColor: BRAND.danger,
    orderNumber,
    blocks: [
      {
        type: 'p',
        html: `To ostatnia wiadomość w sprawie nieopłaconego zgłoszenia na <strong>${escapeHtml(typeName)}</strong>. Jeśli płatność nie zostanie wykonana, zamówienie zostanie wkrótce automatycznie usunięte, a przekazane dane medyczne skasowane.`,
        text: `To ostatnia wiadomość w sprawie nieopłaconego zgłoszenia na ${typeName}. Jeśli płatność nie zostanie wykonana, zamówienie zostanie wkrótce automatycznie usunięte, a przekazane dane medyczne skasowane.`,
      },
      { type: 'button', label: 'Opłać teraz', url: payUrl },
      {
        type: 'p',
        html: 'Nic nie musisz robić, jeśli rezygnujesz &mdash; zamówienie wygaśnie samo i nie zostanie pobrana żadna opłata.',
        text: 'Nic nie musisz robić, jeśli rezygnujesz - zamówienie wygaśnie samo i nie zostanie pobrana żadna opłata.',
      },
    ],
  });
};

// Eksportowane pomocniczo dla testow renderowania szablonow.
exports._internal = { renderEmail, escapeHtml, getTypeName, formatAmount };
