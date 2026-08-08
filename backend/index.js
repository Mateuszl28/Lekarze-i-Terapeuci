require('dotenv').config();

// Kontrola sekretow przed czymkolwiek innym - brak klucza ma zatrzymac start,
// a nie ujawnic sie dopiero przy pierwszym zadaniu pacjenta.
require('./config/secrets').assertSecrets();

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const http = require('http');
const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const path = require('path');

const uploadRouter = require('./routes/upload');
const authRouter = require('./routes/auth');
const patientRouter = require('./routes/patient');
const doctorRouter = require('./routes/doctor');
const paymentRouter = require('./routes/payment');
const contactRouter = require('./routes/contact');
const discountRouter = require('./routes/discount');
const salesStructureRouter = require('./routes/salesStructure');
const affiliateRouter = require('./routes/affiliate');
const skierowaniaRouter = require('./routes/skierowania');
const jednostkiRouter = require('./routes/jednostki');
const companiesRouter = require('./routes/companies');
const activityRouter = require('./routes/activity');
const dashboardRouter = require('./routes/dashboard');
const voipRouter = require('./routes/voip');
const umowyRouter = require('./routes/umowy');
const influencersRouter = require('./routes/influencers');

const app = express();
const server = http.createServer(app);

const JWT_SECRET = process.env.JWT_SECRET;

const io = new Server(server, {
  cors: {
    origin: ['http://localhost:3000', 'http://localhost:3001', 'https://lekarzeiterapeuci.pl'],
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

const {
  authLimiter, discountLimiter, publicFormLimiter, globalLimiter,
  securityHeaders, sanitizeInput
} = require('./middlewares/security');

// Aplikacja stoi za odwrotnym posrednikiem (Dokploy). Bez tego req.ip wskazuje
// na posrednika - limity zadan dotyczylyby wszystkich uzytkownikow lacznie,
// a ciasteczko z flaga secure moglo dzialac niepoprawnie.
app.set('trust proxy', 1);

app.use(securityHeaders);

app.use(cors({
  origin: [
    'http://localhost:3000',
    'http://localhost:3001',
    'https://lekarzeiterapeuci.pl',
    'https://www.lekarzeiterapeuci.pl',
    process.env.FRONTEND_URL
  ].filter(Boolean),
  credentials: true,
}));
app.use(cookieParser());

// Webhook bramki musi dostac nieprzetworzona tresc zadania - weryfikacja podpisu
// liczona jest z dokladnych bajtow. Dlatego jest przed express.json().
const paymentController = require('./controllers/paymentController');
app.post('/api/payments/webhook', express.raw({ type: 'application/json' }), paymentController.handleWebhook);

// To samo dotyczy powiadomien PayU: podpis liczony jest z surowych bajtow tresci,
// wiec trasa musi byc przed express.json(). PayU wysyla je jako application/json.
app.post('/api/payments/payu/notify', express.raw({ type: '*/*' }), paymentController.handlePayuNotify);

// Ograniczenie rozmiaru tresci - domyslne 100 kB Express jest tu wystarczajace,
// ale ustawiamy jawnie, zeby zmiana biblioteki tego nie zmienila po cichu.
app.use(express.json({ limit: '200kb' }));
app.use(express.urlencoded({ extended: true, limit: '200kb' }));

// Usuwanie operatorow zapytan z danych wejsciowych. Po parserach tresci,
// przed trasami.
app.use(sanitizeInput);

app.use('/api', globalLimiter);

mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/receptomat', {
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000
}).catch(err => {
  console.error('Failed to connect to MongoDB on startup:', err);
});

mongoose.connection.on('connected', () => {
  console.log('Connected to MongoDB');

  const proassistSyncService = require('./services/proassistSyncService');
  setTimeout(() => {
    proassistSyncService.syncDoctorSchedules().catch(err => console.error('Initial sync error:', err));
  }, 5000);

  setInterval(() => {
    proassistSyncService.syncDoctorSchedules().catch(err => console.error('Interval sync error:', err));
  }, 3600000);

  // Przypomnienia o nieoplaconych zamowieniach. Startuja dopiero po polaczeniu z baza,
  // bo pierwszy przebieg od razu odpytuje kolekcje zgloszen. Bez skonfigurowanej poczty
  // nie ma czym wysylac, wiec harmonogram sie nie uruchamia.
  if (process.env.EMAIL_USER) {
    require('./services/reminderService').start();
  } else {
    console.warn('Payment reminders disabled: EMAIL_USER is not configured');
  }

  // Monitor braku reakcji lekarza -> pilne powiadomienie do administratora.
  require('./services/escalationService').start(app);

  // Ponowienia wysylki wizyt do ProAssist. Startuje zawsze - takze bez kluczy API,
  // bo wtedy zgloszenia maja sie odkladac w kolejce, a nie ginac.
  require('./services/proassistRetryService').start();
});

mongoose.connection.on('error', (err) => {
  console.error('MongoDB connection error:', err);
});

app.set('io', io);

io.use(async (socket, next) => {
  try {
    const token =
      socket.handshake.auth.token ||
      (socket.handshake.headers.cookie || '')
        .split('; ')
        .find(row => row.startsWith('accessToken='))
        ?.split('=')[1];

    if (!token) {
      return next(new Error('Authentication required'));
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const User = require('./models/User');
    const user = await User.findById(decoded.id);

    if (!user) {
      return next(new Error('User not found'));
    }

    if (user.role !== 'doctor' && user.role !== 'administrator') {
      return next(new Error('Insufficient permissions'));
    }

    socket.user = {
      id: user._id.toString(),
      role: user.role,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
    };

    next();
  } catch (err) {
    console.error('Socket auth error:', err.message);
    next(new Error('Authentication failed'));
  }
});

io.on('connection', (socket) => {
  const userId = socket.user.id;
  console.log(`Socket connected: ${socket.user.firstName} ${socket.user.lastName} (${socket.user.role})`);

  socket.join(`doctor:${userId}`);

  if (socket.user.role === 'administrator') {
    socket.join('admins');
  }

  socket.on('disconnect', () => {
    console.log(`Socket disconnected: ${socket.user.firstName} ${socket.user.lastName}`);
  });
});

app.set('notifyDoctor', (doctorUserId, submissionData) => {
  io.to(`doctor:${doctorUserId}`).emit('new_submission', submissionData);
});

// Pilne powiadomienie dla wszystkich zalogowanych administratorow (pokoj 'admins').
// Uzywane m.in. przez monitor braku reakcji lekarza (escalationService).
app.set('notifyAdmins', (data) => {
  io.to('admins').emit('urgent_submission', data);
});

// Zyciorysy kandydatow lezą w private-uploads/ - poza katalogiem serwowanym
// statycznie - i sa wydawane wylacznie przez GET /api/doctor/applications/:id/cv.
//
// Wczesniejsza proba ochrony przez osobne montowanie /uploads/cvs z autoryzacja
// byla nieskuteczna: Express dopasowuje prefiks sciezki inaczej, niz serwuje pliki,
// wiec /uploads/cvs/... zwracalo 401, ale /uploads//cvs/..., /uploads/./cvs/...
// i /uploads/x/../cvs/... juz 200. Montowanie zostalo usuniete.
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  index: false,
  setHeaders: (res) => {
    // Plik przesylany przez uzytkownika nie moze byc interpretowany jako HTML.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'attachment');
  }
}));

