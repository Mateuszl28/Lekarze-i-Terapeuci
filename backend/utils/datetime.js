// Obsluga czasu lokalnego placowki.
//
// W calym projekcie mieszaly sie dwa uklady odniesienia: `new Date('2026-07-19')`
// parsuje sie jako polnoc UTC, a `setHours()`/`getDay()` dzialaja w czasie lokalnym
// procesu. Na serwerze w innej strefie niz Europe/Warsaw dawalo to przesuniecie
// o dzien przy wyborze grafiku lekarza. Tutaj wszystko liczymy jawnie dla Warszawy.

const CLINIC_TIMEZONE = 'Europe/Warsaw';

/**
 * Przesuniecie strefy Europe/Warsaw wzgledem UTC w danym momencie, w minutach.
 * Liczone przez Intl, wiec zmiana czasu letni/zimowy jest uwzgledniana automatycznie.
 */
function warsawOffsetMinutes(date) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: CLINIC_TIMEZONE,
    hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
  const parts = dtf.formatToParts(date).reduce((acc, p) => {
    if (p.type !== 'literal') acc[p.type] = p.value;
    return acc;
  }, {});
  // Ta sama chwila wyrazona jako "sciana zegara" w Warszawie, potraktowana jako UTC.
  const asUTC = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour === '24' ? '00' : parts.hour), Number(parts.minute), Number(parts.second)
  );
  return (asUTC - date.getTime()) / 60000;
}

/**
 * Zamienia date i godzine podane w czasie warszawskim na prawidlowy obiekt Date (UTC).
 * @param {string} dateStr 'YYYY-MM-DD'
 * @param {string} timeStr 'HH:mm' (domyslnie '00:00')
 */
function warsawToUtc(dateStr, timeStr = '00:00') {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const [hh, mm] = String(timeStr).split(':').map(Number);
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return null;

  // Przesuniecie strefy zalezy od momentu, ktory dopiero wyliczamy, wiec liczymy
  // dwuprzebiegowo: pierwsze przyblizenie na podstawie sciany zegara potraktowanej
  // jako UTC, drugie - na podstawie otrzymanego kandydata. Pojedynczy przebieg
  // mylil sie o godzine w dobach zmiany czasu, takze dla godzin istniejacych
  // (np. 01:30 w dniu przejscia na czas letni).
  const naive = new Date(Date.UTC(y, m - 1, d, hh, mm, 0, 0));
  const kandydat = new Date(naive.getTime() - warsawOffsetMinutes(naive) * 60000);
  const wynik = new Date(naive.getTime() - warsawOffsetMinutes(kandydat) * 60000);

  // Kontrola zwrotna: czy otrzymany moment faktycznie odpowiada zadanej godzinie.
  //
  // W dobie przejscia na czas letni godziny 02:00-02:59 nie istnieja - zegar
  // przeskakuje z 01:59 na 03:00. Bez tej kontroli funkcja po cichu zwracala
  // moment odpowiadajacy 01:30 dla zadania "02:30", a pacjent dostawal wizyte
  // godzine wczesniej, niz umowil.
  const kontrola = new Intl.DateTimeFormat('en-GB', {
    timeZone: CLINIC_TIMEZONE, hour12: false,
    hour: '2-digit', minute: '2-digit'
  }).format(wynik);
  const oczekiwana = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

  if (kontrola !== oczekiwana) return null;

  return wynik;
}

function startOfWarsawDay(dateStr) {
  return warsawToUtc(dateStr, '00:00');
}

function endOfWarsawDay(dateStr) {
  const start = startOfWarsawDay(dateStr);
  if (!start) return null;
  // +24h a nastepnie 1 ms wstecz - poprawne takze w dobie zmiany czasu.
  const next = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return new Date(next.getTime() - 1);
}

/** Dzien tygodnia (0=niedziela) wedlug kalendarza warszawskiego. */
function warsawDayOfWeek(date) {
  const name = new Intl.DateTimeFormat('en-US', {
    timeZone: CLINIC_TIMEZONE, weekday: 'short'
  }).format(date);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name);
}

/** Biezaca data w Warszawie jako 'YYYY-MM-DD'. */
function warsawToday() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CLINIC_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

module.exports = {
  CLINIC_TIMEZONE,
  warsawToUtc,
  startOfWarsawDay,
  endOfWarsawDay,
  warsawDayOfWeek,
  warsawToday
};
