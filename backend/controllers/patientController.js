const PatientSubmission = require('../models/PatientSubmission');
const { encryptObject, decryptObject } = require('../utils/encryption');
const { validatePESEL } = require('../utils/peselValidator');
const paymentGateway = require('../services/paymentGateway');
const emailService = require('../services/emailService');
const { assignBestDoctor } = require('./doctorController');
const routingService = require('../services/routingService');
const DiscountCode = require('../models/DiscountCode');

// Kod rabatowy do zastosowania w zamowieniu.
//
// Osoba, ktora zarejestrowala sie z kodem handlowca, ma go zapisanego na koncie
// (User.salesDiscountCode) i dostaje go automatycznie przy KAZDYM zamowieniu -
// bez przepisywania kodu recznie. Kod wpisany w formularzu ma pierwszenstwo:
// klient moze uzyc innego, lepszego kodu, a my nie nadpisujemy jego wyboru.
async function kodDoZastosowania(recznyKod, userId) {
  if (recznyKod && String(recznyKod).trim()) return { kod: recznyKod, zKonta: false };
  if (!userId) return { kod: null, zKonta: false };
  try {
    const User = require('../models/User');
    const konto = await User.findById(userId).select('salesDiscountCode');
    if (konto?.salesDiscountCode) return { kod: konto.salesDiscountCode, zKonta: true };
  } catch (e) {
    console.error('kodDoZastosowania:', e.message);
  }
  return { kod: null, zKonta: false };
}

function normalizePatient(patient = {}) {
  if (patient.contact) return patient;
  return {
    contact: {
      email: patient.email || '', firstName: patient.firstName || '', lastName: patient.lastName || '',
      pesel: patient.pesel || '', phone: patient.phone || '', street: patient.street || '',
      houseNumber: patient.houseNumber || '', apartmentNumber: patient.apartmentNumber || '',
      postalCode: patient.postalCode || '', city: patient.city || '',
    },
    medical: patient.medical || {},
    // Brak przeslanych zgod NIE moze oznaczac zgody udzielonej. Wczesniej
    // wartoscia domyslna bylo `rodoConsent: true` - zgloszenie bez zgod
    // zapisywalo sie wiec jako zgloszenie ze zgoda RODO. To ten sam blad,
    // co przepisywanie oswiadczenia o prawdziwosci do pola zgody: dokumentacja
    // wskazywala na zgode, ktorej pacjent nie wyrazil.
    consent: patient.consent || { rodoConsent: false, medicalConsent: false, newsletterConsent: false, createAccount: false },
  };
}

