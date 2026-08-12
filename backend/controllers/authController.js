const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;
// Access token: 30 dni. Wczesniej 1h, ale front nie odswiezal tokena (na 401 od
// razu wylogowywal) - uzytkownicy byli wyrzucani z panelu co godzine. Dluzsza
// waznosc + trwale ciasteczko utrzymuja sesje. Nadpisywalne przez JWT_EXPIRES_IN.
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '30d';
const JWT_REFRESH_EXPIRES_IN = process.env.JWT_REFRESH_EXPIRES_IN || '30d';

// Flaga `secure` domyslnie wlaczona na produkcji, ale mozna ja nadpisac zmienna
// COOKIE_SECURE. Produkcja stoi za HTTPS i wymaga secure:true; srodowisko
// demonstracyjne dziala po zwyklym HTTP, gdzie przegladarka nie wysyla ciasteczka
// z ta flaga - logowanie wygladaloby na udane, a sesja by sie nie utrzymala.
const cookieOptions = {
  httpOnly: true,
  secure: process.env.COOKIE_SECURE !== undefined
    ? process.env.COOKIE_SECURE === 'true'
    : process.env.NODE_ENV === 'production',
  sameSite: 'strict'
};

const generateAccessToken = (userId) => {
  return jwt.sign({ id: userId }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN
  });
};

const generateRefreshToken = (userId) => {
  // Token odswiezajacy nie mial terminu waznosci - raz wystawiony pozostawal wazny
  // bezterminowo, takze po zmianie hasla. Wykradziony dawal stały dostep do konta.
  return jwt.sign({ id: userId, type: 'refresh' }, JWT_REFRESH_SECRET, {
    expiresIn: JWT_REFRESH_EXPIRES_IN
  });
};

exports.register = async (req, res) => {
  try {
    const { firstName, lastName, email, password, phone, referralCode, salesCode } = req.body;

    // Walidacja hasla JAWNEGO, przed wyliczeniem skrotu. Deklaracja minlength
    // w modelu dziala na skrocie bcrypt (zawsze 60 znakow), wiec nie sprawdza
    // niczego - patrz utils/passwordPolicy.js.
    const { sprawdzHaslo } = require('../utils/passwordPolicy');
    const ocena = sprawdzHaslo(password, { email, firstName, lastName });
    if (!ocena.ok) {
      return res.status(400).json({ success: false, message: ocena.message });
    }

    const existingUser = await User.findOne({ $or: [{ email }, { phone }] });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'User with this email or phone already exists'
      });
    }

    const hashedPassword = await User.hashPassword(password);

    // Program polecen: jesli rejestracja przyszla z kodem polecajacym (?ref=KOD),
    // zapamietujemy, kto polecil nowego uzytkownika. Nieznany/wlasny kod jest ignorowany.
    let referredBy = null;
    if (referralCode) {
      try {
        const affiliateService = require('../services/affiliateService');
        referredBy = await affiliateService.resolveReferrer(referralCode, email);
      } catch (err) {
        console.error('resolveReferrer error:', err.message);
      }
    }

    // Kod handlowca. W odroznieniu od kodu polecajacego powyzej BLOKUJE rejestracje,
    // gdy jest bledny: osoba wpisala go swiadomie, licząc na rabat, wiec ciche
    // pominiecie zostawiloby ja bez rabatu i bez informacji dlaczego.
    let salesReferrer = null, salesDiscountCode = null;
    if (salesCode && String(salesCode).trim()) {
      const { resolveSalesCode } = require('../services/salesReferralService');
      const wynik = await resolveSalesCode(salesCode);
      if (!wynik.ok) {
        return res.status(400).json({ success: false, message: `Kod handlowca: ${wynik.message}` });
      }
      salesReferrer = wynik.ownerUserId;
      salesDiscountCode = wynik.discount.code;
    }

    const user = await User.create({
      firstName,
      lastName,
      email,
      password: hashedPassword,
      phone,
      referredBy,
      salesReferrer,
      salesDiscountCode,
      salesReferredAt: salesReferrer ? new Date() : null
    });

    const accessToken = generateAccessToken(user._id);
    const refreshToken = generateRefreshToken(user._id);

    user.refreshToken = refreshToken;
    await user.save();

    res.cookie('accessToken', accessToken, {
      ...cookieOptions,
      maxAge: 30 * 24 * 60 * 60 * 1000
    });
    res.cookie('refreshToken', refreshToken, {
      ...cookieOptions
    });

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: {
        user: {
          id: user._id,
          firstName: user.firstName,
          lastName: user.lastName,
          phone: user.phone,
          email: user.email,
          role: user.role
        }
      }
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during registration'
    });
  }
};

exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password'
      });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    const accessToken = generateAccessToken(user._id);
    const refreshToken = generateRefreshToken(user._id);

    user.refreshToken = refreshToken;
    await user.save();

    res.cookie('accessToken', accessToken, {
      ...cookieOptions,
      maxAge: 30 * 24 * 60 * 60 * 1000
    });
    res.cookie('refreshToken', refreshToken, {
      ...cookieOptions
    });

    res.json({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          id: user._id,
          lastName: user.lastName,
          firstName: user.firstName,
          phone: user.phone,
          email: user.email,
          role: user.role
        }
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during login'
    });
  }
};

exports.refresh = async (req, res) => {
  try {
    const refreshToken = req.cookies?.refreshToken;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token is required'
      });
    }

    const decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET);

    // Tokeny wystawione przed wprowadzeniem terminu waznosci nie maja pola `exp`,
    // a jwt.verify przyjmuje je bezterminowo. Odrzucamy je jawnie - inaczej
    // pierwotna podatnosc utrzymywalaby sie dla kazdej juz wydanej sesji.
    if (typeof decoded.exp !== 'number') {
      return res.status(401).json({
        success: false,
        message: 'Sesja wygasła. Prosimy zalogować się ponownie.'
      });
    }

    const user = await User.findById(decoded.id).select('+refreshToken');

    if (!user || user.refreshToken !== refreshToken) {
      return res.status(401).json({
        success: false,
        message: 'Invalid refresh token'
      });
    }

    const accessToken = generateAccessToken(user._id);

    res.cookie('accessToken', accessToken, {
      ...cookieOptions,
      maxAge: 30 * 24 * 60 * 60 * 1000
    });

    res.json({
      success: true,
      message: 'Access token refreshed'
    });
  } catch (error) {
    console.error('Refresh error:', error);

    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: 'Invalid refresh token'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

exports.logout = async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.user.id, { refreshToken: null });

    res.clearCookie('accessToken', cookieOptions);
    res.clearCookie('refreshToken', cookieOptions);

    res.json({
      success: true,
      message: 'Logged out successfully'
    });
  } catch (error) {
    console.error('Logout error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

exports.getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    res.json({
      success: true,
      data: {
        user: {
          id: user._id,
          firstName: user.firstName,
          lastName: user.lastName,
          phone: user.phone,
          email: user.email,
          role: user.role,
          createdAt: user.createdAt
        }
      }
    });
  } catch (error) {
    console.error('GetMe error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// POST /api/auth/change-password - zmiana wlasnego hasla przez zalogowanego uzytkownika.
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Podaj obecne i nowe hasło.' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'Nie znaleziono konta.' });

    const ok = await user.comparePassword(currentPassword);
    if (!ok) return res.status(400).json({ success: false, message: 'Obecne hasło jest nieprawidłowe.' });

    // Ta sama polityka co przy rejestracji (min. dlugosc, brak fragmentow danych osobowych).
    const { sprawdzHaslo } = require('../utils/passwordPolicy');
    const ocena = sprawdzHaslo(newPassword, { email: user.email, firstName: user.firstName, lastName: user.lastName });
    if (!ocena.ok) return res.status(400).json({ success: false, message: ocena.message });

    if (await user.comparePassword(newPassword)) {
      return res.status(400).json({ success: false, message: 'Nowe hasło musi różnić się od obecnego.' });
    }

    user.password = await User.hashPassword(newPassword);
    await user.save();
    res.json({ success: true, message: 'Hasło zostało zmienione.' });
  } catch (err) {
    console.error('changePassword error:', err);
    res.status(500).json({ success: false, message: 'Nie udało się zmienić hasła.' });
  }
};

// POST /api/auth/register-placowka - rejestracja placowki (partnera). Tworzy konto
// do logowania (osoba kontaktowa) + placowke oczekujaca na zatwierdzenie/przypisanie
// handlowca przez administratora. Auto-login jak przy zwyklej rejestracji.
exports.registerPlacowka = async (req, res) => {
  try {
    const { placowkaName, type, nip, address, firstName, lastName, email, phone, password, salesCode } = req.body;

    if (!placowkaName || !String(placowkaName).trim()) {
      return res.status(400).json({ success: false, message: 'Podaj nazwę placówki.' });
    }
    const TYPY = ['apteka', 'stacja', 'sklep', 'firma', 'przychodnia'];
    if (!TYPY.includes(type)) {
      return res.status(400).json({ success: false, message: 'Wybierz typ placówki.' });
    }
    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({ success: false, message: 'Uzupełnij dane osoby kontaktowej, e-mail i hasło.' });
    }

    const ocena = require('../utils/passwordPolicy').sprawdzHaslo(password, { email, firstName, lastName });
    if (!ocena.ok) return res.status(400).json({ success: false, message: ocena.message });

    const emailLower = String(email).toLowerCase().trim();
    const istnieje = await User.findOne({ $or: [{ email: emailLower }, ...(phone ? [{ phone }] : [])] });
    if (istnieje) {
      return res.status(400).json({ success: false, message: 'Konto z tym adresem e-mail lub telefonem już istnieje.' });
    }

    // Kod handlowca przypisuje placowke do jego sieci. Sprawdzamy PRZED zalozeniem
    // konta - inaczej przy blednym kodzie zostawalby uzytkownik bez placowki.
    let opiekun = null, opiekunUserId = null, kodOpiekuna = null;
    if (salesCode && String(salesCode).trim()) {
      const { resolveSalesCode } = require('../services/salesReferralService');
      const wynik = await resolveSalesCode(salesCode);
      if (!wynik.ok) {
        return res.status(400).json({ success: false, message: `Kod handlowca: ${wynik.message}` });
      }
      // Placowke moze obslugiwac wylacznie Przedstawiciel (poziom 2) - egzekwuje to
      // walidacja modelu Placowka. Bez tej kontroli kod Dyrektora wywracalby
      // rejestracje bledem walidacji, ktorego rejestrujacy nie umialby zinterpretowac.
      if (wynik.member.level !== 'representative') {
        return res.status(400).json({
          success: false,
          message: 'Kod handlowca: placówkę może przypisać wyłącznie przedstawiciel. Poproś o kod swojego opiekuna handlowego.'
        });
      }
      opiekun = wynik.member;
      opiekunUserId = wynik.ownerUserId;
      kodOpiekuna = wynik.discount.code;
    }

    const hashed = await User.hashPassword(password);
    const user = await User.create({
      firstName, lastName, email: emailLower, phone: phone || '', password: hashed, role: 'user',
      // Osoba kontaktowa placowki jest takze klientem handlowca - dzieki temu jej
      // wlasne zamowienia licza sie tak samo jak zamowienia zlozone z kodu placowki.
      salesReferrer: opiekunUserId,
      salesDiscountCode: kodOpiekuna,
      salesReferredAt: opiekunUserId ? new Date() : null
    });

    const Placowka = require('../models/Placowka');
    await Placowka.create({
      name: String(placowkaName).trim(), type,
      nip: nip || null, address: address || null,
      contactPerson: `${firstName} ${lastName}`.trim(),
      email: emailLower, phone: phone || null,
      approved: false,
      // Przypisanie do przedstawiciela, ktorego kod podano. Historia przypisan
      // jest wymagana do rozliczen wstecznych (specyfikacja, pkt 3.6).
      acquiredBy: opiekun ? opiekun._id : null,
      assignmentHistory: opiekun ? [{ representative: opiekun._id, from: new Date() }] : []
    });

    // Auto-login (spojnie z register).
    const accessToken = generateAccessToken(user._id);
    const refreshToken = generateRefreshToken(user._id);
    user.refreshToken = refreshToken;
    await user.save();
    res.cookie('accessToken', accessToken, { ...cookieOptions, maxAge: 30 * 24 * 60 * 60 * 1000 });
    res.cookie('refreshToken', refreshToken, { ...cookieOptions });

    res.status(201).json({
      success: true,
      message: 'Placówka zarejestrowana. Oczekuje na zatwierdzenie przez administratora.',
      data: { user: { id: user._id, firstName, lastName, email: emailLower, role: user.role } }
    });
  } catch (err) {
    if (err.name === 'ValidationError') return res.status(400).json({ success: false, message: 'Nieprawidłowe dane placówki lub konta.' });
    console.error('registerPlacowka error:', err);
    res.status(500).json({ success: false, message: 'Rejestracja nie powiodła się. Spróbuj ponownie.' });
  }
};

