const mongoose = require('mongoose');

// Umowa/dokument przypisany do konkretnego uzytkownika. Plik lezy na dysku w
// private-uploads/umowy (poza katalogiem serwowanym statycznie); w bazie trzymamy
// tylko metadane i nazwe pliku. Pobranie idzie autoryzowanym endpointem - wlasciciel
// widzi swoje umowy, administrator wszystkie.
const umowaSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  // Czytelny tytul (opcjonalny). Gdy pusty, UI pokaze oryginalna nazwe pliku.
  title: { type: String, trim: true, default: '' },
  originalName: { type: String, required: true },
  // Nazwa pliku na dysku (crypto) - nigdy nie ufamy nazwie od klienta.
  storedName: { type: String, required: true },
  mimeType: { type: String, required: true },
  size: { type: Number, default: 0 },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

module.exports = mongoose.model('Umowa', umowaSchema);