exports.checkAvailability = async (req, res) => {
  try {
    const { date, time } = req.query;
    if (!date || !time) return res.status(400).json({ success: false, message: 'Date and time required.' });
    const existingBooking = await PatientSubmission.findOne({ appointmentDate: new Date(date), appointmentTime: time, status: { $nin: ['cancelled'] } });
    return res.json({ success: true, data: { available: !existingBooking, message: existingBooking ? 'Ten termin jest już zajęty.' : 'Termin dostępny.' } });
  } catch (error) { console.error('Check availability error:', error); return res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.createSubmission = async (req, res) => {
  try {
    const { patient, medicines, medicalInfo, submissionDate, amount, appointmentDate, appointmentTime, consultationMethod, specialization, serviceType, consent, discountCode } = req.body;
    if (!patient) return res.status(400).json({ success: false, message: 'Patient data is required' });

    const pesel = patient.pesel || (patient.contact && patient.contact.pesel);
    if (pesel) {
      const peselValidation = validatePESEL(pesel);
      if (!peselValidation.valid) {
        return res.status(400).json({ success: false, message: peselValidation.errors[0] || 'PESEL is invalid' });
      }
    }

    if (appointmentDate && appointmentTime) {
      // Walidacja terminu po stronie serwera. Ograniczenie `min` na polu daty
      // w formularzu dotyczylo wylacznie dnia i jest po stronie klienta, wiec
      // dalo sie zarezerwowac godzine, ktora juz minela - takze zwyklym POST-em.
      const { validateAppointmentSlot } = require('../services/bookingService');
      const slotCheck = validateAppointmentSlot(appointmentDate, appointmentTime);
      if (!slotCheck.ok) {
        return res.status(400).json({ success: false, message: slotCheck.message });
      }

      const existingBooking = await PatientSubmission.findOne({ appointmentDate: slotCheck.appointmentDate, appointmentTime, status: { $nin: ['cancelled'] } });
      if (existingBooking) return res.status(409).json({ success: false, message: 'Ten termin jest już zajęty.' });
    }

    const typeMap = {
      'e-Recepta online': 'prescription',
      'Konsultacja lekarska': 'consultation',
      'Kontynuacja leczenia': 'treatment_continuation',
    };
    const submissionType = typeMap[serviceType] || 'prescription';

    const safeMedicines = (medicines && Array.isArray(medicines)) ? medicines : [];
    const normalizedPatient = normalizePatient(patient);
    const encryptedData = encryptObject({ ...normalizedPatient, medical: medicalInfo || normalizedPatient.medical || {} });
    const encryptedMedicalInfo = medicalInfo ? encryptObject(medicalInfo) : null;

    // Routing po slowach substytutach (jednostki): jesli tekst pacjenta (wybrana
    // specjalizacja lub opis objawow) pasuje do jednostki, kierujemy zgloszenie na
    // przypisana jej specjalizacje. Bez zdefiniowanych jednostek routing dziala jak dotad.
    let effectiveSpecialization = specialization || null;
    try {
      const routingText = [specialization, req.body.symptomsDescription, req.body.symptoms, medicalInfo && medicalInfo.symptoms].filter(Boolean).join(' ');
      const resolved = await routingService.resolveSpecialization(routingText);
      if (resolved) effectiveSpecialization = resolved;
    } catch (e) { /* brak jednostek albo blad - routing bez zmian */ }

    let assignedDoctorId = null;
    try {
      const bestDoctor = await assignBestDoctor({ specialization: effectiveSpecialization, appointmentDate: appointmentDate || new Date(), appointmentTime: appointmentTime || null });
      if (bestDoctor?.userId) assignedDoctorId = bestDoctor.userId;
    } catch (err) { console.error('Doctor assignment failed:', err.message); }

    let finalUserId = req.user?.id || null;
    if (consent?.createAccount && req.body.accountPassword && !finalUserId) {
      // Walidacja hasla jawnego przed utworzeniem czegokolwiek. Odrzucamy cale
      // zadanie, zamiast po cichu pominac zalozenie konta - pacjent, ktory
      // zaznaczyl "zaloz konto", musi dowiedziec sie, ze konto nie powstalo.
      const { sprawdzHaslo } = require('../utils/passwordPolicy');
      const ocena = sprawdzHaslo(req.body.accountPassword, {
        email: normalizedPatient.contact?.email,
        firstName: normalizedPatient.contact?.firstName,
        lastName: normalizedPatient.contact?.lastName
      });
      if (!ocena.ok) {
        return res.status(400).json({ success: false, message: ocena.message });
      }

      try {
        const User = require('../models/User');
        const emailToUse = normalizedPatient.contact?.email;
        if (emailToUse) {
          const existingUser = await User.findOne({ email: emailToUse });
          if (!existingUser) {
            const hashedPassword = await User.hashPassword(req.body.accountPassword);
            const newUser = await User.create({
              firstName: normalizedPatient.contact?.firstName || '',
              lastName: normalizedPatient.contact?.lastName || '',
              email: emailToUse,
              phone: normalizedPatient.contact?.phone || '',
              password: hashedPassword
            });
            finalUserId = newUser._id;
          } else {
            finalUserId = existingUser._id;
          }
        }
      } catch (err) { console.error('Account creation error:', err.message); }
    }

    const submission = await PatientSubmission.create({
      submissionType, serviceType: serviceType || null,
      encryptedData, encryptedMedicalInfo, medicines: safeMedicines,
      userId: finalUserId, ipAddress: req.ip || req.connection?.remoteAddress || req.headers['x-forwarded-for'],
      submissionDate: submissionDate || new Date(), paymentStatus: 'created',
      appointmentDate: appointmentDate || null, appointmentTime: appointmentTime || null, consultationMethod: consultationMethod || null,
      assignedAdminId: assignedDoctorId, assignedAt: assignedDoctorId ? new Date() : null,
      specialization: effectiveSpecialization,
    });

    const patientEmail = normalizedPatient.contact?.email;
    if (patientEmail) emailService.sendOrderConfirmation(patientEmail, submission.orderNumber || submission._id, submission.submissionType).catch(err => console.error(err));

    // Cena pochodzi z cennika serwerowego. Pole `amount` z tresci zadania jest
    // swiadomie ignorowane - patrz services/pricing.js.
    const { getServicePrice } = require('../services/pricing');
    const baseAmountInGroszy = getServicePrice(serviceType).amount;

    let amountInGroszy = baseAmountInGroszy;
    let appliedDiscountCode = null;

    // Kod z formularza albo - gdy pusty - kod handlowca zapisany na koncie klienta.
    const { kod: kodDoUzycia, zKonta } = await kodDoZastosowania(discountCode, finalUserId);

    if (kodDoUzycia) {
      const { applyDiscount } = require('../services/discountService');
      const result = await applyDiscount(kodDoUzycia, baseAmountInGroszy, {
        userId: finalUserId || null,
        email: normalizedPatient.contact?.email || null
      });
      if (result.ok) {
        amountInGroszy = result.finalAmount;
        appliedDiscountCode = result.code;
      } else if (zKonta) {
        // Kod z konta przestal dzialac (wygasl, wyczerpal limit). Zamowienie idzie
        // dalej po cenie regularnej - klient go nie wpisywal, wiec komunikat o
        // bledzie kodu bylby dla niego niezrozumialy. Odnotowujemy w logu.
        console.warn(`Kod handlowca "${kodDoUzycia}" z konta ${finalUserId} nie zostal zastosowany: ${result.message}`);
      } else {
        // Nieprawidlowy kod nie moze byc po cichu pominiety - wczesniej klient widzial
        // w przegladarce obnizona cene, a obciazany byl pelna kwota bez zadnego komunikatu.
        return res.status(400).json({ success: false, message: result.message });
      }
    }

    // Kwoty i uzyty kod zapisujemy ZAWSZE, przed rozmowa z bramka. Wczesniej caly
    // ten zapis siedzial w galezi Stripe, wiec gdy bramka byla niedostepna albo
    // nieskonfigurowana, zgloszenie nie pamietalo ani kwoty, ani uzytego kodu -
    // i pozniejsze rozliczenie (uzycie kodu, obrot handlowca) nie mialo czego naliczyc.
    submission.baseAmount = baseAmountInGroszy;
    submission.discountAmount = baseAmountInGroszy - amountInGroszy;
    submission.finalAmount = amountInGroszy;
    submission.discountCode = appliedDiscountCode;
    await submission.save();

    let payment = null;
    if (amountInGroszy <= 0) {
      // Kod rabatowy pokrywa cala kwote - nie ma czego zaklada w bramce (PayU
      // odrzuca zamowienia na 0 zl bledem, ktory wczesniej wywracal cale
      // zgloszenie 500-tka). Zgloszenie jest od razu oplacone.
      submission.paymentStatus = 'paid';
      submission.paidAt = new Date();
      await submission.save();
    } else if (paymentGateway.isConfigured()) {
      const checkout = await paymentGateway.createCheckout({
        submission,
        amount: amountInGroszy,
        description: serviceType || 'Opłata za usługę medyczną',
        buyer: {
          email: normalizedPatient.contact?.email || null,
          firstName: normalizedPatient.contact?.firstName || null,
          lastName: normalizedPatient.contact?.lastName || null
        },
        customerIp: paymentGateway.clientIp(req)
      });

      // Zapis stanu platnosci na zgloszeniu, zeby dalo sie je pozniej zrekoncyliowac
      // z bramka i pokazac w panelu jako "oczekujaca".
      submission.paymentProvider = checkout.provider;
      submission.paymentSessionId = checkout.sessionId;
      submission.payuOrderId = checkout.orderId;
      submission.paymentStatus = 'pending';
      submission.lastPaymentAttemptAt = new Date();
      await submission.save();

      payment = { paymentUrl: checkout.paymentUrl, sessionId: checkout.sessionId, amount: amountInGroszy };
    } else {
      console.error('Nie utworzono platnosci - brak skonfigurowanej bramki.', paymentGateway.diagnoza());
    }

    if (assignedDoctorId) {
      try { const notify = req.app.get('notifyDoctor'); if (notify) notify(assignedDoctorId.toString(), { id: submission._id.toString(), submissionType: submission.submissionType, status: submission.status, submittedAt: submission.submittedAt, assignedAt: submission.assignedAt, isRead: false, patient: { firstName: normalizedPatient.contact?.firstName || '', lastName: normalizedPatient.contact?.lastName || '', pesel: normalizedPatient.contact?.pesel || '', email: normalizedPatient.contact?.email || '', phone: normalizedPatient.contact?.phone || '' }, medicinesCount: safeMedicines.length, appointmentDate: submission.appointmentDate, appointmentTime: submission.appointmentTime, consultationMethod: submission.consultationMethod, specialization: submission.specialization }); } catch (e) { console.error('Socket error:', e.message); }
    }

    res.status(201).json({ success: true, message: 'Submission received', data: { submissionId: submission._id, submittedAt: submission.submittedAt, status: submission.status, assignedDoctor: assignedDoctorId, payment } });
  } catch (error) { console.error('Create submission error:', error); res.status(500).json({ success: false, message: 'Server error' }); }
};


exports.createMedicalLeaveSubmission = async (req, res) => {
  try {
    const payload = req.body || {};

    // Routing po slowach substytutach (jednostki) - jak w createSubmission.
    let effectiveSpecialization = payload.specialization || null;
    try {
      const routingText = [payload.specialization, payload.symptoms, payload.diagnosis].filter(Boolean).join(' ');
      const resolved = await routingService.resolveSpecialization(routingText);
      if (resolved) effectiveSpecialization = resolved;
    } catch (e) { /* routing bez zmian */ }
    if (!payload.patientFirstName || !payload.patientLastName) return res.status(400).json({ success: false, message: 'Required patient fields missing' });
    const discountCode = payload.discountCode;

    const normalizedPatient = {
      contact: {
        email: payload.patientEmail || '',
        firstName: payload.patientFirstName || '',
        lastName: payload.patientLastName || '',
        pesel: payload.patientPesel || '',
        phone: payload.patientPhone || '',
        street: payload.patientAddress || '',
        houseNumber: '', apartmentNumber: '',
        postalCode: payload.patientPostalCode || '',
        city: payload.patientCity || ''
      },
      medical: {
        diagnosis: payload.diagnosis || '',
        icd10Code: payload.icd10Code || '',
        symptoms: payload.symptoms || '',
        symptomsFrom: payload.symptomsFrom || '',
        ableToWork: payload.ableToWork ?? false,
        daysNeeded: payload.daysNeeded || 7,
        employerName: payload.employerName || '',
        employerNIP: payload.employerNIP || '',
      },
      // Brak zgod nie oznacza zgody udzielonej - patrz komentarz w normalizePatient.
      consent: payload.consent || { rodoConsent: false, medicalConsent: false, newsletterConsent: false, createAccount: false },
    };

    // Walidacja terminu - ta sciezka nie mala jej wcale, wiec dla zwolnien dalo sie
    // zarezerwowac godzine z przeszlosci albo wartosc typu "32:99". Data zapisywana
    // byla takze w innym ukladzie niz przy zgloszeniach lekarskich, przez co
    // ten sam dzien wypadal w bazie inaczej.
    let appointmentDateValue = null;
    if (payload.appointmentDate && payload.appointmentTime) {
      const { validateAppointmentSlot } = require('../services/bookingService');
      const slotCheck = validateAppointmentSlot(payload.appointmentDate, payload.appointmentTime);
      if (!slotCheck.ok) {
        return res.status(400).json({ success: false, message: slotCheck.message });
      }
      appointmentDateValue = slotCheck.appointmentDate;

      const existingBooking = await PatientSubmission.findOne({
        appointmentDate: appointmentDateValue,
        appointmentTime: payload.appointmentTime,
        status: { $nin: ['cancelled'] }
      });
      if (existingBooking) {
        return res.status(409).json({ success: false, message: 'Ten termin jest już zajęty.' });
      }
    }

    let assignedDoctorId = null;
    try { const bestDoctor = await assignBestDoctor({ specialization: effectiveSpecialization, appointmentDate: payload.appointmentDate || new Date(), appointmentTime: payload.appointmentTime || null }); if (bestDoctor?.userId) assignedDoctorId = bestDoctor.userId; } catch (err) { console.error(err.message); }

    let finalUserId = req.user?.id || null;
    if (payload.consent?.createAccount && payload.accountPassword && !finalUserId) {
      // Ta sama walidacja co w pozostalych sciezkach rejestracji - patrz
      // utils/passwordPolicy.js. Sciezka L4 byla dotad pomijana przy poprawkach.
      const { sprawdzHaslo } = require('../utils/passwordPolicy');
      const ocena = sprawdzHaslo(payload.accountPassword, {
        email: normalizedPatient.contact?.email,
        firstName: normalizedPatient.contact?.firstName,
        lastName: normalizedPatient.contact?.lastName
      });
      if (!ocena.ok) {
        return res.status(400).json({ success: false, message: ocena.message });
      }

      try {
        const User = require('../models/User');
        const emailToUse = normalizedPatient.contact?.email;
        if (emailToUse) {
          const existingUser = await User.findOne({ email: emailToUse });
          if (!existingUser) {
            const hashedPassword = await User.hashPassword(payload.accountPassword);
            const newUser = await User.create({
              firstName: normalizedPatient.contact?.firstName || '',
              lastName: normalizedPatient.contact?.lastName || '',
              email: emailToUse,
              phone: normalizedPatient.contact?.phone || '',
              password: hashedPassword
            });
            finalUserId = newUser._id;
          } else {
            finalUserId = existingUser._id;
          }
        }
      } catch (err) { console.error('Account creation error:', err.message); }
    }

    const submission = await PatientSubmission.create({
      submissionType: 'medical_leave',
      serviceType: payload.serviceType || 'L4 online',
      encryptedData: encryptObject(normalizedPatient),
      encryptedMedicalInfo: encryptObject({ ...payload, normalizedMedical: normalizedPatient.medical }),
      medicines: [],
      userId: finalUserId, ipAddress: req.ip || req.connection?.remoteAddress || req.headers['x-forwarded-for'],
      submissionDate: new Date(), paymentStatus: 'created',
      appointmentDate: appointmentDateValue, appointmentTime: payload.appointmentTime || null, consultationMethod: payload.consultationMethod || null,
      assignedAdminId: assignedDoctorId, assignedAt: assignedDoctorId ? new Date() : null,
      specialization: effectiveSpecialization,
    });

    const patientEmail = normalizedPatient.contact?.email;
    if (patientEmail) emailService.sendOrderConfirmation(patientEmail, submission.orderNumber || submission._id, submission.submissionType).catch(err => console.error(err));

    // Ta funkcja ma wlasny, rownolegly przeplyw platnosci wzgledem createSubmission.
    // Wczesniejsze poprawki objely tylko tamta sciezke, przez co tutaj pozostawaly:
    // cena z tresci zadania, wlasna kopia logiki rabatow (z bledem mnozenia przez 100
    // po zmianie jednostki na grosze), zuzycie kodu przed zaplata i brak zapisu kwot.
    // Teraz obie sciezki korzystaja z tych samych uslug.
    const { getServicePrice } = require('../services/pricing');
    const baseAmountInGroszy = getServicePrice(payload.serviceType || 'L4 online').amount;

    let amountInGroszy = baseAmountInGroszy;
    let appliedDiscountCode = null;

    // Jak w createSubmission: pusty kod w formularzu => kod handlowca z konta klienta.
    const { kod: kodDoUzycia, zKonta } = await kodDoZastosowania(discountCode, finalUserId);

    if (kodDoUzycia) {
      const { applyDiscount } = require('../services/discountService');
      const result = await applyDiscount(kodDoUzycia, baseAmountInGroszy, {
        userId: finalUserId || null,
        email: normalizedPatient.contact?.email || null
      });
      if (result.ok) {
        amountInGroszy = result.finalAmount;
        appliedDiscountCode = result.code;
      } else if (zKonta) {
        console.warn(`Kod handlowca "${kodDoUzycia}" z konta ${finalUserId} nie zostal zastosowany: ${result.message}`);
      } else {
        return res.status(400).json({ success: false, message: result.message });
      }
    }

    // Kwoty i kod zapisujemy przed rozmowa z bramka - patrz komentarz w createSubmission.
    submission.baseAmount = baseAmountInGroszy;
    submission.discountAmount = baseAmountInGroszy - amountInGroszy;
    submission.finalAmount = amountInGroszy;
    submission.discountCode = appliedDiscountCode;
    await submission.save();

    let payment = null;
    if (amountInGroszy <= 0) {
      // Jak w createSubmission: kod rabatowy na 100% nie ma czego zaklada
      // w bramce (PayU odrzuca zamowienia na 0 zl).
      submission.paymentStatus = 'paid';
      submission.paidAt = new Date();
      await submission.save();
    } else if (paymentGateway.isConfigured()) {
      const checkout = await paymentGateway.createCheckout({
        submission,
        amount: amountInGroszy,
        description: payload.serviceType || 'L4 online',
        buyer: {
          email: normalizedPatient.contact?.email || null,
          firstName: normalizedPatient.contact?.firstName || null,
          lastName: normalizedPatient.contact?.lastName || null
        },
        customerIp: paymentGateway.clientIp(req)
      });

      submission.paymentProvider = checkout.provider;
      submission.paymentSessionId = checkout.sessionId;
      submission.payuOrderId = checkout.orderId;
      submission.paymentStatus = 'pending';
      submission.lastPaymentAttemptAt = new Date();
      await submission.save();

      payment = { paymentUrl: checkout.paymentUrl, sessionId: checkout.sessionId, amount: amountInGroszy };
    } else {
      console.error('Nie utworzono platnosci - brak skonfigurowanej bramki.', paymentGateway.diagnoza());
    }

    if (assignedDoctorId) {
      try { const notify = req.app.get('notifyDoctor'); if (notify) notify(assignedDoctorId.toString(), { id: submission._id.toString(), submissionType: submission.submissionType, status: submission.status, submittedAt: submission.submittedAt, assignedAt: submission.assignedAt, isRead: false, patient: { firstName: normalizedPatient.contact?.firstName || '', lastName: normalizedPatient.contact?.lastName || '', pesel: normalizedPatient.contact?.pesel || '', email: normalizedPatient.contact?.email || '', phone: normalizedPatient.contact?.phone || '' }, medicinesCount: 0, appointmentDate: submission.appointmentDate, appointmentTime: submission.appointmentTime, consultationMethod: submission.consultationMethod, specialization: submission.specialization }); } catch (e) { console.error('Socket error:', e.message); }
    }

    return res.status(201).json({ success: true, data: { submissionId: submission._id, submittedAt: submission.submittedAt, status: submission.status, assignedDoctor: assignedDoctorId, payment } });
  } catch (error) { console.error('Create medical leave error:', error); return res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.createPaymentSessionForSubmission = async (req, res) => {
  try {
    const { id } = req.params;

    const submission = await PatientSubmission.findById(id);
    if (!submission) return res.status(404).json({ success: false, message: 'Submission not found' });

    // Kontrola dostepu do zgloszenia.
    //
    // Zamowienia zlozone bez konta musza dac sie doplacic - zawezenie zapytania
    // do `userId: req.user.id` odcinalo pacjenta bez konta od dokonczenia platnosci.
    // Sam brak `userId` nie moze jednak oznaczac braku kontroli: wczesniej warunek
    // po prostu sie nie wykonywal, wiec kazde zamowienie goscia bylo dostepne dla
    // kazdego, kto zna albo wyliczy identyfikator (patrz ustalenie 2.2 audytu).
    if (submission.userId) {
      // Zgloszenie powiazane z kontem - dostep wylacznie dla wlasciciela.
      if (String(submission.userId) !== String(req.user?.id)) {
        return res.status(403).json({ success: false, message: 'Brak dostępu do tego zgłoszenia' });
      }
    } else {
      // Zgloszenie goscia - wymagamy dowodu uprawnienia. Identyfikator sesji
      // pacjent dostaje w adresie powrotnym z bramki, token - w linku e-mail.
      const { sessionId, token } = req.body || {};

      const zSesji = !!sessionId && !!submission.paymentSessionId &&
        String(sessionId) === String(submission.paymentSessionId);

      let zTokenu = false;
      if (token) {
        const { verifyPaymentToken } = require('../utils/paymentToken');
        const wynik = verifyPaymentToken(token);
        zTokenu = wynik.ok && String(wynik.submissionId) === String(submission._id);
      }

      // Personel moze wznowic platnosc w imieniu pacjenta (obsluga zgloszen).
      const rola = req.user?.role;
      const personel = rola === 'administrator' || rola === 'sales';

      if (!zSesji && !zTokenu && !personel) {
        // 404, nie 403 - odmowa nie moze potwierdzac istnienia zamowienia.
        return res.status(404).json({ success: false, message: 'Submission not found' });
      }
    }
    if (submission.paymentStatus === 'paid') {
      return res.status(400).json({ success: false, message: 'To zgłoszenie zostało już opłacone' });
    }

    // Kwota z cennika serwerowego - nigdy z tresci zadania. Jesli zgloszenie ma juz
    // wyliczona kwote koncowa (np. z rabatem), honorujemy ja.
    const { getServicePrice } = require('../services/pricing');
    const amountInGroszy = submission.finalAmount ?? getServicePrice(submission.serviceType).amount;

    if (!paymentGateway.isConfigured()) {
      console.error('Ponowienie platnosci niemozliwe - brak bramki.', paymentGateway.diagnoza());
      return res.status(500).json({ success: false, message: 'Płatności nie są skonfigurowane' });
    }

    const productName = submission.serviceType
      || (submission.submissionType === 'prescription' ? 'Opłata za receptę' : 'Opłata za L4');

    // Dane kupujacego sa zaszyfrowane - PayU potrzebuje adresu e-mail platnika.
    // Blad odszyfrowania nie moze zablokowac platnosci: e-mail jest opcjonalny.
    let buyer;
    try {
      const dane = decryptObject(submission.encryptedData);
      buyer = {
        email: dane.contact?.email || null,
        firstName: dane.contact?.firstName || null,
        lastName: dane.contact?.lastName || null
      };
    } catch (e) {
      console.warn('Ponowienie platnosci: nie udalo sie odczytac danych platnika -', e.message);
    }

    const checkout = await paymentGateway.createCheckout({
      submission,
      amount: Math.round(amountInGroszy),
      description: productName,
      buyer,
      customerIp: paymentGateway.clientIp(req)
    });

    submission.paymentProvider = checkout.provider;
    submission.paymentSessionId = checkout.sessionId;
    submission.payuOrderId = checkout.orderId;
    submission.paymentStatus = 'pending';
    submission.finalAmount = Math.round(amountInGroszy);
    submission.lastPaymentAttemptAt = new Date();
    await submission.save();

    res.json({ success: true, data: { payment: { paymentUrl: checkout.paymentUrl, sessionId: checkout.sessionId, amount: Math.round(amountInGroszy) } } });
  } catch (error) { console.error('Payment session error:', error); res.status(500).json({ success: false, message: 'Server error' }); }
};

// Zakres transakcji handlowca: kody rabatowe przypisane do jego placowek.
// Dyrektor obejmuje placowki wszystkich swoich przedstawicieli. Pusta lista =
// handlowiec bez przypisanych placowek nie widzi zadnych transakcji.
async function salesOwnCodes(userId) {
  // Jedna definicja zakresu sieci handlowca dla calego panelu (services/salesScope.js).
  // Wczesniej ta funkcja miala wlasna, wezsza kopie logiki - liczyla wylacznie kody
  // placowek, wiec lista transakcji handlowca nie pokazywala zamowien z jego
  // wlasnych kodow, mimo ze wchodzily one do jego obrotu i prowizji.
  const { salesScope } = require('../services/salesScope');
  const { codes } = await salesScope(userId);
  return codes;
}

exports.getSubmissions = async (req, res) => {
  try {
    const {
      status, submissionType, search, page = 1, limit = 30,
      paymentStatus, dateFrom, dateTo, includeTest
    } = req.query;
    const query = {};
    const isSales = req.user?.role === 'sales';

    // Handlowiec widzi tylko SWOJE transakcje (z kodow przypisanych do jego placowek).
    if (isSales) {
      const codes = await salesOwnCodes(req.user.id);
      query.discountCode = { $in: codes };
    }

    if (status && ['pending', 'reviewed', 'completed', 'cancelled'].includes(status)) query.status = status;

    // Filtr rodzaju zgloszenia jest niedostepny dla handlowca. Samo ukrycie pola
    // w odpowiedzi nie wystarcza: mogac filtrowac po "medical_leave" i porownujac
    // wyniki, handlowiec odtworzylby rodzaj uslugi dla kazdego pacjenta z imienia
    // i nazwiska. Filtr jest tu rownowazny odczytowi pola.
    if (!isSales && submissionType && ['prescription', 'medical_leave'].includes(submissionType)) {
      query.submissionType = submissionType;
    }

    // Filtr statusu platnosci. Dopuszczamy liste rozdzielona przecinkami,
    // zeby panel mogl jednym zapytaniem pobrac np. "przerwane i nieudane".
    const ALLOWED_PAYMENT_STATUSES = ['created', 'pending', 'paid', 'failed', 'abandoned', 'expired', 'refunded'];
    if (paymentStatus) {
      const requested = String(paymentStatus).split(',').map(s => s.trim()).filter(s => ALLOWED_PAYMENT_STATUSES.includes(s));
      if (requested.length === 1) query.paymentStatus = requested[0];
      else if (requested.length > 1) query.paymentStatus = { $in: requested };
    }

    // Transakcje testowe sa domyslnie ukryte, zeby nie zaklamywaly widoku sprzedazy.
    if (includeTest !== 'true' && includeTest !== 'only') query.isTestTransaction = { $ne: true };
    if (includeTest === 'only') query.isTestTransaction = true;

    // Filtrowanie po dniu. Granice liczymy w strefie Europe/Warsaw, bo handlowiec
    // mysli w czasie lokalnym, a daty w bazie sa w UTC.
    if (dateFrom || dateTo) {
      const { startOfWarsawDay, endOfWarsawDay } = require('../utils/datetime');
      query.submittedAt = {};
      if (dateFrom) query.submittedAt.$gte = startOfWarsawDay(dateFrom);
      if (dateTo) query.submittedAt.$lte = endOfWarsawDay(dateTo);
    }
    const fetchAll = !!search; const fetchLimit = fetchAll ? 500 : parseInt(limit); const fetchSkip = fetchAll ? 0 : (page - 1) * fetchLimit;
    const submissions = await PatientSubmission.find(query).sort({ submittedAt: -1 }).skip(fetchSkip).limit(fetchLimit);
    const total = await PatientSubmission.countDocuments(query);
    // Zakres danych dla roli handlowca. Rozroznienie przebiega miedzy danymi
    // HANDLOWYMI (kto, ile, kiedy, jaki status platnosci) a KLINICZNYMI (jaka
    // usluga, jaka specjalizacja, ile lekow).
    //
    // Handlowiec dostaje wylacznie te pierwsze. Imie, nazwisko i adres e-mail
    // zostaja, bo bez nich nie da sie obsluzyc reklamacji platnosci - ale nie
    // moga wystepowac razem z informacja o rodzaju swiadczenia. Nazwa uslugi
    // (patrz services/pricing.js) wprost ujawnia stan zdrowia: "Konsultacja
    // psychiatryczna", "Terapia testosteronem", "Tabletka dzien po". Polaczenie
    // tego z nazwiskiem to dana szczegolnej kategorii - art. 9 RODO.
    //
    // Samo maskowanie PESEL-u i telefonu, wprowadzone wczesniej, tego nie
    // zalatwialo - dawalo tylko wrazenie, ze minimalizacja zostala osiagnieta.
    const USLUGA_UKRYTA = 'usługa medyczna';

    const mapped = submissions.map(sub => {
      let pp = null;
      try {
        const d = decryptObject(sub.encryptedData);
        const c = d?.contact || {};
        pp = {
          firstName: c.firstName || '', lastName: c.lastName || '',
          pesel: isSales ? '' : (c.pesel || ''),
          email: c.email || '',
          phone: isSales ? '' : (c.phone || '')
        };
      } catch { pp = { firstName: '', lastName: '', pesel: '', email: '', phone: '' }; }

      return {
        id: sub._id, orderNumber: sub.orderNumber, status: sub.status,
        submittedAt: sub.submittedAt, hasUser: !!sub.userId, isRead: sub.isRead,
        patient: pp,
        appointmentDate: sub.appointmentDate, appointmentTime: sub.appointmentTime,
        consultationMethod: sub.consultationMethod, assignedAdminId: sub.assignedAdminId,
        referralToPool: sub.referralToPool,

        // Pola kliniczne - dla handlowca zastapione lub wyzerowane.
        submissionType: isSales ? null : sub.submissionType,
        specialization: isSales ? null : sub.specialization,
        serviceType: isSales ? USLUGA_UKRYTA : sub.serviceType,
        // Liczba lekow tez jest informacja o zdrowiu osoby wskazanej z nazwiska.
        medicinesCount: isSales ? null : (sub.medicines?.length || 0),

        // Dane platnosci - wczesniej w ogole nie trafialy do panelu.
        paymentStatus: sub.paymentStatus, paidAt: sub.paidAt, baseAmount: sub.baseAmount,
        discountAmount: sub.discountAmount, finalAmount: sub.finalAmount,
        discountCode: sub.discountCode, isTestTransaction: sub.isTestTransaction,
        paymentFailureReason: sub.paymentFailureReason, paymentProvider: sub.paymentProvider
      };
    });
    let filtered = mapped;
    if (search) { const q = search.toLowerCase(); filtered = mapped.filter(s => s.patient.firstName.toLowerCase().includes(q) || s.patient.lastName.toLowerCase().includes(q) || s.patient.pesel.includes(q) || s.id.toString().includes(q) || (s.orderNumber || '').toLowerCase().includes(q)); }
    res.json({ success: true, data: { submissions: filtered.slice(0, parseInt(limit)), pagination: { page: parseInt(page), limit: parseInt(limit), total: search ? filtered.length : total, pages: search ? Math.ceil(filtered.length / parseInt(limit)) : Math.ceil(total / parseInt(limit)) } } });
  } catch (error) { console.error('Get submissions error:', error); res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.getMySubmissions = async (req, res) => {
  try {
    const submissions = await PatientSubmission.find({ userId: req.user.id }).sort({ submittedAt: -1 }).limit(100);
    return res.json({ success: true, data: { submissions: submissions.map(sub => ({ id: sub._id, submissionType: sub.submissionType, serviceType: sub.serviceType, status: sub.status, submittedAt: sub.submittedAt, medicinesCount: sub.medicines?.length || 0, isRead: sub.isRead, adminNotes: sub.adminNotes, paymentStatus: sub.paymentStatus })) } });
  } catch (error) { console.error('Get my submissions error:', error); return res.status(500).json({ success: false, message: 'Server error' }); }
};

/**
 * Podsumowanie transakcji dla panelu handlowca.
 *
 * Sumy liczy baza (agregacja), a nie przegladarka - panel pobiera najwyzej 100
 * pozycji na strone, wiec liczenie po stronie klienta dawaloby sumy tylko
 * z widocznej strony i myloby handlowca.
 */
exports.getTransactionSummary = async (req, res) => {
  try {
    const { dateFrom, dateTo, includeTest } = req.query;

    const match = {};
    // Handlowiec: podsumowanie tylko z jego transakcji (kody jego placowek).
    if (req.user?.role === 'sales') {
      const codes = await salesOwnCodes(req.user.id);
      match.discountCode = { $in: codes };
    }
    if (includeTest !== 'true' && includeTest !== 'only') match.isTestTransaction = { $ne: true };
    if (includeTest === 'only') match.isTestTransaction = true;

    if (dateFrom || dateTo) {
      const { startOfWarsawDay, endOfWarsawDay } = require('../utils/datetime');
      match.submittedAt = {};
      if (dateFrom) match.submittedAt.$gte = startOfWarsawDay(dateFrom);
      if (dateTo) match.submittedAt.$lte = endOfWarsawDay(dateTo);
    }

    const rows = await PatientSubmission.aggregate([
      { $match: match },
      {
        $group: {
          _id: '$paymentStatus',
          count: { $sum: 1 },
          // Kwoty tylko z rekordow, ktore je maja - starsze zgloszenia sprzed
          // wprowadzenia pol kwotowych nie moga zanizac ani zawyzac sum.
          amount: { $sum: { $ifNull: ['$finalAmount', 0] } },
          discount: { $sum: { $ifNull: ['$discountAmount', 0] } }
        }
      }
    ]);

    const byStatus = {};
    let totalCount = 0;
    for (const r of rows) {
      byStatus[r._id] = { count: r.count, amount: r.amount, discount: r.discount };
      totalCount += r.count;
    }

    const paid = byStatus.paid || { count: 0, amount: 0, discount: 0 };
    const unfinished = ['failed', 'abandoned', 'expired'].reduce((acc, k) => {
      const s = byStatus[k];
      if (s) { acc.count += s.count; acc.amount += s.amount; }
      return acc;
    }, { count: 0, amount: 0 });

    res.json({
      success: true,
      data: {
        byStatus,
        totals: {
          all: totalCount,
          paidCount: paid.count,
          // Przychod liczymy wylacznie z transakcji potwierdzonych przez bramke.
          revenue: paid.amount,
          discountsGranted: paid.discount,
          unfinishedCount: unfinished.count,
          // Kwota, ktora nie doszla do skutku - podstawa do dzialan handlowca.
          lostAmount: unfinished.amount,
          pendingCount: (byStatus.pending?.count || 0) + (byStatus.created?.count || 0),
          refundedAmount: byStatus.refunded?.amount || 0
        }
      }
    });
  } catch (error) {
    console.error('Transaction summary error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

exports.getSubmissionById = async (req, res) => {
  try {
    const { id } = req.params; const query = { _id: id };
    if (req.user?.role === 'user') query.userId = req.user.id;
    else if (req.user?.role === 'doctor') query.$or = [{ assignedAdminId: req.user.id }, { referralToPool: true }];
    const submission = await PatientSubmission.findOne(query).populate('userId', 'firstName lastName email');
    if (!submission) return res.status(404).json({ success: false, message: 'Submission not found' });
    const decryptedPatient = decryptObject(submission.encryptedData);
    let decryptedMedicalInfo = null; if (submission.encryptedMedicalInfo) decryptedMedicalInfo = decryptObject(submission.encryptedMedicalInfo);
    const leaveDetails = submission.submissionType === 'medical_leave' && decryptedMedicalInfo ? { ...decryptedMedicalInfo, diagnosis: decryptedMedicalInfo.diagnosis || '', icd10Code: decryptedMedicalInfo.icd10Code || '', diagnosisDescription: decryptedMedicalInfo.diagnosisDescription || '', leaveReason: decryptedMedicalInfo.leaveReason || null, leaveStartDate: decryptedMedicalInfo.leaveStartDate || null, leaveEndDate: decryptedMedicalInfo.leaveEndDate || null, isHospitalized: decryptedMedicalInfo.isHospitalized || null, hospitalName: decryptedMedicalInfo.hospitalName || '', additionalNotes: decryptedMedicalInfo.additionalNotes || '', followUpVisit: decryptedMedicalInfo.followUpVisit || null, followUpDate: decryptedMedicalInfo.followUpDate || null, isHospitalizedFlag: decryptedMedicalInfo.isHospitalized || null } : undefined;
    res.json({ success: true, data: { id: submission._id, submissionType: submission.submissionType, status: submission.status, submittedAt: submission.submittedAt, submissionDate: submission.submissionDate, medicines: submission.medicines, patient: decryptedPatient, medicalInfo: decryptedMedicalInfo, leaveDetails, adminNotes: submission.adminNotes, reviewedAt: submission.reviewedAt, isRead: submission.isRead, paymentStatus: submission.paymentStatus, paidAt: submission.paidAt, appointmentDate: submission.appointmentDate, appointmentTime: submission.appointmentTime, consultationMethod: submission.consultationMethod, assignedAdminId: submission.assignedAdminId, specialization: submission.specialization, serviceType: submission.serviceType, referralToPool: submission.referralToPool, pooledAt: submission.pooledAt, proassistVisitId: submission.proassistVisitId, proassistSync: submission.proassistSync } });
  } catch (error) { console.error('Get submission by ID error:', error); res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.updateSubmissionStatus = async (req, res) => {
  try {
    const { id } = req.params; const { status, adminNotes } = req.body;
    if (!['pending', 'reviewed', 'completed', 'cancelled'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid status' });

    // Zgloszenia nieoplaconego nie wolno zrealizowac.
    //
    // Domkniecie statusu na 'completed' uruchamia zapis do ProAssist (createEdmRecord
    // ponizej), a wizyta jest tam wysylana z oznaczeniem ONLINE_PAYMENT / confirmed.
    // Bez tej kontroli powstawal wpis w dokumentacji medycznej stwierdzajacy oplacona
    // wizyte, ktora nigdy nie zostala oplacona.
    if (status === 'completed') {
      const target = await PatientSubmission.findById(id).select('paymentStatus orderNumber');
      if (!target) return res.status(404).json({ success: false, message: 'Submission not found' });
      if (target.paymentStatus !== 'paid') {
        return res.status(409).json({
          success: false,
          message: `Nie można zrealizować zgłoszenia ${target.orderNumber || id} — nie zostało opłacone (status płatności: ${target.paymentStatus}).`
        });
      }
    }

    const updateData = { status, reviewedAt: new Date(), isRead: true };
    if (adminNotes) updateData.adminNotes = adminNotes;
    // Tylko lekarz staje sie "przypisanym lekarzem" - inaczej administrator
    // domykajacy zgloszenie nadpisywal assignedAdminId swoim wlasnym ID, przez
    // co synchronizacja z ProAssist nie znajdowala pasujacego Doctor i wizyta
    // nie trafiala do wlasciwego lekarza.
    if (req.user?.role === 'doctor') updateData.assignedAdminId = req.user.id;
    const findQuery = { _id: id };
    if (req.user?.role === 'doctor') findQuery.$or = [{ assignedAdminId: req.user.id }, { referralToPool: true }];
    const przedStatus = (await PatientSubmission.findOne(findQuery).select('status'))?.status || null;
    const submission = await PatientSubmission.findOneAndUpdate(findQuery, updateData, { new: true });
    if (!submission) return res.status(404).json({ success: false, message: 'Submission not found' });

    // Historia aktywnosci: rejestrujemy WYLACZNIE zmiane statusu i sam fakt
    // dopisania notatki. Tresc notatki lekarza jest opisem stanu zdrowia pacjenta
    // i nie moze trafic do logu, ktory sluzy do przegladania calej aktywnosci.
    // Etykieta to numer zamowienia, nigdy dane pacjenta.
    if (przedStatus !== submission.status || adminNotes) {
      const { logActivity } = require('../services/auditService');
      const zmiany = [];
      if (przedStatus !== submission.status) {
        zmiany.push({ field: 'status', from: przedStatus, to: submission.status });
      }
      if (adminNotes) {
        zmiany.push({ field: 'adminNotes', from: '[ukryte]', to: '[zmienione]' });
      }
      logActivity({
        req, action: 'status_change', entityType: 'PatientSubmission',
        entityId: submission._id,
        entityLabel: submission.orderNumber || String(submission._id),
        changes: zmiany
      });
    }
    if (status === 'completed' || status === 'cancelled') {
      let finalAdminNotes = adminNotes || '';

      if (status === 'completed') {
        try {
          const proassistSyncService = require('../services/proassistSyncService');
          const proassistClient = require('../services/proassistClient');

          await proassistSyncService.createEdmRecord(submission);

          const patientId = submission.proassistPatientId;
          if (patientId) {
            const today = new Date().toISOString().split('T')[0];

            const prescriptionsData = await proassistClient.getPatientPrescriptions(patientId);
            const prescs = Array.isArray(prescriptionsData) ? prescriptionsData : (prescriptionsData?.member || []);
            const todayPrescs = prescs.filter(p => {
              const pDate = p.date || p.createdDate || p.dateAdd || '';
              return pDate.startsWith(today);
            });

            if (todayPrescs.length > 0) {
              finalAdminNotes += '\n\nKody Twoich e-Recept:';
              todayPrescs.forEach(p => {
                const code = p.pin || p.code || p.accessCode || p.barcode || '(sprawdź IKP)';
                finalAdminNotes += `\n- Kod dostępu: ${code}`;
              });
            }

            const ezlasData = await proassistClient.getPatientEzlas(patientId);
            const ezlas = Array.isArray(ezlasData) ? ezlasData : (ezlasData?.member || []);
            const todayEzlas = ezlas.filter(e => {
              const eDate = e.date || e.dateAdd || e.createdDate || e.incapacityForWorkFrom || '';
              return eDate.startsWith(today);
            });

            if (todayEzlas.length > 0) {
              finalAdminNotes += '\n\nWystawiono zwolnienie lekarskie (e-ZLA). Pojawi się ono automatycznie na Twoim profilu PUE ZUS / IKP.';
            }
          }
        } catch (err) {
          console.error('Proassist integration error during completion:', err.message);
        }
      }

      try {
        const decrypted = decryptObject(submission.encryptedData);
        const email = decrypted.contact?.email;
        if (email) {
          emailService.sendDoctorDecision(email, submission.orderNumber || submission._id, submission.submissionType, status, finalAdminNotes).catch(err => console.error(err));
        }
      } catch (err) { console.error('Email error:', err); }
    }
    res.json({ success: true, message: 'Status updated', data: { id: submission._id, status: submission.status, reviewedAt: submission.reviewedAt } });
  } catch (error) { console.error('Update status error:', error); res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.getSubmissionStats = async (req, res) => {
  try {
    const stats = await PatientSubmission.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]);
    const counts = { pending: 0, reviewed: 0, completed: 0, cancelled: 0 }; stats.forEach(s => { counts[s._id] = s.count; });
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const todayCount = await PatientSubmission.countDocuments({ submittedAt: { $gte: today } });
    res.json({ success: true, data: { byStatus: counts, submittedToday: todayCount, total: Object.values(counts).reduce((a, b) => a + b, 0) } });
  } catch (error) { console.error('Stats error:', error); res.status(500).json({ success: false, message: 'Server error' }); }
};
// Reczne ponowienie wysylki wizyty do ProAssist dla jednego zgloszenia.
// Zeruje licznik prob - administrator wywoluje to po usunieciu przyczyny bledu
// (np. po powiazaniu lekarza ze specjalista ProAssist), wiec zgloszenie zaczyna
// od nowa, nawet jesli wczesniej wyczerpalo automatyczne proby.
exports.retryProassistSync = async (req, res) => {
  try {
    const submission = await PatientSubmission.findById(req.params.id);
    if (!submission) return res.status(404).json({ success: false, message: 'Zgłoszenie nie zostało znalezione' });

    if (submission.proassistVisitId) {
      return res.json({
        success: true,
        message: 'Wizyta już istnieje w ProAssist',
        data: { visitId: submission.proassistVisitId, status: 'synced' }
      });
    }

    if (submission.paymentStatus !== 'paid') {
      return res.status(409).json({
        success: false,
        message: `Zgłoszenie nie zostało opłacone (status płatności: ${submission.paymentStatus}) — wizyta nie może trafić do ProAssist.`
      });
    }

    await PatientSubmission.updateOne(
      { _id: submission._id },
      { $set: { 'proassistSync.attempts': 0, 'proassistSync.status': 'pending', 'proassistSync.nextAttemptAt': null } }
    );

    // Odczyt po wyzerowaniu licznika - ensureVisit liczy kolejna probe od stanu,
    // ktory dostanie w dokumencie.
    const swiezy = await PatientSubmission.findById(submission._id);
    const proassistSyncService = require('../services/proassistSyncService');
    const wynik = await proassistSyncService.ensureVisit(swiezy);

    const { logActivity } = require('../services/auditService');
    logActivity({
      req, action: 'status_change', entityType: 'PatientSubmission',
      entityId: submission._id,
      entityLabel: submission.orderNumber || String(submission._id),
      changes: [{ field: 'proassistSync', from: 'ponowienie', to: wynik.ok ? 'wysłane' : 'błąd' }]
    });

    if (wynik.ok) {
      return res.json({ success: true, message: 'Wizyta została utworzona w ProAssist', data: { visitId: wynik.visitId, status: 'synced' } });
    }
    return res.status(502).json({ success: false, message: `Wysyłka nieudana: ${wynik.reason}`, data: { status: 'pending' } });
  } catch (error) {
    console.error('Retry ProAssist sync error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Zaleglosci integracji z ProAssist: zgloszenia oplacone, ktore nie maja wizyty.
// Bez tego widoku nieudana wysylka byla widoczna wylacznie w logach kontenera.
exports.getProassistQueue = async (req, res) => {
  try {
    const zgloszenia = await PatientSubmission.find({
      paymentStatus: 'paid',
      proassistVisitId: null,
      'proassistSync.status': { $in: ['pending', 'failed'] }
    })
      .sort({ paidAt: 1 })
      .limit(200)
      .populate('assignedAdminId', 'firstName lastName')
      .select('orderNumber submissionType status paidAt appointmentDate appointmentTime assignedAdminId proassistSync');

    const dane = zgloszenia.map(s => ({
      id: s._id,
      orderNumber: s.orderNumber,
      submissionType: s.submissionType,
      status: s.status,
      paidAt: s.paidAt,
      appointmentDate: s.appointmentDate,
      appointmentTime: s.appointmentTime,
      doctorName: s.assignedAdminId
        ? `${s.assignedAdminId.firstName || ''} ${s.assignedAdminId.lastName || ''}`.trim()
        : null,
      syncStatus: s.proassistSync?.status || 'pending',
      attempts: s.proassistSync?.attempts || 0,
      lastError: s.proassistSync?.lastError || null,
      lastAttemptAt: s.proassistSync?.lastAttemptAt || null,
      nextAttemptAt: s.proassistSync?.nextAttemptAt || null
    }));

    const proassistSyncService = require('../services/proassistSyncService');
    res.json({
      success: true,
      data: {
        integracjaSkonfigurowana: proassistSyncService.isConfigured(),
        oczekujace: dane.filter(d => d.syncStatus === 'pending').length,
        bledy: dane.filter(d => d.syncStatus === 'failed').length,
        zgloszenia: dane
      }
    });
  } catch (error) {
    console.error('ProAssist queue error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
