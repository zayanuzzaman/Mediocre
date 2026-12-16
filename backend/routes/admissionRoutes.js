// =====================================================================
// routes/admissionRoutes.js  -  Admission Management
//   GET    /api/admissions                 admin/staff: all | doctor: own | patient: own
//   GET    /api/admissions/:id
//   POST   /api/admissions                 admit a patient          (admin, staff)
//   PUT    /api/admissions/:id             edit / change status     (admin, staff)
//   PUT    /api/admissions/:id/discharge   discharge a patient      (admin, staff)
//   DELETE /api/admissions/:id             (admin)
//
// Business rules:
//   - only rooms that are 'Available' and not 'Operating' can be used
//   - a room can have only ONE active ('Admitted') admission at a time
//   - a patient can have only ONE active admission at a time
//   - admitting   -> room becomes 'Occupied'
//   - discharging -> room becomes 'Available' (if nobody else is in it)
// All steps run inside a TRANSACTION so the admission and room status
// are always saved together.
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, emptyToNull, isValidDate, todayString, logActivity, handleDbError } = require('../utils/helpers');
const { refreshRoomStatus } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken);

// "admittingDoctorId" is the name the frontend form uses
const ADMISSION_SELECT = `
  SELECT a.admission_id AS id, a.patient_id AS patientId,
         CONCAT(p.first_name, ' ', p.last_name) AS patientName,
         a.room_id AS roomId, r.room_number AS roomNumber,
         a.doctor_id AS admittingDoctorId, CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS doctorName,
         a.admission_date AS admissionDate, a.discharge_date AS dischargeDate, a.reason, a.status
  FROM admissions a
  INNER JOIN patients p ON p.patient_id = a.patient_id
  INNER JOIN rooms r    ON r.room_id    = a.room_id
  INNER JOIN doctors d  ON d.doctor_id  = a.doctor_id`;

function roleFilter(user) {
  if (user.role === 'patient') return { sql: ' AND a.patient_id = ?', params: [user.patientId] };
  if (user.role === 'doctor') return { sql: ' AND a.doctor_id = ?', params: [user.doctorId] };
  return { sql: '', params: [] };
}

function validateAdmission(body) {
  const missing = findMissing(body, {
    patientId: 'Patient', roomId: 'Room', admittingDoctorId: 'Admitting doctor',
    admissionDate: 'Admission date', reason: 'Reason for admission'
  });
  if (missing) return missing;
  if (!isValidDate(body.admissionDate)) return 'Please enter a valid admission date.';
  if (body.dischargeDate && !isValidDate(body.dischargeDate)) return 'Please enter a valid discharge date.';
  if (body.dischargeDate && body.dischargeDate < body.admissionDate) return 'Discharge date cannot be before the admission date.';
  return null;
}

// Checks that the room and patient are free. Used by create and update.
// excludeId = the admission being edited (so it does not block itself)
async function checkRoomAndPatient(conn, roomId, patientId, excludeId = 0) {
  // FOR UPDATE locks the room row until the transaction ends, so two
  // people cannot admit different patients to the same room at once.
  const [[room]] = await conn.query('SELECT room_type, status FROM rooms WHERE room_id = ? FOR UPDATE', [roomId]);
  if (!room) return 'Selected room does not exist.';
  if (room.room_type === 'Operating') return 'Operating rooms cannot be used for admissions.';
  if (room.status === 'Maintenance') return 'This room is under maintenance.';

  const [[roomBusy]] = await conn.query(
    "SELECT COUNT(*) AS total FROM admissions WHERE room_id = ? AND status = 'Admitted' AND admission_id <> ?",
    [roomId, excludeId]
  );
  if (roomBusy.total > 0) return 'This room is already occupied by another patient.';

  const [[patientBusy]] = await conn.query(
    "SELECT COUNT(*) AS total FROM admissions WHERE patient_id = ? AND status = 'Admitted' AND admission_id <> ?",
    [patientId, excludeId]
  );
  if (patientBusy.total > 0) return 'This patient is already admitted. Discharge the current admission first.';
  return null;
}

