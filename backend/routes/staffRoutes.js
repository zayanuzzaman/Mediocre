// =====================================================================
// routes/staffRoutes.js  -  Staff Management (admin only)
//   GET    /api/staff
//   GET    /api/staff/:id
//   POST   /api/staff          (also creates a login account)
//   PUT    /api/staff/:id
//   DELETE /api/staff/:id
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, emptyToNull, isValidEmail, logActivity, handleDbError } = require('../utils/helpers');
const { createLoginAccount } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken, allowRoles('admin'));

// "role" in the frontend = job title (e.g. "Registered Nurse")
const STAFF_SELECT = `
  SELECT s.staff_id AS id, s.first_name AS firstName, s.last_name AS lastName,
         CONCAT(s.first_name, ' ', s.last_name) AS name, s.job_title AS role,
         s.email, s.phone, s.department_id AS departmentId, dep.name AS departmentName,
         s.shift, s.status
  FROM staff s
  LEFT JOIN departments dep ON dep.department_id = s.department_id`;

function validateStaff(body) {
  const missing = findMissing(body, {
    firstName: 'First name', lastName: 'Last name', role: 'Job title', email: 'Email address',
    shift: 'Shift', status: 'Status'
  });
  if (missing) return missing;
  if (!isValidEmail(body.email)) return 'Please enter a valid email address.';
  return null;
}

router.get('/', async (req, res) => {
  try {
    const [rows] = await db.query(`${STAFF_SELECT} ORDER BY s.first_name, s.last_name`);
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.get('/:id', async (req, res) => {
  try {
    const [rows] = await db.query(`${STAFF_SELECT} WHERE s.staff_id = ?`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Staff member not found.' });
    res.json(rows[0]);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.post('/', async (req, res) => {
  const error = validateStaff(req.body);
  if (error) return res.status(400).json({ message: error });
  const b = req.body;
  const email = b.email.trim().toLowerCase();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO staff (first_name, last_name, job_title, email, phone, department_id, shift, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [b.firstName.trim(), b.lastName.trim(), b.role.trim(), email, emptyToNull(b.phone),
        emptyToNull(b.departmentId), b.shift, b.status]
    );
    await createLoginAccount(conn, {
      name: `${b.firstName.trim()} ${b.lastName.trim()}`, email, role: 'staff', staffId: result.insertId
    });
    await conn.commit();
    await logActivity(req.user.userId, `Staff member ${b.firstName} ${b.lastName} added`);
    res.status(201).json({ message: 'Staff member added successfully.', id: result.insertId });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

router.put('/:id', async (req, res) => {
  const error = validateStaff(req.body);
  if (error) return res.status(400).json({ message: error });
  const b = req.body;
  const email = b.email.trim().toLowerCase();
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `UPDATE staff SET first_name = ?, last_name = ?, job_title = ?, email = ?, phone = ?,
              department_id = ?, shift = ?, status = ?
       WHERE staff_id = ?`,
      [b.firstName.trim(), b.lastName.trim(), b.role.trim(), email, emptyToNull(b.phone),
        emptyToNull(b.departmentId), b.shift, b.status, req.params.id]
    );
    if (result.affectedRows === 0) {
      await conn.rollback();
      return res.status(404).json({ message: 'Staff member not found.' });
    }
    await conn.query('UPDATE users SET name = ?, email = ? WHERE staff_id = ?',
      [`${b.firstName.trim()} ${b.lastName.trim()}`, email, req.params.id]);
    await conn.commit();
    await logActivity(req.user.userId, `Staff member ${b.firstName} ${b.lastName} updated`);
    res.json({ message: 'Staff member updated successfully.' });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const [result] = await db.query('DELETE FROM staff WHERE staff_id = ?', [req.params.id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Staff member not found.' });
    await logActivity(req.user.userId, `Staff member #${req.params.id} deleted`);
    res.json({ message: 'Staff member deleted.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
