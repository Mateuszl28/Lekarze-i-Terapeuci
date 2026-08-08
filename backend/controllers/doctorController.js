const Doctor = require('../models/Doctor');
const PatientSubmission = require('../models/PatientSubmission');
const DoctorApplication = require('../models/DoctorApplication');

// Najczestsza przyczyna braku wizyty w ProAssist to zgloszenie oplacone, zanim
// trafilo do konkretnego lekarza - w chwili platnosci nie bylo komu przypisac
// wizyty. Przypisanie lekarza jest wiec momentem, w ktorym warto sprobowac od razu,
// zamiast czekac na kolejny przebieg kolejki ponowien. Celowo bez await:
// odpowiedz dla lekarza nie ma czekac na ProAssist, a nieudana proba i tak
// zostaje w kolejce.
function kolejkujWysylkeDoProassist(submission) {
  if (submission.paymentStatus !== 'paid' || submission.proassistVisitId) return;
  const proassistSyncService = require('../services/proassistSyncService');
  proassistSyncService.ensureVisit(submission)
    .catch(err => console.error('ProAssist ensureVisit (przypisanie lekarza):', err.message));
}

exports.assignBestDoctor = async ({ specialization, appointmentDate, appointmentTime }) => {
  const targetDate = appointmentDate ? new Date(appointmentDate) : new Date();
  const targetTime = appointmentTime || '12:00';
  const allDoctors = await Doctor.find({ isActive: true }).lean();
  if (allDoctors.length === 0) return null;
  const activeCounts = await PatientSubmission.aggregate([
    { $match: { assignedAdminId: { $ne: null }, status: { $nin: ['cancelled', 'completed'] }, referralToPool: false } },
    { $group: { _id: '$assignedAdminId', count: { $sum: 1 } } },
  ]);
  const countMap = {};
  activeCounts.forEach((c) => { if (c._id) countMap[c._id.toString()] = c.count; });
  const scored = allDoctors.map((doc) => {
    let score = 0;
    if (specialization) {
      const norm = specialization.toLowerCase().trim();
      if (doc.specializations.some(s => s.toLowerCase().trim() === norm)) score += 30;
      else if (doc.specializations.some(s => norm.includes(s.toLowerCase().trim()) || s.toLowerCase().trim().includes(norm))) score += 15;
    } else score += 10;
    if (doc.availabilityType === 'scheduled') score += isWithinSchedule(doc, targetDate, targetTime) ? 25 : -50;
    else score += 10;
    const activeCount = countMap[doc.userId?.toString()] || 0;
    score -= Math.min(activeCount * 2, 20);
    if (activeCount >= (doc.maxActivePatients || 5)) score -= 30;
    return { doctor: doc, score, activeCount };
  });
  const viable = scored.filter(s => s.score >= -10);
  if (viable.length === 0) { scored.sort((a, b) => b.score - a.score); return scored[0]?.doctor || null; }
  viable.sort((a, b) => b.score - a.score);
  return viable[0].doctor;
};

