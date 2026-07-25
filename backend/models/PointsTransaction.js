const mongoose = require('mongoose');

// Ksiega punktow programu polecen (afiliacyjnego). Kazda zmiana salda uzytkownika
// to osobny wpis - saldo w `User.points` jest tylko szybkim cache, a zrodlem prawdy
// jest ta ksiega. Dzieki temu mamy pelna historie "skad punkty" i "na co wydane",
// mozliwa do wyswietlenia uzytkownikowi i do audytu.
const pointsTransactionSchema = new mongoose.Schema({
  // Wlasciciel punktow (polecajacy przy zarobku, wykorzystujacy przy wydaniu).
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },

  // Dodatnia liczba = naliczenie, ujemna = wykorzystanie.
  delta: {
    type: Number,
    required: true
  },

  // Saldo PO zaksiegowaniu tego wpisu - ulatwia odtworzenie historii bez sumowania.
  balanceAfter: {
    type: Number,
    required: true
  },

  type: {
    type: String,
    enum: ['earn_referral', 'redeem', 'adjust'],
    required: true
  },

  // Przy naliczeniu za polecenie: zamowienie, ktore je wygenerowalo, oraz polecony pacjent.
  submission: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PatientSubmission',
    default: null
  },
  referredUser: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },

  // Przy wykorzystaniu: kod rabatowy wygenerowany z punktow.
  discountCode: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'DiscountCode',
    default: null
  },

  note: { type: String, trim: true, default: null }
}, {
  timestamps: true
});

pointsTransactionSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('PointsTransaction', pointsTransactionSchema);
