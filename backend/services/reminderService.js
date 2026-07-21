const cron = require('node-cron');
const PatientSubmission = require('../models/PatientSubmission');
const emailService = require('./emailService');
const { decryptObject } = require('../utils/encryption');
const paymentToken = require('../utils/paymentToken');

// Automatyczne przypomnienia o nieoplaconych zamowieniach.
//
// Projekt nie mial wczesniej zadnej infrastruktury zadan cyklicznych, dlatego
// harmonogram jest tutaj: jeden proces cron w tym samym procesie co API.
//
// Trzy etapy, kazdy wysylany dokladnie raz na zgloszenie:
//   retry  (~1 h)  - link do dokonczenia platnosci
//   help   (~24 h) - pytanie, dlaczego platnosc nie doszla do skutku, i oferta pomocy
//   final  (~72 h) - ostatnie przypomnienie
//
// O tym, czy przypomnienie juz poszlo, decyduje WYLACZNIE znacznik zapisany na
// zgloszeniu (paymentRemindersSentAt.<etap>), nigdy samo okno czasowe. Okno czasowe
// po restarcie procesu albo przy nakladajacych sie przebiegach wyslaloby te sama
// wiadomosc ponownie.

const REMINDER_STAGES = [
  {
    key: 'retry',
    field: 'paymentRemindersSentAt.retry',
    envMinutes: 'PAYMENT_REMINDER_RETRY_MINUTES',
    defaultMinutes: 60,
    send: (email, orderNumber, submissionType, payUrl) =>
      emailService.sendPaymentRetry(email, orderNumber, submissionType, payUrl)
  },
  {
    key: 'help',
    field: 'paymentRemindersSentAt.help',
    envMinutes: 'PAYMENT_REMINDER_HELP_MINUTES',
    defaultMinutes: 24 * 60,
    send: (email, orderNumber, submissionType, payUrl) =>
      emailService.sendPaymentHelpOffer(email, orderNumber, submissionType, payUrl)
  },
  {
    key: 'final',
    field: 'paymentRemindersSentAt.final',
    envMinutes: 'PAYMENT_REMINDER_FINAL_MINUTES',
    defaultMinutes: 72 * 60,
    send: (email, orderNumber, submissionType, payUrl) =>
      emailService.sendPaymentFinalReminder(email, orderNumber, submissionType, payUrl)
  }
];

// Statusy, w ktorych zamowienie nadal warto doplacic. 'paid' i 'refunded' sa
// swiadomie poza lista - do zaplaconego ani zwroconego zamowienia nie wysylamy nic.
const UNPAID_STATUSES = ['created', 'pending', 'failed', 'abandoned', 'expired'];

const DEFAULT_CRON = '*/10 * * * *';
const DEFAULT_BATCH_LIMIT = 100;
const DEFAULT_MAX_AGE_DAYS = 14;

let task = null;
// Zabezpieczenie przed nalozeniem sie przebiegow, gdy jeden trwa dluzej niz odstep
// miedzy uruchomieniami. Nie zastepuje atomowego przejecia rekordu, tylko je uzupelnia.
let running = false;