// POST /api/auth/forgot-password - wysyla link do zmiany hasla (odzyskiwanie).
// Zawsze zwraca sukces, zeby nie zdradzac, ktore adresy istnieja.
exports.forgotPassword = async (req, res) => {
  try {
    const email = String(req.body.email || '').toLowerCase().trim();
    const generic = { success: true, message: 'Jeśli konto o tym adresie istnieje, wysłaliśmy link do zmiany hasła.' };
    if (!email) return res.json(generic);

    const user = await User.findOne({ email }).select('_id email firstName');
    if (user) {
      const token = jwt.sign({ id: user._id, type: 'reset' }, JWT_SECRET, { expiresIn: '1h' });
      const base = (process.env.FRONTEND_URL || 'https://lekarzeiterapeuci.pl').replace(/\/$/, '');
      const link = `${base}/reset-hasla?token=${token}`;
      try {
        const emailService = require('../services/emailService');
        await emailService.sendPasswordReset(user.email, link);
      } catch (e) {
        console.error('Password reset email failed:', e.message);
      }
    }
    res.json(generic);
  } catch (err) {
    console.error('forgotPassword error:', err);
    res.status(500).json({ success: false, message: 'Nie udało się wysłać linku.' });
  }
};

// POST /api/auth/reset-password - ustawia nowe haslo na podstawie tokenu z maila.
exports.resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) return res.status(400).json({ success: false, message: 'Brak tokenu lub nowego hasła.' });

    let decoded;
    try { decoded = jwt.verify(token, JWT_SECRET); }
    catch { return res.status(400).json({ success: false, message: 'Link wygasł lub jest nieprawidłowy. Poproś o nowy.' }); }
    if (decoded.type !== 'reset') return res.status(400).json({ success: false, message: 'Nieprawidłowy token.' });

    const user = await User.findById(decoded.id);
    if (!user) return res.status(404).json({ success: false, message: 'Nie znaleziono konta.' });

    const { sprawdzHaslo } = require('../utils/passwordPolicy');
    const ocena = sprawdzHaslo(newPassword, { email: user.email, firstName: user.firstName, lastName: user.lastName });
    if (!ocena.ok) return res.status(400).json({ success: false, message: ocena.message });

    user.password = await User.hashPassword(newPassword);
    await user.save();
    res.json({ success: true, message: 'Hasło zostało zmienione. Możesz się zalogować.' });
  } catch (err) {
    console.error('resetPassword error:', err);
    res.status(500).json({ success: false, message: 'Nie udało się zmienić hasła.' });
  }
};

