const mongoose = require('mongoose');

// Historia przypisania placowki do Przedstawiciela. Placowka moze przejsc od
// jednego Przedstawiciela do innego (specyfikacja, pkt 3.6) - do rozliczen
// wstecznych potrzebujemy wiedziec, kto ja obslugiwal w danym okresie.
const przypisaniePlacowkiSchema = new mongoose.Schema({
  representative: { type: mongoose.Schema.Types.ObjectId, ref: 'SalesMember', default: null },
  from: { type: Date, default: Date.now },
  to: { type: Date, default: null }
}, { _id: false });

// Krotka notatka handlowa przy firmie - np. ustalenia po rozmowie z klientem.
// Trzymamy autora i date, bo notatka bez podpisu jest bezwartosciowa przy
// przekazywaniu klienta miedzy handlowcami. _id wlaczone, zeby dalo sie usunac
// pojedynczy wpis.
const notatkaSchema = new mongoose.Schema({
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, required: true, trim: true, maxlength: 2000 },
  createdAt: { type: Date, default: Date.now }
});

// Placowka - poziom 3 struktury. Partner handlowy: apteka, stacja benzynowa,
// sklep, firma lub przychodnia. Pozyskiwana przez Przedstawiciela (poziom 2),
// otrzymuje 5% prowizji od wlasnego obrotu netto.
//
// Model obsluguje dwa poziomy zagniezdzenia: firma glowna (parent === null)
// i jej oddzialy (parent -> firma glowna). Glebszego drzewa celowo nie
// dopuszczamy - patrz pre('validate').
const placowkaSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },

  type: {
    type: String,
    enum: ['apteka', 'stacja', 'sklep', 'firma', 'przychodnia'],
    required: true
  },

  nip: { type: String, trim: true, default: null },
  address: { type: String, trim: true, default: null },

  // Oddzial wskazuje firme glowna. null = to jest firma glowna.
  parent: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Placowka',
    default: null
  },

  // Dane kontaktowe - potrzebne handlowcowi przy obsludze klienta.
  contactPerson: { type: String, trim: true, default: null },
  email: { type: String, trim: true, lowercase: true, default: null },
  phone: { type: String, trim: true, default: null },

  notes: [notatkaSchema],

  // Przedstawiciel, ktory obsluguje placowke (biezace przypisanie).
  // Musi wskazywac czlonka struktury o poziomie representative - egzekwowane nizej.
  // Wymagany tylko dla firmy glownej; oddzial dziedziczy handlowca po rodzicu.
  // Opcjonalne: placowka zarejestrowana samodzielnie (z formularza rejestracji)
  // nie ma jeszcze handlowca - admin przypisuje go przy zatwierdzeniu. Placowki
  // dodawane przez admina/handlowca nadal wskazuja przedstawiciela (waliduje to nizej).
  acquiredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'SalesMember',
    default: null
  },

  // Stawka prowizji placowki od wlasnego obrotu netto. Ze schematu: 5%.
  // Ulamek: 0.05. Konfigurowalna na wypadek indywidualnych ustalen.
  commissionRate: {
    type: Number,
    default: 0.05,
    min: 0,
    max: 1
  },

  assignmentHistory: [przypisaniePlacowkiSchema],

  isActive: {
    type: Boolean,
    default: true
  },

  // Zatwierdzenie przez administratora. Firme/placowke dodana przez handlowca
  // trzeba zaakceptowac (approved:false do czasu decyzji admina). Rekordy dodane
  // przez admina powstaja od razu zatwierdzone. Domyslnie true, zeby istniejace
  // firmy (sprzed wdrozenia) dzialaly bez zmian.
  approved: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

placowkaSchema.index({ acquiredBy: 1 });
placowkaSchema.index({ type: 1 });
placowkaSchema.index({ parent: 1 });

// Placowke moze obslugiwac wylacznie Przedstawiciel (poziom 2), nie Dyrektor
// i nie inna placowka.
placowkaSchema.pre('validate', async function () {
  if (this.acquiredBy) {
    const SalesMember = mongoose.model('SalesMember');
    const czlonek = await SalesMember.findById(this.acquiredBy).select('level');
    if (!czlonek) {
      this.invalidate('acquiredBy', 'Wskazany przedstawiciel nie istnieje.');
    } else if (czlonek.level !== 'representative') {
      this.invalidate('acquiredBy', 'Placówkę może obsługiwać wyłącznie Przedstawiciel (poziom 2).');
    }
  }

  if (!this.parent) return;

  // Oddzial nie moze wskazywac sam siebie ani innego oddzialu - dopuszczamy
  // wylacznie plaska strukture firma -> oddzialy. Glebsze drzewo psuloby
  // zliczanie oddzialow i konsultacji (wymagaloby rekurencji w agregacjach).
  if (this.parent.equals(this._id)) {
    this.invalidate('parent', 'Oddział nie może być własną firmą nadrzędną.');
    return;
  }

  const Placowka = mongoose.model('Placowka');
  const rodzic = await Placowka.findById(this.parent).select('parent');
  if (!rodzic) {
    this.invalidate('parent', 'Wskazana firma nadrzędna nie istnieje.');
  } else if (rodzic.parent) {
    this.invalidate('parent', 'Oddział można przypisać wyłącznie do firmy głównej, nie do innego oddziału.');
  }
});

// Pierwsze przypisanie zapisujemy automatycznie, tak samo jak w SalesMember.
// Warunek na pustej historii sprawia, ze hook nie dubluje wpisu tam, gdzie
// kontroler zasiewa ja jawnie (salesStructureController.createPlacowka).
placowkaSchema.pre('save', function () {
  if (this.isNew && this.acquiredBy &&
      (!this.assignmentHistory || this.assignmentHistory.length === 0)) {
    this.assignmentHistory = [{ representative: this.acquiredBy, from: new Date() }];
  }
});

const Placowka = mongoose.model('Placowka', placowkaSchema);

module.exports = Placowka;