app.use('/api', uploadRouter);

// Limity dobrane do charakteru trasy: logowanie chronimy najostrzej, formularze
// publiczne luzniej, zeby nie odciac pacjenta skladajacego kilka zgloszen.
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/discounts/validate', discountLimiter);
// Wszystkie formularze dostepne bez logowania. Wczesniej limit obejmowal wylacznie
// kontakt, a zgloszenia pacjentow i aplikacje lekarzy - z zapisem pliku na dysk -
// pozostawaly bez ograniczen.
app.use('/api/contact', publicFormLimiter);
app.use('/api/patient/submissions', publicFormLimiter);
app.use('/api/patient/medical-leave', publicFormLimiter);
app.use('/api/doctor/apply', publicFormLimiter);

app.use('/api/auth', authRouter);
app.use('/api/patient', patientRouter);
app.use('/api/doctor', doctorRouter);
app.use('/api/payments', paymentRouter);
app.use('/api/contact', contactRouter);
app.use('/api/discounts', discountRouter);
app.use('/api/sales-structure', salesStructureRouter);
app.use('/api/affiliate', affiliateRouter);
app.use('/api/skierowania', skierowaniaRouter);
app.use('/api/jednostki', jednostkiRouter);
app.use('/api/companies', companiesRouter);
app.use('/api/activity', activityRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/voip', voipRouter);
app.use('/api/umowy', umowyRouter);
app.use('/api/influencers', influencersRouter);

app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    mongo: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
  });
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({
    success: false,
    message: 'Server error',
  });
});

const PORT = 4000;

app.get('/', (req, res) => {
  res.send('Lekarze i Terapeuci API is running');
});
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});