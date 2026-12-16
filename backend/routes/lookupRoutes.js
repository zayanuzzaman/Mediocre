// =====================================================================
// routes/lookupRoutes.js  -  Dropdown data
//   GET /api/lookups
//
// Forms need short lists such as "all doctors" or "my patients" for
// their <select> dropdowns, and tables need to turn an id (e.g.
// doctorId = 2) into a readable name. This route returns small
// { id, label } lists, filtered by role, in one request.
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { handleDbError } = require('../utils/helpers');
const { ASSIGNED_PATIENTS_SQL, doctorParams } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken);

router.get('/', async (req, res) => {
  const { role, patientId, doctorId } = req.user;
  try {
    const result = { patients: [], doctors: [], departments: [], rooms: [], bills: [], diagnosis: [], admissions: [] };

    // ---- Patients: admin/staff see all, doctor sees assigned, patient sees self
    let patientSql = "SELECT patient_id AS id, CONCAT(first_name, ' ', last_name) AS label FROM patients";
    let patientParams = [];
    if (role === 'patient') { patientSql += ' WHERE patient_id = ?'; patientParams = [patientId]; }
    if (role === 'doctor') { patientSql += ` WHERE patient_id IN (${ASSIGNED_PATIENTS_SQL})`; patientParams = doctorParams(doctorId); }
    [result.patients] = await db.query(`${patientSql} ORDER BY label`, patientParams);

    // ---- Doctors, departments and rooms: names only, visible to every role
    [result.doctors] = await db.query(
      "SELECT doctor_id AS id, CONCAT('Dr. ', first_name, ' ', last_name) AS label, specialization, availability FROM doctors ORDER BY first_name");
    [result.departments] = await db.query('SELECT department_id AS id, name AS label FROM departments ORDER BY name');
    [result.rooms] = await db.query(
      "SELECT room_id AS id, CONCAT('Room ', room_number, ' · ', room_type) AS label, room_type AS type, status FROM rooms ORDER BY room_number");

    // ---- Bills: admin/staff all, patient own
    if (role === 'admin' || role === 'staff' || role === 'patient') {
      let sql = `SELECT b.bill_id AS id,
                        CONCAT('#', b.bill_id, ' · ', b.description, ' · ', p.first_name, ' ', p.last_name) AS label,
                        (b.total_amount - b.amount_paid) AS balance
                 FROM bills b INNER JOIN patients p ON p.patient_id = b.patient_id`;
      const params = [];
      if (role === 'patient') { sql += ' WHERE b.patient_id = ?'; params.push(patientId); }
      [result.bills] = await db.query(`${sql} ORDER BY b.bill_id DESC`, params);
    }

    // ---- Diagnosis: admin all, doctor assigned patients, patient own
    if (role === 'admin' || role === 'doctor' || role === 'patient') {
      let sql = `SELECT dg.diagnosis_id AS id, dg.patient_id AS patientId,
                        CONCAT(dg.condition_name, ' (', p.first_name, ' ', p.last_name, ')') AS label
                 FROM diagnosis dg INNER JOIN patients p ON p.patient_id = dg.patient_id`;
      let params = [];
      if (role === 'patient') { sql += ' WHERE dg.patient_id = ?'; params = [patientId]; }
      if (role === 'doctor') { sql += ` WHERE dg.patient_id IN (${ASSIGNED_PATIENTS_SQL})`; params = doctorParams(doctorId); }
      [result.diagnosis] = await db.query(`${sql} ORDER BY dg.diagnosis_date DESC`, params);
    }

    // ---- Admissions (for linking a bill to a hospital stay)
    let admissionSql = `SELECT a.admission_id AS id, a.patient_id AS patientId,
                               CONCAT('#', a.admission_id, ' · ', p.first_name, ' ', p.last_name, ' · ', a.admission_date) AS label
                        FROM admissions a INNER JOIN patients p ON p.patient_id = a.patient_id`;
    let admissionParams = [];
    if (role === 'patient') { admissionSql += ' WHERE a.patient_id = ?'; admissionParams = [patientId]; }
    if (role === 'doctor') { admissionSql += ' WHERE a.doctor_id = ?'; admissionParams = [doctorId]; }
    [result.admissions] = await db.query(`${admissionSql} ORDER BY a.admission_id DESC`, admissionParams);

    res.json(result);
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
