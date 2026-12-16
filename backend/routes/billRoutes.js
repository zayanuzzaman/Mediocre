// =====================================================================
// routes/billRoutes.js  -  Billing Management
//   GET    /api/bills            admin/staff: all | patient: own
//   GET    /api/bills/:id        (includes the bill's payments)
//   POST   /api/bills            generate a bill   (admin, staff)
//   PUT    /api/bills/:id        update            (admin, staff)
//   DELETE /api/bills/:id        (admin)
//
// amount_paid and status are NOT typed in by users. They are calculated
// from the payments table (see utils/hospitalLogic.js recalculateBill).
// Balance = total_amount - amount_paid (calculated, never stored).
// A bill that is not paid and is past its due date is shown as 'Overdue'.
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, emptyToNull, isValidDate, logActivity, handleDbError } = require('../utils/helpers');
const { recalculateBill } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken, allowRoles('admin', 'staff', 'patient'));

const BILL_SELECT = `
  SELECT b.bill_id AS id, b.patient_id AS patientId,
         CONCAT(p.first_name, ' ', p.last_name) AS patientName,
         b.admission_id AS admissionId, b.bill_date AS billDate, b.description,
         b.total_amount AS totalAmount, b.amount_paid AS amountPaid,
         (b.total_amount - b.amount_paid) AS balance, b.due_date AS dueDate,
         b.status AS paymentStatus,
         CASE WHEN b.status <> 'Paid' AND b.due_date < CURDATE() THEN 'Overdue' ELSE b.status END AS status
  FROM bills b
  INNER JOIN patients p ON p.patient_id = b.patient_id`;

function roleFilter(user) {
  if (user.role === 'patient') return { sql: ' AND b.patient_id = ?', params: [user.patientId] };
  return { sql: '', params: [] };
}

async function validateBill(body) {
  const missing = findMissing(body, {
    patientId: 'Patient', billDate: 'Bill date', description: 'Description', totalAmount: 'Total amount'
  });
  if (missing) return missing;
  if (!isValidDate(body.billDate)) return 'Please enter a valid bill date.';
  if (body.dueDate && !isValidDate(body.dueDate)) return 'Please enter a valid due date.';
  if (body.dueDate && body.dueDate < body.billDate) return 'Due date cannot be before the bill date.';
  if (Number.isNaN(Number(body.totalAmount)) || Number(body.totalAmount) <= 0) return 'Total amount must be greater than 0.';

  // If the bill is linked to an admission, it must be the same patient's admission
  const admissionId = emptyToNull(body.admissionId);
  if (admissionId) {
    const [[admission]] = await db.query('SELECT patient_id FROM admissions WHERE admission_id = ?', [admissionId]);
    if (!admission) return 'Selected admission does not exist.';
    if (Number(admission.patient_id) !== Number(body.patientId)) return 'The selected admission belongs to a different patient.';
  }
  return null;
}

router.get('/', async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${BILL_SELECT} WHERE 1 = 1 ${filter.sql} ORDER BY b.bill_date DESC, b.bill_id DESC`, filter.params);
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.get('/:id', async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${BILL_SELECT} WHERE b.bill_id = ? ${filter.sql}`, [req.params.id, ...filter.params]);
    if (rows.length === 0) return res.status(404).json({ message: 'Bill not found.' });
    const [payments] = await db.query(
      `SELECT payment_id AS id, payment_date AS paymentDate, amount, method, status, reference_no AS reference
       FROM payments WHERE bill_id = ? ORDER BY payment_date`,
      [req.params.id]
    );
    res.json({ ...rows[0], payments });
  } catch (error) {
    handleDbError(res, error);
  }
});

router.post('/', allowRoles('admin', 'staff'), async (req, res) => {
  const b = req.body;
  try {
    const error = await validateBill(b);
    if (error) return res.status(400).json({ message: error });
    // A new bill has no payments yet: amount_paid = 0, status = Pending
    const [result] = await db.query(
      `INSERT INTO bills (patient_id, admission_id, bill_date, description, total_amount, amount_paid, due_date, status)
       VALUES (?, ?, ?, ?, ?, 0, ?, 'Pending')`,
      [b.patientId, emptyToNull(b.admissionId), b.billDate, b.description.trim(), Number(b.totalAmount), emptyToNull(b.dueDate)]
    );
    await logActivity(req.user.userId, `Bill generated: ${b.description} (PKR ${Number(b.totalAmount).toLocaleString()})`);
    res.status(201).json({ message: 'Bill generated successfully.', id: result.insertId });
  } catch (err) {
    handleDbError(res, err);
  }
});

router.put('/:id', allowRoles('admin', 'staff'), async (req, res) => {
  const b = req.body;
  const conn = await db.getConnection();
  try {
    const error = await validateBill(b);
    if (error) return res.status(400).json({ message: error });

    await conn.beginTransaction();
    const [[bill]] = await conn.query('SELECT amount_paid FROM bills WHERE bill_id = ? FOR UPDATE', [req.params.id]);
    if (!bill) {
      await conn.rollback();
      return res.status(404).json({ message: 'Bill not found.' });
    }
    // The total cannot drop below what has already been paid
    if (Number(b.totalAmount) < Number(bill.amount_paid)) {
      await conn.rollback();
      return res.status(400).json({ message: `Total amount cannot be less than the amount already paid (PKR ${bill.amount_paid}).` });
    }
    await conn.query(
      `UPDATE bills SET patient_id = ?, admission_id = ?, bill_date = ?, description = ?, total_amount = ?, due_date = ?
       WHERE bill_id = ?`,
      [b.patientId, emptyToNull(b.admissionId), b.billDate, b.description.trim(), Number(b.totalAmount),
        emptyToNull(b.dueDate), req.params.id]
    );
    // Total changed, so the Paid / Partially paid / Pending status may change too
    await recalculateBill(conn, req.params.id);
    await conn.commit();
    await logActivity(req.user.userId, `Bill #${req.params.id} updated`);
    res.json({ message: 'Bill updated successfully.' });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

router.delete('/:id', allowRoles('admin'), async (req, res) => {
  try {
    // Fails with "linked to other records" if the bill has payments
    const [result] = await db.query('DELETE FROM bills WHERE bill_id = ?', [req.params.id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Bill not found.' });
    await logActivity(req.user.userId, `Bill #${req.params.id} deleted`);
    res.json({ message: 'Bill deleted.' });
  } catch (error) {
    handleDbError(res, error);
  }
});

module.exports = router;
