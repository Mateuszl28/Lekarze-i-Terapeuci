/**
 * Wymagania wobec hasla uzytkownika.
 *
 * Powod istnienia tego pliku: deklaracja `password: { minlength: 6 }` w modelu
 * User NIE dziala. Wszystkie sciezki rejestracji wyliczaja skrot bcrypt PRZED
 * zapisem, a skrot ma zawsze 60 znakow - warunek dlugosci byl wiec spelniony
 * bezwarunkowo, a haslo w postaci jawnej nie bylo sprawdzane nigdy.
 * Walidacja musi zachodzic na hasle jawnym, przed wyliczeniem skrotu.
 *
 * Podejscie zgodne z wytycznymi NIST SP 800-63B: liczy sie DLUGOSC i odsianie
 * hasel powszechnie uzywanych, a nie wymuszanie znakow specjalnych - te ostatnie
 * w praktyce prowadza do wzorcow typu "Haslo123!", latwych do odgadniecia.
 */

const MIN_DLUGOSC = 10;

// bcrypt bierze pod uwage wylacznie pierwsze 72 BAJTY hasla - dalsza czesc jest
// po cichu ucinana. Bez gornego limitu uzytkownik moglby sadzic, ze jego
// 200-znakowe haslo jest w calosci chronione.
const MAX_BAJTOW = 72;

// Hasla powszechnie spotykane w wyciekach - w wariancie polskim i angielskim.
// Lista celowo krotka: ma odsiac najgorsze przypadki bez udawania, ze zastepuje
// sprawdzenie w bazie wyciekow (to osobny, zewnetrzny mechanizm).
const POWSZECHNE = new Set([
  'haslo', 'haslo123', 'hasło123', 'zaq12wsx', 'qwerty', 'qwerty123', 'qwertyuiop',
  'password', 'password1', 'password123', 'passw0rd', 'iloveyou', 'admin123',
  '123456', '1234567', '12345678', '123456789', '1234567890', '111111', '000000',
  'polska', 'polska123', 'lekarz', 'lekarz123', 'recepta', 'recepta123',
  'letmein', 'welcome', 'monkey', 'dragon', 'football', 'abc123', 'trustno1'
]);

/**
 * Sprawdza haslo w postaci jawnej.
 *
 * @param {string} haslo
 * @param {object} [kontekst] - dane uzytkownika, ktorych haslo nie moze powtarzac
 * @param {string} [kontekst.email]
 * @param {string} [kontekst.firstName]
 * @param {string} [kontekst.lastName]
 * @returns {{ ok: boolean, message?: string }}
 */
function sprawdzHaslo(haslo, kontekst = {}) {
  if (typeof haslo !== 'string' || haslo.length === 0) {
    return { ok: false, message: 'Hasło jest wymagane.' };
  }

  if (haslo.length < MIN_DLUGOSC) {
    return { ok: false, message: `Hasło musi mieć co najmniej ${MIN_DLUGOSC} znaków.` };
  }

  if (Buffer.byteLength(haslo, 'utf8') > MAX_BAJTOW) {
    return {
      ok: false,
      message: 'Hasło jest zbyt długie. Dozwolone są 72 bajty ' +
               '(polskie znaki zajmują po dwa).'
    };
  }

  const male = haslo.toLowerCase();

  if (POWSZECHNE.has(male)) {
    return { ok: false, message: 'To hasło jest powszechnie używane. Wybierz inne.' };
  }

  // Jeden powtorzony znak ("aaaaaaaaaa") spelnia warunek dlugosci, ale nie daje
  // zadnej ochrony.
  if (new Set(male).size < 4) {
    return { ok: false, message: 'Hasło jest zbyt mało zróżnicowane. Użyj więcej różnych znaków.' };
  }

  // Haslo nie moze byc wlasnymi danymi uzytkownika - to pierwsze, czego probuje
  // osoba znajaca pacjenta z imienia i nazwiska.
  const czesciDanych = [
    kontekst.email && String(kontekst.email).split('@')[0],
    kontekst.firstName,
    kontekst.lastName
  ].filter(Boolean).map(s => String(s).toLowerCase()).filter(s => s.length >= 3);

  for (const czesc of czesciDanych) {
    if (male.includes(czesc)) {
      return { ok: false, message: 'Hasło nie może zawierać Twojego imienia, nazwiska ani adresu e-mail.' };
    }
  }

  return { ok: true };
}

module.exports = { sprawdzHaslo, MIN_DLUGOSC, MAX_BAJTOW };
