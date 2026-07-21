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

    try {
      const servicesData = await proassistClient.getSpecialistServices(doctor.proassistId);
      const services = Array.isArray(servicesData) ? servicesData : (servicesData.member || []);
      if (services.length > 0) {
        serviceId = parseInt(services[0].id || services[0].serviceId, 10) || 1;
      }
      console.log('Using Service ID:', serviceId);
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
