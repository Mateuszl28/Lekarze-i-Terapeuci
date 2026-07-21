const fs = require('fs');
const path = require('path');

process.env.EMAIL_USER = 'kontakt@lekarze-i-terapeuci.pl';
process.env.FRONTEND_URL = 'http://localhost:3000';

const nodemailer = require('nodemailer');
const emails = [];

nodemailer.createTransport = () => {
  return {
    sendMail: async (options) => {
      emails.push({
        subject: options.subject,
        to: options.to,
        html: options.html,
        text: options.text
      });
      return { messageId: 'mock-id' };
    }
  };
};

const emailService = require('./services/emailService');

async function run() {
  console.log('Rendering templates...');

  const ORDER = 'LT-2026-000123';
  const PAY_URL = 'https://lekarze-i-terapeuci.pl/platnosc/LT-2026-000123';

  await emailService.sendOrderConfirmation('patient@test.com', ORDER, 'prescription');

  await emailService.sendPaymentConfirmation('patient@test.com', ORDER, 'prescription');

  await emailService.sendDoctorDecision(
    'patient@test.com',
    ORDER,
    'prescription',
    'completed',
    'Recepta została pomyślnie wystawiona. Kod dostępu do e-recepty to: 1234.\nZalecam dawkowanie 1 tabletka rano przed posiłkiem.'
  );

  await emailService.sendDoctorDecision(
    'patient@test.com',
    ORDER,
    'medical_leave',
    'cancelled',
    'Po weryfikacji kwestionariusza medycznego lekarz stwierdził przeciwwskazania do wystawienia recepty na wnioskowany lek.\nZalecamy stacjonarną konsultację z kardiologiem.\n<script>alert("xss")</script>'
  );

  await emailService.sendPaymentRetry('patient@test.com', ORDER, 'prescription', PAY_URL);

  await emailService.sendPaymentHelpOffer('patient@test.com', ORDER, 'consultation', PAY_URL);

  await emailService.sendPaymentFinalReminder('patient@test.com', ORDER, 'prescription', PAY_URL);

  const outputDir = path.join(__dirname, 'rendered-emails');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir);
  }

  let failures = 0;

  emails.forEach((email, index) => {
    const safeSubject = email.subject.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
    const base = `${index + 1}_${safeSubject}`;
    const filePath = path.join(outputDir, `${base}.html`);
    fs.writeFileSync(filePath, email.html, 'utf8');
    fs.writeFileSync(path.join(outputDir, `${base}.txt`), email.text || '', 'utf8');

    // Podstawowa walidacja wyrenderowanego szablonu.
    const checks = [
      ['doctype', /^<!DOCTYPE html>/i.test(email.html)],
      ['charset', email.html.includes('<meta charset="utf-8"')],
      ['viewport', email.html.includes('name="viewport"')],
      ['table 600', email.html.includes('width="600"')],
      ['preheader', email.html.includes('mso-hide:all')],
      ['order number', email.html.includes('LT-2026-000123')],
      ['plaintext', !!email.text && email.text.includes('LT-2026-000123')],
      ['no raw script', !/<script/i.test(email.html)],
      ['tags balanced', (email.html.match(/<table/g) || []).length === (email.html.match(/<\/table>/g) || []).length],
    ];
    const bad = checks.filter(([, ok]) => !ok).map(([name]) => name);
    if (bad.length) failures++;
    console.log(`[${bad.length ? 'FAIL' : 'OK'}] ${base}${bad.length ? ' -> ' + bad.join(', ') : ''}`);
  });

  console.log(failures ? `${failures} template(s) failed validation.` : 'All email templates successfully rendered!');
  if (failures) process.exitCode = 1;
}

run().catch(console.error);
