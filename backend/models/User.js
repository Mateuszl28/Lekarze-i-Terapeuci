const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  firstName: {
    type: String,
    required: true,
    trim: true,
    minlength: 3,
    maxlength: 20
  },
  lastName: {
    type: String,
    required: true,
    trim: true,
    minlength: 3,
    maxlength: 20
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  phone: {
    type: String,
    trim: true,
    maxlength: 15
  },
  password: {
    type: String,
    required: true,
    minlength: 6
  },
  // 'sales' - handlowiec. Widzi transakcje, statusy platnosci i kody rabatowe,
  // ale NIE ma dostepu do danych medycznych pacjentow (rozpoznania, wywiad, ICD-10).
  // Bez tej roli jedynym sposobem na dostep do panelu bylo nadanie uprawnien
  // administratora, co oznaczaloby wglad w pelna dokumentacje medyczna.
  role: {
    type: String,
    enum: ['administrator', 'sales', 'doctor', 'user'],
    default: 'user'
  },
  refreshToken: {
    type: String,
    select: false
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

userSchema.statics.hashPassword = async function(password) {
  const salt = await bcrypt.genSalt(10);
  return await bcrypt.hash(password, salt);
};

userSchema.methods.comparePassword = async function(candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.toJSON = function() {
  const user = this.toObject();
  delete user.password;
  return user;
};

const User = mongoose.model('User', userSchema);

module.exports = User;