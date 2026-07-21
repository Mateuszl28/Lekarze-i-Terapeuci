require('dotenv').config();
const proassistClient = require('./services/proassistClient');

async function testIntegration() {
  console.log('=== Test Integracji Proassist ===\n');

  try {
    console.log('1. Autoryzacja...');
    const token = await proassistClient.authenticate();
    console.log('✅ Sukces! Pobrano token:', token.substring(0, 15) + '...\n');

    console.log('2. Pobieranie lekarzy (specjalistów)...');
    const specialistsData = await proassistClient.getSpecialists();
    const specialists = Array.isArray(specialistsData) ? specialistsData : (specialistsData.member || []);
    console.log(`✅ Sukces! Znaleziono ${specialists.length} lekarzy.`);
    if (specialists.length > 0) {
      console.log('   Pierwszy lekarz na liście:', specialists[0].firstName, specialists[0].lastName, '(ID:', specialists[0].id, ')\n');

      console.log('2.1 Pobieranie usług pierwszego lekarza...');
      try {
        const servicesData = await proassistClient.getSpecialistServices(specialists[0].id);
        const services = Array.isArray(servicesData) ? servicesData : (servicesData.member || []);
        console.log(`✅ Sukces! Lekarz świadczy ${services.length} usług.`);
        if (services.length > 0) {
          console.log('   Pierwsza usługa:', services[0].name || services[0].title, '(ID:', services[0].id || services[0].serviceId, ')\n');
        }
      } catch (e) {
        console.log('❌ Nie udało się pobrać usług:', e.message, '\n');
      }
    }

    console.log('3. Weryfikacja pacjenta (testowy PESEL: 12345678901)...');
    try {
      const patientCheck = await proassistClient.checkPatient('12345678901', 'A', 'B');
      console.log('✅ Wynik:', patientCheck);
    } catch (e) {
      if (e.response && e.response.status === 404) {
         console.log('✅ Pacjent nie istnieje (404) - to prawidłowe zachowanie dla fałszywego PESEL-u.');
      } else {
         console.log('❌ Wystąpił inny błąd przy sprawdzaniu pacjenta:', e.message);
      }
    }

    console.log('\n=== Zakończono testy ===');

  } catch (error) {
    console.error('\n❌ BŁĄD INTEGRACJI:', error.message);
    if (error.response) {
       console.error('Dane błędu:', error.response.data);
    }
  }
}

testIntegration();
