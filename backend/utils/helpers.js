// =====================================================================
// utils/helpers.js  -  small functions used by many route files
// =====================================================================
const db = require('../config/db');

// Returns a message listing the missing fields, or null if all present.
// Example: findMissing(req.body, { firstName: 'First name', email: 'Email' })
function findMissing(body, fields) {
  const missing = Object.keys(fields).filter((key) => {
    const value = body[key];
    return value === undefined || value === null || String(value).trim() === '';
  });
  if (missing.length === 0) return null;
  return `Please fill in: ${missing.map((key) => fields[key]).join(', ')}.`;
}

// Turns empty strings from HTML forms into NULL for the database.
function emptyToNull(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  return typeof value === 'string' ? value.trim() : value;
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ''));
}

// Checks a 'YYYY-MM-DD' date string
function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime());
}

// Checks a 'HH:MM' or 'HH:MM:SS' time string
function isValidTime(value) {
  return /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(String(value || ''));
}

function isNonNegativeNumber(value) {
  return value !== '' && value !== null && !Number.isNaN(Number(value)) && Number(value) >= 0;
}

// Today's date as 'YYYY-MM-DD' (local server time)
function todayString() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

// Saves a line in activity_log (shown on the dashboards).
// Errors here should never stop the main action, so we only log them.
async function logActivity(userId, message) {
  try {
    await db.query('INSERT INTO activity_log (user_id, message) VALUES (?, ?)', [userId || null, message]);
  } catch (error) {
    console.error('Could not write activity log:', error.message);
  }
}

// Converts MySQL error codes into friendly HTTP responses.
function handleDbError(res, error) {
  if (error.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ message: 'A record with this value already exists (duplicate email, number or name).' });
  }
  if (error.code === 'ER_ROW_IS_REFERENCED_2' || error.code === 'ER_ROW_IS_REFERENCED') {
    return res.status(409).json({ message: 'This record is linked to other records and cannot be deleted.' });
  }
  if (error.code === 'ER_NO_REFERENCED_ROW_2' || error.code === 'ER_NO_REFERENCED_ROW') {
    return res.status(400).json({ message: 'A selected related record does not exist.' });
  }
  if (error.code === 'ER_CHECK_CONSTRAINT_VIOLATED') {
    return res.status(400).json({ message: 'One of the values is not allowed (for example a negative amount).' });
  }
  if (error.code === 'WARN_DATA_TRUNCATED' || error.code === 'ER_TRUNCATED_WRONG_VALUE' || error.code === 'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD') {
    return res.status(400).json({ message: 'One of the selected options is not valid.' });
  }
  console.error(error);
  return res.status(500).json({ message: 'Something went wrong on the server. Please try again.' });
}

module.exports = {
  findMissing,
  emptyToNull,
  isValidEmail,
  isValidDate,
  isValidTime,
  isNonNegativeNumber,
  todayString,
  logActivity,
  handleDbError
};
