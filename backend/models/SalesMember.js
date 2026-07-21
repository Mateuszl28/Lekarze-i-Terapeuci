const mongoose = require('mongoose');

// Historia przypisania do przelozonego. Pozwala poprawnie rozliczyc okresy
// wsteczne, gdy Przedstawiciel zmienil Dyrektora - patrz specyfikacja, pkt 3.6.
const przypisanieSchema = new mongoose.Schema({
  parent: { type: mongoose.Schema.Types.ObjectId, ref: 'SalesMember', default: null },
  from: { type: Date, default: Date.now },
  to: { type: Date, default: null }
}, { _id: false });

// Czlonek struktury handlowej.
//
// Struktura ze schematu klienta ma dwa poziomy osob:
//   director       (poziom 1) - Dyrektor, przelozony Przedstawicieli
//   representative (poziom 2) - Przedstawiciel, pozyskuje placowki
//
// Poziom 3 (placowki) to osobny model Placowka - nie sa uzytkownikami struktury,
// tylko podmiotami, ktore pozyskuje Przedstawiciel.
//
// Konto logowania (User) jest powiazane referencja, a nie wtopione w ten model -
// dane struktury nie obciazaja konta uzytkownika i mozna je rozwijac niezaleznie.
const salesMemberSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },

  level: {
    type: String,
    enum: ['director', 'representative'],
    required: true
  },

  // Przelozony. Dyrektor ma null. Przedstawiciel MUSI wskazywac Dyrektora -
  // egzekwowane w pre-validate ponizej.
  parent: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SalesMember',
    default: null
  },

  // Indywidualna stawka prowizji Dyrektora od obrotu tego Przedstawiciela.
  // Zakres ze schematu: 0,25% - 0,5%. Trzymamy jako ulamek (0.0025 - 0.005).
  // Dotyczy wylacznie poziomu representative. Konkretna wartosc w przedziale
  // ustala administrator/Dyrektor - patrz specyfikacja, pkt 3.3.
  commissionRate: {
    type: Number,
    default: null,
    min: 0,
    max: 1
  },

  // Status aktywnosci. Wplywa na warunek "min. 3 aktywnych Przedstawicieli"
  // przy prowizji Dyrektora. Definicja "aktywny" - patrz specyfikacja, pkt 3.4.
  isActive: {
    type: Boolean,
    default: true
  },

  assignmentHistory: [przypisanieSchema],

  joinedAt: { type: Date, default: Date.now },
  leftAt: { type: Date, default: null }
}, {
  timestamps: true
});

salesMemberSchema.index({ level: 1 });
salesMemberSchema.index({ parent: 1 });

// Egzekwowanie zaleznosci ze schematu:
//  - Dyrektor nie moze miec przelozonego,
//  - Przedstawiciel musi miec przelozonego, i to Dyrektora (nie innego Przedstawiciela).
salesMemberSchema.pre('validate', async function () {
  if (this.level === 'director') {
    if (this.parent) {
      this.invalidate('parent', 'Dyrektor nie może mieć przełożonego.');
    }
    return;
  }

  // level === 'representative'
  if (!this.parent) {
    this.invalidate('parent', 'Przedstawiciel musi być przypisany do Dyrektora.');
    return;
  }
  // Zapobiega wskazaniu samego siebie jako przelozonego.
  if (this.parent.equals(this._id)) {
    this.invalidate('parent', 'Członek struktury nie może być własnym przełożonym.');
    return;
  }

  const SalesMember = mongoose.model('SalesMember');
  const przelozony = await SalesMember.findById(this.parent).select('level');
  if (!przelozony) {
    this.invalidate('parent', 'Wskazany przełożony nie istnieje.');
  } else if (przelozony.level !== 'director') {
    this.invalidate('parent', 'Przedstawiciel może być przypisany wyłącznie do Dyrektora.');
  }
});

// Pierwsze przypisanie zapisujemy w historii automatycznie przy tworzeniu rekordu.
// Dzieki temu historia jest kompletna niezaleznie od tego, czy Przedstawiciel
// powstal przez panel, import, czy bezposredni zapis - a rozliczenia wsteczne
// zawsze maja od kiedy liczyc.
salesMemberSchema.pre('save', function () {
  if (this.isNew && this.level === 'representative' && this.parent &&
      (!this.assignmentHistory || this.assignmentHistory.length === 0)) {
    this.assignmentHistory = [{ parent: this.parent, from: this.joinedAt || new Date() }];
  }
});

const SalesMember = mongoose.model('SalesMember', salesMemberSchema);

module.exports = SalesMember;
