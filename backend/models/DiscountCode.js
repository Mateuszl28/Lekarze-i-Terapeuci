const mongoose = require('mongoose');

// Pojedyncze wykorzystanie kodu. Trzymamy historie, zeby dalo sie odpowiedziec
// na pytanie "kto i kiedy uzyl tego kodu" - wczesniej istnial tylko licznik.
const redemptionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  email: { type: String, default: null },
  submission: { type: mongoose.Schema.Types.ObjectId, ref: 'PatientSubmission', default: null },
  amountOff: { type: Number, default: 0 },
  redeemedAt: { type: Date, default: Date.now }
}, { _id: false });

const discountCodeSchema = new mongoose.Schema({
  code: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    trim: true,
  },
  type: {
    type: String,
    enum: ['percentage', 'amount'],
    required: true,
  },
  // Dla 'percentage' - wartosc procentowa 1-100.
  // Dla 'amount'    - kwota w GROSZACH (wczesniej zlotowki, co przy wartosciach
  //                   ulamkowych dawalo nieparzyste grosze i odrzucenie przez bramke).
  value: {
    type: Number,
    required: true,
    min: 0,
    validate: {
      validator: function (v) {
        if (this.type === 'percentage') return v > 0 && v <= 100;
        return Number.isInteger(v) && v > 0;
      },
      message: props =>
        `Nieprawidłowa wartość rabatu: ${props.value}. ` +
        `Dla rabatu procentowego dozwolony zakres to 1-100, dla kwotowego - dodatnia liczba groszy.`
    }
  },

  // Handlowiec, do ktorego NALEZY kod.
  //
  // Uwaga na roznice wzgledem `assignedToUser` ponizej - to dwie rozne rzeczy,
  // wczesniej mylone, bo istnialo tylko to drugie pole:
  //
  //   salesOwner     - CZYJ jest kod: kto widzi go w swoim panelu i komu liczy sie
  //                    obrot z zamowien nim oplaconych. NIE ogranicza, kto moze go uzyc.
  //   assignedToUser - KTO moze go uzyc (rabat imienny). Ogranicza wykorzystanie
  //                    do jednej osoby.
  //
  // Bez tego rozdzielenia administrator nie mial jak wydac handlowcowi kodu do
  // rozdawania klientom: przypisanie imienne blokowalo kod dla wszystkich poza
  // handlowcem, a brak przypisania sprawial, ze handlowiec nie widzial kodu u siebie.
  salesOwner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },

  // Rabat przypisany do konkretnej osoby. Puste = kod otwarty dla wszystkich.
  assignedToUser: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  assignedToEmail: {
    type: String,
    default: null,
    lowercase: true,
    trim: true,
    index: true
  },

  // single         - kod dziala raz, globalnie
  // multi          - kod wielokrotnego uzytku (do maxUses albo bez limitu)
  // per_user_single - kazdy uzytkownik moze uzyc raz
  usageType: {
    type: String,
    enum: ['single', 'multi', 'per_user_single'],
    default: 'multi'
  },

  usageCount: {
    type: Number,
    default: 0,
  },
  // null = bez limitu. Uwaga: wszedzie uzywamy `?? null`, nie `|| null`,
  // bo 0 jest wartoscia falsy i wczesniej zamienialo limit na "bez limitu".
  maxUses: {
    type: Number,
    default: null,
  },

  validFrom: {
    type: Date,
    default: Date.now
  },
  validUntil: {
    type: Date,
    default: null
  },

  // Gorny limit rabatu kwotowego wynikajacego z procentu - zabezpiecza przed
  // przypadkowym rozdaniem duzych upustow na drogich uslugach.
  maxDiscountAmount: {
    type: Number,
    default: null
  },
  minOrderAmount: {
    type: Number,
    default: 0
  },

  redemptions: [redemptionSchema],

  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },

  // Firma (placowka), dla ktorej wydano kod. To jedyne powiazanie zamowienia
  // z partnerem: PatientSubmission zapisuje uzyty `discountCode`, wiec przez
  // kod liczymy obrot i liczbe konsultacji na firme - bez zmiany modelu zgloszen.
  placowka: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Placowka',
    default: null,
    index: true
  },

  isActive: {
    type: Boolean,
    default: true,
  },

  // Zatwierdzenie przez administratora. Kody tworzone przez handlowca sa domyslnie
  // niezatwierdzone (approved:false) i nie dzialaja w checkoutcie do czasu akceptacji
  // przez admina. Kody admina powstaja od razu zatwierdzone. Domyslnie true, zeby
  // istniejace kody (sprzed wdrozenia) dzialaly bez zmian.
  approved: {
    type: Boolean,
    default: true,
  },

  // Kody dla influencerow. Gdy influencerName jest ustawione, kod nalezy do
  // influencera i pojawia sie w osobnej zakladce "Influencerzy" (nie w zwyklej
  // liscie kodow). commissionRate to prowizja influencera (ulamek, np. 0.15 = 15%)
  // liczona od obrotu z jego kodu. Sam kod dziala w kasie jak zwykly kod procentowy.
  influencerName: {
    type: String,
    trim: true,
    default: null,
    index: true
  },
  commissionRate: {
    type: Number,
    default: null,
    min: 0,
    max: 1
  }
}, {
  timestamps: true
});

// `unique: true` na polu `code` tworzy juz indeks - osobny index({code:1}) byl duplikatem.
discountCodeSchema.index({ assignedToUser: 1, code: 1 });

const DiscountCode = mongoose.model('DiscountCode', discountCodeSchema);

module.exports = DiscountCode;
