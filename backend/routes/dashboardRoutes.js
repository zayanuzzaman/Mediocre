// =====================================================================
// routes/dashboardRoutes.js  -  Dashboard statistics
//   GET /api/dashboard/stats
// Returns different numbers depending on the logged-in role. Every
// number is calculated by MySQL with aggregate functions (COUNT, SUM).
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { handleDbError } = require('../utils/helpers');
const { ASSIGNED_PATIENTS_SQL, doctorParams } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken);

// Last 6 activity log entries. minutesAgo is calculated by MySQL.
async function recentActivity() {
  const [rows] = await db.query(
    `SELECT a.message, u.name AS userName, TIMESTAMPDIFF(MINUTE, a.created_at, NOW()) AS minutesAgo
     FROM activity_log a
     LEFT JOIN users u ON u.user_id = a.user_id
     ORDER BY a.created_at DESC, a.activity_id DESC
     LIMIT 6`
  );
  return rows;
}

// 5 most recently registered patients
async function recentPatients() {
  const [rows] = await db.query(
    `SELECT patient_id AS id, CONCAT(first_name, ' ', last_name) AS name, email, date_of_birth AS dateOfBirth,
            gender, blood_group AS bloodGroup, status
     FROM patients ORDER BY created_at DESC, patient_id DESC LIMIT 5`
  );
  return rows;
}

// ---------------------------------------------------------------- ADMIN
async function adminStats() {
  // One SELECT with several sub-queries - each returns one number
  const [[counts]] = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM patients)                                       AS totalPatients,
      (SELECT COUNT(*) FROM doctors)                                        AS totalDoctors,
      (SELECT COUNT(*) FROM staff)                                          AS totalStaff,
      (SELECT COUNT(*) FROM departments)                                    AS totalDepartments,
      (SELECT COUNT(*) FROM rooms WHERE status = 'Available')               AS availableRooms,
      (SELECT COUNT(*) FROM rooms)                                          AS totalRooms,
      (SELECT COUNT(*) FROM admissions WHERE status = 'Admitted')           AS activeAdmissions,
      (SELECT COUNT(*) FROM bills WHERE status <> 'Paid')                   AS outstandingBills,
      (SELECT COALESCE(SUM(total_amount - amount_paid), 0) FROM bills)      AS outstandingAmount`);
  return { ...counts, recentActivity: await recentActivity(), recentPatients: await recentPatients() };
}

// --------------------------------------------------------------- DOCTOR
async function doctorStats(doctorId) {
  const assignedParams = doctorParams(doctorId);

  const [[counts]] = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM (${ASSIGNED_PATIENTS_SQL}) AS assigned) AS assignedPatients,
      (SELECT COUNT(*) FROM medical_records WHERE doctor_id = ? AND follow_up_date >= CURDATE()) AS upcomingFollowups,
      (SELECT COUNT(*) FROM admissions WHERE doctor_id = ? AND status = 'Admitted') AS activeAdmissions,
      (SELECT COUNT(*) FROM medical_records WHERE doctor_id = ?) AS totalRecords,
      (SELECT COUNT(*) FROM appointments WHERE doctor_id = ? AND status = 'Scheduled' AND appointment_date >= CURDATE()) AS upcomingAppointments`,
  [...assignedParams, doctorId, doctorId, doctorId, doctorId]);

  const [[profile]] = await db.query(
    `SELECT CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS name, d.specialization, d.phone,
            d.years_experience AS yearsExperience, dep.name AS departmentName
     FROM doctors d INNER JOIN departments dep ON dep.department_id = d.department_id
     WHERE d.doctor_id = ?`, [doctorId]);

  const [followups] = await db.query(
    `SELECT m.record_id AS id, m.patient_id AS patientId, m.doctor_id AS doctorId, m.diagnosis_id AS diagnosisId,
            m.follow_up_date AS followUpDate, m.visit_date AS visitDate
     FROM medical_records m
     WHERE m.doctor_id = ? AND m.follow_up_date >= CURDATE()
     ORDER BY m.follow_up_date LIMIT 5`, [doctorId]);

  const [appointments] = await db.query(
    `SELECT appointment_id AS id, patient_id AS patientId, doctor_id AS doctorId, appointment_date AS appointmentDate,
            TIME_FORMAT(appointment_time, '%H:%i') AS appointmentTime, reason, status
     FROM appointments
     WHERE doctor_id = ? AND status = 'Scheduled' AND appointment_date >= CURDATE()
     ORDER BY appointment_date, appointment_time LIMIT 5`, [doctorId]);

  const [recentRecords] = await db.query(
    `SELECT m.record_id AS id, CONCAT(p.first_name, ' ', p.last_name) AS patientName, m.visit_date AS visitDate,
            m.treatment, dg.condition_name AS diagnosisName
     FROM medical_records m
     INNER JOIN patients p ON p.patient_id = m.patient_id
     LEFT JOIN diagnosis dg ON dg.diagnosis_id = m.diagnosis_id
     WHERE m.doctor_id = ?
     ORDER BY m.visit_date DESC, m.record_id DESC LIMIT 4`, [doctorId]);

  const [patients] = await db.query(
    `SELECT patient_id AS id, CONCAT(first_name, ' ', last_name) AS name, email, date_of_birth AS dateOfBirth,
            gender, blood_group AS bloodGroup, status
     FROM patients WHERE patient_id IN (${ASSIGNED_PATIENTS_SQL})
     ORDER BY first_name LIMIT 5`, assignedParams);

  return { ...counts, profile, followups, appointments, recentRecords, patients };
}

