/**
 * Tworzenie konta pracownika (handlowiec / administrator / lekarz).
 *
 * Uzycie:
 *   node create-user.js --email biuro@example.pl --imie Anna --nazwisko Kowalska --rola sales
 *
 * Haslo NIE jest podawane w wierszu polecen - trafiloby do historii powloki
 * i do logow. Skrypt generuje haslo tymczasowe i wypisuje je raz na ekranie.
 *
 * Role:
 *   sales         - handlowiec: transakcje, statusy platnosci, kody rabatowe.
 *                   BEZ dostepu do dokumentacji medycznej pacjentow.
 *   administrator - pelny dostep, lacznie z danymi medycznymi.
 *   doctor        - lekarz: wlasne zgloszenia i koszyk ogolny.
 */

require('dotenv').config();
const mongoose = require('mongoose');
const crypto = require('crypto');

const ROLES = ['sales', 'administrator', 'doctor'];

function parseArgs() {
  const args = {};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      args[argv[i].slice(2)] = argv[i + 1];
      i++;
    }
  }
  return args;
}

// Haslo tymczasowe z generatora kryptograficznego. Alfabet bez znakow, ktore
// latwo pomylic przy przepisywaniu (0/O, 1/I/l).
function generatePassword(length = 16) {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

async function main() {
  const args = parseArgs();
  const email = (args.email || '').trim().toLowerCase();
  const firstName = args.imie || args.firstName || '';
  const lastName = args.nazwisko || args.lastName || '';
  const role = args.rola || args.role || 'sales';

  if (!email || !firstName || !lastName) {
    console.error('Uzycie: node create-user.js --email <adres> --imie <imie> --nazwisko <nazwisko> [--rola sales]');
    console.error(`Dostepne role: ${ROLES.join(', ')}`);
    process.exit(1);
  }
  if (!ROLES.includes(role)) {
    console.error(`Nieprawidlowa rola "${role}". Dostepne: ${ROLES.join(', ')}`);
    process.exit(1);
  }
  if (!process.env.MONGODB_URI) {
    console.error('BLAD: brak MONGODB_URI.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const User = require('./models/User');

  const existing = await User.findOne({ email });
  if (existing) {
    console.error(`Konto ${email} juz istnieje (rola: ${existing.role}).`);
    console.error('Aby zmienic role istniejacego konta, uzyj panelu administracyjnego.');
    await mongoose.disconnect();
    process.exit(1);
  }

  const password = generatePassword();
  await User.create({
    firstName,
    lastName,
    email,
    role,
    password: await User.hashPassword(password)
  });

  const opis = {
    sales: 'handlowiec - transakcje, statusy platnosci, kody rabatowe (bez danych medycznych)',
    administrator: 'administrator - pelny dostep, lacznie z dokumentacja medyczna',
    doctor: 'lekarz - wlasne zgloszenia i koszyk ogolny'
  }[role];

  console.log('\n' + '='.repeat(60));
  console.log('Konto zostalo utworzone.');
  console.log('='.repeat(60));
  console.log(`Imie i nazwisko: ${firstName} ${lastName}`);
  console.log(`E-mail:          ${email}`);
  console.log(`Rola:            ${role}`);
  console.log(`Zakres:          ${opis}`);
  console.log(`Haslo tymczasowe: ${password}`);
  console.log('='.repeat(60));
  console.log('Haslo jest wyswietlane wylacznie teraz - nie jest nigdzie zapisywane.');
  console.log('Przekaz je uzytkownikowi bezpiecznym kanalem i polec zmiane przy');
  console.log('pierwszym logowaniu.\n');

  await mongoose.disconnect();
}

main().catch(err => {
  console.error('Nie udalo sie utworzyc konta:', err.message);
  process.exit(1);
});
