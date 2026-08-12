const mongoose = require('mongoose');

const medicineSchema = new mongoose.Schema({
  medicineId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'ReceptomatProduct',
    required: true
  },
  medicineName: {
    type: String,
    required: false,
    default: ''
  },
  quantity: {
    type: Number,
    required: true,
    min: 1
  },
  dosage: {
    type: String,
    required: false,
    default: ''
  }
}, { _id: false });

const patientSubmissionSchema = new mongoose.Schema({
  // Czytelny numer zamowienia w formacie LT-2026-000123, nadawany automatycznie.
  // Wczesniej wszedzie uzywane bylo surowe ObjectId, ktorego pacjent nie jest
  // w stanie podyktowac przez telefon ani odszukac w mailu.
  orderNumber: {
    type: String,
    unique: true,
    index: true
  },

  submissionType: {
    type: String,
    enum: ['prescription', 'medical_leave', 'consultation', 'treatment_continuation'],
    default: 'prescription'
  },
  serviceType: {
    type: String,
    default: null
  },
  medicines: [medicineSchema],

  encryptedData: {
    type: mongoose.Schema.Types.Mixed,
    required: true
  },

   encryptedMedicalInfo: {
     type: mongoose.Schema.Types.Mixed,
     default: null
   },

   appointmentDate: {
     type: Date,
     default: null
   },
   appointmentTime: {
     type: String,
     default: null
   },
   consultationMethod: {
     type: String,
     enum: ['video', 'audio', null],
     default: null
   },

  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },

  status: {
    type: String,
    enum: ['pending', 'reviewed', 'completed', 'cancelled'],
    default: 'pending'
  },

  isRead: {
    type: Boolean,
    default: false
  },

  assignedAdminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },

  assignedAt: {
    type: Date,
    default: null
  },
  specialization: {
    type: String,
    default: null
  },
  referralToPool: {
    type: Boolean,
    default: false
  },
  pooledAt: {
    type: Date,
    default: null
  },

  // Znacznik pilnej eskalacji do administratora: ustawiany, gdy przypisany lekarz
  // nie zareagowal na zgloszenie w wyznaczonym czasie. Zapobiega ponownemu
  // wysylaniu tego samego alertu przy kazdym przebiegu monitora.
  adminEscalatedAt: {
    type: Date,
    default: null
  },

  adminNotes: {
    type: String,
    default: null
  },

  ipAddress: {
    type: String,
    default: null
  },

  // Cykl zycia platnosci. Kolejnosc odpowiada naturalnemu przeplywowi:
  // created -> pending -> paid | failed | abandoned | expired -> refunded
  //
  // created   - zgloszenie zapisane, sesja platnosci jeszcze nie utworzona
  // pending   - klient zostal przekierowany do bramki, czekamy na wynik
  // paid      - platnosc potwierdzona przez webhook bramki (jedyne zrodlo prawdy)
  // failed    - bramka odrzucila platnosc
  // abandoned - klient wrocil przez cancel_url albo porzucil sesje
  // expired   - sesja platnosci wygasla bez rozstrzygniecia
  // refunded  - srodki zwrocone
  paymentStatus: {
    type: String,
    enum: ['created', 'pending', 'paid', 'failed', 'abandoned', 'expired', 'refunded'],
    default: 'created',
    index: true
  },
  paymentIntentId: {
    type: String,
    default: null
  },
  // Identyfikator sesji Checkout - wczesniej byl tylko zwracany do klienta i gubiony,
  // przez co nie dalo sie zrekoncyliowac zamowienia z bramka po fakcie.
  paymentSessionId: {
    type: String,
    default: null,
    index: true
  },
  paymentProvider: {
    type: String,
    enum: ['stripe', 'payu', 'p24', null],
    default: null
  },
  // Identyfikator zamowienia po stronie PayU. Odpowiednik paymentIntentId ze
  // Stripe - potrzebny do rekoncyliacji i do zlecenia zwrotu. Powiadomienia PayU
  // wyszukujemy po extOrderId (naszym _id), wiec to pole jest zapisem zwrotnym.
  payuOrderId: {
    type: String,
    default: null,
    index: true
  },
  // Kwoty trzymamy w groszach, zawsze wyliczone po stronie serwera.
  baseAmount: {
    type: Number,
    default: null
  },
  discountAmount: {
    type: Number,
    default: 0
  },
  finalAmount: {
    type: Number,
    default: null
  },
  discountCode: {
    type: String,
    default: null
  },
  // Odroznia ruch testowy od produkcyjnego - bramka podaje to w kazdym zdarzeniu,
  // wczesniej ta informacja byla odrzucana i transakcje testowe mieszaly sie z realnymi.
  isTestTransaction: {
    type: Boolean,
    default: false,
    index: true
  },
  paidAt: {
    type: Date,
    default: null
  },
  paymentFailureReason: {
    type: String,
    default: null
  },
  lastPaymentAttemptAt: {
    type: Date,
    default: null
  },

  // Znaczniki wyslanych przypomnien o platnosci (services/reminderService.js).
  // Kazdy etap ma wlasne pole, bo to ONO - a nie okno czasowe - decyduje o tym,
  // czy przypomnienie juz poszlo. Dzieki temu restart procesu ani dwa rownolegle
  // przebiegi harmonogramu nie moga wyslac tej samej wiadomosci drugi raz.
  paymentRemindersSentAt: {
    retry: { type: Date, default: null },
    help: { type: Date, default: null },
    final: { type: Date, default: null }
  },

  submittedAt: {
    type: Date,
    default: Date.now
  },
  reviewedAt: {
    type: Date,
    default: null
  },

  proassistPatientId: {
    type: String,
    default: null
  },
  proassistEdmId: {
    type: String,
    default: null
  },
  proassistVisitId: {
    type: String,
    default: null
  },

  // Stan wysylki zgloszenia do ProAssist. Wczesniej nieudana wysylka konczyla sie
  // wpisem w logu i niczym wiecej - wizyta nie powstawala w ProAssist, nikt sie o
  // tym nie dowiadywal, a system nie ponawial proby. To pole jest zrodlem prawdy
  // dla ponowien (services/proassistRetryService.js) i dla panelu.
  //
  //   not_required - zgloszenie jeszcze nieoplacone, nie ma czego wysylac
  //   pending      - czeka na wysylke lub kolejna probe
  //   synced       - wizyta istnieje w ProAssist (proassistVisitId ustawione)
  //   failed       - wyczerpano proby, wymaga reakcji obslugi
  proassistSync: {
    status: {
      type: String,
      enum: ['not_required', 'pending', 'synced', 'failed'],
      default: 'not_required'
    },
    attempts: { type: Number, default: 0 },
    lastAttemptAt: { type: Date, default: null },
    nextAttemptAt: { type: Date, default: null },
    lastError: { type: String, default: null },
    syncedAt: { type: Date, default: null }
  }
}, {
  timestamps: true
});

