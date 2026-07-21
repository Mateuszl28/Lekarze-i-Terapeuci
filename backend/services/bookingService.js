const { warsawToUtc, startOfWarsawDay } = require('../utils/datetime');

// Minimalne wyprzedzenie rezerwacji w minutach. Wspoldzielone z lista wolnych
// terminow (doctorController.getAvailableSlots), zeby lista i zapis nie rozjechaly sie.
const LEAD_MINUTES = parseInt(process.env.BOOKING_LEAD_MINUTES || '30', 10);

// Jak daleko w przod mozna rezerwowac. Chroni przed zapisem na rok 2099.
const MAX_DAYS_AHEAD = parseInt(process.env.BOOKING_MAX_DAYS_AHEAD || '90', 10);

/**
 * Sprawdza, czy podany termin wizyty jest dopuszczalny.
 *
 * Kontrola musi byc po stronie serwera - formularz ogranicza jedynie date
 * (atrybut `min` na polu typu date), nie godzine, i jest w pelni obchodzalny.
 *
 * @param {string} dateStr 'YYYY-MM-DD' w czasie warszawskim
 * @param {string} timeStr 'HH:mm' w czasie warszawskim
 */
function validateAppointmentSlot(dateStr, timeStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) {
    return { ok: false, message: 'Nieprawidłowy format daty wizyty.' };
  }
  if (!/^\d{2}:\d{2}$/.test(String(timeStr || ''))) {
    return { ok: false, message: 'Nieprawidłowy format godziny wizyty.' };
  }

  const [hh, mm] = timeStr.split(':').map(Number);
  if (hh > 23 || mm > 59) {
    return { ok: false, message: 'Nieprawidłowa godzina wizyty.' };
  }

  const slotAt = warsawToUtc(dateStr, timeStr);
  if (!slotAt || Number.isNaN(slotAt.getTime())) {
    return { ok: false, message: 'Nieprawidłowy termin wizyty.' };
  }

  const earliestAllowed = new Date(Date.now() + LEAD_MINUTES * 60000);
  if (slotAt < earliestAllowed) {
    return {
      ok: false,
      message: `Wybrany termin już minął lub jest zbyt bliski. Prosimy wybrać termin z wyprzedzeniem co najmniej ${LEAD_MINUTES} minut.`
    };
  }

  const latestAllowed = new Date(Date.now() + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000);
  if (slotAt > latestAllowed) {
    return {
      ok: false,
      message: `Termin można zarezerwować najdalej na ${MAX_DAYS_AHEAD} dni do przodu.`
    };
  }

  return {
    ok: true,
    slotAt,
    // Data wizyty zapisywana w bazie: polnoc doby warszawskiej, zeby zapytania
    // zakresowe w panelu i przy sprawdzaniu kolizji operowaly na tej samej granicy.
    appointmentDate: startOfWarsawDay(dateStr)
  };
}

module.exports = { validateAppointmentSlot, LEAD_MINUTES, MAX_DAYS_AHEAD };
