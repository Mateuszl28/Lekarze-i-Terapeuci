const Jednostka = require('../models/Jednostka');

// Na podstawie tekstu od pacjenta (wybrana "specjalizacja" + opis objawow) probuje
// dopasowac jednostke po jej nazwie lub slowach substytutach i zwrocic docelowa
// specjalizacje do routingu. Zwraca null, gdy nic nie pasuje (wtedy routing dziala
// jak dotad). Dopasowanie: dowolny termin jednostki zawiera sie w tekscie (case-insensitive).
async function resolveSpecialization(text) {
  if (!text) return null;
  const low = String(text).toLowerCase();
  const jednostki = await Jednostka.find({ isActive: true }).select('name specialization synonyms').lean();
  for (const j of jednostki) {
    const terms = [j.name, ...(j.synonyms || [])]
      .map(t => String(t || '').toLowerCase().trim())
      .filter(Boolean);
    if (terms.some(t => low.includes(t))) return j.specialization;
  }
  return null;
}

module.exports = { resolveSpecialization };
