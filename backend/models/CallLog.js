const mongoose = require('mongoose');

// Rejestr polaczen zestawianych przez platforme (SuperVoIP, click-to-call).
//
// Realizuje wprost wymog klienta: mozliwosc zweryfikowania, ze prywatne numery
// lekarzy sa maskowane. Zapisujemy WYLACZNIE metadane polaczenia - kto, kiedy,
// z jakiego zgloszenia, jaki numer byl prezentowany i jaki status. NIE zapisujemy
// tresci rozmowy ani samych numerow prywatnych w postaci jawnej.
const callLogSchema = new mongoose.Schema({
  submission: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PatientSubmission',
    default: null
  },

  // Lekarz, ktory zainicjowal polaczenie.
  doctor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },

  // Identyfikator polaczenia zwrocony przez SuperVoIP - do korelacji i rozlaczania.
  callId: {
    type: String,
    default: null,
    index: true
  },

  // Numer prezentowany obu stronom. Zapisany, bo to on jest dowodem, ze
  // maskowanie zadzialalo (powinien to byc numer placowki, nie prywatny).
  presentationNumber: {
    type: String,
    default: null
  },

  status: {
    type: String,
    enum: ['initiated', 'failed'],
    default: 'initiated'
  },

  // Powod niepowodzenia (gdy status = failed). Bez wrazliwych szczegolow.
  failureReason: {
    type: String,
    default: null
  }
}, {
  timestamps: true
});

callLogSchema.index({ doctor: 1, createdAt: -1 });
callLogSchema.index({ submission: 1, createdAt: -1 });

const CallLog = mongoose.model('CallLog', callLogSchema);

module.exports = CallLog;