function isWithinSchedule(doc, date, time) {
  if (doc.availabilityType === '24/7') return true;
  if (!doc.schedule || doc.schedule.length === 0) return false;
  const d = new Date(date); const dayOfWeek = d.getDay();
  const [h, m] = (time || '12:00').split(':').map(Number);
  const timeStr = `${String(h).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
  return doc.schedule.some(slot => slot.dayOfWeek === dayOfWeek && timeStr >= slot.startTime && timeStr <= slot.endTime);
}

exports.getPublicDoctorList = async (req, res) => {
  try {
    const { date } = req.query;
    const targetDate = date ? new Date(date) : new Date();
    const dayOfWeek = targetDate.getDay();
    const doctors = await Doctor.find({ isActive: true }).lean();
    const UserModel = require('../models/User');
    const list = await Promise.all(doctors.map(async (doc) => {
      let user = null;
      if (doc.userId) user = await UserModel.findById(doc.userId, 'firstName lastName').lean();
      const doctorName = user ? `lek. ${user.firstName} ${user.lastName}` : 'Nieznany';
      let todaySlots = [];
      if (doc.availabilityType === '24/7') todaySlots = [{ startTime: '00:00', endTime: '24:00', label: 'Całodobowo' }];
      else if (doc.schedule?.length) todaySlots = doc.schedule.filter(s => s.dayOfWeek === dayOfWeek).map(s => ({ startTime: s.startTime, endTime: s.endTime, label: `${s.startTime} - ${s.endTime}` }));
      return { _id: doc._id, userId: doc.userId, name: doctorName, specializations: doc.specializations, availabilityType: doc.availabilityType, todaySlots, initials: user ? `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}` : '?' };
    }));
    list.sort((a, b) => { if (a.availabilityType === 'scheduled' && b.availabilityType !== 'scheduled') return -1; if (a.availabilityType !== 'scheduled' && b.availabilityType === 'scheduled') return 1; return a.name.localeCompare(b.name); });
    res.json({ success: true, data: list });
  } catch (err) { console.error(err); res.status(500).json({ success: false, message: 'Server error' }); }
};

function generateSlots(startTime, endTime, intervalMin) {
  const slots = []; const [sh, sm] = startTime.split(':').map(Number); const [eh, em] = endTime.split(':').map(Number);
  let cur = sh * 60 + sm; const end = eh * 60 + em;
  while (cur + intervalMin <= end) { const h = Math.floor(cur / 60); const m = cur % 60; slots.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`); cur += intervalMin; }
  return slots;
}

