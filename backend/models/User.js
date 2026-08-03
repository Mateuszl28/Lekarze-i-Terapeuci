const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  firstName: {
    type: String,
    required: true,
    trim: true,
    minlength: 3,
    maxlength: 20
  },
  lastName: {
    type: String,
    required: true,
    trim: true,
    minlength: 3,
    maxlength: 20
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  phone: {
    type: String,
    trim: true,
    maxlength: 15
  },
  password: {
    type: String,
    required: true,
    minlength: 6
  },
  // 'sales' - handlowiec. Widzi transakcje, statusy platnosci i kody rabatowe,
  // ale NIE ma dostepu do danych medycznych pacjentow (rozpoznania, wywiad, ICD-10).
  // Bez tej roli jedynym sposobem na dostep do panelu bylo nadanie uprawnien
  // administratora, co oznaczaloby wglad w pelna dokumentacje medyczna.
  role: {
    type: String,
    enum: ['administrator', 'sales', 'doctor', 'user'],
    default: 'user'
  },
  refreshToken: {
    type: String,
    select: false
  },

  // --- Program polecen (afiliacyjny, punktowy) ---
  // Unikalny kod polecajacy uzytkownika. `sparse`, bo starsze konta powstaly przed
  // wdrozeniem programu i kod dostaja leniwie (przy pierwszym wejsciu w panel polecen).
  referralCode: {
    type: String,
    unique: true,
    sparse: true,
    uppercase: true,
    trim: true
  },
  // Kto polecil tego uzytkownika. Ustawiane raz, przy rejestracji z kodem polecajacym.
  referredBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  // Handlowiec, ktory pozyskal tego klienta - ustalany z kodu podanego przy
  // rejestracji. To co innego niz `referredBy` powyzej:
  //   referredBy    - program polecen miedzy pacjentami (procent od zamowien w punktach),
  //   salesReferrer - handlowiec ze struktury sprzedazowej (obrot i prowizja).
  // Osoba moze miec jedno, drugie, albo oba naraz.
  salesReferrer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  // Kod handlowca uzyty przy rejestracji. Podstawia sie automatycznie przy kazdym
  // zamowieniu tej osoby, wiec nie musi go pamietac i przepisywac recznie.
  salesDiscountCode: {
    type: String,
    default: null,
    uppercase: true,
    trim: true
  },
  salesReferredAt: {
    type: Date,
    default: null
  },

  // Saldo punktow (cache - zrodlem prawdy jest kolekcja PointsTransaction).
  points: {
    type: Number,
    default: 0,
    min: 0
  },

  createdAt: {
    type: Date,
    default: Date.now
  }
});

userSchema.statics.hashPassword = async function(password) {
  const salt = await bcrypt.genSalt(10);
  return await bcrypt.hash(password, salt);
};

// Alfabet bez znakow mylacych (0/O, 1/I), zeby kod dalo sie bez bledu przepisac
// z linku czy podac przez telefon.
const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Prefiks kodu zaproszenia/polecajacego - kod ma zaczynac sie od nazwy marki.
const REF_PREFIX = 'LEKARZE';

// Losowy ciag z bezpiecznego alfabetu (bez prefiksu, bez kontroli unikalnosci).
userSchema.statics.randomCode = function (len = 6) {
  const crypto = require('crypto');
  const bajty = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += REF_ALPHABET[bajty[i] % REF_ALPHABET.length];
  return s;
};

// Unikalny kod zaproszenia w formacie LEKARZE + 5 znakow, np. LEKARZE7K9MP.
userSchema.statics.generateUniqueReferralCode = async function () {
  for (let proba = 0; proba < 12; proba++) {
    const kod = REF_PREFIX + this.randomCode(5);
    if (!(await this.exists({ referralCode: kod }))) return kod;
  }
  throw new Error('Nie udało się wygenerować unikalnego kodu polecającego');
};

// Nowe konta dostaja kod polecajacy od razu. Starsze - leniwie (patrz affiliateService).
userSchema.pre('save', async function () {
  if (this.isNew && !this.referralCode) {
    this.referralCode = await this.constructor.generateUniqueReferralCode();
  }
});

userSchema.methods.comparePassword = async function(candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.toJSON = function() {
  const user = this.toObject();
  delete user.password;
  return user;
};

const User = mongoose.model('User', userSchema);

module.exports = User;