// Numer zamowienia nadajemy przed pierwszym zapisem. Rocznik w numerze pozwala
// resetowac sekwencje co rok bez ryzyka kolizji.
// Hook jest asynchroniczny i NIE przyjmuje `next` - w Mongoose 9 middleware
// zadeklarowane jako `async` sygnalizuje zakonczenie przez zwrocona obietnice,
// a `next` jest wtedy undefined. Blad rzucony tutaj przerywa zapis.
patientSubmissionSchema.pre('save', async function () {
  if (this.orderNumber) return;
  const Counter = require('./Counter');
  const year = new Date().getFullYear();
  const seq = await Counter.next(`submission:${year}`);
  this.orderNumber = `LT-${year}-${String(seq).padStart(6, '0')}`;
});

patientSubmissionSchema.index({ status: 1, submittedAt: -1 });
// Widok transakcji w panelu: filtrowanie po statusie platnosci i dacie.
patientSubmissionSchema.index({ paymentStatus: 1, submittedAt: -1 });
patientSubmissionSchema.index({ isTestTransaction: 1, paymentStatus: 1, submittedAt: -1 });
patientSubmissionSchema.index({ assignedAdminId: 1 });
patientSubmissionSchema.index({ appointmentDate: 1 });
patientSubmissionSchema.index({ appointmentDate: 1, appointmentTime: 1 });
patientSubmissionSchema.index({ referralToPool: 1, status: 1 });
patientSubmissionSchema.index({ specialization: 1 });
// Kolejka ponowien wysylki do ProAssist - wybor zgloszen czekajacych na probe.
patientSubmissionSchema.index({ 'proassistSync.status': 1, 'proassistSync.nextAttemptAt': 1 });

const PatientSubmission = mongoose.model('PatientSubmission', patientSubmissionSchema);

module.exports = PatientSubmission;