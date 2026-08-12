const proassistClient = require('./proassistClient');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const PatientSubmission = require('../models/PatientSubmission');
const { decryptObject } = require('../utils/encryption');

// Ponowienia wysylki wizyty do ProAssist. Odstepy rosna, bo typowe przyczyny
// niepowodzenia sa albo chwilowe (niedostepne API), albo wymagaja czyjejs reakcji
// (nieprzypisany lekarz, lekarz niezsynchronizowany ze specjalistami ProAssist) -
// w obu przypadkach dobijanie sie co minute przez dobe niczego nie poprawia.
const MAX_SYNC_ATTEMPTS = 8;
const BACKOFF_MINUTES = [1, 5, 15, 60, 180, 360, 720, 1440];

class ProassistSyncService {

    dayOfWeekMap = {
    'Sunday': 0, 'Monday': 1, 'Tuesday': 2, 'Wednesday': 3,
    'Thursday': 4, 'Friday': 5, 'Saturday': 6,
    'Niedziela': 0, 'Poniedziałek': 1, 'Wtorek': 2, 'Środa': 3,
    'Czwartek': 4, 'Piątek': 5, 'Sobota': 6
  };

  async syncAllSpecialists() {
    try {
      console.log('Starting Proassist specialists sync...');

            const specialistsData = await proassistClient.getSpecialists();
      const specialists = Array.isArray(specialistsData) ? specialistsData : (specialistsData.member || []);

            for (const spec of specialists) {
        let doctor = await Doctor.findOne({ proassistId: spec.id.toString() });

        if (!doctor) {
          const user = await User.findOne({
            firstName: spec.firstName,
            lastName: spec.lastName,
            role: 'doctor'
          });

          if (user) {
            doctor = await Doctor.findOne({ userId: user._id });
          }
        }

        if (doctor) {
          if (!doctor.proassistId || doctor.proassistId !== spec.id.toString()) {
            doctor.proassistId = spec.id.toString();
            await doctor.save();
          }
        } else {
          console.log(`Lekarz nie istnieje lokalnie. Tworzę nowe konto dla: ${spec.firstName} ${spec.lastName}...`);

                    const email = spec.email || `${spec.firstName.toLowerCase()}.${spec.lastName.toLowerCase()}@proassist.pl`.replace(/\s/g, '');

                    let existingUser = await User.findOne({ email });
          let newUser = existingUser;

                    if (!existingUser) {
            const hashedPassword = await User.hashPassword('Proassist123!');
            newUser = await User.create({
              firstName: spec.firstName,
              lastName: spec.lastName,
              email: email,
              phone: spec.phone || '',
              password: hashedPassword,
              role: 'doctor'
            });
          }

          await Doctor.create({
            userId: newUser._id,
            proassistId: spec.id.toString(),
            proassistVenueId: spec.venueId || 1,
            specializations: ['Lekarz ogólny'],
            availabilityType: 'scheduled',
            isActive: true
          });
        }
      }

            console.log('Running doctor schedules sync after importing specialists...');
      await this.syncDoctorSchedules();

            return { success: true, count: specialists.length };
    } catch (error) {
      console.error('Error during specialists sync:', error.message);
      throw error;
    }
  }

