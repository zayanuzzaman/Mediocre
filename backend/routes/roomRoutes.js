// =====================================================================
// routes/roomRoutes.js  -  Room Management
//   GET    /api/rooms              admin, staff     ?status=Available
//   GET    /api/rooms/:id
//   POST   /api/rooms              admin, staff
//   PUT    /api/rooms/:id          admin, staff
//   DELETE /api/rooms/:id          admin
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, isNonNegativeNumber, logActivity, handleDbError } = require('../utils/helpers');

const router = express.Router();
router.use(verifyToken, allowRoles('admin', 'staff'));

// The sub-query shows who is currently in the room (if anyone)
const ROOM_SELECT = `
  SELECT r.room_id AS id, r.room_number AS roomNumber, r.room_type AS type, r.floor,
         r.daily_rate AS dailyRate, r.status,
         (SELECT CONCAT(p.first_name, ' ', p.last_name)
            FROM admissions a INNER JOIN patients p ON p.patient_id = a.patient_id
           WHERE a.room_id = r.room_id AND a.status = 'Admitted' LIMIT 1) AS currentPatient
  FROM rooms r`;

function validateRoom(body) {
  const missing = findMissing(body, {
    roomNumber: 'Room number', type: 'Room type', floor: 'Floor', dailyRate: 'Daily rate', status: 'Availability'
  });
  if (missing) return missing;
  if (!Number.isInteger(Number(body.floor))) return 'Floor must be a whole number.';
  if (!isNonNegativeNumber(body.dailyRate)) return 'Daily rate must be 0 or more.';
  return null;
}

router.get('/', async (req, res) => {
  try {
    let sql = `${ROOM_SELECT} WHERE 1 = 1`;
    const params = [];
    if (req.query.status) {
      sql += ' AND r.status = ?';
      params.push(req.query.status);
    }
    const [rows] = await db.query(`${sql} ORDER BY r.floor, r.room_number`, params);
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.get('/:id', async (req, res) => {
  try {
    const [rows] = await db.query(`${ROOM_SELECT} WHERE r.room_id = ?`, [req.params.id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Room not found.' });
    res.json(rows[0]);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.post('/', async (req, res) => {
  const error = validateRoom(req.body);
  if (error) return res.status(400).json({ message: error });
  const b = req.body;
  // A brand-new room has no admission, so it cannot start as "Occupied"
  if (b.status === 'Occupied') {
    return res.status(400).json({ message: 'A new room cannot be Occupied. Admit a patient to occupy it.' });
  }
  try {
    const [result] = await db.query(
      'INSERT INTO rooms (room_number, room_type, floor, daily_rate, status) VALUES (?, ?, ?, ?, ?)',
      [String(b.roomNumber).trim(), b.type, Number(b.floor), Number(b.dailyRate), b.status]
    );
    await logActivity(req.user.userId, `Room ${b.roomNumber} added`);
    res.status(201).json({ message: 'Room added successfully.', id: result.insertId });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.put('/:id', async (req, res) => {
  const error = validateRoom(req.body);
  if (error) return res.status(400).json({ message: error });
  const b = req.body;
  try {
    // Count active admissions in this room
    const [[count]] = await db.query(
      "SELECT COUNT(*) AS active FROM admissions WHERE room_id = ? AND status = 'Admitted'",
      [req.params.id]
    );
    if (count.active > 0 && b.status !== 'Occupied') {
      return res.status(409).json({ message: 'This room is assigned to an active admission. Discharge the patient first.' });
    }
    if (count.active === 0 && b.status === 'Occupied') {
      return res.status(400).json({ message: 'A room becomes Occupied automatically when a patient is admitted.' });
    }
    const [result] = await db.query(
      'UPDATE rooms SET room_number = ?, room_type = ?, floor = ?, daily_rate = ?, status = ? WHERE room_id = ?',
      [String(b.roomNumber).trim(), b.type, Number(b.floor), Number(b.dailyRate), b.status, req.params.id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Room not found.' });
    await logActivity(req.user.userId, `Room ${b.roomNumber} updated (${b.status})`);
    res.json({ message: 'Room updated successfully.' });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.delete('/:id', allowRoles('admin'), async (req, res) => {
  try {
    const [result] = await db.query('DELETE FROM rooms WHERE room_id = ?', [req.params.id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Room not found.' });
    await logActivity(req.user.userId, `Room #${req.params.id} deleted`);
    res.json({ message: 'Room deleted.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
