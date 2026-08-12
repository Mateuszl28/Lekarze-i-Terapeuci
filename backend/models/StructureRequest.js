const mongoose = require('mongoose');

// Wniosek o dodanie elementu struktury handlowej, zlozony przez Dyrektora.
// Dyrektor NIE tworzy od razu - jego dodanie wymaga zatwierdzenia przez administratora.
// Administrator tworzy bezposrednio (bez wniosku).
const structureRequestSchema = new mongoose.Schema({
  // 'member' = dyrektor/przedstawiciel (konto + SalesMember); 'placowka' = partner.
  kind: {
    type: String,
    enum: ['member', 'placowka'],
    required: true
  },

  // Dane wniosku (payload formularza). Dla 'member' haslo trzymamy JUZ ZAHASZOWANE
  // (passwordHash) - nigdy jawnie. Uzywane przy zatwierdzeniu do zalozenia konta.
  data: {
    type: mongoose.Schema.Types.Mixed,
    default: {}
  },

  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  requestedByName: { type: String, default: '' },

  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending',
    index: true
  },

  processedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  processedAt: { type: Date, default: null },
  note: { type: String, default: null }
}, { timestamps: true });

module.exports = mongoose.model('StructureRequest', structureRequestSchema);