// PUT /api/auth/users/:id/password - administrator ustawia nowe haslo dowolnego konta.
exports.adminResetPassword = async (req, res) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;
    if (!require('mongoose').isValidObjectId(id)) return res.status(400).json({ success: false, message: 'Nieprawidłowy identyfikator.' });
    if (!newPassword) return res.status(400).json({ success: false, message: 'Podaj nowe hasło.' });

    const user = await User.findById(id);
    if (!user) return res.status(404).json({ success: false, message: 'Nie znaleziono konta.' });

    const { sprawdzHaslo } = require('../utils/passwordPolicy');
    const ocena = sprawdzHaslo(newPassword, { email: user.email, firstName: user.firstName, lastName: user.lastName });
    if (!ocena.ok) return res.status(400).json({ success: false, message: ocena.message });

    user.password = await User.hashPassword(newPassword);
    await user.save();

    try {
      const { logActivity } = require('../services/auditService');
      logActivity({ req, action: 'update', entityType: 'User', entityId: user._id,
        entityLabel: `${user.firstName || ''} ${user.lastName || ''} (${user.email})`.trim(),
        changes: [{ field: 'password', from: '***', to: '(zresetowane)' }] });
    } catch {}

    res.json({ success: true, message: 'Hasło zostało zresetowane.' });
  } catch (err) {
    console.error('adminResetPassword error:', err);
    res.status(500).json({ success: false, message: 'Nie udało się zresetować hasła.' });
  }
};