function envInt(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function stageDelayMs(stage) {
  return envInt(stage.envMinutes, stage.defaultMinutes) * 60 * 1000;
}

/**
 * Etapy, ktore dla danego zgloszenia sa juz wymagalne i jeszcze nie zostaly wyslane,
 * od najstarszego do najnowszego.
 */
function dueStagesFor(submission, now) {
  const reference = submission.submittedAt || submission.createdAt;
  if (!reference) return [];
  const age = now.getTime() - new Date(reference).getTime();
  const sent = submission.paymentRemindersSentAt || {};
  return REMINDER_STAGES.filter(stage => age >= stageDelayMs(stage) && !sent[stage.key]);
}

/**
 * Atomowe przejecie etapu.
 *
 * Warunek na pustym znaczniku jest czescia zapytania, wiec z dwoch rownoleglych
 * przebiegow tylko jeden dostanie dokument - drugi dostanie null i nic nie wysle.
 * Znacznik ustawiamy PRZED wyslaniem: podwojna wiadomosc jest gorsza niz brak
 * wiadomosci, a e-mail i tak nie da sie wycofac.
 */
async function claimStage(submissionId, stage) {
  return PatientSubmission.findOneAndUpdate(
    {
      _id: submissionId,
      [stage.field]: null,
      paymentStatus: { $in: UNPAID_STATUSES },
      isTestTransaction: { $ne: true }
    },
    { $set: { [stage.field]: new Date() } },
    { new: true }
  );
}

/**
 * Cofa znacznik, gdy wysylka nie doszla do skutku - zeby kolejny przebieg mogl
 * sprobowac ponownie zamiast uznac etap za zamkniety.
 */
async function releaseStage(submissionId, stage) {
  try {
    await PatientSubmission.updateOne({ _id: submissionId }, { $set: { [stage.field]: null } });
  } catch (err) {
    console.error(`Reminder: failed to release stage ${stage.key} for ${submissionId}:`, err.message);
  }
}

/**
 * Zamyka etapy zalegle, ale juz nieaktualne, bez wysylki.
 *
 * Gdy proces byl wylaczony przez kilka dni, jedno zgloszenie moze miec wymagalne
 * wszystkie trzy etapy naraz. Wysylanie trzech maili pod rzad byloby spamem, wiec
 * wysylamy tylko etap najbardziej zaawansowany, a wczesniejsze oznaczamy jako
 * zalatwione, zeby nie wrocily w kolejnym przebiegu.
 */
async function skipStages(submissionId, stages) {
  if (!stages.length) return;
  const update = {};
  stages.forEach(stage => { update[stage.field] = new Date(); });
  try {
    await PatientSubmission.updateOne({ _id: submissionId }, { $set: update });
  } catch (err) {
    console.error(`Reminder: failed to skip stale stages for ${submissionId}:`, err.message);
  }
}

/**
 * Jeden przebieg harmonogramu. Nigdy nie rzuca - pojedyncze zgloszenie, ktorego nie
 * da sie odszyfrowac albo wyslac, nie moze przerwac calej partii.
 */
async function runOnce() {
  if (running) {
    console.log('Payment reminders: previous run still in progress - skipping');
    return { skipped: true };
  }
  running = true;

  const summary = { checked: 0, sent: 0, skipped: 0, failed: 0 };
  const now = new Date();

  try {
    const batchLimit = envInt('PAYMENT_REMINDER_BATCH_LIMIT', DEFAULT_BATCH_LIMIT);
    const maxAgeDays = envInt('PAYMENT_REMINDER_MAX_AGE_DAYS', DEFAULT_MAX_AGE_DAYS);

    const earliestStageDelay = Math.min(...REMINDER_STAGES.map(stageDelayMs));
    const newestEligible = new Date(now.getTime() - earliestStageDelay);
    // Gorna granica wieku chroni przed zalaniem starych zamowien przypomnieniami
    // przy pierwszym uruchomieniu na istniejacej bazie.
    const oldestEligible = new Date(now.getTime() - maxAgeDays * 24 * 60 * 60 * 1000);

    const candidates = await PatientSubmission.find({
      paymentStatus: { $in: UNPAID_STATUSES },
      isTestTransaction: { $ne: true },
      submittedAt: { $gte: oldestEligible, $lte: newestEligible },
      $or: REMINDER_STAGES.map(stage => ({ [stage.field]: null }))
    })
      .sort({ submittedAt: 1 })
      .limit(batchLimit);

    summary.checked = candidates.length;

    for (const submission of candidates) {
      try {
        const due = dueStagesFor(submission, now);
        if (!due.length) continue;

        const stage = due[due.length - 1];
        const stale = due.slice(0, -1);

        let email = null;
        try {
          email = decryptObject(submission.encryptedData)?.contact?.email || null;
        } catch (err) {
          console.error(`Reminder: cannot decrypt submission ${submission._id}:`, err.message);
        }

        if (!email) {
          // Bez adresu nie ma czego wysylac - zamykamy wszystkie wymagalne etapy,
          // zeby zgloszenie nie wracalo w kazdym przebiegu.
          await skipStages(submission._id, due);
          summary.skipped += 1;
          continue;
        }

        const claimed = await claimStage(submission._id, stage);
        if (!claimed) {
          // Inny przebieg byl szybszy albo zgloszenie w miedzyczasie zostalo oplacone.
          summary.skipped += 1;
          continue;
        }

        await skipStages(submission._id, stale);

        try {
          const payUrl = paymentToken.buildPaymentRetryUrl(submission._id);
          await stage.send(
            email,
            claimed.orderNumber || String(claimed._id),
            claimed.submissionType,
            payUrl
          );
          summary.sent += 1;
        } catch (sendErr) {
          // Znacznik zwalniamy WYLACZNIE gdy mamy pewnosc, ze wiadomosc nie zostala
          // przekazana serwerowi poczty. Blad po przyjeciu wiadomosci (zerwane
          // polaczenie przy odczycie odpowiedzi, przekroczony czas po komendzie DATA)
          // oznacza, ze list juz doszedl - ponowienie wyslaloby go drugi raz.
          const bezpieczneDoPonowienia = sendErr && (
            sendErr.code === 'ECONNREFUSED' ||
            sendErr.code === 'ENOTFOUND' ||
            sendErr.code === 'EAUTH' ||
            sendErr.code === 'EDNS' ||
            // Odrzucenie przez serwer przed przyjeciem tresci.
            (typeof sendErr.responseCode === 'number' && sendErr.responseCode >= 500 && sendErr.responseCode < 600)
          );

          if (bezpieczneDoPonowienia) {
            console.error(
              `Reminder: wysylka ${stage.key} dla ${submission._id} nie doszla do skutku ` +
              `(${sendErr.code || sendErr.responseCode}) - etap zostanie ponowiony.`
            );
            await releaseStage(submission._id, stage);
          } else {
            // Stan nierozstrzygniety - zostawiamy znacznik ustawiony. Brak jednego
            // przypomnienia jest mniej dotkliwy niz wyslanie go pacjentowi dwukrotnie.
            console.error(
              `Reminder: wysylka ${stage.key} dla ${submission._id} zakonczyla sie bledem ` +
              `o nieustalonym skutku (${sendErr.message}) - etap NIE bedzie ponawiany, ` +
              `zeby nie wyslac wiadomosci drugi raz.`
            );
          }
          summary.failed += 1;
        }
      } catch (itemErr) {
        console.error(`Reminder: submission ${submission._id} failed:`, itemErr.message);
        summary.failed += 1;
      }
    }

    console.log(
      `Payment reminders run: checked=${summary.checked} sent=${summary.sent} ` +
      `skipped=${summary.skipped} failed=${summary.failed}`
    );
  } catch (err) {
    console.error('Payment reminders run failed:', err);
  } finally {
    running = false;
  }

  return summary;
}

/**
 * Uruchamia harmonogram. Wolane raz, po nawiazaniu polaczenia z MongoDB.
 */
function start() {
  if (task) {
    console.log('Payment reminders scheduler already running');
    return task;
  }

  // Bez sekretu linku nie ma jak zbudowac adresu ponowienia platnosci, a mail bez
  // dzialajacego linku jest bezuzyteczny - lepiej nie startowac wcale i to zglosic.
  if (!paymentToken.isConfigured()) {
    console.error('Payment reminders disabled: PAYMENT_LINK_SECRET is not configured');
    return null;
  }

  const expression = process.env.PAYMENT_REMINDER_CRON || DEFAULT_CRON;
  if (!cron.validate(expression)) {
    console.error(`Payment reminders disabled: invalid PAYMENT_REMINDER_CRON "${expression}"`);
    return null;
  }

  task = cron.schedule(expression, () => {
    runOnce().catch(err => console.error('Payment reminders scheduled run error:', err));
  }, { timezone: process.env.TZ || 'Europe/Warsaw' });

  const stages = REMINDER_STAGES
    .map(stage => `${stage.key}=${envInt(stage.envMinutes, stage.defaultMinutes)}min`)
    .join(', ');
  console.log(`Payment reminders scheduler started (${expression}; ${stages})`);

  return task;
}

function stop() {
  if (task) {
    task.stop();
    task = null;
    console.log('Payment reminders scheduler stopped');
  }
}

module.exports = { start, stop, runOnce, REMINDER_STAGES, UNPAID_STATUSES };
