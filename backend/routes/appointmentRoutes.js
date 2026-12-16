// =====================================================================
// routes/appointmentRoutes.js  -  Appointment Management (NEW module)
//   GET    /api/appointments              admin/staff: all | doctor: own | patient: own
//   GET    /api/appointments/:id
//   POST   /api/appointments              admin, staff, doctor (own), patient (own)
//   PUT    /api/appointments/:id          admin, staff, doctor (own appointments)
//   PUT    /api/appointments/:id/cancel   anyone who can see the appointment
//   DELETE /api/appointments/:id          admin, staff
//
// Double-booking rules (Cancelled appointments are ignored):
//   - a doctor cannot have two appointments at the same date and time
//   - a patient cannot have two appointments at the same date and time
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, isValidDate, isValidTime, todayString, logActivity, handleDbError } = require('../utils/helpers');
const { isAssignedPatient } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken);

// TIME_FORMAT shows 10:00:00 as 10:00 (what an <input type="time"> expects)
const APPOINTMENT_SELECT = `
  SELECT a.appointment_id AS id, a.patient_id AS patientId, CONCAT(p.first_name, ' ', p.last_name) AS patientName,
         a.doctor_id AS doctorId, CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS doctorName,
         d.specialization, a.appointment_date AS appointmentDate,
         TIME_FORMAT(a.appointment_time, '%H:%i') AS appointmentTime, a.reason, a.status
  FROM appointments a
  INNER JOIN patients p ON p.patient_id = a.patient_id
  INNER JOIN doctors d  ON d.doctor_id  = a.doctor_id`;

function roleFilter(user) {
  if (user.role === 'patient') return { sql: ' AND a.patient_id = ?', params: [user.patientId] };
  if (user.role === 'doctor') return { sql: ' AND a.doctor_id = ?', params: [user.doctorId] };
  return { sql: '', params: [] };
}

// Returns an error message or null. excludeId = appointment being edited.
async function validateAppointment(data, excludeId = 0, isNew = true) {
  const missing = findMissing(data, {
    patientId: 'Patient', doctorId: 'Doctor', appointmentDate: 'Date', appointmentTime: 'Time', reason: 'Reason'
  });
  if (missing) return missing;
  if (!isValidDate(data.appointmentDate)) return 'Please enter a valid date.';
  if (!isValidTime(data.appointmentTime)) return 'Please enter a valid time.';
  if (!['Scheduled', 'Completed', 'Cancelled'].includes(data.status)) return 'Please select a valid status.';
  if (data.status === 'Cancelled') return null; // cancelled appointments never conflict
  if (isNew && data.appointmentDate < todayString()) return 'Appointments cannot be booked in the past.';

  const [[doctor]] = await db.query('SELECT availability FROM doctors WHERE doctor_id = ?', [data.doctorId]);
  if (!doctor) return 'Selected doctor does not exist.';
  if (isNew && doctor.availability === 'On leave') return 'This doctor is on leave. Please choose another doctor.';

  // Double-booking check for the doctor
  const [[doctorClash]] = await db.query(
    `SELECT COUNT(*) AS total FROM appointments
     WHERE doctor_id = ? AND appointment_date = ? AND appointment_time = ? AND status <> 'Cancelled' AND appointment_id <> ?`,
    [data.doctorId, data.appointmentDate, data.appointmentTime, excludeId]
  );
  if (doctorClash.total > 0) return 'This doctor is already booked at that date and time. Please choose another slot.';

  // Double-booking check for the patient
  const [[patientClash]] = await db.query(
    `SELECT COUNT(*) AS total FROM appointments
     WHERE patient_id = ? AND appointment_date = ? AND appointment_time = ? AND status <> 'Cancelled' AND appointment_id <> ?`,
    [data.patientId, data.appointmentDate, data.appointmentTime, excludeId]
  );
  if (patientClash.total > 0) return 'This patient already has an appointment at that date and time.';
  return null;
}

router.get('/', allowRoles('admin', 'staff', 'doctor', 'patient'), async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(
      `${APPOINTMENT_SELECT} WHERE 1 = 1 ${filter.sql} ORDER BY a.appointment_date DESC, a.appointment_time DESC`,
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
    const [rows] = await db.query(`${APPOINTMENT_SELECT} WHERE a.appointment_id = ? ${filter.sql}`, [req.params.id, ...filter.params]);
    if (rows.length === 0) return res.status(404).json({ message: 'Appointment not found.' });
    res.json(rows[0]);
  } catch (error) {
    handleDbError(res, error);
  }
});

