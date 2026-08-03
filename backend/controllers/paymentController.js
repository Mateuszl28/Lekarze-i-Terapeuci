const Stripe = require('stripe');
const mongoose = require('mongoose');
const PatientSubmission = require('../models/PatientSubmission');
const emailService = require('../services/emailService');
const { decryptObject } = require('../utils/encryption');
const { verifyPaymentToken } = require('../utils/paymentToken');

// Bez klucza nie tworzymy klienta Stripe. Wczesniej podstawiany byl tekst zastepczy,
// przez co blad konfiguracji ujawnial sie dopiero przy probie platnosci przez pacjenta.
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;

exports.createPaymentIntent = async (req, res) => {
  try {
    const { submissionId } = req.body;

    if (!submissionId) {
      return res.status(400).json({ success: false, message: 'Submission ID is required' });
    }
    if (!stripe) {
      return res.status(500).json({ success: false, message: 'Payments are not configured' });
    }

    const submission = await PatientSubmission.findById(submissionId);
    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }

    // Zgloszenie przypisane do konta moze oplacic tylko wlasciciel.
    if (submission.userId && String(submission.userId) !== String(req.user?.id)) {
      return res.status(403).json({ success: false, message: 'Brak dostępu do tego zgłoszenia' });
    }
    if (submission.paymentStatus === 'paid') {
      return res.status(400).json({ success: false, message: 'To zgłoszenie zostało już opłacone' });
    }

    // Kwota z cennika serwerowego. Pole `amount` z tresci zadania jest ignorowane -
    // wczesniej trafialo prosto do bramki, wiec wystarczylo wyslac `amount: 200`,
    // zaplacic 2 zl i potwierdzic platnosc, zeby oplacic dowolne zgloszenie.
    const { getServicePrice } = require('../services/pricing');
    const amountInGroszy = submission.finalAmount ?? getServicePrice(submission.serviceType).amount;

    // Zamowienie z rabatem 100% ma kwote zero - bramka odrzuca taka platnosc,
    // a pacjent utykal na komunikacie o bledzie bez zadnej drogi dalej.
    // Takie zamowienie oznaczamy jako oplacone od razu.
    if (amountInGroszy === 0) {
      await markSubmissionPaid(submission._id, { paymentIntentId: null, sessionId: null, livemode: true });
      // Ta sciezka omija bramke, wiec nie ma identyfikatora sesji, ktory
      // uprawnialby do odczytu statusu. Dokladamy podpisany token - bez niego
      // strona potwierdzenia nie mialaby zadnego dowodu uprawnienia.
      const { createPaymentToken } = require('../utils/paymentToken');
      const dowod = createPaymentToken(submission._id);
      return res.redirect(
        `${process.env.FRONTEND_URL || 'http://localhost:3000'}` +
        `/payment/success?submissionId=${submission._id}&token=${encodeURIComponent(dowod)}`
      );
    }

    if (!amountInGroszy || amountInGroszy < 100) {
      return res.status(400).json({
        success: false,
        message: 'Nie można utworzyć płatności dla tej kwoty. Prosimy o kontakt z placówką.'
      });
    }

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountInGroszy,
      currency: 'pln',
      payment_method_types: ['card', 'blik', 'p24'],
      metadata: {
        submissionId: submissionId.toString(),
        orderNumber: submission.orderNumber || ''
      },
      description: `${submission.serviceType || 'Usługa medyczna'} - ${submission.orderNumber || submissionId}`
    });

    res.json({
      success: true,
      data: {
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
        amount: amountInGroszy
      }
    });
  } catch (error) {
    console.error('Create payment intent error:', error);
    // Komunikat bramki moze zawierac szczegoly konfiguracji - nie zwracamy go klientowi.
    res.status(500).json({ success: false, message: 'Error creating payment' });
  }
};