  async syncDoctorSchedules() {
    try {
      console.log('Starting Proassist doctor schedule sync...');

      const specialistsData = await proassistClient.getSpecialists();
      const specialists = Array.isArray(specialistsData) ? specialistsData : (specialistsData.member || []);

      const doctors = await Doctor.find().populate('userId');

            for (const doctor of doctors) {
        if (!doctor.userId) continue;

                let proassistSpec = null;

        if (doctor.proassistId) {
          proassistSpec = specialists.find(s => s.id == doctor.proassistId);
        }

        if (!proassistSpec) {
          const userFirstName = doctor.userId.firstName?.toLowerCase() || '';
          const userLastName = doctor.userId.lastName?.toLowerCase() || '';

                    proassistSpec = specialists.find(s => 
            s.firstName?.toLowerCase() === userFirstName && 
            s.lastName?.toLowerCase() === userLastName
          );

          if (proassistSpec) {
            doctor.proassistId = proassistSpec.id.toString();
            await doctor.save();
          }
        }

                if (proassistSpec) {
          let venueId = doctor.proassistVenueId;
          if (!venueId || venueId === 1) {
            try {
              const venuesData = await proassistClient.request('GET', '/api/venues');
              const venues = Array.isArray(venuesData) ? venuesData : (venuesData.member || []);
              if (venues.length > 0) {
                venueId = venues[0].id;
                doctor.proassistVenueId = venueId;
                await doctor.save();
              } else {
                venueId = 1; 
              }
            } catch (err) {
              console.warn('Could not fetch venues, falling back to venueId=1', err.message);
              venueId = 1;
            }
          }

                    try {
            const scheduleData = await proassistClient.getSpecialistSchedule(proassistSpec.id, venueId);
            const proassistSchedule = Array.isArray(scheduleData) ? scheduleData : (scheduleData.member || []);

                        const newSchedule = [];

                        for (const slot of proassistSchedule) {
              if (slot.disable) continue;

                            const dayNum = this.dayOfWeekMap[slot.dayOfWeek];
              if (dayNum === undefined) continue;

                            const start = slot.startAt || slot.timeFrom || slot.startTime;
              const end = slot.endAt || slot.timeTo || slot.endTime;

                            if (!start || !end) {
                console.warn(`Pominięto slot bez poprawnych godzin:`, JSON.stringify(slot));
                continue;
              }

              const bStart = slot.startBreak || slot.breakFrom;
              const bEnd = slot.endBreak || slot.breakTo;

              if (bStart && bEnd && bStart !== bEnd) {
                newSchedule.push({
                  dayOfWeek: dayNum,
                  startTime: start,
                  endTime: bStart
                });
                newSchedule.push({
                  dayOfWeek: dayNum,
                  startTime: bEnd,
                  endTime: end
                });
              } else {
                newSchedule.push({
                  dayOfWeek: dayNum,
                  startTime: start,
                  endTime: end
                });
              }
            }

                        doctor.schedule = newSchedule;
            doctor.availabilityType = 'scheduled'; 
            await doctor.save();
            console.log(`Synced schedule for doctor ${doctor.userId.firstName} ${doctor.userId.lastName} (Proassist ID: ${proassistSpec.id})`);

                      } catch (schedErr) {
            console.error(`Failed to fetch schedule for doctor ${proassistSpec.id}:`, schedErr.message);
          }
        }
      }
      console.log('Proassist doctor schedule sync completed.');

          } catch (error) {
      console.error('Error during doctor schedule sync:', error.message);
    }
  }

  async syncPatient(submission) {
    if (submission.proassistPatientId) {
      return submission.proassistPatientId;
    }

    let decryptedPatient;
    try {
      decryptedPatient = decryptObject(submission.encryptedData);
    } catch (e) {
      throw new Error('Could not decrypt patient data');
    }

    const contact = decryptedPatient.contact || {};
    const pesel = contact.pesel;
    const firstName = contact.firstName || '';
    const lastName = contact.lastName || '';
    const email = contact.email || '';
    const phone = contact.phone || '';

    if (pesel) {
      try {
        const checkResult = await proassistClient.checkPatient(pesel, firstName[0] || '', lastName[0] || '');
        if (checkResult && checkResult.exists && checkResult.id) {
          submission.proassistPatientId = checkResult.id.toString();
          await submission.save();
          return submission.proassistPatientId;
        }
      } catch (err) {
        console.warn('Patient check failed or returned 404, will create new patient.', err.message);
      }
    }

    try {
      const patientData = {
        firstName,
        lastName,
        email,
        prefix: '+48', 
        phone: phone.replace(/\D/g, ''), 
        pesel,
        zipCode: contact.postalCode || '',
        address: contact.street || '',
        houseNumber: contact.houseNumber || '',
        flatNumber: contact.apartmentNumber || '',
        city: contact.city || '',
        country: 'PL'
      };

      const newPatient = await proassistClient.createPatient(patientData);
      if (newPatient && newPatient.id) {
        submission.proassistPatientId = newPatient.id.toString();
        await submission.save();
        return submission.proassistPatientId;
      }
    } catch (err) {
      console.error('Failed to create patient in Proassist:', err.response?.data || err.message);
      throw new Error('Failed to create patient in Proassist');
    }

    return null;
  }

