require('dotenv').config();
const mongoose = require('mongoose');
const User = require('./models/User');
const Doctor = require('./models/Doctor');
const PatientSubmission = require('./models/PatientSubmission');
const { encryptObject } = require('./utils/encryption');
const proassistSyncService = require('./services/proassistSyncService');
const proassistClient = require('./services/proassistClient');

async function testE2E() {
  console.log('Rozpoczynam test E2E: Tworzenie wizyty i EDM w Proassist...\n');
  try {
    await mongoose.connect(process.env.MONGODB_URI);

    const doctor = await Doctor.findOne({ isActive: true });
    if (!doctor) {
      throw new Error('Brak lekarza w bazie do przypisania!');
    }
    console.log(`✅ Lekarz przypisany: ID ${doctor.userId}`);

    const contactData = {
      firstName: 'Jan',
      lastName: 'Kowalski',
      pesel: '85021200000', 
      email: 'jan.kowalski@example.com',
      phone: '500600700',
      street: 'Prosta 1',
      city: 'Warszawa',
      postalCode: '00-001'
    };

    const submissionData = {
      submissionType: 'prescription',
      status: 'pending',
      amount: 59,
      medicines: [{ name: 'Testowy lek', dosage: '1x1', activeSubstance: 'Substancja', ean: '123', quantity: 1, medicineId: new mongoose.Types.ObjectId() }],
      encryptedData: encryptObject({ contact: contactData, healthInfo: { isChronicallyIll: false } }),
      assignedAdminId: doctor.userId, 
      referralToPool: false
    };

    const submission = await PatientSubmission.create(submissionData);
    console.log(`✅ Utworzono zgłoszenie w lokalnej bazie. ID: ${submission._id}`);

    console.log('⏳ Próba synchronizacji zgłoszenia z Proassist (tworzenie pacjenta, wizyty i EDM)...');

    await proassistClient.authenticate();

    const edmId = await proassistSyncService.createEdmRecord(submission);

        console.log('\n=======================================');
    console.log('🎉 SUKCES!');
    console.log('=======================================');
    console.log(`Zgłoszenie: ${submission._id}`);
    console.log(`ID Pacjenta w Proassist: ${submission.proassistPatientId}`);
    console.log(`ID Wizyty w Proassist: ${submission.proassistVisitId}`);
    console.log(`ID EDM w Proassist: ${edmId}`);
    console.log('=======================================\n');

  } catch (err) {
    console.error('❌ TEST ZAKOŃCZONY BŁĘDEM:');
    if (err.response) {
      console.error(err.response.data);
    } else {
      console.error(err.message);
    }
  } finally {
    await mongoose.disconnect();
    process.exit(0);
  }
}

testE2E();
