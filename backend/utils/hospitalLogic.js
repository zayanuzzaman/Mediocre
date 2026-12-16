// =====================================================================
// utils/hospitalLogic.js  -  business rules shared by several routes
// =====================================================================
const bcrypt = require('bcryptjs');
const db = require('../config/db');

// ---------------------------------------------------------------------
// ASSIGNED PATIENTS OF A DOCTOR
// A patient is "assigned" to a doctor if the doctor has ANY clinical
// link with them: a medical record, diagnosis, admission, appointment
// or surgery. UNION joins the five lists and removes duplicates.
// The query has five ? placeholders, all filled with the doctor's id.
// ---------------------------------------------------------------------
const ASSIGNED_PATIENTS_SQL = `
  SELECT patient_id FROM medical_records WHERE doctor_id = ?
  UNION SELECT patient_id FROM diagnosis    WHERE doctor_id = ?
  UNION SELECT patient_id FROM admissions   WHERE doctor_id = ?
  UNION SELECT patient_id FROM appointments WHERE doctor_id = ?
  UNION SELECT patient_id FROM surgeries    WHERE doctor_id = ?`;

function doctorParams(doctorId) {
  return [doctorId, doctorId, doctorId, doctorId, doctorId];
}

async function isAssignedPatient(doctorId, patientId) {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS total FROM (${ASSIGNED_PATIENTS_SQL}) AS assigned WHERE patient_id = ?`,
    [...doctorParams(doctorId), patientId]
  );
  return rows[0].total > 0;
}

// Can the logged-in user see this patient's information?
async function canAccessPatient(user, patientId) {
  if (user.role === 'admin' || user.role === 'staff') return true;
  if (user.role === 'patient') return Number(user.patientId) === Number(patientId);
  if (user.role === 'doctor') return isAssignedPatient(user.doctorId, patientId);
  return false;
}

// ---------------------------------------------------------------------
// BILL RECALCULATION
// amount_paid = SUM of all COMPLETED payments for the bill.
// status      = Paid / Partially paid / Pending.
// `conn` is the connection of the current transaction.
// ---------------------------------------------------------------------
async function recalculateBill(conn, billId) {
  const [[bill]] = await conn.query('SELECT total_amount FROM bills WHERE bill_id = ?', [billId]);
  if (!bill) return;

  const [[sum]] = await conn.query(
    "SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE bill_id = ? AND status = 'Completed'",
    [billId]
  );

  const paid = Number(sum.paid);
  const total = Number(bill.total_amount);
  let status = 'Pending';
  if (paid >= total) status = 'Paid';
  else if (paid > 0) status = 'Partially paid';

  await conn.query('UPDATE bills SET amount_paid = ?, status = ? WHERE bill_id = ?', [paid, status, billId]);
}

// ---------------------------------------------------------------------
// ROOM STATUS
// A room is 'Occupied' while it has an active ('Admitted') admission.
// When the last active admission ends, an Occupied room becomes
// 'Available'. Rooms under 'Maintenance' are left alone.
// ---------------------------------------------------------------------
async function refreshRoomStatus(conn, roomId) {
  if (!roomId) return;
  const [[count]] = await conn.query(
    "SELECT COUNT(*) AS active FROM admissions WHERE room_id = ? AND status = 'Admitted'",
    [roomId]
  );
  if (count.active > 0) {
    await conn.query("UPDATE rooms SET status = 'Occupied' WHERE room_id = ?", [roomId]);
  } else {
    await conn.query("UPDATE rooms SET status = 'Available' WHERE room_id = ? AND status = 'Occupied'", [roomId]);
  }
}

// ---------------------------------------------------------------------
// LOGIN ACCOUNTS
// When an admin/staff member registers a patient, doctor or staff
// member, a login account is created for them with a default password
// (from .env). The password is hashed with bcrypt before saving.
// ---------------------------------------------------------------------
async function createLoginAccount(conn, { name, email, role, patientId = null, doctorId = null, staffId = null }) {
  const defaultPassword = process.env.DEFAULT_PASSWORD || 'Welcome@123';
  const passwordHash = await bcrypt.hash(defaultPassword, 10);
  await conn.query(
    `INSERT INTO users (name, email, password_hash, role, patient_id, doctor_id, staff_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [name, email, passwordHash, role, patientId, doctorId, staffId]
  );
}

module.exports = {
  ASSIGNED_PATIENTS_SQL,
  doctorParams,
  isAssignedPatient,
  canAccessPatient,
  recalculateBill,
  refreshRoomStatus,
  createLoginAccount
};
