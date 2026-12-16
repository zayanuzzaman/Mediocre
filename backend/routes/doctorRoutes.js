// =====================================================================
// routes/doctorRoutes.js  -  Doctor Management
//   GET    /api/doctors          list           (admin)
//   GET    /api/doctors/:id      one doctor     (admin, or the doctor himself/herself)
//   POST   /api/doctors          add + login    (admin)
//   PUT    /api/doctors/:id      update         (admin)
//   DELETE /api/doctors/:id      delete         (admin)
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, isValidEmail, isNonNegativeNumber, logActivity, handleDbError } = require('../utils/helpers');
const { createLoginAccount } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken);

// INNER JOIN brings in the department name for each doctor
const DOCTOR_SELECT = `
  SELECT d.doctor_id AS id, d.first_name AS firstName, d.last_name AS lastName,
         CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS name,
         d.email, d.phone, d.specialization, d.department_id AS departmentId,
         dep.name AS departmentName, d.availability, d.years_experience AS yearsExperience
  FROM doctors d
  INNER JOIN departments dep ON dep.department_id = d.department_id`;

function validateDoctor(body) {
  const missing = findMissing(body, {
    firstName: 'First name', lastName: 'Last name', email: 'Email address', phone: 'Phone number',
    specialization: 'Specialization', departmentId: 'Department', availability: 'Availability',
    yearsExperience: 'Years of experience'
  });
  if (missing) return missing;
  if (!isValidEmail(body.email)) return 'Please enter a valid email address.';
  if (!isNonNegativeNumber(body.yearsExperience) || !Number.isInteger(Number(body.yearsExperience))) {
    return 'Years of experience must be a whole number of 0 or more.';
  }
  return null;
}

// Removes a leading "Dr." if the user typed it into the first name box
function cleanName(value) {
  return String(value).trim().replace(/^dr\.?\s+/i, '');
}

router.get('/', allowRoles('admin'), async (req, res) => {
  try {
    const [rows] = await db.query(`${DOCTOR_SELECT} ORDER BY d.first_name, d.last_name`);
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.get('/:id', async (req, res) => {
  // A doctor may view only his/her own profile; admin may view any
  if (req.user.role !== 'admin' && !(req.user.role === 'doctor' && Number(req.user.doctorId) === Number(req.params.id))) {
    return res.status(403).json({ message: 'You cannot view this doctor profile.' });
  }
  try {
    const [rows] = await db.query(`${DOCTOR_SELECT} WHERE d.doctor_id = ?`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Doctor not found.' });
    res.json(rows[0]);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.post('/', allowRoles('admin'), async (req, res) => {
  const error = validateDoctor(req.body);
  if (error) return res.status(400).json({ message: error });

  const b = req.body;
  const firstName = cleanName(b.firstName);
  const email = b.email.trim().toLowerCase();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO doctors (first_name, last_name, email, phone, specialization, department_id, availability, years_experience)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [firstName, b.lastName.trim(), email, b.phone.trim(), b.specialization.trim(), b.departmentId,
        b.availability, Number(b.yearsExperience)]
    );
    await createLoginAccount(conn, {
      name: `Dr. ${firstName} ${b.lastName.trim()}`, email, role: 'doctor', doctorId: result.insertId
    });
    await conn.commit();
    await logActivity(req.user.userId, `Doctor Dr. ${firstName} ${b.lastName} added`);
    res.status(201).json({ message: 'Doctor added successfully.', id: result.insertId });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

router.put('/:id', allowRoles('admin'), async (req, res) => {
  const error = validateDoctor(req.body);
  if (error) return res.status(400).json({ message: error });

  const b = req.body;
  const firstName = cleanName(b.firstName);
  const email = b.email.trim().toLowerCase();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `UPDATE doctors SET first_name = ?, last_name = ?, email = ?, phone = ?, specialization = ?,
              department_id = ?, availability = ?, years_experience = ?
       WHERE doctor_id = ?`,
      [firstName, b.lastName.trim(), email, b.phone.trim(), b.specialization.trim(), b.departmentId,
        b.availability, Number(b.yearsExperience), req.params.id]
    );
    if (result.affectedRows === 0) {
      await conn.rollback();
      return res.status(404).json({ message: 'Doctor not found.' });
    }
    await conn.query('UPDATE users SET name = ?, email = ? WHERE doctor_id = ?',
      [`Dr. ${firstName} ${b.lastName.trim()}`, email, req.params.id]);
    await conn.commit();
    await logActivity(req.user.userId, `Doctor Dr. ${firstName} ${b.lastName} updated`);
    res.json({ message: 'Doctor updated successfully.' });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

router.delete('/:id', allowRoles('admin'), async (req, res) => {
  try {
    const [result] = await db.query('DELETE FROM doctors WHERE doctor_id = ?', [req.params.id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Doctor not found.' });
    await logActivity(req.user.userId, `Doctor #${req.params.id} deleted`);
    res.json({ message: 'Doctor deleted.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
