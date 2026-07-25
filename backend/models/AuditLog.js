const mongoose = require('mongoose');

// Pojedyncza zmiana pola. `from`/`to` sa Mixed, bo logujemy rozne typy
// (string, liczba, ObjectId, bool). Wartosci pol wrazliwych nigdy tu nie
// trafiaja - odsiewa je denylista w services/auditService.js.
const zmianaSchema = new mongoose.Schema({
  field: { type: String, required: true },
  from: { type: mongoose.Schema.Types.Mixed, default: null },
  to: { type: mongoose.Schema.Types.Mixed, default: null }
}, { _id: false });

// Historia aktywnosci - kto i kiedy dodal lub zmienil dane w systemie.
//
// Zalozenie: log musi byc czytelny takze wtedy, gdy encja albo konto autora
// zostana usuniete. Dlatego obok referencji trzymamy migawki tekstowe
// (actorEmail, entityLabel) - sama referencja po usunieciu daje pusty populate
// i wpis staje sie bezuzyteczny.
const auditLogSchema = new mongoose.Schema({
  actor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  // Migawki z chwili zdarzenia - patrz komentarz wyzej.
  actorEmail: { type: String, default: null },
  actorRole: { type: String, default: null },

  action: {
    type: String,
    enum: ['create', 'update', 'delete', 'assign', 'reassign', 'status_change', 'login', 'note_add', 'note_delete', 'upload'],
    required: true
  },

  entityType: {
    type: String,
    enum: ['Placowka', 'DiscountCode', 'Doctor', 'PatientSubmission', 'SalesMember', 'User', 'Umowa'],
    required: true
  },
  entityId: {
    type: mongoose.Schema.Types.ObjectId,
    default: null
  },
  // Czytelna etykieta encji z chwili zdarzenia, np. nazwa firmy albo numer
  // zamowienia. Pozwala wyswietlic historie bez dociagania encji.
  entityLabel: { type: String, default: null },

  changes: [zmianaSchema],

  ipAddress: { type: String, default: null }
}, {
  timestamps: true
});

// Glowny widok to "ostatnia aktywnosc" - malejaco po dacie.
auditLogSchema.index({ createdAt: -1 });
// Historia konkretnej encji (np. karta firmy).
auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
// Filtr "co robil dany uzytkownik".
auditLogSchema.index({ actor: 1, createdAt: -1 });

const AuditLog = mongoose.model('AuditLog', auditLogSchema);

module.exports = AuditLog;
