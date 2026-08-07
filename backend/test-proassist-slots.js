const mongoose = require('mongoose');
require('dotenv').config();

const proassistClient = require('./services/proassistClient');
const Doctor = require('./models/Doctor');

async function testProassistAvailability() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/erecepty');
  console.log('Connected to MongoDB');

  try {
    const doctors = await Doctor.find({ isActive: true, proassistId: { $ne: null } });
    if (doctors.length === 0) {
      console.log('No doctors found with proassistId');
      process.exit(1);
    }

    const doctor = doctors[0];
    console.log('Testing with doctor Proassist ID:', doctor.proassistId);

    let venueId = doctor.proassistVenueId || 1;
    let serviceId = 1;

    // Usluge podajemy jako pierwszy argument, np.:
    //   node test-proassist-slots.js "L4 online"
    // Bez niej skrypt pokaze, ktora usluge dobralby system i jakie sa dostepne -
    // to najszybszy sposob sprawdzenia, czy mapowanie uslug jest poprawne.
    const zamowiona = process.argv[2] || null;
    try {
      const { resolveServiceId } = require('./services/proassistServices');
      const wybor = await resolveServiceId(doctor.proassistId, { serviceType: zamowiona });
      console.log('Usługi specjalisty:', wybor.dostepne.join(' | ') || 'brak');
      console.log(`Dobrana usługa dla "${zamowiona || '(nie podano)'}":`,
        wybor.id ? `${wybor.id} "${wybor.name}" (${wybor.sposob})` : `BRAK (${wybor.sposob})`);
      if (wybor.id) serviceId = wybor.id;
    } catch (e) {
      console.error("Could not fetch services for specialist", e.message);
    }

    const dateFrom = new Date().toISOString().split('T')[0];
    console.log('Fetching available dates for:', dateFrom);

    const availableDatesData = await proassistClient.request('GET', `/api/specialists/${doctor.proassistId}/available-dates-visits`, null, {
      venueId,
      serviceId,
      dateFrom
    });

    console.log('Result:');
    console.log(JSON.stringify(availableDatesData, null, 2));

  } catch (error) {
    console.error('Test failed:', error.response?.data || error.message);
  } finally {
    mongoose.connection.close();
  }
}

testProassistAvailability();
