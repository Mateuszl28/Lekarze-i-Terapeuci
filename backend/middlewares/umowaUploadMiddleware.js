const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Katalog poza "uploads" (ktory jest serwowany statycznie) - umowy pobiera sie
// wylacznie autoryzowanym endpointem. Analogicznie do CV kandydatow.
const UPLOAD_DIR = path.join(__dirname, '../private-uploads/umowy');

// Dozwolone typy i przypisane im rozszerzenie. Rozszerzenie bierzemy z mimetype,
// NIE z nazwy przeslanej przez klienta - inaczej "x.html" z naglowkiem pdf zapisalby
// sie jako .html (gdyby katalog byl publiczny, bylby to trwaly XSS).
const DOZWOLONE = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx'
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const ext = DOZWOLONE[file.mimetype] || 'bin';
    const unique = crypto.randomBytes(16).toString('hex');
    cb(null, `umowa-${Date.now()}-${unique}.${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB
  fileFilter: (req, file, cb) => {
    if (DOZWOLONE[file.mimetype]) cb(null, true);
    else cb(new Error('Niedozwolony format. Dozwolone: PDF, JPG, PNG, DOC, DOCX.'), false);
  }
});

// Opakowanie z czytelnymi komunikatami bledow (spojnie z cvUploadMiddleware).
module.exports = (req, res, next) => {
  upload.single('plik')(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ success: false, message: 'Plik jest zbyt duży. Maksymalny rozmiar to 15 MB.' });
      }
      return res.status(400).json({ success: false, message: err.message || 'Błąd podczas wysyłania pliku.' });
    }
    next();
  });
};