// GET /api/auth/users - lista kont do panelu zarzadzania rolami (tylko admin).
// Zwraca dane podstawowe + role; bez hasel i tokenow. Opcjonalne filtry: search, role.
exports.listUsers = async (req, res) => {
  try {
    const { search, role } = req.query;
    const filtr = {};
    if (role && ['administrator', 'sales', 'doctor', 'user'].includes(role)) filtr.role = role;
    if (search && String(search).trim()) {
      const bezpieczny = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(bezpieczny, 'i');
      filtr.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }, { phone: rx }];
    }

    const users = await User.find(filtr)
      .select('firstName lastName email phone role createdAt')
      .sort({ createdAt: -1 })
      .limit(500);

    res.json({
      success: true,
      data: {
        users: users.map(u => ({
          id: u._id, firstName: u.firstName, lastName: u.lastName,
          email: u.email, phone: u.phone, role: u.role, createdAt: u.createdAt
        }))
      }
    });
  } catch (error) {
    console.error('ListUsers error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

exports.updateUserRole = async (req, res) => {
  try {
    const { role } = req.body;
    const { id } = req.params;

    // "sales" bylo pominiete, mimo ze model przewiduje te role. Skutek byl
    // odwrotny do zamierzonego: rola powstala po to, by handlowiec NIE mial
    // dostepu do dokumentacji medycznej, ale nie dalo sie jej nadac przez panel -
    // wiec w praktyce handlowiec dostawal uprawnienia administratora.
    const validRoles = ['administrator', 'sales', 'doctor', 'user'];
    if (!validRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: 'Nieprawidłowa rola. Dozwolone: administrator, sales, doctor, user.'
      });
    }

    const przed = await User.findById(id).select('role email firstName lastName');
    if (!przed) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // Admin nie moze odebrac roli administratora samemu sobie - inaczej ostatni
    // admin moglby przypadkiem zablokowac sobie (i wszystkim) dostep do panelu.
    if (String(id) === String(req.user.id) && role !== 'administrator') {
      return res.status(400).json({ success: false, message: 'Nie możesz odebrać sobie roli administratora.' });
    }

    const user = await User.findByIdAndUpdate(
      id,
      { role },
      { new: true }
    );

    // Zmiana uprawnien to zdarzenie, ktore musi zostawic slad - kto komu i kiedy.
    if (przed.role !== role) {
      const { logActivity } = require('../services/auditService');
      logActivity({
        req, action: 'assign', entityType: 'User',
        entityId: user._id,
        entityLabel: `${przed.firstName || ''} ${przed.lastName || ''} (${przed.email})`.trim(),
        changes: [{ field: 'role', from: przed.role, to: role }]
      });
    }

    res.json({
      success: true,
      message: 'User role updated successfully',
      data: {
        user: {
          id: user._id,
          firstName: user.firstName,
          lastName: user.lastName,
          phone: user.phone,
          email: user.email,
          role: user.role
        }
      }
    });
  } catch (error) {
    console.error('UpdateUserRole error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};