exports.confirmPayment = async (req, res) => {
  try {
    const { paymentIntentId, submissionId } = req.body;

    if (!paymentIntentId || !submissionId) {
      return res.status(400).json({
        success: false,
        message: 'Payment intent ID and submission ID are required'
      });
    }

    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

    if (paymentIntent.status !== 'succeeded') {
      return res.status(400).json({
        success: false,
        message: 'Payment not completed',
        status: paymentIntent.status
      });
    }

    // Kluczowa weryfikacja: platnosc musi dotyczyc TEGO zgloszenia.
    // Bez niej wystarczylo raz zaplacic za cokolwiek, a nastepnie odtwarzac ten sam
    // paymentIntentId, zeby oznaczac kolejne zgloszenia jako oplacone.
    if (paymentIntent.metadata?.submissionId !== String(submissionId)) {
      console.error(
        `Payment confirm mismatch: intent ${paymentIntentId} belongs to ` +
        `${paymentIntent.metadata?.submissionId}, not ${submissionId}`
      );
      return res.status(403).json({
        success: false,
        message: 'Payment does not belong to this submission'
      });
    }

    const submission = await markSubmissionPaid(submissionId, {
      paymentIntentId,
      sessionId: null,
      livemode: paymentIntent.livemode
    });

    // markSubmissionPaid zwraca null, gdy zgloszenie bylo juz oplacone (np. webhook
    // zdazyl pierwszy). To nie jest blad - odpytujemy o aktualny stan i go zwracamy.
    const current = submission || await PatientSubmission.findById(submissionId).select('paymentStatus orderNumber');

    if (!current) {
      return res.status(404).json({
        success: false,
        message: 'Submission not found'
      });
    }

    res.json({
      success: true,
      message: 'Payment confirmed successfully',
      data: {
        submissionId: current._id,
        orderNumber: current.orderNumber,
        paymentStatus: current.paymentStatus
      }
    });
  } catch (error) {
    console.error('Confirm payment error:', error);
    res.status(500).json({
      success: false,
      message: 'Error confirming payment'
    });
  }
};

