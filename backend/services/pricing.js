// Cennik uslug - jedyne zrodlo prawdy o cenach.
//
// Wczesniej ceny istnialy wylacznie w kodzie frontendu (components/forms/shared.tsx),
// a backend przyjmowal kwote przyslana w tresci zadania (`amount || 10000`). Oznaczalo
// to, ze klient sam ustalal, ile zaplaci - spreparowane zadanie z `amount: 1` kupowalo
// dowolna usluge za grosz. Backend nie moze ufac cenie od klienta, wiec wylicza ja tutaj.
//
// Kwoty w groszach.
const PRICE_LIST = [
  { match: /e-?recepta/i,                       amount: 5900,  label: 'e-Recepta online' },
  { match: /l4|zwolnienie/i,                    amount: 7900,  label: 'L4 online' },
  { match: /kontynuacja/i,                      amount: 5900,  label: 'Kontynuacja leczenia' },
  { match: /psychiatr/i,                        amount: 25900, label: 'Konsultacja psychiatryczna' },
  { match: /psycholog|terapeut/i,               amount: 16900, label: 'Konsultacja psychologiczna' },
  { match: /otylos|otyłoś/i,                    amount: 12900, label: 'Leczenie otyłości' },
  { match: /testosteron|trt/i,                  amount: 19900, label: 'Terapia testosteronem' },
  { match: /antykoncepcja/i,                    amount: 5900,  label: 'Antykoncepcja' },
  { match: /dzien po|dzień po/i,                amount: 4500,  label: 'Tabletka dzień po' },
  { match: /dermatologi/i,                      amount: 19900, label: 'Konsultacja dermatologiczna' },
  { match: /konsultacja|wizyta lekarska ogolna|wizyta lekarska ogólna/i, amount: 7900, label: 'Konsultacja lekarska' },
];

const DEFAULT_PRICE = { amount: 7900, label: 'Konsultacja lekarska' };

/**
 * Zwraca cene uslugi w groszach na podstawie nazwy uslugi.
 * Nazwa pochodzi od klienta, ale sluzy wylacznie do wyboru pozycji z cennika -
 * nigdy do ustalenia samej kwoty.
 */
function getServicePrice(serviceType) {
  if (!serviceType || typeof serviceType !== 'string') return { ...DEFAULT_PRICE };
  const entry = PRICE_LIST.find(p => p.match.test(serviceType));
  return entry ? { amount: entry.amount, label: entry.label } : { ...DEFAULT_PRICE };
}

module.exports = { getServicePrice, PRICE_LIST, DEFAULT_PRICE };
