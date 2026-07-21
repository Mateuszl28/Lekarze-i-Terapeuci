/**
 * Punkt startowy backendu w wariancie demonstracyjnym.
 *
 * Roznica wzgledem produkcji: po polaczeniu z baza zaklada konta testowe
 * (administrator, handlowiec) i - przy pustej bazie - wypelnia ja danymi
 * przykladowymi. Nie dotyka zadnych danych produkcyjnych, bo demo ma wlasna,
 * odrebna baze (lekarze_demo).
 *
 * Sekrety pochodza ze zmiennych srodowiskowych ustawionych przez docker-compose.
 * Sa to wartosci jednorazowe, wygenerowane przy wdrozeniu - nie produkcyjne.
 */

const mongoose = require('mongoose');

async function przygotujDemo() {
  const User = require('./models/User');
  const { sprawdzCel } = require('./seed-demo');

  // KONTROLA BAZY DOCELOWEJ - przed zalozeniem czegokolwiek.
  //
  // Konta demonstracyjne maja hasla zapisane ponizej w kodzie, a jedno z nich ma
  // uprawnienia administratora - czyli wglad w odszyfrowana dokumentacje medyczna
  // wszystkich pacjentow. Wczesniej powstawaly bezwarunkowo, na kazdej bazie,
  // do ktorej kontener sie podlaczyl. Naglowek pliku zapewnial, ze "demo ma wlasna
  // baze", ale zapewniala to wylacznie zmienna MONGODB_URI w pliku compose
  // srodowiska demonstracyjnego - produkcja podaje wlasna wartosc i konta
  // powstalyby tam na identycznych zasadach.
  //
  // sprawdzCel dopuszcza wylacznie host lokalny albo baze o nazwie deklarujacej
  // przeznaczenie (demo/test/dev/local) - patrz seed-demo.js.
  sprawdzCel();

  const konta = [
    { email: 'admin@demo.pl', firstName: 'Administrator', lastName: 'Demo', role: 'administrator', haslo: 'demo-admin-2026' },
    { email: 'handlowiec@demo.pl', firstName: 'Anna', lastName: 'Handlowa', role: 'sales', haslo: 'demo-handlowiec-2026' }
  ];

  for (const k of konta) {
    if (!await User.findOne({ email: k.email })) {
      await User.create({
        firstName: k.firstName, lastName: k.lastName, email: k.email,
        role: k.role, password: await User.hashPassword(k.haslo)
      });
      console.log(`Utworzono konto demo: ${k.email} / ${k.haslo} (${k.role})`);
    }
  }

  // Dane przykladowe tylko przy pustej bazie - restart kontenera nie mnozy zamowien.
  const PatientSubmission = require('./models/PatientSubmission');
  const liczba = await PatientSubmission.countDocuments();
  if (liczba === 0 && process.env.SEED_DEMO === 'true') {
    try {
      const { seedDemo } = require('./seed-demo');
      await seedDemo();
    } catch (err) {
      console.error('Nie udalo sie zaladowac danych przykladowych:', err.message);
    }
  } else {
    console.log(`Pomijam dane przykladowe (w bazie jest ${liczba} zgloszen).`);
  }
}

// index.js sam laczy sie z baza i uruchamia serwer. Po nawiazaniu polaczenia
// dokladamy przygotowanie danych demonstracyjnych.
mongoose.connection.once('connected', () => {
  przygotujDemo().catch(err => console.error('Blad przygotowania demo:', err.message));
});

require('./index');
