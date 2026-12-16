// =====================================================================
// routes/patientRoutes.js  -  Patient Management
//   GET    /api/patients                  list (filtered by role) ?search= &status=
//   GET    /api/patients/:id              one patient
//   GET    /api/patients/:id/medical-records   patient's medical history
//   POST   /api/patients                  register   (admin, staff)
//   PUT    /api/patients/:id              update     (admin, staff)
//   DELETE /api/patients/:id              delete     (admin)
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, emptyToNull, isValidEmail, isValidDate, todayString, logActivity, handleDbError } = require('../utils/helpers');
const { ASSIGNED_PATIENTS_SQL, doctorParams, canAccessPatient, createLoginAccount } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken); // every patient route needs a logged-in user

// Column list shared by the SELECT queries. "AS" renames the MySQL
// snake_case columns to the camelCase names used by the frontend.
// Age is calculated here with TIMESTAMPDIFF - it is never stored.
const PATIENT_COLUMNS = `
  p.patient_id AS id, p.first_name AS firstName, p.last_name AS lastName,
  CONCAT(p.first_name, ' ', p.last_name) AS name,
  p.email, p.phone, p.date_of_birth AS dateOfBirth,
  TIMESTAMPDIFF(YEAR, p.date_of_birth, CURDATE()) AS age,
  p.gender, p.blood_group AS bloodGroup, p.address, p.status, p.created_at AS createdAt`;

const REQUIRED_FIELDS = {
  firstName: 'First name', lastName: 'Last name', email: 'Email address', phone: 'Phone number',
  dateOfBirth: 'Date of birth', gender: 'Gender', bloodGroup: 'Blood group'
};

function validatePatient(body) {
  const missing = findMissing(body, REQUIRED_FIELDS);
  if (missing) return missing;
  if (!isValidEmail(body.email)) return 'Please enter a valid email address.';
  if (!isValidDate(body.dateOfBirth)) return 'Please enter a valid date of birth.';
  if (body.dateOfBirth > todayString()) return 'Date of birth cannot be in the future.';
  return null;
}

// GET /api/patients
router.get('/', async (req, res) => {
  try {
    let sql = `SELECT ${PATIENT_COLUMNS} FROM patients p WHERE 1 = 1`;
    const params = [];

    // Role filtering is done in SQL, never trusted from the browser
    if (req.user.role === 'patient') {
      sql += ' AND p.patient_id = ?';
      params.push(req.user.patientId);
    } else if (req.user.role === 'doctor') {
      sql += ` AND p.patient_id IN (${ASSIGNED_PATIENTS_SQL})`;
      params.push(...doctorParams(req.user.doctorId));
    }

    // Optional search (?search=ali) and status filter (?status=Active)
    if (req.query.search) {
      sql += " AND (CONCAT(p.first_name, ' ', p.last_name) LIKE ? OR p.email LIKE ? OR p.phone LIKE ?)";
      const like = `%${req.query.search}%`;
      params.push(like, like, like);
    }
    if (req.query.status) {
      sql += ' AND p.status = ?';
      params.push(req.query.status);
    }

    sql += ' ORDER BY p.created_at DESC, p.patient_id DESC';
    const [rows] = await db.query(sql, params);
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

// GET /api/patients/:id
router.get('/:id', async (req, res) => {
  try {
    if (!(await canAccessPatient(req.user, req.params.id))) {
      return res.status(403).json({ message: 'You cannot view this patient.' });
    }
    const [rows] = await db.query(`SELECT ${PATIENT_COLUMNS} FROM patients p WHERE p.patient_id = ?`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Patient not found.' });
    res.json(rows[0]);
  } catch (error) {
    handleDbError(res, error);
  }
});

// GET /api/patients/:id/medical-records  - full medical history with names (JOINs)
router.get('/:id/medical-records', async (req, res) => {
  try {
    if (!(await canAccessPatient(req.user, req.params.id))) {
      return res.status(403).json({ message: 'You cannot view this patient.' });
    }
    const [rows] = await db.query(
      `SELECT m.record_id AS id, m.visit_date AS visitDate, m.treatment, m.prescription,
              m.follow_up_date AS followUpDate,
              CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS doctorName,
              dg.condition_name AS diagnosisName
       FROM medical_records m
       INNER JOIN doctors d ON d.doctor_id = m.doctor_id
       LEFT JOIN diagnosis dg ON dg.diagnosis_id = m.diagnosis_id
       WHERE m.patient_id = ?
       ORDER BY m.visit_date DESC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

// POST /api/patients  - register a patient AND create their login account
router.post('/', allowRoles('admin', 'staff'), async (req, res) => {
  const error = validatePatient(req.body);
  if (error) return res.status(400).json({ message: error });

  const b = req.body;
  const email = b.email.trim().toLowerCase();
  const conn = await db.getConnection();
  try {
    // A TRANSACTION makes both INSERTs succeed together or fail together
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO patients (first_name, last_name, email, phone, date_of_birth, gender, blood_group, address, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [b.firstName.trim(), b.lastName.trim(), email, b.phone.trim(), b.dateOfBirth, b.gender, b.bloodGroup,
        emptyToNull(b.address), b.status || 'Active']
    );
    await createLoginAccount(conn, {
      name: `${b.firstName.trim()} ${b.lastName.trim()}`, email, role: 'patient', patientId: result.insertId
    });
    await conn.commit();

    await logActivity(req.user.userId, `Patient ${b.firstName} ${b.lastName} registered`);
    res.status(201).json({ message: 'Patient registered successfully.', id: result.insertId });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

// PUT /api/patients/:id
router.put('/:id', allowRoles('admin', 'staff'), async (req, res) => {
  const error = validatePatient(req.body);
  if (error) return res.status(400).json({ message: error });

  const b = req.body;
  const email = b.email.trim().toLowerCase();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `UPDATE patients SET first_name = ?, last_name = ?, email = ?, phone = ?, date_of_birth = ?,
              gender = ?, blood_group = ?, address = ?, status = ?
       WHERE patient_id = ?`,
      [b.firstName.trim(), b.lastName.trim(), email, b.phone.trim(), b.dateOfBirth, b.gender, b.bloodGroup,
        emptyToNull(b.address), b.status || 'Active', req.params.id]
    );
    if (result.affectedRows === 0) {
      await conn.rollback();
      return res.status(404).json({ message: 'Patient not found.' });
    }
    // Keep the login account's name and email in sync with the profile
    await conn.query('UPDATE users SET name = ?, email = ? WHERE patient_id = ?',
      [`${b.firstName.trim()} ${b.lastName.trim()}`, email, req.params.id]);
    await conn.commit();

    await logActivity(req.user.userId, `Patient ${b.firstName} ${b.lastName} updated`);
    res.json({ message: 'Patient updated successfully.' });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

// DELETE /api/patients/:id
// Foreign keys stop the delete if the patient has records, bills, etc.
router.delete('/:id', allowRoles('admin'), async (req, res) => {
  try {
    const [result] = await db.query('DELETE FROM patients WHERE patient_id = ?', [req.params.id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Patient not found.' });
    await logActivity(req.user.userId, `Patient #${req.params.id} deleted`);
    res.json({ message: 'Patient deleted.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
