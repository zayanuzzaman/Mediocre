// =====================================================================
// routes/diagnosisRoutes.js  -  Diagnosis Management
//   GET    /api/diagnosis          admin: all | doctor: assigned patients | patient: own
//   GET    /api/diagnosis/:id
//   POST   /api/diagnosis          admin, doctor
//   PUT    /api/diagnosis/:id      admin, or the diagnosing doctor
//   DELETE /api/diagnosis/:id      admin, or the diagnosing doctor
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, emptyToNull, isValidDate, logActivity, handleDbError } = require('../utils/helpers');
const { ASSIGNED_PATIENTS_SQL, doctorParams, isAssignedPatient } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken, allowRoles('admin', 'doctor', 'patient'));

// "date" and "condition" are the names the frontend form uses
const DIAGNOSIS_SELECT = `
  SELECT dg.diagnosis_id AS id, dg.patient_id AS patientId,
         CONCAT(p.first_name, ' ', p.last_name) AS patientName,
         dg.doctor_id AS doctorId, CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS doctorName,
         dg.diagnosis_date AS date, dg.condition_name AS \`condition\`, dg.severity, dg.notes
  FROM diagnosis dg
  INNER JOIN patients p ON p.patient_id = dg.patient_id
  INNER JOIN doctors d  ON d.doctor_id  = dg.doctor_id`;

function roleFilter(user) {
  if (user.role === 'patient') return { sql: ' AND dg.patient_id = ?', params: [user.patientId] };
  if (user.role === 'doctor') return { sql: ` AND dg.patient_id IN (${ASSIGNED_PATIENTS_SQL})`, params: doctorParams(user.doctorId) };
  return { sql: '', params: [] };
}

function validateDiagnosis(body, doctorId) {
  const missing = findMissing({ ...body, doctorId }, {
    patientId: 'Patient', doctorId: 'Diagnosing doctor', date: 'Diagnosis date', condition: 'Condition', severity: 'Severity'
  });
  if (missing) return missing;
  if (!isValidDate(body.date)) return 'Please enter a valid diagnosis date.';
  return null;
}

router.get('/', async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${DIAGNOSIS_SELECT} WHERE 1 = 1 ${filter.sql} ORDER BY dg.diagnosis_date DESC, dg.diagnosis_id DESC`, filter.params);
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.get('/:id', async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${DIAGNOSIS_SELECT} WHERE dg.diagnosis_id = ? ${filter.sql}`, [req.params.id, ...filter.params]);
    if (rows.length === 0) return res.status(404).json({ message: 'Diagnosis not found.' });
    res.json(rows[0]);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.post('/', allowRoles('admin', 'doctor'), async (req, res) => {
  const b = req.body;
  const doctorId = req.user.role === 'doctor' ? req.user.doctorId : b.doctorId;
  const error = validateDiagnosis(b, doctorId);
  if (error) return res.status(400).json({ message: error });
  try {
    if (req.user.role === 'doctor' && !(await isAssignedPatient(doctorId, b.patientId))) {
      return res.status(403).json({ message: 'You can only diagnose your assigned patients.' });
    }
    const [result] = await db.query(
      `INSERT INTO diagnosis (patient_id, doctor_id, diagnosis_date, condition_name, severity, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [b.patientId, doctorId, b.date, b.condition.trim(), b.severity, emptyToNull(b.notes)]
    );
    await logActivity(req.user.userId, `Diagnosis "${b.condition}" recorded`);
    res.status(201).json({ message: 'Diagnosis created successfully.', id: result.insertId });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.put('/:id', allowRoles('admin', 'doctor'), async (req, res) => {
  const b = req.body;
  try {
    const [[existing]] = await db.query('SELECT doctor_id FROM diagnosis WHERE diagnosis_id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ message: 'Diagnosis not found.' });
    if (req.user.role === 'doctor' && Number(existing.doctor_id) !== Number(req.user.doctorId)) {
      return res.status(403).json({ message: 'You can only edit diagnoses that you recorded.' });
    }
    const doctorId = req.user.role === 'doctor' ? req.user.doctorId : b.doctorId;
    const error = validateDiagnosis(b, doctorId);
    if (error) return res.status(400).json({ message: error });
    if (req.user.role === 'doctor' && !(await isAssignedPatient(doctorId, b.patientId))) {
      return res.status(403).json({ message: 'You can only diagnose your assigned patients.' });
    }
    await db.query(
      `UPDATE diagnosis SET patient_id = ?, doctor_id = ?, diagnosis_date = ?, condition_name = ?, severity = ?, notes = ?
       WHERE diagnosis_id = ?`,
      [b.patientId, doctorId, b.date, b.condition.trim(), b.severity, emptyToNull(b.notes), req.params.id]
    );
    await logActivity(req.user.userId, `Diagnosis #${req.params.id} updated`);
    res.json({ message: 'Diagnosis updated successfully.' });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.delete('/:id', allowRoles('admin', 'doctor'), async (req, res) => {
  try {
    const [[existing]] = await db.query('SELECT doctor_id FROM diagnosis WHERE diagnosis_id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ message: 'Diagnosis not found.' });
    if (req.user.role === 'doctor' && Number(existing.doctor_id) !== Number(req.user.doctorId)) {
      return res.status(403).json({ message: 'You can only delete diagnoses that you recorded.' });
    }
    // Fails with "linked to other records" if a medical record uses this diagnosis
    await db.query('DELETE FROM diagnosis WHERE diagnosis_id = ?', [req.params.id]);
    await logActivity(req.user.userId, `Diagnosis #${req.params.id} deleted`);
    res.json({ message: 'Diagnosis deleted.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