// Przejscie zgloszenia w stan oplacony. Wydzielone, bo wolane z kilku zdarzen bramki.
//
// Cala funkcja jest idempotentna: webhooki bywaja dostarczane wielokrotnie, a Stripe
// ponawia je przy kazdej odpowiedzi != 2xx. Wczesniej brak tego zabezpieczenia
// powodowal zakladanie zdublowanych wizyt w ProAssist przy kazdej ponownej dostawie.
async function markSubmissionPaid(submissionId, { paymentIntentId, sessionId, livemode, provider, payuOrderId }) {
  // Warunek paymentStatus: { $ne: 'paid' } sprawia, ze tylko pierwsza z rownoleglych
  // prob faktycznie wykona przejscie - kolejne dostana null i wyjda bez efektow ubocznych.
  // $nin, nie $ne - warunek `$ne: 'paid'` przepuszczal status 'refunded', wiec
  // ponowne dostarczenie zdarzenia po zwrocie cofalo zamowienie do stanu oplaconego,
  // zerowalo date zwrotu, ponownie zuzywalo kod rabatowy i wysylalo drugie
  // potwierdzenie do pacjenta.
  const submission = await PatientSubmission.findOneAndUpdate(
    { _id: submissionId, paymentStatus: { $nin: ['paid', 'refunded'] } },
    {
      paymentStatus: 'paid',
      paymentIntentId: paymentIntentId || null,
      paymentSessionId: sessionId || null,
      // Dostawca podawany jawnie przez wolajacego - to samo przejscie obsluguje
      // teraz Stripe i PayU. Domyslnie 'stripe', zeby starsze wywolania bez tego
      // pola zachowywaly sie jak dotad.
      paymentProvider: provider || 'stripe',
      ...(payuOrderId ? { payuOrderId } : {}),
      isTestTransaction: livemode === false,
      paidAt: new Date(),
      paymentFailureReason: null
    },
    { new: true }
  );

  if (!submission) {
    console.log(`Payment webhook: submission ${submissionId} already paid or missing - skipping`);
    return null;
  }

  let patientEmail = null;
  try {
    const decrypted = decryptObject(submission.encryptedData);
    patientEmail = decrypted.contact?.email || null;
    const patientName = `${decrypted.contact?.firstName || ''} ${decrypted.contact?.lastName || ''}`.trim();
    if (patientEmail) {
      emailService
        .sendPaymentConfirmation(patientEmail, submission.orderNumber || submission._id, submission.submissionType)
        .catch(err => console.error('Payment confirmation email failed:', err));
    }
    // Powiadomienie o zapłacie dla personelu/kliniki - niezależnie od maila pacjenta.
    emailService
      .sendPaymentNotificationToStaff(submission.orderNumber || submission._id, submission.submissionType, submission.finalAmount, patientName)
      .catch(err => console.error('Payment staff notification failed:', err));
  } catch (err) {
    console.error('Error decrypting submission for payment confirmation email', err);
  }

  // Kod rabatowy zuzywamy dopiero teraz - po faktycznej wplacie, nie przy tworzeniu
  // sesji platnosci. Dzieki temu porzucona platnosc nie pali kodu jednorazowego.
  if (submission.discountCode) {
    try {
      const { redeemDiscount } = require('../services/discountService');
      await redeemDiscount(submission.discountCode, {
        userId: submission.userId,
        email: patientEmail,
        submissionId: submission._id,
        amountOff: submission.discountAmount || 0
      });
    } catch (err) {
      console.error('Discount redemption failed:', err);
    }
  }

  // Program polecen: jesli placacy pacjent zostal przez kogos polecony, naliczamy
  // punkty polecajacemu. Tu, bo markSubmissionPaid jest idempotentne - jedno
  // zamowienie nalicza punkty dokladnie raz. Blad w srodku nie przerywa finalizacji.
  try {
    const affiliateService = require('../services/affiliateService');
    await affiliateService.awardReferralPoints(submission);
  } catch (err) {
    console.error('Referral points award failed:', err);
  }

  // Do ProAssist trafiaja wylacznie zgloszenia oplacone - stad wywolanie dopiero tutaj,
  // po potwierdzeniu platnosci przez bramke.
  try {
    if (submission.proassistVisitId) {
      console.log(`Submission ${submission._id} already has a Proassist visit - skipping sync`);
    } else {
      const proassistSyncService = require('../services/proassistSyncService');
      const patientId = await proassistSyncService.syncPatient(submission);
      if (patientId) {
        const visitId = await proassistSyncService.createVisitForSubmission(submission, patientId);
        if (visitId) {
          // Zapis warunkowy, zeby rownolegly webhook nie nadpisal juz istniejacej wizyty.
          await PatientSubmission.updateOne(
            { _id: submission._id, proassistVisitId: null },
            { proassistVisitId: visitId }
          );
        }
      }
    }
  } catch (syncErr) {
    console.error('Proassist visit creation failed after payment:', syncErr);
  }

  return submission;
}

