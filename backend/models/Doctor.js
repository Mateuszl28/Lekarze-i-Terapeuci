const mongoose = require('mongoose');

const scheduleSlotSchema = new mongoose.Schema({
  dayOfWeek: { type: Number, required: true, min: 0, max: 6 }, 
  startTime: { type: String, required: true }, 
  endTime: { type: String, required: true }, 
}, { _id: false });

const doctorSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
  },
  specializations: {
    type: [String],
    required: true,
    default: ['Ogólna'],
    validate: {
      validator: (arr) => arr.length > 0,
      message: 'At least one specialization is required',
    },
  },
  availabilityType: {
    type: String,
    enum: ['scheduled', '24/7'],
    default: '24/7',
  },
  schedule: {
    type: [scheduleSlotSchema],
    default: [],
  },
  maxActivePatients: {
    type: Number,
    default: 5,
    min: 1,
    max: 20,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  // Status "jestem dostepny" ustawiany przez samego lekarza (Online/Offline w panelu).
  // Rozny od isActive (flaga administratora). Offline = lekarz chwilowo nie przyjmuje.
  isOnline: {
    type: Boolean,
    default: true,
  },
  bio: {
    type: String,
    default: '',
  },
  proassistId: {
    type: String,
    default: null,
  },
  proassistVenueId: {
    type: Number,
    default: null,
  },

  // Firma/placowka, do ktorej przypisany jest lekarz. Zrodlo licznika
  // "liczba lekarzy" na liscie partnerow. null = lekarz nieprzypisany.
  placowka: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Placowka',
    default: null,
    index: true,
  },

  // Prywatny numer lekarza uzywany przy zestawianiu polaczenia z pacjentem
  // (SuperVoIP, click-to-call). Szyfrowany tak jak dane pacjentow - numery
  // lekarzy nie moga lezec jawnie (ustalenie z audytu). Odczyt tylko na potrzeby
  // wywolania bramki telefonicznej, nigdy nie zwracany do przegladarki.
  voipPhoneEncrypted: {
    type: String,
    default: null,
  },
}, { timestamps: true });

doctorSchema.index({ specializations: 1, isActive: 1 });
doctorSchema.index({ availabilityType: 1 });

doctorSchema.methods.isWithinScheduledHours = function () {
  if (this.availabilityType === '24/7') return true;
  if (!this.schedule || this.schedule.length === 0) return false;

  const now = new Date();
  const dayOfWeek = now.getDay(); 
  const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  return this.schedule.some(
    (slot) =>
      slot.dayOfWeek === dayOfWeek &&
      currentTime >= slot.startTime &&
      currentTime <= slot.endTime
  );
};

doctorSchema.methods.isAvailableAt = function (date) {
  if (this.availabilityType === '24/7') return true;
  if (!this.schedule || this.schedule.length === 0) return false;

  const d = new Date(date);
  const dayOfWeek = d.getDay();
  const timeStr = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  return this.schedule.some(
    (slot) =>
      slot.dayOfWeek === dayOfWeek &&
      timeStr >= slot.startTime &&
      timeStr <= slot.endTime
  );
};

const Doctor = mongoose.model('Doctor', doctorSchema);
module.exports = Doctor;