exports.getAvailableSlots = async (req, res) => {
  try {
    const { specialization, date } = req.query;
    if (!date) return res.status(400).json({ success: false, message: 'Date is required' });
    const targetDate = new Date(date);
    if (isNaN(targetDate.getTime())) return res.status(400).json({ success: false, message: 'Invalid date' });
    const doctor = await exports.assignBestDoctor({ specialization: specialization || null, appointmentDate: date, appointmentTime: '12:00' });
    if (!doctor) return res.json({ success: true, data: { doctorName: null, doctorId: null, availabilityType: null, availableSlots: [], message: 'Brak dostępnych lekarzy.' } });
    const UserModel = require('../models/User');
    const user = await UserModel.findById(doctor.userId).lean();
    const doctorName = user ? `dr ${user.firstName} ${user.lastName}` : 'Nieznany lekarz';
    // Granice doby liczone w strefie placowki. Wczesniej `new Date(date)` dawalo
    // polnoc UTC, a `setHours(0,0,0,0)` operowalo w czasie lokalnym procesu -
    // na serwerze w innej strefie okno wypadalo na sasiedni dzien.
    const { startOfWarsawDay, endOfWarsawDay, warsawDayOfWeek } = require('../utils/datetime');
    const dayStart = startOfWarsawDay(date);
    const dayEnd = endOfWarsawDay(date);
    if (!dayStart || !dayEnd) return res.status(400).json({ success: false, message: 'Invalid date' });
    const bookedSlots = await PatientSubmission.find({ assignedAdminId: doctor.userId, appointmentDate: { $gte: dayStart, $lte: dayEnd }, status: { $nin: ['cancelled'] } }, { appointmentTime: 1 }).lean();
    const bookedTimes = new Set(bookedSlots.map(s => s.appointmentTime).filter(Boolean));

        let slots = [];
    let proassistSuccess = false;

    if (doctor.proassistId) {
      try {
        const proassistClient = require('../services/proassistClient');
        let venueId = doctor.proassistVenueId || 1;
        // Wolne terminy zalezą od uslugi - kazda ma wlasny czas trwania. Branie
        // services[0] pokazywalo dostepnosc dla przypadkowej pozycji (czesto
        // "uslugi wdrozenia"), a wiec sloty niezgodne z zamawianym swiadczeniem.
        let serviceId = 1;
        try {
          const { resolveServiceId } = require('../services/proassistServices');
          const wybor = await resolveServiceId(doctor.proassistId, {
            serviceType: req.query.serviceType,
            specialization: req.query.specialization
          });
          if (wybor.id) serviceId = wybor.id;
          else console.warn(`Wolne terminy: nie dobrano uslugi u specjalisty ${doctor.proassistId} (${wybor.sposob}) - uzywam ${serviceId}`);
        } catch (e) {
          console.error("Could not fetch services for specialist", e.message);
        }

        const dateFrom = date; 
        const availableDatesData = await proassistClient.request('GET', `/api/specialists/${doctor.proassistId}/available-dates-visits`, null, {
          venueId,
          serviceId,
          dateFrom
        });

        const availableDates = Array.isArray(availableDatesData) ? availableDatesData : (availableDatesData.member || []);
        const dateRecord = availableDates.find(d => d.date === dateFrom);

                if (dateRecord && dateRecord.workSchedule) {
          for (const schedule of dateRecord.workSchedule) {
            if (schedule.availableHours) {
              for (const hour of schedule.availableHours) {
                if (hour.startAt) {
                  slots.push(hour.startAt);
                }
              }
            }
          }
        }

                proassistSuccess = true;
      } catch (e) {
        console.error("Could not fetch available slots from Proassist", e.response?.data || e.message);
      }
    }

    if (!proassistSuccess) {
      const dow = warsawDayOfWeek(dayStart);
      if (doctor.availabilityType === '24/7') slots = generateSlots('08:00', '20:00', 30);
      else if (doctor.schedule?.length) { 
        for (const ds of doctor.schedule.filter(s => s.dayOfWeek === dow)) {
          slots.push(...generateSlots(ds.startTime, ds.endTime, 30)); 
        }
      }
    }

    slots = [...new Set(slots)].sort();

    // Odfiltrowanie godzin, ktore juz minely. Bez tego dla dzisiejszej daty
    // zwracana byla pelna lista slotow od 08:00, niezaleznie od aktualnej godziny.
    // BOOKING_LEAD_MINUTES to minimalne wyprzedzenie - lekarz potrzebuje chwili
    // na przygotowanie, wiec termin "za 2 minuty" nie ma sensu operacyjnego.
    const { warsawToUtc } = require('../utils/datetime');
    const leadMinutes = parseInt(process.env.BOOKING_LEAD_MINUTES || '30', 10);
    const earliestAllowed = new Date(Date.now() + leadMinutes * 60000);

    const finalSlots = slots.filter(t => {
      if (bookedTimes.has(t)) return false;
      const slotAt = warsawToUtc(date, t);
      if (!slotAt) return false;
      return slotAt >= earliestAllowed;
    });

    res.json({ success: true, data: { doctorName, doctorId: doctor.userId, doctorSpecializations: doctor.specializations, availabilityType: doctor.availabilityType, availableSlots: finalSlots } });
  } catch (err) { console.error(err); res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.getAllDoctors = async (req, res) => {
  try {
    const UserModel = require('../models/User');
    const doctors = await Doctor.find().lean();
    const doctorList = await Promise.all(doctors.map(async (doc) => {
      let user = null;
      if (doc.userId) {
        user = await UserModel.findById(doc.userId, 'firstName lastName email').lean();
      }
      const activeCount = await PatientSubmission.countDocuments({
        assignedAdminId: doc.userId,
        status: { $nin: ['cancelled', 'completed'] },
        referralToPool: false,
      });
      return {
        ...doc,
        userId: user ? { _id: user._id, firstName: user.firstName, lastName: user.lastName, email: user.email } : doc.userId,
        activePatients: activeCount,
      };
    }));
    res.json({ success: true, data: doctorList });
  } catch (err) { console.error(err); res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.upsertDoctor = async (req, res) => {
  try {
    const { userId, specializations, maxActivePatients, isActive, bio } = req.body;
    if (!userId) return res.status(400).json({ success: false, message: 'userId is required' });
    const updateData = {};
    if (specializations !== undefined) updateData.specializations = specializations;
    if (maxActivePatients !== undefined) updateData.maxActivePatients = maxActivePatients;
    if (isActive !== undefined) updateData.isActive = isActive;
    if (bio !== undefined) updateData.bio = bio;
    const przed = await Doctor.findOne({ userId }).lean();
    const doctor = await Doctor.findOneAndUpdate({ userId }, { $set: updateData }, { upsert: true, new: true, runValidators: true }).populate('userId', 'firstName lastName email');

    const { logActivity, policzZmiany } = require('../services/auditService');
    const etykieta = doctor.userId
      ? `${doctor.userId.firstName || ''} ${doctor.userId.lastName || ''}`.trim() || String(userId)
      : String(userId);
    const zmiany = policzZmiany(przed || {}, doctor.toObject(),
      ['specializations', 'maxActivePatients', 'isActive', 'bio']);
    if (!przed || zmiany.length) {
      logActivity({
        req, action: przed ? 'update' : 'create', entityType: 'Doctor',
        entityId: doctor._id, entityLabel: etykieta, changes: zmiany
      });
    }

    res.json({ success: true, data: doctor });
  } catch (err) { if (err.name === 'ValidationError') return res.status(400).json({ success: false, message: err.message }); res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.syncWithProassist = async (req, res) => {
  try {
    const proassistSyncService = require('../services/proassistSyncService');
    const result = await proassistSyncService.syncAllSpecialists();
    res.json({ success: true, message: `Synchronizacja zakończona pomyślnie. Zaimportowano/zaktualizowano ${result.count} specjalistów.`, data: result });
  } catch (err) {
    console.error('syncWithProassist error:', err);
    res.status(500).json({ success: false, message: 'Błąd synchronizacji z Proassist' });
  }
};

exports.getDoctorByUserId = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.params.userId }).populate('userId', 'firstName lastName email');
    if (!doctor) return res.status(404).json({ success: false, message: 'Doctor profile not found' });
    res.json({ success: true, data: doctor });
  } catch (err) { res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.getSpecializations = async (req, res) => {
  try {
    const doctors = await Doctor.find({ isActive: true }, 'specializations').lean();
    const allSpecs = new Set(); doctors.forEach(d => d.specializations.forEach(s => allSpecs.add(s)));
    res.json({ success: true, data: Array.from(allSpecs).sort() });
  } catch (err) { res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.getMyStats = async (req, res) => {
  try {
    const base = { assignedAdminId: req.user.id, referralToPool: false };
    const [total, pending, unread] = await Promise.all([
      PatientSubmission.countDocuments(base), PatientSubmission.countDocuments({ ...base, status: 'pending' }), PatientSubmission.countDocuments({ ...base, isRead: false }),
    ]);
    res.json({ success: true, data: { total, pending, unread } });
  } catch (err) { res.status(500).json({ success: false, message: 'Server error' }); }
};

// Wlasny profil zalogowanego lekarza (do panelu lekarza /panel-lekarza).
exports.getMyProfile = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user.id })
      .populate('userId', 'firstName lastName email phone')
      .lean();
    if (!doctor) return res.status(404).json({ success: false, message: 'Nie znaleziono profilu lekarza.' });
    // Nie zwracamy zaszyfrowanego numeru VoIP do przegladarki - tylko informacje,
    // czy jest ustawiony.
    const { voipPhoneEncrypted, ...safe } = doctor;
    res.json({ success: true, data: { ...safe, hasVoipPhone: !!voipPhoneEncrypted } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Edycja wlasnego profilu przez lekarza: status Online/Offline oraz bio.
// Specjalizacje i grafik pochodza z ProAssist/administratora - tu nieedytowalne.
exports.updateMyProfile = async (req, res) => {
  try {
    const doctor = await Doctor.findOne({ userId: req.user.id });
    if (!doctor) return res.status(404).json({ success: false, message: 'Nie znaleziono profilu lekarza.' });

    if (typeof req.body.isOnline === 'boolean') doctor.isOnline = req.body.isOnline;
    if (typeof req.body.bio === 'string') doctor.bio = req.body.bio.slice(0, 2000);
    await doctor.save();

    res.json({ success: true, data: { isOnline: doctor.isOnline, bio: doctor.bio } });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Rozliczenia lekarza: udzial % od wartosci OPLACONYCH konsultacji przypisanych
// do lekarza, z podzialem na miesiace. Udzial konfigurowalny (DOCTOR_REVENUE_SHARE,
// domyslnie 60%). Dopoki platnosci sa wylaczone (brak Stripe), kwoty beda zerowe -
// mechanizm rusza po pierwszej oplaconej konsultacji.
exports.getMySettlements = async (req, res) => {
  try {
    const share = parseFloat(process.env.DOCTOR_REVENUE_SHARE) || 0.6;
    const subs = await PatientSubmission.find({ assignedAdminId: req.user.id, paymentStatus: 'paid' })
      .select('finalAmount paidAt submittedAt submissionType orderNumber status')
      .sort({ paidAt: -1 }).limit(500).lean();

    const now = new Date();
    const kluczMies = (d) => `${d.getFullYear()}-${d.getMonth()}`;
    const thisKey = kluczMies(now);
    const lastKey = kluczMies(new Date(now.getFullYear(), now.getMonth() - 1, 1));

    const acc = { total: { g: 0, e: 0, c: 0 }, tm: { g: 0, e: 0, c: 0 }, lm: { g: 0, e: 0, c: 0 } };
    const list = subs.map((s) => {
      const gross = s.finalAmount || 0;
      const earn = Math.round(gross * share);
      const d = new Date(s.paidAt || s.submittedAt);
      const key = kluczMies(d);
      acc.total.g += gross; acc.total.e += earn; acc.total.c++;
      if (key === thisKey) { acc.tm.g += gross; acc.tm.e += earn; acc.tm.c++; }
      if (key === lastKey) { acc.lm.g += gross; acc.lm.e += earn; acc.lm.c++; }
      return { id: s._id, orderNumber: s.orderNumber, date: d, type: s.submissionType, grossGrosze: gross, earningGrosze: earn };
    });

    res.json({
      success: true,
      data: {
        sharePercent: Math.round(share * 100),
        summary: {
          thisMonth: { grossGrosze: acc.tm.g, earningGrosze: acc.tm.e, count: acc.tm.c },
          lastMonth: { grossGrosze: acc.lm.g, earningGrosze: acc.lm.e, count: acc.lm.c },
          total: { grossGrosze: acc.total.g, earningGrosze: acc.total.e, count: acc.total.c },
        },
        list: list.slice(0, 100),
      },
    });
  } catch (err) {
    console.error('getMySettlements error:', err);
    res.status(500).json({ success: false, message: 'Błąd pobierania rozliczeń.' });
  }
};

exports.getMySubmissions = async (req, res) => {
  try {
    const { status } = req.query;
    const filter = { assignedAdminId: req.user.id, referralToPool: false };
    if (status) filter.status = status;
    const subs = await PatientSubmission.find(filter).sort({ submittedAt: -1 }).limit(200);
    const mapped = subs.map(sub => {
      let pp = null;
      try { const d = require('../utils/encryption').decryptObject(sub.encryptedData); const c = d?.contact || {}; pp = { firstName: c.firstName || '', lastName: c.lastName || '', pesel: c.pesel || '', email: c.email || '', phone: c.phone || '' }; } catch { pp = { firstName:'',lastName:'',pesel:'',email:'',phone:'' }; }
      return { id: sub._id, submissionType: sub.submissionType, status: sub.status, submittedAt: sub.submittedAt, assignedAt: sub.assignedAt, isRead: sub.isRead, patient: pp, medicinesCount: sub.medicines?.length||0, appointmentDate: sub.appointmentDate, appointmentTime: sub.appointmentTime, consultationMethod: sub.consultationMethod, specialization: sub.specialization };
    });
    res.json({ success: true, data: { submissions: mapped } });
  } catch (err) { res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.getPoolSubmissions = async (req, res) => {
  try {
    const { specialization } = req.query;
    const oneHourAgo = new Date(Date.now() - 3600000);
    const filter = { status: 'pending', $or: [{ referralToPool: true }, { assignedAdminId: null, submittedAt: { $lte: oneHourAgo } }] };
    const subs = await PatientSubmission.find(filter).sort({ submittedAt: 1 }).limit(200);
    let mapped = subs.map(sub => {
      let pp = null;
      try { const d = require('../utils/encryption').decryptObject(sub.encryptedData); const c = d?.contact || {}; pp = { firstName: c.firstName||'', lastName: c.lastName||'', pesel: c.pesel||'', email: c.email||'', phone: c.phone||'' }; } catch { pp = { firstName:'',lastName:'',pesel:'',email:'',phone:'' }; }
      return { id: sub._id, submissionType: sub.submissionType, status: sub.status, submittedAt: sub.submittedAt, pooledAt: sub.pooledAt || sub.submittedAt, isRead: sub.isRead, patient: pp, medicinesCount: sub.medicines?.length||0, appointmentDate: sub.appointmentDate, appointmentTime: sub.appointmentTime, consultationMethod: sub.consultationMethod, assignedAdminId: sub.assignedAdminId, referralToPool: sub.referralToPool, specialization: sub.specialization };
    });
    if (specialization) { const n = specialization.toLowerCase().trim(); const m = mapped.filter(s => s.specialization?.toLowerCase().trim()===n); const nm = mapped.filter(s => s.specialization?.toLowerCase().trim()!==n); mapped = [...m, ...nm]; }
    res.json({ success: true, data: { submissions: mapped } });
  } catch (err) { res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.claimPoolSubmission = async (req, res) => {
  try {
    const sub = await PatientSubmission.findById(req.params.id);
    if (!sub) return res.status(404).json({ success: false, message: 'Not found' });
    if (sub.assignedAdminId && !sub.referralToPool) return res.status(400).json({ success: false, message: 'Already assigned' });
    if (sub.status !== 'pending') return res.status(400).json({ success: false, message: 'Only pending' });
    sub.assignedAdminId = req.user.id; sub.assignedAt = new Date(); sub.referralToPool = false; sub.pooledAt = null;
    await sub.save();
    kolejkujWysylkeDoProassist(sub);
    res.json({ success: true, message: 'Claimed', data: { id: sub._id } });
  } catch (err) { res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.releaseSubmission = async (req, res) => {
  try {
    const sub = await PatientSubmission.findOneAndUpdate(
      { _id: req.params.id, assignedAdminId: req.user.id, status: { $nin: ['completed', 'cancelled'] } },
      { $set: { referralToPool: true, pooledAt: new Date() } },
      { new: true }
    );
    if (!sub) return res.status(404).json({ success: false, message: 'Zgłoszenie nie zostało znalezione lub nie może zostać zwolnione' });
    res.json({ success: true, message: 'Released' });
  } catch (err) {
    console.error('releaseSubmission error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

exports.reassignSubmission = async (req, res) => {
  try {
    const { submissionId, newDoctorUserId } = req.body;
    if (!submissionId || !newDoctorUserId) return res.status(400).json({ success: false, message: 'submissionId and newDoctorUserId required' });
    const sub = await PatientSubmission.findById(submissionId);
    if (!sub) return res.status(404).json({ success: false, message: 'Not found' });
    if (sub.status === 'completed' || sub.status === 'cancelled') return res.status(400).json({ success: false, message: 'Cannot reassign' });
    sub.assignedAdminId = newDoctorUserId; sub.assignedAt = new Date(); sub.referralToPool = false; sub.pooledAt = null;
    await sub.save();
    kolejkujWysylkeDoProassist(sub);
    res.json({ success: true, message: 'Reassigned' });
  } catch (err) { res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.deleteDoctor = async (req, res) => {
  try {
    const { userId } = req.params;
    const usuwany = await Doctor.findOne({ userId }).populate('userId', 'firstName lastName email');
    const etykieta = usuwany?.userId
      ? `${usuwany.userId.firstName || ''} ${usuwany.userId.lastName || ''} (${usuwany.userId.email})`.trim()
      : String(userId);

    await Doctor.findOneAndDelete({ userId });
    if (req.query.deleteUser === 'true') { const U = require('../models/User'); await U.findByIdAndDelete(userId); }
    const przeniesione = await PatientSubmission.updateMany({ assignedAdminId: userId, status: { $nin: ['completed', 'cancelled'] } }, { $set: { assignedAdminId: null, referralToPool: true, pooledAt: new Date() } });

    // Usuniecie lekarza przenosi jego niezakonczone sprawy do koszyka ogolnego -
    // liczba tych spraw jest istotna przy odtwarzaniu przebiegu zdarzen.
    const { logActivity } = require('../services/auditService');
    logActivity({
      req, action: 'delete', entityType: 'Doctor',
      entityId: usuwany?._id || null, entityLabel: etykieta,
      changes: [
        { field: 'usunietoKonto', from: null, to: String(req.query.deleteUser === 'true') },
        { field: 'zgloszeniaDoKoszyka', from: null, to: String(przeniesione?.modifiedCount ?? 0) }
      ]
    });

    res.json({ success: true, message: 'Deleted' });
  } catch (err) { res.status(500).json({ success: false, message: 'Server error' }); }
};

exports.submitApplication = async (req, res) => {
  try {
    const { name, email, phone, specialization, about } = req.body;

    if (!name || !email || !phone || !specialization) {
      return res.status(400).json({
        success: false,
        message: "Wszystkie wymagane pola (imię i nazwisko, email, telefon, specjalizacja) muszą być wypełnione.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Załączenie CV w formacie PDF jest wymagane.",
      });
    }

    // Zapisujemy sama nazwe pliku, nie sciezke. Plik lezy poza katalogiem
    // serwowanym statycznie i jest wydawany wylacznie przez chroniona trase
    // GET /api/doctor/applications/:id/cv.
    const cvPath = req.file.filename;

    const application = await DoctorApplication.create({
      name,
      email,
      phone,
      specialization,
      about: about || "",
      cvPath,
    });

    res.status(201).json({
      success: true,
      message: "Twoje zgłoszenie zostało pomyślnie wysłane. Skontaktujemy się z Tobą w ciągu 24 godzin.",
      data: {
        id: application._id,
      },
    });
  } catch (error) {
    console.error("Submit application error:", error);
    res.status(500).json({
      success: false,
      message: "Wystąpił błąd podczas zapisywania zgłoszenia. Spróbuj ponownie później.",
    });
  }
};

/**
 * Lista zgloszen kandydatow na lekarzy. Tylko administrator.
 */
exports.getDoctorApplications = async (req, res) => {
  try {
    const applications = await DoctorApplication.find()
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();

    res.json({
      success: true,
      data: applications.map(a => ({
        id: a._id,
        name: a.name,
        email: a.email,
        phone: a.phone,
        specialization: a.specialization,
        about: a.about,
        hasCv: !!a.cvPath,
        createdAt: a.createdAt
      }))
    });
  } catch (error) {
    console.error('Get doctor applications error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

/**
 * Wydanie zyciorysu kandydata. Tylko administrator.
 *
 * Pliki lezą poza katalogiem serwowanym statycznie, wiec jedyna droga do nich
 * prowadzi przez te trase. Nazwa pliku pochodzi z bazy, ale i tak sprawdzamy,
 * czy sciezka po normalizacji nie wychodzi poza katalog docelowy - gdyby ktos
 * kiedys zapisal tam wartosc pochodzaca od uzytkownika.
 */
exports.getApplicationCv = async (req, res) => {
  try {
    const path = require('path');
    const fs = require('fs');

    const application = await DoctorApplication.findById(req.params.id).lean();
    if (!application || !application.cvPath) {
      return res.status(404).json({ success: false, message: 'Nie znaleziono dokumentu.' });
    }

    const katalog = path.resolve(__dirname, '../private-uploads/cvs');
    // basename odcina wszelkie skladniki sciezki - zostaje sama nazwa pliku.
    const plik = path.resolve(katalog, path.basename(application.cvPath));

    if (!plik.startsWith(katalog + path.sep)) {
      console.error(`Odrzucono probe wyjscia poza katalog CV: ${application.cvPath}`);
      return res.status(400).json({ success: false, message: 'Nieprawidłowa ścieżka dokumentu.' });
    }
    if (!fs.existsSync(plik)) {
      return res.status(404).json({ success: false, message: 'Plik nie istnieje.' });
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition',
      `attachment; filename="CV-${String(application.name || 'kandydat').replace(/[^\w\-]/g, '_')}.pdf"`);
    fs.createReadStream(plik).pipe(res);
  } catch (error) {
    console.error('Get application CV error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