exports.handleWebhook = async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

  // Brak sekretu traktujemy jako blad konfiguracji, nie jako powod do zaufania zadaniu.
  // Poprzednia wersja przy braku sekretu przyjmowala tresc zadania bez weryfikacji,
  // co pozwalalo obcemu oznaczyc dowolne zgloszenie jako oplacone.
  if (!endpointSecret) {
    console.error('STRIPE_WEBHOOK_SECRET is not configured - refusing to process webhook');
    return res.status(500).send('Webhook secret not configured');
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    switch (event.type) {
      // Zdarzenie glowne dla przeplywu Checkout. Wczesniej nieobslugiwane - dlatego
      // zadne oplacone zamowienie nie bylo oznaczane jako oplacone.
      case 'checkout.session.completed': {
        const session = event.data.object;
        const submissionId = session.metadata?.submissionId;
        if (!submissionId) {
          console.error('checkout.session.completed without submissionId metadata:', session.id);
          break;
        }
        // payment_status rozroznia sesje oplacone od takich, ktore czekaja na przelew.
        if (session.payment_status !== 'paid') {
          await PatientSubmission.updateOne(
            { _id: submissionId, paymentStatus: { $nin: ['paid', 'refunded'] } },
            { paymentStatus: 'pending', paymentSessionId: session.id }
          );
          break;
        }
        await markSubmissionPaid(submissionId, {
          paymentIntentId: session.payment_intent,
          sessionId: session.id,
          livemode: event.livemode
        });
        break;
      }

      // Zachowane dla przeplywu PaymentIntent (bez Checkout).
      case 'payment_intent.succeeded': {
        const paymentIntent = event.data.object;
        const submissionId = paymentIntent.metadata?.submissionId;
        if (!submissionId) break;
        await markSubmissionPaid(submissionId, {
          paymentIntentId: paymentIntent.id,
          sessionId: null,
          livemode: event.livemode
        });
        break;
      }

      // Sesja wygasla bez rozstrzygniecia - klient porzucil platnosc.
      case 'checkout.session.expired': {
        const session = event.data.object;
        const submissionId = session.metadata?.submissionId;
        if (!submissionId) break;
        await PatientSubmission.updateOne(
          { _id: submissionId, paymentStatus: { $nin: ['paid', 'refunded'] } },
          { paymentStatus: 'expired', paymentSessionId: session.id }
        );
        break;
      }

      case 'payment_intent.payment_failed': {
        const failed = event.data.object;
        const submissionId = failed.metadata?.submissionId;
        if (!submissionId) break;
        await PatientSubmission.updateOne(
          { _id: submissionId, paymentStatus: { $nin: ['paid', 'refunded'] } },
          {
            paymentStatus: 'failed',
            paymentIntentId: failed.id,
            isTestTransaction: event.livemode === false,
            paymentFailureReason: failed.last_payment_error?.message || 'Nieznany powod'
          }
        );
        break;
      }

      case 'charge.refunded': {
        const charge = event.data.object;
        if (!charge.payment_intent) break;
        await PatientSubmission.updateOne(
          { paymentIntentId: charge.payment_intent },
          { paymentStatus: 'refunded' }
        );
        break;
      }

      default:
        console.log(`Unhandled event type ${event.type}`);
    }
  } catch (err) {
    // Zwracamy 500, zeby Stripe ponowil dostarczenie. Przejscia sa idempotentne,
    // wiec ponowienie jest bezpieczne.
    console.error('Webhook processing error:', err);
    return res.status(500).json({ received: false });
  }

  res.json({ received: true });
};

/**
 * Powiadomienie z PayU (notifyUrl).
 *
 * Odpowiednik webhooka Stripe i rzadzi sie tymi samymi zasadami:
 *  - podpis liczony jest z surowych bajtow tresci, wiec trasa MUSI byc
 *    zamontowana na express.raw() przed express.json() (patrz index.js),
 *  - brak klucza podpisujacego to blad konfiguracji, a nie powod do zaufania
 *    zadaniu - bez PAYU_MD5_KEY nic nie zostanie oznaczone jako oplacone,
 *  - PayU ponawia powiadomienie przy kazdej odpowiedzi != 2xx, a przejscia sa
 *    idempotentne, wiec ponowienie jest bezpieczne.
 *
 * Zamowienie odnajdujemy po `extOrderId`, ktore ustawiamy na _id zgloszenia.
 */
