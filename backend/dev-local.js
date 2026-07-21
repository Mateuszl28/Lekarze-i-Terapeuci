/**
 * Uruchomienie backendu lokalnie, bez instalowania MongoDB.
 *
 *   node dev-local.js
 *
 * Startuje baze w pamieci (binarka pobrana wczesniej przez mongodb-memory-server),
 * ustawia bezpieczne losowe sekrety na czas sesji i podnosi zwykly serwer z index.js.
 *
 * Baza znika po zatrzymaniu procesu - to srodowisko do przeklikania, nie do danych.
 * Zadne klucze produkcyjne nie sa tu uzywane.
 */

const crypto = require('crypto');
const { MongoMemoryServer } = require('mongodb-memory-server');

async function main() {
  console.log('Uruchamiam baze w pamieci...');
  const mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  const uri = mongod.getUri();
  console.log(`Baza gotowa: ${uri}\n`);

  // Sekrety generowane na czas sesji. Swiadomie NIE korzystamy z zadnych
  // wartosci produkcyjnych - te i tak wymagaja rotacji.
  process.env.MONGODB_URI = uri;
  process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.JWT_REFRESH_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.ENCRYPTION_KEY = crypto.randomBytes(16).toString('hex');
  process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';
  process.env.NODE_ENV = 'development';

  // Stripe celowo nie jest konfigurowany - bez kluczy testowych platnosci
  // i tak nie zadzialaja, a przeplyw zgloszen mozna sprawdzic bez nich.
  if (!process.env.STRIPE_SECRET_KEY) {
    console.log('UWAGA: brak STRIPE_SECRET_KEY - sesje platnosci nie beda tworzone.');
    console.log('       Reszta aplikacji (zgloszenia, rabaty, terminy, panel) dziala normalnie.\n');
  }

  const seedAdmin = async () => {
    const mongoose = require('mongoose');
    const User = require('./models/User');
    const existing = await User.findOne({ email: 'admin@local.test' });
    if (existing) return;
    await User.create({
      firstName: 'Admin',
      lastName: 'Lokalny',
      email: 'admin@local.test',
      password: await User.hashPassword('admin12345'),
      role: 'administrator'
    });
    console.log('Utworzono konto testowe: admin@local.test / admin12345\n');
  };

  // Dane przykladowe do prezentacji panelu: node dev-local.js --demo
  const withDemo = process.argv.includes('--demo');

  require('./index');

  // Konto administratora zakladamy po nawiazaniu polaczenia przez index.js.
  const mongoose = require('mongoose');
  mongoose.connection.once('connected', async () => {
    try {
      await seedAdmin();

      // Konto handlowca do sprawdzenia ograniczonego widoku.
      const User = require('./models/User');
      if (!await User.findOne({ email: 'handlowiec@local.test' })) {
        await User.create({
          firstName: 'Anna', lastName: 'Handlowa',
          email: 'handlowiec@local.test',
          password: await User.hashPassword('handlowiec123'),
          role: 'sales'
        });
        console.log('Utworzono konto handlowca: handlowiec@local.test / handlowiec123\n');
      }

      if (withDemo) {
        // Wolane w tym samym procesie - osobny proces konczyl prace wywolaniem
        // mongoose.disconnect(), co ubijalo takze serwer.
        const { seedDemo } = require('./seed-demo');
        await seedDemo();
      }
    } catch (err) {
      console.error('Nie udalo sie przygotowac danych startowych:', err.message);
    }
  });

  const shutdown = async () => {
    console.log('\nZatrzymuje baze...');
    await mongod.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch(err => {
  console.error('Nie udalo sie uruchomic srodowiska lokalnego:', err);
  process.exit(1);
});
