const PatientSubmission = require('../models/PatientSubmission');
const { decryptObject } = require('../utils/encryption');

// Monitor braku reakcji lekarza. Jesli zgloszenie przypisane lekarzowi wciaz jest
// w statusie 'pending' po uplywie progu (domyslnie 60 min), wysylamy PILNE
// powiadomienie do administratorow (socket, pokoj 'admins') i oznaczamy zgloszenie
// jako eskalowane, zeby nie powtarzac alertu.
const TIMEOUT_MIN = parseInt(process.env.DOCTOR_REACTION_TIMEOUT_MINUTES, 10) || 60;
const INTERVAL_MS = 5 * 60 * 1000; // sprawdzamy co 5 minut

async function checkUnreacted(app) {
  try {
    const prog = new Date(Date.now() - TIMEOUT_MIN * 60 * 1000);

    const zgloszenia = await PatientSubmission.find({
      status: 'pending',
      referralToPool: false,
      assignedAdminId: { $ne: null },
      submittedAt: { $lte: prog },
      adminEscalatedAt: null
    }).populate('assignedAdminId', 'firstName lastName').limit(100);

    if (!zgloszenia.length) return;

    const notifyAdmins = app.get('notifyAdmins');

    for (const s of zgloszenia) {
      let pacjent = { firstName: '', lastName: '' };
      try {
        const d = decryptObject(s.encryptedData);
        pacjent = { firstName: d.contact?.firstName || '', lastName: d.contact?.lastName || '' };
      } catch { /* brak danych pacjenta do wyswietlenia */ }

      const lekarz = s.assignedAdminId
        ? `${s.assignedAdminId.firstName || ''} ${s.assignedAdminId.lastName || ''}`.trim()
        : 'nieznany';
      const minut = Math.round((Date.now() - new Date(s.submittedAt).getTime()) / 60000);

      if (notifyAdmins) {
        notifyAdmins({
          id: s._id.toString(),
          submissionType: s.submissionType,
          doctorName: lekarz,
          doctorId: s.assignedAdminId?._id?.toString(),
          patient: pacjent,
          submittedAt: s.submittedAt,
          minutesWaiting: minut,
          specialization: s.specialization || null
        });
      }

      s.adminEscalatedAt = new Date();
      await s.save();
      console.warn(`PILNE: lekarz ${lekarz} nie zareagował na zgłoszenie ${s._id} od ${minut} min — eskalacja do admina.`);
    }
  } catch (err) {
    console.error('Escalation check error:', err.message);
  }
}

function start(app) {
  setTimeout(() => checkUnreacted(app), 30 * 1000);       // pierwszy przebieg po 30 s
  setInterval(() => checkUnreacted(app), INTERVAL_MS);     // potem co 5 min
  console.log(`Monitor braku reakcji lekarzy uruchomiony (próg ${TIMEOUT_MIN} min, sprawdzanie co 5 min).`);
}

module.exports = { start, checkUnreacted };