exports.handlePayuNotify = async (req, res) => {
  const payu = require('../services/payuService');

  const naglowek = req.headers['openpayu-signature'] || req.headers['x-openpayu-signature'];
  const podpis = payu.verifyNotificationSignature(req.body, naglowek);
  if (!podpis.ok) {
    console.error('PayU notify: odrzucone -', podpis.message);
    // 400, nie 500 - tresc jest nieautentyczna, ponawianie niczego nie zmieni.
    return res.status(400).send('Invalid signature');
  }

  let zdarzenie;
  try {
    zdarzenie = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body));
  } catch (err) {
    console.error('PayU notify: tresc nie jest poprawnym JSON-em');
    return res.status(400).send('Invalid payload');
  }

  const order = zdarzenie?.order;
  if (!order) {
    // Powiadomienia o zwrocie maja inna strukture (pole `refund`).
    if (zdarzenie?.refund && zdarzenie?.orderId) {
      try {
        const status = String(zdarzenie.refund.status || '').toUpperCase();
        if (status === 'FINALIZED') {
          await PatientSubmission.updateOne(
            { payuOrderId: String(zdarzenie.orderId) },
            { paymentStatus: 'refunded' }
          );
        }
      } catch (err) {
        console.error('PayU notify: blad obslugi zwrotu', err);
        return res.status(500).send('Error');
      }
      return res.json({ received: true });
    }
    console.warn('PayU notify: powiadomienie bez pola order - pomijam');
    return res.json({ received: true });
  }

  const submissionId = order.extOrderId;
  if (!submissionId || !mongoose.Types.ObjectId.isValid(String(submissionId))) {
    console.error(`PayU notify: brak poprawnego extOrderId (${submissionId}) w zamowieniu ${order.orderId}`);
    return res.json({ received: true }); // nie ma czego ponawiac
  }

  const status = payu.mapStatus(order.status);
  if (!status) {
    console.log(`PayU notify: status ${order.status} nie zmienia stanu zgloszenia ${submissionId}`);
    return res.json({ received: true });
  }

  try {
    if (status === 'paid') {
      // Kontrola kwoty: powiadomienie musi dotyczyc kwoty, ktorej oczekujemy.
      // Bez tego zaplata zanizonej kwoty oznaczalaby zamowienie jako oplacone.
      const zgloszenie = await PatientSubmission.findById(submissionId).select('finalAmount');
      const oczekiwana = zgloszenie?.finalAmount;
      const zaplacona = parseInt(order.totalAmount, 10);
      if (oczekiwana != null && Number.isInteger(zaplacona) && zaplacona < oczekiwana) {
        console.error(
          `PayU notify: kwota ${zaplacona} nizsza niz oczekiwana ${oczekiwana} ` +
          `dla zgloszenia ${submissionId} - nie oznaczam jako oplacone`
        );
        return res.json({ received: true });
      }

      await markSubmissionPaid(submissionId, {
        paymentIntentId: null,
        sessionId: null,
        // PayU nie przekazuje znacznika trybu w powiadomieniu - bierzemy go
        // z konfiguracji srodowiska (sandbox = ruch testowy).
        livemode: (process.env.PAYU_ENV || '').toLowerCase() === 'production',
        provider: 'payu',
        payuOrderId: order.orderId ? String(order.orderId) : null
      });
    } else {
      await PatientSubmission.updateOne(
        { _id: submissionId, paymentStatus: { $nin: ['paid', 'refunded'] } },
        {
          paymentStatus: status,
          paymentProvider: 'payu',
          ...(order.orderId ? { payuOrderId: String(order.orderId) } : {}),
          ...(status === 'failed' ? { paymentFailureReason: `PayU: ${order.status}` } : {})
        }
      );
    }
  } catch (err) {
    // 500 -> PayU ponowi dostarczenie. Przejscia sa idempotentne.
    console.error('PayU notify: blad przetwarzania', err);
    return res.status(500).send('Error');
  }

  res.json({ received: true });
};

/**
 * Oznacza platnosc jako przerwana przez klienta (powrot z cancel_url).
 *
 * Endpoint jest publiczny, bo wraca na niego takze niezalogowany pacjent, dlatego:
 *  - wymaga podania sessionId i sprawdza, czy nalezy on do tego zgloszenia,
 *  - wykonuje wylacznie przejscie pending/created -> abandoned.
 * Bez tych dwoch warunkow obcy moglby zdalnie psuc statusy cudzych zamowien.
 */
