// =====================================================================
// routes/surgeryRoutes.js  -  Surgery Operations
//   GET    /api/surgeries          admin: all | doctor: assigned patients
//   GET    /api/surgeries/:id
//   POST   /api/surgeries          admin, doctor
//   PUT    /api/surgeries/:id      admin, or the lead surgeon
//   DELETE /api/surgeries/:id      admin, or the lead surgeon
//
// Scheduling rules (only one date is stored per surgery, so we check
// conflicts per day):
//   - the room must be an 'Operating' room and not under maintenance
//   - an operating room can host only one active surgery per day
//   - a surgeon can lead only one active surgery per day
//   ("active" = not Cancelled)
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, emptyToNull, isValidDate, logActivity, handleDbError } = require('../utils/helpers');
const { ASSIGNED_PATIENTS_SQL, doctorParams, isAssignedPatient } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken, allowRoles('admin', 'doctor'));

const SURGERY_SELECT = `
  SELECT s.surgery_id AS id, s.patient_id AS patientId,
         CONCAT(p.first_name, ' ', p.last_name) AS patientName,
         s.doctor_id AS doctorId, CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS doctorName,
         s.procedure_name AS \`procedure\`, s.operation_date AS operationDate,
         s.room_id AS roomId, r.room_number AS roomNumber, s.status, s.notes
  FROM surgeries s
  INNER JOIN patients p ON p.patient_id = s.patient_id
  INNER JOIN doctors d  ON d.doctor_id  = s.doctor_id
  LEFT JOIN rooms r     ON r.room_id    = s.room_id`;

function roleFilter(user) {
  if (user.role === 'doctor') return { sql: ` AND s.patient_id IN (${ASSIGNED_PATIENTS_SQL})`, params: doctorParams(user.doctorId) };
  return { sql: '', params: [] };
}

// Returns an error message, or null if the surgery can be scheduled.
// excludeId = the surgery being edited (so it does not conflict with itself)
async function validateSurgery(body, doctorId, excludeId = 0) {
  const missing = findMissing({ ...body, doctorId }, {
    patientId: 'Patient', doctorId: 'Lead surgeon', procedure: 'Procedure', operationDate: 'Operation date', status: 'Status'
  });
  if (missing) return missing;
  if (!isValidDate(body.operationDate)) return 'Please enter a valid operation date.';
  if (body.status === 'Cancelled') return null; // cancelled surgeries never conflict

  const roomId = emptyToNull(body.roomId);
  if (roomId) {
    const [[room]] = await db.query('SELECT room_type, status FROM rooms WHERE room_id = ?', [roomId]);
    if (!room) return 'Selected room does not exist.';
    if (room.room_type !== 'Operating') return 'Surgeries must be scheduled in an Operating room.';
    if (room.status === 'Maintenance') return 'This operating room is under maintenance.';

    const [[roomClash]] = await db.query(
      `SELECT COUNT(*) AS total FROM surgeries
       WHERE room_id = ? AND operation_date = ? AND status <> 'Cancelled' AND surgery_id <> ?`,
      [roomId, body.operationDate, excludeId]
    );
    if (roomClash.total > 0) return 'This operating room is already booked on that date.';
  }

  const [[doctorClash]] = await db.query(
    `SELECT COUNT(*) AS total FROM surgeries
     WHERE doctor_id = ? AND operation_date = ? AND status <> 'Cancelled' AND surgery_id <> ?`,
    [doctorId, body.operationDate, excludeId]
  );
  if (doctorClash.total > 0) return 'This surgeon already has a surgery scheduled on that date.';
  return null;
}

router.get('/', async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${SURGERY_SELECT} WHERE 1 = 1 ${filter.sql} ORDER BY s.operation_date DESC`, filter.params);
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.get('/:id', async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${SURGERY_SELECT} WHERE s.surgery_id = ? ${filter.sql}`, [req.params.id, ...filter.params]);
    if (rows.length === 0) return res.status(404).json({ message: 'Surgery not found.' });
    res.json(rows[0]);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.post('/', async (req, res) => {
  const b = req.body;
  const doctorId = req.user.role === 'doctor' ? req.user.doctorId : b.doctorId;
  try {
    const error = await validateSurgery(b, doctorId);
    if (error) return res.status(400).json({ message: error });
    if (req.user.role === 'doctor' && !(await isAssignedPatient(doctorId, b.patientId))) {
      return res.status(403).json({ message: 'You can only schedule surgeries for your assigned patients.' });
    }
    const [result] = await db.query(
      `INSERT INTO surgeries (patient_id, doctor_id, procedure_name, operation_date, room_id, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [b.patientId, doctorId, b.procedure.trim(), b.operationDate, emptyToNull(b.roomId), b.status, emptyToNull(b.notes)]
    );
    await logActivity(req.user.userId, `Surgery "${b.procedure}" scheduled`);
    res.status(201).json({ message: 'Surgery scheduled successfully.', id: result.insertId });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.put('/:id', async (req, res) => {
  const b = req.body;
  try {
    const [[existing]] = await db.query('SELECT doctor_id FROM surgeries WHERE surgery_id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ message: 'Surgery not found.' });
    if (req.user.role === 'doctor' && Number(existing.doctor_id) !== Number(req.user.doctorId)) {
      return res.status(403).json({ message: 'You can only edit surgeries that you lead.' });
    }
    const doctorId = req.user.role === 'doctor' ? req.user.doctorId : b.doctorId;
    const error = await validateSurgery(b, doctorId, req.params.id);
    if (error) return res.status(400).json({ message: error });
    if (req.user.role === 'doctor' && !(await isAssignedPatient(doctorId, b.patientId))) {
      return res.status(403).json({ message: 'You can only schedule surgeries for your assigned patients.' });
    }
    await db.query(
      `UPDATE surgeries SET patient_id = ?, doctor_id = ?, procedure_name = ?, operation_date = ?,
              room_id = ?, status = ?, notes = ?
       WHERE surgery_id = ?`,
      [b.patientId, doctorId, b.procedure.trim(), b.operationDate, emptyToNull(b.roomId), b.status,
        emptyToNull(b.notes), req.params.id]
    );
    await logActivity(req.user.userId, `Surgery #${req.params.id} updated (${b.status})`);
    res.json({ message: 'Surgery updated successfully.' });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const [[existing]] = await db.query('SELECT doctor_id FROM surgeries WHERE surgery_id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ message: 'Surgery not found.' });
    if (req.user.role === 'doctor' && Number(existing.doctor_id) !== Number(req.user.doctorId)) {
      return res.status(403).json({ message: 'You can only delete surgeries that you lead.' });
    }
    await db.query('DELETE FROM surgeries WHERE surgery_id = ?', [req.params.id]);
    await logActivity(req.user.userId, `Surgery #${req.params.id} deleted`);
    res.json({ message: 'Surgery deleted.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
