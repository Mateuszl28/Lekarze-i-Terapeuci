const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '1h';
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
    const { firstName, lastName, email, password, phone } = req.body;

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

    const user = await User.create({
      firstName,
      lastName,
      email,
      password: hashedPassword,
      phone
    });

    const accessToken = generateAccessToken(user._id);
    const refreshToken = generateRefreshToken(user._id);

    user.refreshToken = refreshToken;
    await user.save();

    res.cookie('accessToken', accessToken, {
      ...cookieOptions,
      maxAge: 60 * 60 * 1000 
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
      maxAge: 60 * 60 * 1000 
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
      maxAge: 60 * 60 * 1000 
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