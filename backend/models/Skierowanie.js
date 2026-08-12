const mongoose = require('mongoose');

// Skierowanie wystawione przez lekarza (do specjalisty albo na badania).
// Dane osobowe/medyczne (pacjent, rozpoznanie, uwagi) trzymamy ZASZYFROWANE -
// tak jak reszte danych pacjentow (ustalenie z audytu bezpieczenstwa).
// Pola `type` i `target` (rodzaj i cel skierowania) nie sa danymi wrazliwymi.
const skierowanieSchema = new mongoose.Schema({
  doctor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },

  // Opcjonalne powiazanie z konsultacja, w ramach ktorej wystawiono skierowanie.
  submission: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PatientSubmission',
    default: null
  },

  type: {
    type: String,
    enum: ['do_specjalisty', 'na_badania'],
    required: true
  },

  // Do jakiego specjalisty (np. "Kardiolog") albo jakie badania (np. "Morfologia, TSH").
  target: {
    type: String,
    required: true,
    trim: true,
    maxlength: 300
  },

  // Zaszyfrowane: imie i nazwisko pacjenta, rozpoznanie, uwagi.
  patientNameEncrypted: { type: String, required: true },
  diagnosisEncrypted: { type: String, default: null },
  notesEncrypted: { type: String, default: null },

  status: {
    type: String,
    enum: ['wystawione', 'anulowane'],
    default: 'wystawione'
  }
}, {
  timestamps: true
});

skierowanieSchema.index({ doctor: 1, createdAt: -1 });

module.exports = mongoose.model('Skierowanie', skierowanieSchema);