// -------------------------------------------------------------- PATIENT
async function patientStats(patientId) {
  const [[counts]] = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM medical_records WHERE patient_id = ?) AS medicalRecords,
      (SELECT COUNT(*) FROM medical_records WHERE patient_id = ? AND prescription IS NOT NULL AND prescription <> '') AS activePrescriptions,
      (SELECT COUNT(*) FROM admissions WHERE patient_id = ?) AS admissionHistory,
      (SELECT COALESCE(SUM(total_amount - amount_paid), 0) FROM bills WHERE patient_id = ?) AS outstandingBalance`,
  [patientId, patientId, patientId, patientId]);

  const [[profile]] = await db.query(
    `SELECT CONCAT(first_name, ' ', last_name) AS name, date_of_birth AS dateOfBirth,
            TIMESTAMPDIFF(YEAR, date_of_birth, CURDATE()) AS age, gender, blood_group AS bloodGroup, phone
     FROM patients WHERE patient_id = ?`, [patientId]);

  const [appointments] = await db.query(
    `SELECT appointment_id AS id, patient_id AS patientId, doctor_id AS doctorId, appointment_date AS appointmentDate,
            TIME_FORMAT(appointment_time, '%H:%i') AS appointmentTime, reason, status
     FROM appointments
     WHERE patient_id = ? AND status = 'Scheduled' AND appointment_date >= CURDATE()
     ORDER BY appointment_date, appointment_time LIMIT 5`, [patientId]);

  const [recentRecords] = await db.query(
    `SELECT record_id AS id, patient_id AS patientId, doctor_id AS doctorId, diagnosis_id AS diagnosisId,
            visit_date AS visitDate, prescription, follow_up_date AS followUpDate
     FROM medical_records WHERE patient_id = ?
     ORDER BY visit_date DESC LIMIT 4`, [patientId]);

  // Care team = every doctor linked to the patient through records, appointments or admissions
  const [careTeam] = await db.query(
    `SELECT DISTINCT d.doctor_id AS id, CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS name,
            d.specialization, dep.name AS departmentName
     FROM doctors d
     INNER JOIN departments dep ON dep.department_id = d.department_id
     WHERE d.doctor_id IN (
       SELECT doctor_id FROM medical_records WHERE patient_id = ?
       UNION SELECT doctor_id FROM appointments WHERE patient_id = ?
       UNION SELECT doctor_id FROM admissions WHERE patient_id = ?)
     ORDER BY name`, [patientId, patientId, patientId]);

  return { ...counts, profile, appointments, recentRecords, careTeam };
}

// ---------------------------------------------------------------- STAFF
async function staffStats() {
  const [[counts]] = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM patients)                                AS registeredPatients,
      (SELECT COUNT(*) FROM rooms WHERE status = 'Available')        AS availableRooms,
      (SELECT COUNT(*) FROM admissions WHERE status = 'Admitted')    AS activeAdmissions`);
  return { ...counts, recentActivity: await recentActivity(), recentPatients: await recentPatients() };
}

// GET /api/dashboard/stats
router.get('/stats', async (req, res) => {
  try {
    const { role } = req.user;
    let data;
    if (role === 'admin') data = await adminStats();
    else if (role === 'doctor') data = await doctorStats(req.user.doctorId);
    else if (role === 'patient') data = await patientStats(req.user.patientId);
    else data = await staffStats();
    res.json({ role, ...data });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