// POST /api/appointments - book an appointment
router.post('/', allowRoles('admin', 'staff', 'doctor', 'patient'), async (req, res) => {
  const b = req.body;
  // The logged-in patient/doctor id always replaces the value from the form
  const data = {
    patientId: req.user.role === 'patient' ? req.user.patientId : b.patientId,
    doctorId: req.user.role === 'doctor' ? req.user.doctorId : b.doctorId,
    appointmentDate: b.appointmentDate,
    appointmentTime: b.appointmentTime,
    reason: b.reason,
    status: 'Scheduled' // every new booking starts as Scheduled
  };
  try {
    if (req.user.role === 'doctor' && data.patientId && !(await isAssignedPatient(data.doctorId, data.patientId))) {
      return res.status(403).json({ message: 'You can only book follow-ups for your assigned patients.' });
    }
    const error = await validateAppointment(data);
    if (error) return res.status(error.includes('already') ? 409 : 400).json({ message: error });

    const [result] = await db.query(
      `INSERT INTO appointments (patient_id, doctor_id, appointment_date, appointment_time, reason, status)
       VALUES (?, ?, ?, ?, ?, 'Scheduled')`,
      [data.patientId, data.doctorId, data.appointmentDate, data.appointmentTime, data.reason.trim()]
    );
    await logActivity(req.user.userId, `Appointment booked for ${data.appointmentDate} at ${data.appointmentTime}`);
    res.status(201).json({ message: 'Appointment booked successfully.', id: result.insertId });
  } catch (err) {
    handleDbError(res, err);
  }
});

// PUT /api/appointments/:id - reschedule or change status
router.put('/:id', allowRoles('admin', 'staff', 'doctor'), async (req, res) => {
  const b = req.body;
  try {
    const [[existing]] = await db.query('SELECT doctor_id FROM appointments WHERE appointment_id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ message: 'Appointment not found.' });
    if (req.user.role === 'doctor' && Number(existing.doctor_id) !== Number(req.user.doctorId)) {
      return res.status(403).json({ message: 'You can only update your own appointments.' });
    }
    const data = {
      patientId: b.patientId,
      doctorId: req.user.role === 'doctor' ? req.user.doctorId : b.doctorId,
      appointmentDate: b.appointmentDate,
      appointmentTime: b.appointmentTime,
      reason: b.reason,
      status: b.status || 'Scheduled'
    };
    const error = await validateAppointment(data, req.params.id, false);
    if (error) return res.status(error.includes('already') ? 409 : 400).json({ message: error });

    await db.query(
      `UPDATE appointments SET patient_id = ?, doctor_id = ?, appointment_date = ?, appointment_time = ?, reason = ?, status = ?
       WHERE appointment_id = ?`,
      [data.patientId, data.doctorId, data.appointmentDate, data.appointmentTime, data.reason.trim(), data.status, req.params.id]
    );
    await logActivity(req.user.userId, `Appointment #${req.params.id} updated (${data.status})`);
    res.json({ message: 'Appointment updated successfully.' });
  } catch (err) {
    handleDbError(res, err);
  }
});

// PUT /api/appointments/:id/cancel - quick cancel button
router.put('/:id/cancel', allowRoles('admin', 'staff', 'doctor', 'patient'), async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(
      `SELECT a.status FROM appointments a WHERE a.appointment_id = ? ${filter.sql}`,
      [req.params.id, ...filter.params]
    );
    if (rows.length === 0) return res.status(404).json({ message: 'Appointment not found.' });
    if (rows[0].status !== 'Scheduled') {
      return res.status(400).json({ message: `Only scheduled appointments can be cancelled (this one is ${rows[0].status}).` });
    }
    await db.query("UPDATE appointments SET status = 'Cancelled' WHERE appointment_id = ?", [req.params.id]);
    await logActivity(req.user.userId, `Appointment #${req.params.id} cancelled`);
    res.json({ message: 'Appointment cancelled.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

router.delete('/:id', allowRoles('admin', 'staff'), async (req, res) => {
  try {
    const [result] = await db.query('DELETE FROM appointments WHERE appointment_id = ?', [req.params.id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Appointment not found.' });
    await logActivity(req.user.userId, `Appointment #${req.params.id} deleted`);
    res.json({ message: 'Appointment deleted.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