exports.markPaymentAbandoned = async (req, res) => {
  try {
    const { submissionId, sessionId } = req.body;

    if (!submissionId || !sessionId) {
      return res.status(400).json({ success: false, message: 'submissionId and sessionId are required' });
    }

    const updated = await PatientSubmission.findOneAndUpdate(
      {
        _id: submissionId,
        paymentSessionId: sessionId,
        paymentStatus: { $in: ['created', 'pending'] }
      },
      { paymentStatus: 'abandoned' },
      { new: true }
    );

    // Brak dopasowania nie jest bledem - platnosc mogla juz zostac potwierdzona
    // przez webhook, ktory ma pierwszenstwo.
    return res.json({
      success: true,
      data: { paymentStatus: updated ? updated.paymentStatus : null }
    });
  } catch (error) {
    console.error('Mark payment abandoned error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Status platnosci zgloszenia.
 *
 * Endpoint musi byc dostepny bez logowania, bo wraca na niego takze pacjent
 * skladajacy zamowienie bez konta - to sciezka dominujaca. Sam identyfikator
 * zgloszenia NIE moze jednak pelnic roli przepustki: jest generowany po stronie
 * aplikacji z licznika i znacznika czasu, wiec po zlozeniu jednego wlasnego
 * zamowienia da sie wyliczyc kolejne i odczytac obrot calego serwisu.
 *
 * Dostep wymaga wiec jednego z czterech dowodow uprawnienia:
 *  1. konto wlasciciela zgloszenia,
 *  2. rola personelu (administrator / handlowiec / lekarz),
 *  3. identyfikator sesji platnosci - pacjent dostaje go w adresie powrotnym
 *     z bramki (success_url zawiera session_id), napastnik nie ma go skad wziac,
 *  4. podpisany token platnosci - z linku "dokoncz platnosc" w wiadomosci e-mail.
 *
 * Ten sam wzorzec stosuje juz markPaymentAbandoned (patrz komentarz przy nim).
 */
exports.getPaymentStatus = async (req, res) => {
  try {
    const { submissionId } = req.params;
    const { sessionId, token } = req.query;

    if (!mongoose.isValidObjectId(submissionId)) {
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }

    const submission = await PatientSubmission.findById(submissionId)
      .select('paymentStatus paidAt orderNumber finalAmount userId paymentSessionId');

    if (!submission) {
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }

    const rola = req.user?.role;
    const personel = rola === 'administrator' || rola === 'sales' || rola === 'doctor';

    const wlasciciel = !!req.user?.id && !!submission.userId &&
      String(submission.userId) === String(req.user.id);

    // Porownanie identyfikatora sesji - musi zgadzac sie z TYM zgloszeniem,
    // inaczej sesja z wlasnego zamowienia otwieralaby cudze.
    const zSesji = !!sessionId && !!submission.paymentSessionId &&
      String(sessionId) === String(submission.paymentSessionId);

    let zTokenu = false;
    if (token) {
      const wynik = verifyPaymentToken(token);
      zTokenu = wynik.ok && String(wynik.submissionId) === String(submission._id);
    }

    if (!personel && !wlasciciel && !zSesji && !zTokenu) {
      // Celowo 404, nie 403: odpowiedz "brak uprawnien" potwierdzalaby istnienie
      // zamowienia o danym identyfikatorze, co samo w sobie pozwala liczyc sprzedaz.
      return res.status(404).json({ success: false, message: 'Submission not found' });
    }

    // Swiadomie nie zwracamy paymentIntentId - to identyfikator wewnetrzny bramki.
    res.json({
      success: true,
      data: {
        submissionId: submission._id,
        orderNumber: submission.orderNumber,
        paymentStatus: submission.paymentStatus || 'created',
        finalAmount: submission.finalAmount,
        paidAt: submission.paidAt
      }
    });
  } catch (error) {
    // Bez `error.message` w odpowiedzi - endpoint jest publiczny, a surowa tresc
    // wyjatku ujawnia szczegoly wewnetrzne (patrz ustalenie 2.5 audytu).
    console.error('Get payment status error:', error);
    res.status(500).json({ success: false, message: 'Error getting payment status' });
  }
};

/**
 * Ponowienie platnosci z linku wyslanego w przypomnieniu.
 *
 * Wejsciem jest wylacznie podpisany token (utils/paymentToken.js) - nigdy samo
 * ObjectId zgloszenia. Token niesie identyfikator i date waznosci, a jego podpis
 * pochodzi z sekretu serwera, wiec:
 *  - nie da sie zgadnac linku do cudzego zamowienia,
 *  - nie da sie po adresie wyliczac kolejnych zamowien,
 *  - link sam wygasa i nie zyje wiecznie w skrzynce pocztowej.
 *
 * Trasa jest publiczna (GET z klikniecia w mailu), dlatego nie zwraca zadnych
 * danych zgloszenia - konczy sie wylacznie przekierowaniem do bramki albo na
 * strone informacyjna.
 */
exports.retryPaymentByToken = async (req, res) => {
  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const failureRedirect = (reason) => res.redirect(302, `${frontendUrl}/payment/cancel?reason=${reason}`);

  try {
    const result = verifyPaymentToken(req.params.token);
    if (!result.ok) {
      console.warn(`Payment retry link rejected: ${result.reason}`);
      return failureRedirect(result.reason === 'expired' ? 'link_expired' : 'link_invalid');
    }

    const submission = await PatientSubmission.findById(result.submissionId);
    if (!submission) return failureRedirect('link_invalid');

    // Oplacone zamowienie nie moze zostac oplacone drugi raz - pacjent mogl kliknac
    // w starsze przypomnienie juz po dokonaniu wplaty.
    if (submission.paymentStatus === 'paid') {
      // Token przekazujemy dalej - jest juz zweryfikowany, a strona potwierdzenia
      // potrzebuje dowodu uprawnienia do odczytu statusu.
      return res.redirect(302,
        `${frontendUrl}/payment/success?submissionId=${submission._id}` +
        `&token=${encodeURIComponent(req.params.token)}`);
    }
    if (submission.paymentStatus === 'refunded') {
      return failureRedirect('order_refunded');
    }

    const paymentGateway = require('../services/paymentGateway');
    if (!paymentGateway.isConfigured()) {
      console.error('Payment retry: brak skonfigurowanej bramki.', paymentGateway.diagnoza());
      return failureRedirect('payment_unavailable');
    }

    // Kwota z zapisanej sumy koncowej (uwzglednia rabat), a gdy jej brak - z cennika
    // serwerowego. Nigdy z parametrow zadania.
    const { getServicePrice } = require('../services/pricing');
    const amountInGroszy = Math.round(submission.finalAmount ?? getServicePrice(submission.serviceType).amount);

    const productName = submission.serviceType
      || (submission.submissionType === 'prescription' ? 'Opłata za receptę' : 'Opłata za L4');

    // PayU wymaga danych platnika - odczytujemy je z zaszyfrowanego zgloszenia.
    let buyer;
    try {
      const dane = decryptObject(submission.encryptedData);
      buyer = {
        email: dane.contact?.email || null,
        firstName: dane.contact?.firstName || null,
        lastName: dane.contact?.lastName || null
      };
    } catch (e) {
      console.warn('Payment retry: nie udalo sie odczytac danych platnika -', e.message);
    }

    const checkout = await paymentGateway.createCheckout({
      submission,
      amount: amountInGroszy,
      description: productName,
      buyer,
      customerIp: paymentGateway.clientIp(req)
    });

    submission.paymentProvider = checkout.provider;
    submission.paymentSessionId = checkout.sessionId;
    submission.payuOrderId = checkout.orderId;
    submission.paymentStatus = 'pending';
    submission.finalAmount = amountInGroszy;
    submission.lastPaymentAttemptAt = new Date();
    await submission.save();

    return res.redirect(302, checkout.paymentUrl);
  } catch (error) {
    console.error('Payment retry link error:', error);
    return failureRedirect('payment_error');
  }
};
