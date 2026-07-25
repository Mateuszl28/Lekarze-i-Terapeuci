const mongoose = require('mongoose');

// "Jednostka" routingu: mapuje potoczne slowa pacjenta (synonimy / slowa substytuty)
// na docelowa specjalizacje, po ktorej dobierany jest lekarz. Dzieki temu pacjent
// moze wpisac slowo po swojemu, a zgloszenie i tak trafi do wlasciwego lekarza.
const jednostkaSchema = new mongoose.Schema({
  // Etykieta jednostki - np. nazwa schorzenia lub uslugi ("Trądzik", "Nadciśnienie").
  name: {
    type: String,
    required: true,
    trim: true
  },

  // Docelowa specjalizacja do dobrania lekarza (musi pasowac do Doctor.specializations).
  specialization: {
    type: String,
    required: true,
    trim: true
  },

  // Slowa substytuty - potoczne okreslenia, po ktorych rozpoznajemy te jednostke.
  // Trzymane malymi literami do dopasowania bez wzgledu na wielkosc liter.
  synonyms: {
    type: [String],
    default: []
  },

  isActive: {
    type: Boolean,
    default: true
  }
}, { timestamps: true });

module.exports = mongoose.model('Jednostka', jednostkaSchema);