  // Czy integracja ma czym sie uwierzytelnic. Bez tego kazda proba konczy sie 401,
  // a to nie jest wina konkretnego zgloszenia - dlatego takiej proby nie liczymy
  // do limitu ponowien (patrz ensureVisit).
  isConfigured() {
    return Boolean(process.env.PROASSIST_USERNAME && process.env.PROASSIST_API_KEY);
  }

  // Wariant zachowujacy dotychczasowa umowe: null zamiast wyjatku.
  // Uzywany tam, gdzie wywolujacy nie potrafi obsluzyc przyczyny bledu.
  async createVisitForSubmission(submission, patientId) {
    try {
      return await this.createVisitOrThrow(submission, patientId);
    } catch (err) {
      console.error('Failed to create visit in Proassist:', err.response?.data || err.message);
      return null;
    }
  }

  async createVisitOrThrow(submission, patientId) {
    // Ostatnia linia obrony: do ProAssist trafiaja wylacznie zgloszenia oplacone.
    // Wywolujacy powinni to sprawdzic wczesniej, ale wizyta jest wysylana
    // z oznaczeniem ONLINE_PAYMENT/confirmed, wiec blad po tej stronie oznaczalby
    // nieprawdziwy wpis w dokumentacji medycznej. Warunek zostaje tutaj na stale.
    if (submission.paymentStatus !== 'paid') {
      console.error(
        `Odmowa utworzenia wizyty w ProAssist dla ${submission.orderNumber || submission._id}: ` +
        `status platnosci "${submission.paymentStatus}", wymagany "paid".`
      );
      return null;
    }

    // Bez tego warunku zapytanie o userId: null trafialoby w dowolnego lekarza bez
    // przypisanego konta - wizyta pacjenta wyladowalaby u kogos przypadkowego.
    if (!submission.assignedAdminId) {
      throw new Error('Zgloszenie nie ma przypisanego lekarza');
    }

    const doctor = await Doctor.findOne({ userId: submission.assignedAdminId });
    if (!doctor) {
      throw new Error('Przypisany lekarz nie ma profilu lekarza w systemie');
    }
    if (!doctor.proassistId) {
      throw new Error('Przypisany lekarz nie jest powiazany ze specjalista w ProAssist');
    }

    const specialistId = parseInt(doctor.proassistId, 10);
    let venueId = doctor.proassistVenueId;
    if (!venueId || venueId === 1) {
      try {
        const venuesData = await proassistClient.request('GET', '/api/venues');
        const venues = Array.isArray(venuesData) ? venuesData : (venuesData.member || []);
        if (venues.length > 0) venueId = venues[0].id;
      } catch (e) {}
    }
    venueId = venueId || 1;

    // Usluge dobieramy do tego, co pacjent faktycznie zamowil. Wczesniej brana
    // byla po prostu services[0] - lista z ProAssist nie ma znaczacej kolejnosci,
    // wiec wizyty trafialy na przypadkowa pozycje (najczesciej "usluge wdrozenia"),
    // a do dokumentacji i rozliczen szlo inne swiadczenie niz kupione.
    const { resolveServiceId } = require('./proassistServices');
    const wybor = await resolveServiceId(specialistId, {
      serviceType: submission.serviceType,
      specialization: submission.specialization,
      submissionType: submission.submissionType
    });

    if (!wybor.id) {
      // Blad, nie ciche pominiecie: zapis na niewlasciwa usluge trafilby do
      // dokumentacji medycznej. Zgloszenie zostaje w kolejce (ensureVisit),
      // wiec po ustawieniu PROASSIST_SERVICE_MAP wysylka pojdzie sama.
      throw new Error(
        `Nie znaleziono uslugi ProAssist dla "${submission.serviceType || submission.specialization || submission.submissionType}" ` +
        `u specjalisty ${specialistId} (${wybor.sposob}). Dostepne: ${wybor.dostepne.join(', ') || 'brak'}. ` +
        `Ustaw PROASSIST_SERVICE_MAP, zeby przypisac usluge jawnie.`
      );
    }

    const serviceId = wybor.id;
    // Dopasowanie po nazwie bywa przyblizone - zapisujemy, na jakiej podstawie
    // zapadl wybor, zeby dalo sie to zweryfikowac bez zgadywania.
    console.log(
      `ProAssist: "${submission.serviceType || submission.specialization}" -> ` +
      `usluga ${serviceId} "${wybor.name}" (${wybor.sposob}), ` +
      `czas trwania ${wybor.lengthTime || 15} min${wybor.lengthTime ? '' : ' (domyslny - brak lengthTime w ProAssist)'}`
    );

    // Termin wizyty bierzemy z rezerwacji pacjenta. Wczesniej byl wyliczany jako
    // "teraz +15 min", a wybrany termin ignorowany - w ProAssist ladowala wizyta
    // o innej godzinie niz umowiona. Dodatkowo dateStr bylo w UTC, a godzina
    // w czasie lokalnym serwera, wiec wieczorem wizyta trafiala na kolejny dzien,
    // a po 23:45 godzina koncowa wypadala przed poczatkowa.
    const { warsawToUtc, CLINIC_TIMEZONE } = require('../utils/datetime');
    const fmt = (d) => new Intl.DateTimeFormat('en-GB', {
      timeZone: CLINIC_TIMEZONE, hour: '2-digit', minute: '2-digit', hour12: false
    }).format(d);
    const fmtDate = (d) => new Intl.DateTimeFormat('en-CA', {
      timeZone: CLINIC_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(d);

    let startAt;
    if (submission.appointmentDate && submission.appointmentTime) {
      const dateOnly = fmtDate(new Date(submission.appointmentDate));
      startAt = warsawToUtc(dateOnly, submission.appointmentTime);
    }
    // Zgloszenia bez rezerwacji terminu (np. e-recepta) obslugujemy od biezacej chwili.
    if (!startAt || Number.isNaN(startAt.getTime())) startAt = new Date();

    // Czas trwania bierzemy z konfiguracji uslugi w ProAssist (`lengthTime`).
    // Wczesniej bylo tu na sztywno 15 minut, wiec kazda wizyta - takze
    // konsultacja psychiatryczna czy dermatologiczna, ktore trwaja dluzej -
    // dostawala godzine zakonczenia 15 minut po rozpoczeciu. Ta godzina idzie
    // do grafiku lekarza i do powiadomien wysylanych pacjentowi przez ProAssist.
    const czasTrwania = wybor.lengthTime || 15;
    const endAt = new Date(startAt.getTime() + czasTrwania * 60000);
    const dateStr = fmtDate(startAt);
    const timeFrom = fmt(startAt);
    const timeTo = fmt(endAt);

    const visitPayload = {
      date: dateStr,
      timeFrom: timeFrom,
      timeTo: timeTo,
      // Kwoty w schemacie sa w groszach i nosza nazwe finalAmount.
      // Wczesniej odczytywano nieistniejace pole `amount`, wiec do dokumentacji
      // medycznej trafial zapis "oplacone online, 0 zl" przy kazdej wizycie.
      paidAmount: (submission.finalAmount || 0) / 100,
      paidAmountSum: (submission.finalAmount || 0) / 100,
      paymentMethod: 'ONLINE_PAYMENT',
      confirmed: true,
      cancelled: false,
      // Wizyta dopiero sie odbedzie, wiec nie jest zrealizowana. Wczesniej szlo tu
      // `completed: true` juz w chwili platnosci - w ProAssist wizyta ladowala od razu
      // jako odbyta, przez co nie bylo jej wsrod umowionych i rejestracja jej nie
      // widziala. Na zrealizowana oznaczamy ja przy domykaniu zgloszenia przez
      // lekarza (markVisitCompleted).
      completed: false,
      venueId: venueId,
      specialistId: specialistId,
      patientId: parseInt(patientId, 10),
      services: [{ id: serviceId }]
    };

    const newVisit = await proassistClient.createVisit(visitPayload);
    if (newVisit && newVisit.id) {
      return newVisit.id.toString();
    }
    // Odpowiedz bez identyfikatora oznacza, ze wizyta nie powstala. Wczesniej
    // zwracano tu null nieodrozniale od "nie wolno bylo utworzyc", przez co
    // zgloszenie cicho zostawalo bez wizyty.
    throw new Error('ProAssist nie zwrocil identyfikatora utworzonej wizyty');
  }

  // Jedyne wejscie do wysylki wizyty. Kazde wywolanie konczy sie zapisanym stanem:
  // wizyta powstala, albo zgloszenie ma zaplanowana kolejna probe, albo jest
  // oznaczone jako wymagajace reakcji obslugi. Nie ma sciezki, w ktorej zgloszenie
  // po cichu zostaje bez wizyty - to bylo zrodlem "wizyty nie ma w ProAssist".
  //
  // Zwraca { ok, visitId, reason }.
  async ensureVisit(submissionOrId) {
    const submission = typeof submissionOrId === 'object' && submissionOrId._id
      ? submissionOrId
      : await PatientSubmission.findById(submissionOrId);

    if (!submission) return { ok: false, reason: 'Zgloszenie nie istnieje' };

    if (submission.proassistVisitId) {
      await this._markSynced(submission._id);
      return { ok: true, visitId: submission.proassistVisitId, reason: 'Wizyta juz istnieje' };
    }

    if (submission.paymentStatus !== 'paid') {
      await PatientSubmission.updateOne(
        { _id: submission._id },
        { $set: { 'proassistSync.status': 'not_required' } }
      );
      return { ok: false, reason: `Zgloszenie nieoplacone (${submission.paymentStatus})` };
    }

    // Brak konfiguracji to problem srodowiska, nie zgloszenia - proby nie liczymy,
    // zeby po uzupelnieniu kluczy zaleglosci nie byly juz "wyczerpane".
    if (!this.isConfigured()) {
      const reason = 'Integracja ProAssist nie jest skonfigurowana (PROASSIST_USERNAME / PROASSIST_API_KEY)';
      await PatientSubmission.updateOne({ _id: submission._id }, {
        $set: {
          'proassistSync.status': 'pending',
          'proassistSync.lastError': reason,
          'proassistSync.lastAttemptAt': new Date(),
          'proassistSync.nextAttemptAt': new Date(Date.now() + 15 * 60 * 1000)
        }
      });
      return { ok: false, reason };
    }

    try {
      const patientId = await this.syncPatient(submission);
      if (!patientId) throw new Error('Nie udalo sie zalozyc pacjenta w ProAssist');

      const visitId = await this.createVisitOrThrow(submission, patientId);
      if (!visitId) throw new Error('Wizyta nie zostala utworzona');

      // Zapis warunkowy: rownolegly przebieg (webhook + ponowienie) nie nadpisze
      // wizyty juz zapisanej przez ten drugi.
      await PatientSubmission.updateOne(
        { _id: submission._id, proassistVisitId: null },
        { $set: { proassistVisitId: visitId } }
      );
      await this._markSynced(submission._id);

      console.log(`ProAssist: utworzono wizyte ${visitId} dla zgloszenia ${submission.orderNumber || submission._id}`);
      return { ok: true, visitId };
    } catch (err) {
      const reason = err.response?.data?.detail || err.response?.data?.message || err.message;
      const attempts = (submission.proassistSync?.attempts || 0) + 1;
      const wyczerpane = attempts >= MAX_SYNC_ATTEMPTS;
      const opoznienie = BACKOFF_MINUTES[Math.min(attempts - 1, BACKOFF_MINUTES.length - 1)];

      await PatientSubmission.updateOne({ _id: submission._id }, {
        $set: {
          'proassistSync.status': wyczerpane ? 'failed' : 'pending',
          'proassistSync.attempts': attempts,
          'proassistSync.lastError': String(reason).slice(0, 500),
          'proassistSync.lastAttemptAt': new Date(),
          'proassistSync.nextAttemptAt': wyczerpane ? null : new Date(Date.now() + opoznienie * 60 * 1000)
        }
      });

      console.error(
        `ProAssist: wysylka wizyty dla ${submission.orderNumber || submission._id} nieudana ` +
        `(proba ${attempts}/${MAX_SYNC_ATTEMPTS}): ${reason}`
      );
      return { ok: false, reason, attempts, exhausted: wyczerpane };
    }
  }

  // Oznaczenie wizyty jako odbytej - wywolywane przy domykaniu zgloszenia przez
  // lekarza. Niepowodzenie nie moze przerwac domkniecia zgloszenia ani wystawienia
  // dokumentacji, dlatego konczy sie wpisem w logu, a nie wyjatkiem.
  async markVisitCompleted(submission) {
    if (!submission.proassistVisitId) return false;
    try {
      await proassistClient.updateVisit(submission.proassistVisitId, { completed: true });
      return true;
    } catch (err) {
      console.error(
        `ProAssist: nie udalo sie oznaczyc wizyty ${submission.proassistVisitId} jako odbytej:`,
        err.response?.data || err.message
      );
      return false;
    }
  }

  async _markSynced(submissionId) {
    await PatientSubmission.updateOne({ _id: submissionId }, {
      $set: {
        'proassistSync.status': 'synced',
        'proassistSync.lastError': null,
        'proassistSync.nextAttemptAt': null,
        'proassistSync.syncedAt': new Date()
      }
    });
  }

  async createEdmRecord(submission) {
    if (submission.proassistEdmId) {
      return submission.proassistEdmId; 
    }

    const patientId = await this.syncPatient(submission);
    if (!patientId) {
      throw new Error('Cannot create EDM: Patient sync failed');
    }

    let visitId = submission.proassistVisitId;
    if (!visitId) {
      // Przez ensureVisit, zeby nieudana proba przy domykaniu zgloszenia takze
      // trafila do kolejki ponowien zamiast konczyc sie samym wyjatkiem.
      const wynik = await this.ensureVisit(submission);
      if (!wynik.ok) {
        throw new Error(`Failed to create visit for patient to attach EDM: ${wynik.reason}`);
      }
      visitId = wynik.visitId;
      submission.proassistVisitId = visitId;
    }

    let adminNotes = submission.adminNotes || '';
    let diagnosis = '';
    let recommendations = '';

    if (submission.encryptedMedicalInfo) {
      try {
        const medicalInfo = decryptObject(submission.encryptedMedicalInfo);
        if (medicalInfo) {
          diagnosis = medicalInfo.diagnosis || medicalInfo.icd10Code || '';
        }
      } catch (e) {
      }
    }

    const edmPayload = {
      visitId: parseInt(visitId, 10),
      patientId: parseInt(patientId, 10),
      entrenceHour: new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }),
      complaints: `Typ zgłoszenia: ${submission.submissionType}`,
      descriptiveDiagnosis: diagnosis,
      descriptiveRecommendations: adminNotes,
      price: ((submission.finalAmount || 0) / 100).toFixed(2).toString()
    };

    // Zgloszenie jest domykane, wiec wizyta faktycznie sie odbyla - dopiero teraz
    // przestawiamy ja w ProAssist na zrealizowana.
    await this.markVisitCompleted(submission);

    try {
      const edmResult = await proassistClient.createEdmRecord(edmPayload);
      if (edmResult && edmResult.id) {
        submission.proassistEdmId = edmResult.id.toString();
        await submission.save();
        return submission.proassistEdmId;
      }
    } catch (err) {
      console.error('Failed to create EDM in Proassist:', err.response?.data || err.message);
      throw new Error('Failed to create EDM in Proassist');
    }
  }
}

const proassistSyncService = new ProassistSyncService();
module.exports = proassistSyncService;
