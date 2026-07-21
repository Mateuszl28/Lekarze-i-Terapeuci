const jwt = require('jsonwebtoken');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET;

exports.auth = async (req, res, next) => {
  try {
    let token = req.cookies?.accessToken;

    if (!token) {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.split(' ')[1];
      }
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'No token provided, authorization denied'
      });
    }

    const decoded = jwt.verify(token, JWT_SECRET);

    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Token is not valid'
      });
    }

    req.user = {
      id: user._id,
      role: user.role,
      username: user.username,
      email: user.email
    };

    next();
  } catch (error) {
    console.error('Auth middleware error:', error);

    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: 'Invalid token'
      });
    }

    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Token expired'
      });
    }

    res.status(401).json({
      success: false,
      message: 'Authorization denied'
    });
  }
};

exports.optionalAuth = async (req, res, next) => {
  try {
    let token = req.cookies?.accessToken;

    if (!token) {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.split(' ')[1];
      }
    }

    if (token) {
      const decoded = jwt.verify(token, JWT_SECRET);
      const user = await User.findById(decoded.id);
      if (user) {
        req.user = {
          id: user._id,
          role: user.role,
          username: user.username,
          email: user.email
        };
      }
    }
  } catch (error) {
  } finally {
    next();
  }
};

exports.isAdministrator = (req, res, next) => {
  if (req.user && req.user.role === 'administrator') {
    next();
  } else {
    res.status(403).json({
      success: false,
      message: 'Access denied. Administrator privileges required.'
    });
  }
};

/**
 * Dostep do czesci handlowej panelu: transakcje, statusy platnosci, rabaty.
 *
 * Handlowiec celowo NIE dostaje uprawnien administratora - te daja wglad
 * w odszyfrowana dokumentacje medyczna pacjentow, ktora do pracy handlowej
 * nie jest potrzebna.
 */
exports.isSalesOrAdmin = (req, res, next) => {
  if (req.user && (req.user.role === 'sales' || req.user.role === 'administrator')) {
    next();
  } else {
    res.status(403).json({
      success: false,
      message: 'Access denied. Sales or administrator privileges required.'
    });
  }
};

exports.isDoctorOrAdmin = (req, res, next) => {
  if (req.user && (req.user.role === 'doctor' || req.user.role === 'administrator')) {
    next();
  } else {
    res.status(403).json({
      success: false,
      message: 'Access denied. Doctor or administrator privileges required.'
    });
  }
};

exports.hasRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required'
      });
    }

    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Access denied. Required role(s): ${roles.join(', ')}`
      });
    }

    next();
  };
};