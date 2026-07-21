const PatientSubmission = require('../models/PatientSubmission');
const Doctor = require('../models/Doctor');
const CallLog = require('../models/CallLog');
const supervoip = require('../services/supervoipClient');
const { decrypt, decryptObject, encrypt } = require('../utils/encryption');

// Telefonia: lekarz inicjuje polaczenie z pacjentem przez platforme (wariant B).
//
// Numery prywatne lekarza i pacjenta NIE trafiaja do przegladarki - laczenie
// odbywa sie po stronie serwera, a obie strony widza numer placowki.

/**
 * Zestawia polaczenie lekarza z pacjentem dla danego zgloszenia.
 * POST /api/voip/submissions/:id/call
 */
exports.callPatient = async (req, res) => {
  try {
    if (!supervoip.isConfigured()) {
      return res.status(503).json({
        success: false,
        message: 'Telefonia nie jest skonfigurowana (brak klucza API lub numeru placówki).'
      });
    }

    const { id } = req.params;

    // Dostep do zgloszenia jak w reszcie panelu: lekarz widzi swoje i z koszyka,
    // administrator wszystkie.
    const query = { _id: id };
    if (req.user?.role === 'doctor') {
      query.$or = [{ assignedAdminId: req.user.id }, { referralToPool: true }];
    }
    const submission = await PatientSubmission.findOne(query);
    if (!submission) {
      return res.status(404).json({ success: false, message: 'Nie znaleziono zgłoszenia.' });
    }

    // Numer pacjenta - odszyfrowany ze zgloszenia.
    let patientNumber = null;
    try {
      patientNumber = decryptObject(submission.encryptedData)?.contact?.phone || null;
    } catch (e) {
      console.error('VoIP: nie udało się odszyfrować danych pacjenta', e.message);
    }
    if (!patientNumber) {
      return res.status(400).json({ success: false, message: 'Brak numeru telefonu pacjenta w zgłoszeniu.' });
    }

    // Numer lekarza - z profilu lekarza, odszyfrowany.
    const doctor = await Doctor.findOne({ userId: req.user.id }).select('voipPhoneEncrypted');
    let doctorNumber = null;
    if (doctor?.voipPhoneEncrypted) {
      try { doctorNumber = decrypt(doctor.voipPhoneEncrypted); } catch { doctorNumber = null; }
    }
    if (!doctorNumber) {
      return res.status(400).json({
        success: false,
        message: 'Brak numeru telefonu lekarza. Uzupełnij numer w profilu, aby dzwonić do pacjentów.'
      });
    }

    const { presentationNumber } = supervoip.getConfig();
    const log = await CallLog.create({
      submission: submission._id,
      doctor: req.user.id,
      presentationNumber,
      status: 'initiated'
    });

    try {
      const wynik = await supervoip.bridgeCall({
        doctorNumber,
        patientNumber,
        callId: String(log._id)
      });

      // callId od SuperVoIP zapisujemy, jesli je zwroci - do korelacji/rozlaczania.
      if (wynik && (wynik.callId || wynik.id)) {
        log.callId = String(wynik.callId || wynik.id);
        await log.save();
      }

      return res.json({
        success: true,
        message: 'Łączenie z pacjentem — odbierz połączenie na swoim telefonie.',
        data: { callLogId: log._id, presentationNumber }
      });
    } catch (callErr) {
      log.status = 'failed';
      log.failureReason = callErr.status ? `API ${callErr.status}` : callErr.message;
      await log.save();
      console.error('VoIP bridge error:', callErr.message);
      return res.status(502).json({ success: false, message: 'Nie udało się zestawić połączenia. Spróbuj ponownie.' });
    }
  } catch (error) {
    console.error('Call patient error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Ustawienie prywatnego numeru lekarza (do dzwonienia do pacjentow).
 * Numer zapisywany w postaci zaszyfrowanej. PUT /api/voip/my-phone
 */
exports.setMyPhone = async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone || !/^\+?[0-9\s-]{6,20}$/.test(String(phone))) {
      return res.status(400).json({ success: false, message: 'Nieprawidłowy numer telefonu.' });
    }

    const doctor = await Doctor.findOne({ userId: req.user.id });
    if (!doctor) {
      return res.status(404).json({ success: false, message: 'Nie znaleziono profilu lekarza.' });
    }

    doctor.voipPhoneEncrypted = encrypt(String(phone).replace(/[\s-]/g, ''));
    await doctor.save();

    res.json({ success: true, message: 'Numer telefonu został zapisany.' });
  } catch (error) {
    console.error('Set doctor phone error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Historia polaczen. Lekarz widzi swoje, administrator wszystkie.
 * GET /api/voip/calls
 */
exports.listCalls = async (req, res) => {
  try {
    const query = req.user?.role === 'administrator' ? {} : { doctor: req.user.id };
    const calls = await CallLog.find(query)
      .populate('doctor', 'firstName lastName')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    // Numery prywatne nie sa tu przechowywane - zwracamy wylacznie metadane.
    res.json({
      success: true,
      data: calls.map(c => ({
        id: c._id,
        submission: c.submission,
        doctor: c.doctor ? `${c.doctor.firstName} ${c.doctor.lastName}` : null,
        presentationNumber: c.presentationNumber,
        status: c.status,
        failureReason: c.failureReason,
        createdAt: c.createdAt
      }))
    });
  } catch (error) {
    console.error('List calls error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
