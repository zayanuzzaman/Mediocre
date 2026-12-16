// =====================================================================
// routes/medicalRecordRoutes.js  -  Medical Records
//   GET    /api/medical-records        admin: all | doctor: assigned patients | patient: own
//   GET    /api/medical-records/:id
//   POST   /api/medical-records        admin, doctor
//   PUT    /api/medical-records/:id    admin, or the doctor who wrote it
//   DELETE /api/medical-records/:id    admin, or the doctor who wrote it
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, emptyToNull, isValidDate, logActivity, handleDbError } = require('../utils/helpers');
const { ASSIGNED_PATIENTS_SQL, doctorParams, isAssignedPatient } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken, allowRoles('admin', 'doctor', 'patient'));

// JOINs bring in readable names for the patient, doctor and diagnosis
const RECORD_SELECT = `
  SELECT m.record_id AS id, m.patient_id AS patientId,
         CONCAT(p.first_name, ' ', p.last_name) AS patientName,
         m.doctor_id AS doctorId, CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS doctorName,
         m.diagnosis_id AS diagnosisId, dg.condition_name AS diagnosisName,
         m.visit_date AS visitDate, m.treatment, m.prescription, m.follow_up_date AS followUpDate
  FROM medical_records m
  INNER JOIN patients p ON p.patient_id = m.patient_id
  INNER JOIN doctors d  ON d.doctor_id  = m.doctor_id
  LEFT JOIN diagnosis dg ON dg.diagnosis_id = m.diagnosis_id`;

// Builds the WHERE part that limits rows to what the user may see
function roleFilter(user) {
  if (user.role === 'patient') return { sql: ' AND m.patient_id = ?', params: [user.patientId] };
  if (user.role === 'doctor') return { sql: ` AND m.patient_id IN (${ASSIGNED_PATIENTS_SQL})`, params: doctorParams(user.doctorId) };
  return { sql: '', params: [] };
}

// Shared validation for create and update. Returns an error message or null.
async function validateRecord(body, doctorId) {
  const missing = findMissing({ ...body, doctorId }, {
    patientId: 'Patient', doctorId: 'Doctor', visitDate: 'Visit date', treatment: 'Treatment details'
  });
  if (missing) return missing;
  if (!isValidDate(body.visitDate)) return 'Please enter a valid visit date.';
  if (body.followUpDate && !isValidDate(body.followUpDate)) return 'Please enter a valid follow-up date.';
  if (body.followUpDate && body.followUpDate < body.visitDate) return 'Follow-up date cannot be before the visit date.';

  // The chosen diagnosis must belong to the same patient
  const diagnosisId = emptyToNull(body.diagnosisId);
  if (diagnosisId) {
    const [[diag]] = await db.query('SELECT patient_id FROM diagnosis WHERE diagnosis_id = ?', [diagnosisId]);
    if (!diag) return 'Selected diagnosis does not exist.';
    if (Number(diag.patient_id) !== Number(body.patientId)) return 'The selected diagnosis belongs to a different patient.';
  }
  return null;
}

router.get('/', async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${RECORD_SELECT} WHERE 1 = 1 ${filter.sql} ORDER BY m.visit_date DESC, m.record_id DESC`, filter.params);
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.get('/:id', async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${RECORD_SELECT} WHERE m.record_id = ? ${filter.sql}`, [req.params.id, ...filter.params]);
    if (rows.length === 0) return res.status(404).json({ message: 'Medical record not found.' });
    res.json(rows[0]);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.post('/', allowRoles('admin', 'doctor'), async (req, res) => {
  const b = req.body;
  // A doctor always creates records under his/her OWN id (never trusted from the form)
  const doctorId = req.user.role === 'doctor' ? req.user.doctorId : b.doctorId;
  try {
    const error = await validateRecord(b, doctorId);
    if (error) return res.status(400).json({ message: error });
    if (req.user.role === 'doctor' && !(await isAssignedPatient(doctorId, b.patientId))) {
      return res.status(403).json({ message: 'You can only add records for your assigned patients.' });
    }
    const [result] = await db.query(
      `INSERT INTO medical_records (patient_id, doctor_id, diagnosis_id, visit_date, treatment, prescription, follow_up_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [b.patientId, doctorId, emptyToNull(b.diagnosisId), b.visitDate, b.treatment.trim(),
        emptyToNull(b.prescription), emptyToNull(b.followUpDate)]
    );
    await logActivity(req.user.userId, 'New medical record added');
    res.status(201).json({ message: 'Medical record created successfully.', id: result.insertId });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.put('/:id', allowRoles('admin', 'doctor'), async (req, res) => {
  const b = req.body;
  try {
    const [[existing]] = await db.query('SELECT doctor_id FROM medical_records WHERE record_id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ message: 'Medical record not found.' });
    if (req.user.role === 'doctor' && Number(existing.doctor_id) !== Number(req.user.doctorId)) {
      return res.status(403).json({ message: 'You can only edit records that you created.' });
    }
    const doctorId = req.user.role === 'doctor' ? req.user.doctorId : b.doctorId;
    const error = await validateRecord(b, doctorId);
    if (error) return res.status(400).json({ message: error });
    if (req.user.role === 'doctor' && !(await isAssignedPatient(doctorId, b.patientId))) {
      return res.status(403).json({ message: 'You can only add records for your assigned patients.' });
    }
    await db.query(
      `UPDATE medical_records SET patient_id = ?, doctor_id = ?, diagnosis_id = ?, visit_date = ?,
              treatment = ?, prescription = ?, follow_up_date = ?
       WHERE record_id = ?`,
      [b.patientId, doctorId, emptyToNull(b.diagnosisId), b.visitDate, b.treatment.trim(),
        emptyToNull(b.prescription), emptyToNull(b.followUpDate), req.params.id]
    );
    await logActivity(req.user.userId, `Medical record #${req.params.id} updated`);
    res.json({ message: 'Medical record updated successfully.' });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.delete('/:id', allowRoles('admin', 'doctor'), async (req, res) => {
  try {
    const [[existing]] = await db.query('SELECT doctor_id FROM medical_records WHERE record_id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ message: 'Medical record not found.' });
    if (req.user.role === 'doctor' && Number(existing.doctor_id) !== Number(req.user.doctorId)) {
      return res.status(403).json({ message: 'You can only delete records that you created.' });
    }
    await db.query('DELETE FROM medical_records WHERE record_id = ?', [req.params.id]);
    await logActivity(req.user.userId, `Medical record #${req.params.id} deleted`);
    res.json({ message: 'Medical record deleted.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
