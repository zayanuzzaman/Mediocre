// =====================================================================
// routes/authRoutes.js  -  login, logout and "who am I"
//   POST /api/auth/login    { email, password, role }
//   GET  /api/auth/me       (needs token)
//   POST /api/auth/logout   (needs token)
// =====================================================================
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { findMissing, handleDbError } = require('../utils/helpers');

const router = express.Router();

const ROLE_TITLES = { admin: 'Administrator', doctor: 'Doctor', patient: 'Patient', staff: 'Staff' };

// Builds the user object that is sent to the browser (never includes the password hash)
function publicUser(row) {
  return {
    userId: row.user_id,
    name: row.name,
    email: row.email,
    role: row.role,
    title: ROLE_TITLES[row.role],
    patientId: row.patient_id,
    doctorId: row.doctor_id,
    staffId: row.staff_id
  };
}

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const missing = findMissing(req.body, { email: 'Email address', password: 'Password' });
  if (missing) return res.status(400).json({ message: missing });

  const email = String(req.body.email).trim().toLowerCase();
  const { password, role } = req.body;

  try {
    // 1. Find the account by email (prepared statement: ? is filled safely)
    const [rows] = await db.query('SELECT * FROM users WHERE email = ?', [email]);
    const user = rows[0];

    // 2. Compare the typed password with the stored bcrypt hash
    const passwordOk = user ? await bcrypt.compare(password, user.password_hash) : false;
    if (!user || !passwordOk) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    // 3. The login screen has a "role" dropdown - it must match the account
    if (role && role !== user.role) {
      return res.status(401).json({ message: 'The email, password and selected role do not match.' });
    }

    // 4. Create a signed token that the browser will send with every request
    const userInfo = publicUser(user);
    const token = jwt.sign(userInfo, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h' });

    res.json({ message: 'Login successful.', token, user: userInfo });
  } catch (error) {
    handleDbError(res, error);
  }
});

// GET /api/auth/me  - used when the page is refreshed to restore the session
router.get('/me', verifyToken, async (req, res) => {
  try {
    const [rows] = await db.query('SELECT * FROM users WHERE user_id = ?', [req.user.userId]);
    if (rows.length === 0) return res.status(401).json({ message: 'Account no longer exists.' });
    res.json({ user: publicUser(rows[0]) });
  } catch (error) {
    handleDbError(res, error);
  }
});

// POST /api/auth/logout
// JWTs are stateless: the server does not keep a session list, so logging
// out simply means the browser deletes its token.
router.post('/logout', verifyToken, (req, res) => {
  res.json({ message: 'Logged out successfully.' });
});

module.exports = router;
