const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

// Katalog CELOWO poza "uploads", ktory jest serwowany statycznie.
//
// Wczesniej zyciorysy lezaly w uploads/cvs i probowano je chronic osobnym
// montowaniem z autoryzacja. To zabezpieczenie dalo sie obejsc podwojnym
// ukosnikiem: /uploads/cvs/... zwracalo 401, ale /uploads//cvs/... juz 200,
// bo Express dopasowuje prefiks sciezki inaczej niz serwuje pliki.
// Jedyne pewne rozwiazanie to trzymac te pliki poza katalogiem publicznym.
const UPLOAD_DIR = path.join(__dirname, "../private-uploads/cvs");

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    // Nazwa pliku z crypto, nie z Math.random() - katalog CV byl serwowany publicznie,
    // a przewidywalne nazwy pozwalaly odgadnac sciezke do cudzego zyciorysu.
    //
    // Rozszerzenie ustalamy sami na ".pdf" zamiast brac je z nazwy przeslanej przez
    // klienta. Filtr sprawdza wylacznie deklarowany mimetype, wiec plik "x.html"
    // wyslany z naglowkiem application/pdf zapisywal sie jako .html i byl serwowany
    // przez express.static jako strona - czyli trwaly XSS na domenie API.
    const unique = crypto.randomBytes(16).toString("hex");
    cb(null, `cv-${Date.now()}-${unique}.pdf`);
  },
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024, 
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === "application/pdf") {
      cb(null, true);
    } else {
      cb(new Error("Niedozwolony format pliku. Wymagany jest format PDF."), false);
    }
  },
});

const cvUploadMiddleware = (req, res, next) => {
  upload.single("cv")(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          return res.status(400).json({
            success: false,
            message: "Plik CV jest zbyt duży. Maksymalny dopuszczalny rozmiar to 5MB.",
          });
        }
        return res.status(400).json({
          success: false,
          message: `Błąd podczas wysyłania pliku: ${err.message}`,
        });
      }
      return res.status(400).json({
        success: false,
        message: err.message,
      });
    }
    next();
  });
};

module.exports = cvUploadMiddleware;