router.get('/', allowRoles('admin', 'staff', 'doctor', 'patient'), async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(
      `${ADMISSION_SELECT} WHERE 1 = 1 ${filter.sql} ORDER BY a.status = 'Admitted' DESC, a.admission_date DESC`,
      filter.params
    );
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.get('/:id', allowRoles('admin', 'staff', 'doctor', 'patient'), async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${ADMISSION_SELECT} WHERE a.admission_id = ? ${filter.sql}`, [req.params.id, ...filter.params]);
    if (rows.length === 0) return res.status(404).json({ message: 'Admission not found.' });
    res.json(rows[0]);
  } catch (error) {
    handleDbError(res, error);
  }
});

// POST /api/admissions  - admit a patient
router.post('/', allowRoles('admin', 'staff'), async (req, res) => {
  const error = validateAdmission(req.body);
  if (error) return res.status(400).json({ message: error });
  const b = req.body;

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const problem = await checkRoomAndPatient(conn, b.roomId, b.patientId);
    if (problem) {
      await conn.rollback();
      return res.status(409).json({ message: problem });
    }
    // Step 1: create the admission
    const [result] = await conn.query(
      `INSERT INTO admissions (patient_id, room_id, doctor_id, admission_date, discharge_date, reason, status)
       VALUES (?, ?, ?, ?, NULL, ?, 'Admitted')`,
      [b.patientId, b.roomId, b.admittingDoctorId, b.admissionDate, b.reason.trim()]
    );
    // Step 2: mark the room Occupied
    await conn.query("UPDATE rooms SET status = 'Occupied' WHERE room_id = ?", [b.roomId]);
    await conn.commit();

    await logActivity(req.user.userId, `Patient #${b.patientId} admitted to room #${b.roomId}`);
    res.status(201).json({ message: 'Patient admitted successfully. Room marked Occupied.', id: result.insertId });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

// PUT /api/admissions/:id  - edit an admission (can also change its status)
router.put('/:id', allowRoles('admin', 'staff'), async (req, res) => {
  const error = validateAdmission(req.body);
  if (error) return res.status(400).json({ message: error });
  const b = req.body;
  const status = b.status === 'Discharged' ? 'Discharged' : 'Admitted';
  // Discharged needs a discharge date (default today); Admitted must have none
  const dischargeDate = status === 'Discharged' ? (emptyToNull(b.dischargeDate) || todayString()) : null;
  if (dischargeDate && dischargeDate < b.admissionDate) {
    return res.status(400).json({ message: 'Discharge date cannot be before the admission date.' });
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[old]] = await conn.query('SELECT room_id FROM admissions WHERE admission_id = ?', [req.params.id]);
    if (!old) {
      await conn.rollback();
      return res.status(404).json({ message: 'Admission not found.' });
    }
    if (status === 'Admitted') {
      const problem = await checkRoomAndPatient(conn, b.roomId, b.patientId, req.params.id);
      if (problem) {
        await conn.rollback();
        return res.status(409).json({ message: problem });
      }
    }
    await conn.query(
      `UPDATE admissions SET patient_id = ?, room_id = ?, doctor_id = ?, admission_date = ?,
              discharge_date = ?, reason = ?, status = ?
       WHERE admission_id = ?`,
      [b.patientId, b.roomId, b.admittingDoctorId, b.admissionDate, dischargeDate, b.reason.trim(), status, req.params.id]
    );
    // Re-check both the old room and the new room
    await refreshRoomStatus(conn, old.room_id);
    await refreshRoomStatus(conn, b.roomId);
    await conn.commit();

    await logActivity(req.user.userId, `Admission #${req.params.id} updated (${status})`);
    res.json({ message: 'Admission updated successfully.' });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

// PUT /api/admissions/:id/discharge  - quick discharge button
router.put('/:id/discharge', allowRoles('admin', 'staff'), async (req, res) => {
  const dischargeDate = emptyToNull(req.body.dischargeDate) || todayString();
  if (!isValidDate(dischargeDate)) return res.status(400).json({ message: 'Please enter a valid discharge date.' });

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[admission]] = await conn.query(
      `SELECT a.room_id, a.status, a.admission_date, r.room_number, CONCAT(p.first_name, ' ', p.last_name) AS patientName
       FROM admissions a
       INNER JOIN rooms r ON r.room_id = a.room_id
       INNER JOIN patients p ON p.patient_id = a.patient_id
       WHERE a.admission_id = ?`,
      [req.params.id]
    );
    if (!admission) {
      await conn.rollback();
      return res.status(404).json({ message: 'Admission not found.' });
    }
    if (admission.status === 'Discharged') {
      await conn.rollback();
      return res.status(400).json({ message: 'This patient has already been discharged.' });
    }
    if (dischargeDate < admission.admission_date) {
      await conn.rollback();
      return res.status(400).json({ message: 'Discharge date cannot be before the admission date.' });
    }
    // Step 1: close the admission
    await conn.query(
      "UPDATE admissions SET status = 'Discharged', discharge_date = ? WHERE admission_id = ?",
      [dischargeDate, req.params.id]
    );
    // Step 2: free the room (if no other active admission uses it)
    await refreshRoomStatus(conn, admission.room_id);
    await conn.commit();

    await logActivity(req.user.userId, `${admission.patientName} discharged; room ${admission.room_number} is now available`);
    res.json({ message: `${admission.patientName} discharged. Room ${admission.room_number} is now available.` });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

router.delete('/:id', allowRoles('admin'), async (req, res) => {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[old]] = await conn.query('SELECT room_id FROM admissions WHERE admission_id = ?', [req.params.id]);
    if (!old) {
      await conn.rollback();
      return res.status(404).json({ message: 'Admission not found.' });
    }
    await conn.query('DELETE FROM admissions WHERE admission_id = ?', [req.params.id]);
    await refreshRoomStatus(conn, old.room_id);
    await conn.commit();
    await logActivity(req.user.userId, `Admission #${req.params.id} deleted`);
    res.json({ message: 'Admission deleted.' });
  } catch (error) {
    await conn.rollback();
    handleDbError(res, error);
  } finally {
    conn.release();
  }
});

module.exports = router;
