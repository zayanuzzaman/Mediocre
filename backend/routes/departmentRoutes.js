// =====================================================================
// routes/departmentRoutes.js  -  Department Management (admin only)
//   GET    /api/departments
//   GET    /api/departments/:id     (includes the department's doctors and staff)
//   POST   /api/departments
//   PUT    /api/departments/:id
//   DELETE /api/departments/:id
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, emptyToNull, logActivity, handleDbError } = require('../utils/helpers');

const router = express.Router();
router.use(verifyToken, allowRoles('admin'));

// LEFT JOIN: departments without a head still appear.
// The two sub-queries count the doctors and staff in each department.
const DEPARTMENT_SELECT = `
  SELECT dep.department_id AS id, dep.name, dep.head_doctor_id AS headDoctorId,
         CONCAT('Dr. ', h.first_name, ' ', h.last_name) AS headDoctorName,
         dep.location, dep.phone, dep.description,
         (SELECT COUNT(*) FROM doctors d WHERE d.department_id = dep.department_id) AS doctorCount,
         (SELECT COUNT(*) FROM staff s WHERE s.department_id = dep.department_id) AS staffCount
  FROM departments dep
  LEFT JOIN doctors h ON h.doctor_id = dep.head_doctor_id`;

function validateDepartment(body) {
  return findMissing(body, { name: 'Department name', location: 'Location' });
}

router.get('/', async (req, res) => {
  try {
    const [rows] = await db.query(`${DEPARTMENT_SELECT} ORDER BY dep.name`);
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.get('/:id', async (req, res) => {
  try {
    const [rows] = await db.query(`${DEPARTMENT_SELECT} WHERE dep.department_id = ?`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Department not found.' });
    const [doctors] = await db.query(
      "SELECT doctor_id AS id, CONCAT('Dr. ', first_name, ' ', last_name) AS name, specialization FROM doctors WHERE department_id = ?",
      [req.params.id]
    );
    const [staff] = await db.query(
      "SELECT staff_id AS id, CONCAT(first_name, ' ', last_name) AS name, job_title AS role FROM staff WHERE department_id = ?",
      [req.params.id]
    );
    res.json({ ...rows[0], doctors, staff });
  } catch (error) {
    handleDbError(res, error);
  }
});

router.post('/', async (req, res) => {
  const error = validateDepartment(req.body);
  if (error) return res.status(400).json({ message: error });
  const b = req.body;
  try {
    const [result] = await db.query(
      'INSERT INTO departments (name, head_doctor_id, location, phone, description) VALUES (?, ?, ?, ?, ?)',
      [b.name.trim(), emptyToNull(b.headDoctorId), b.location.trim(), emptyToNull(b.phone), emptyToNull(b.description)]
    );
    await logActivity(req.user.userId, `Department ${b.name} added`);
    res.status(201).json({ message: 'Department added successfully.', id: result.insertId });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.put('/:id', async (req, res) => {
  const error = validateDepartment(req.body);
  if (error) return res.status(400).json({ message: error });
  const b = req.body;
  try {
    // Rule: the head of a department must be a doctor who works in it
    const headId = emptyToNull(b.headDoctorId);
    if (headId) {
      const [[doctor]] = await db.query('SELECT department_id FROM doctors WHERE doctor_id = ?', [headId]);
      if (!doctor) return res.status(400).json({ message: 'Selected head doctor does not exist.' });
      if (Number(doctor.department_id) !== Number(req.params.id)) {
        return res.status(400).json({ message: 'The department head must be a doctor of this department.' });
      }
    }
    const [result] = await db.query(
      'UPDATE departments SET name = ?, head_doctor_id = ?, location = ?, phone = ?, description = ? WHERE department_id = ?',
      [b.name.trim(), headId, b.location.trim(), emptyToNull(b.phone), emptyToNull(b.description), req.params.id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Department not found.' });
    await logActivity(req.user.userId, `Department ${b.name} updated`);
    res.json({ message: 'Department updated successfully.' });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const [result] = await db.query('DELETE FROM departments WHERE department_id = ?', [req.params.id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Department not found.' });
    await logActivity(req.user.userId, `Department #${req.params.id} deleted`);
    res.json({ message: 'Department deleted.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
