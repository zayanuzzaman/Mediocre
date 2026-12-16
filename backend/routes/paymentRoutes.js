// =====================================================================
// routes/paymentRoutes.js  -  Payment Management
//   GET    /api/payments          admin/staff: all | patient: payments on own bills
//   GET    /api/payments/:id
//   POST   /api/payments          record a payment   (admin, staff)
//   PUT    /api/payments/:id      update             (admin, staff)
//   DELETE /api/payments/:id      (admin)
//
// Every change re-calculates the bill's amount_paid and status inside a
// transaction. A completed payment can never be larger than the bill's
// outstanding balance.
// =====================================================================
const express = require('express');
const db = require('../config/db');
const { verifyToken } = require('../middleware/authMiddleware');
const { allowRoles } = require('../middleware/roleMiddleware');
const { findMissing, emptyToNull, isValidDate, logActivity, handleDbError } = require('../utils/helpers');
const { recalculateBill } = require('../utils/hospitalLogic');

const router = express.Router();
router.use(verifyToken, allowRoles('admin', 'staff', 'patient'));

const PAYMENT_SELECT = `
  SELECT pay.payment_id AS id, pay.bill_id AS billId, b.description AS billDescription,
         b.patient_id AS patientId, CONCAT(p.first_name, ' ', p.last_name) AS patientName,
         pay.payment_date AS paymentDate, pay.amount, pay.method, pay.status, pay.reference_no AS reference
  FROM payments pay
  INNER JOIN bills b    ON b.bill_id = pay.bill_id
  INNER JOIN patients p ON p.patient_id = b.patient_id`;

function roleFilter(user) {
  if (user.role === 'patient') return { sql: ' AND b.patient_id = ?', params: [user.patientId] };
  return { sql: '', params: [] };
}

function validatePayment(body) {
  const missing = findMissing(body, {
    billId: 'Bill', paymentDate: 'Payment date', amount: 'Amount', method: 'Payment method', status: 'Status'
  });
  if (missing) return missing;
  if (!isValidDate(body.paymentDate)) return 'Please enter a valid payment date.';
  if (Number.isNaN(Number(body.amount)) || Number(body.amount) <= 0) return 'Payment amount must be greater than 0.';
  return null;
}

// Makes a reference number like "MC-PAY-LX3K9A" when the user leaves it empty
function makeReference() {
  return `MC-PAY-${Date.now().toString(36).toUpperCase()}`;
}

router.get('/', async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${PAYMENT_SELECT} WHERE 1 = 1 ${filter.sql} ORDER BY pay.payment_date DESC, pay.payment_id DESC`, filter.params);
    res.json(rows);
  } catch (error) {
    handleDbError(res, error);
  }
});

router.get('/:id', async (req, res) => {
  try {
    const filter = roleFilter(req.user);
    const [rows] = await db.query(`${PAYMENT_SELECT} WHERE pay.payment_id = ? ${filter.sql}`, [req.params.id, ...filter.params]);
    if (rows.length === 0) return res.status(404).json({ message: 'Payment not found.' });
    res.json(rows[0]);
  } catch (error) {
    handleDbError(res, error);
  }
});

// POST /api/payments
router.post('/', allowRoles('admin', 'staff'), async (req, res) => {
  const error = validatePayment(req.body);
  if (error) return res.status(400).json({ message: error });
  const b = req.body;
  const amount = Number(b.amount);

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    // Lock the bill row while we check the balance
    const [[bill]] = await conn.query('SELECT total_amount, amount_paid FROM bills WHERE bill_id = ? FOR UPDATE', [b.billId]);
    if (!bill) {
      await conn.rollback();
      return res.status(400).json({ message: 'Select a valid bill for this payment.' });
    }
    const balance = Number(bill.total_amount) - Number(bill.amount_paid);
    if (b.status === 'Completed' && amount > balance) {
      await conn.rollback();
      return res.status(400).json({ message: `Payment exceeds the outstanding balance of PKR ${balance.toLocaleString()}.` });
    }
    // Step 1: save the payment
    const [result] = await conn.query(
      `INSERT INTO payments (bill_id, payment_date, amount, method, status, reference_no)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [b.billId, b.paymentDate, amount, b.method, b.status, emptyToNull(b.reference) || makeReference()]
    );
    // Step 2: update the bill's amount_paid and status
    await recalculateBill(conn, b.billId);
    await conn.commit();

    await logActivity(req.user.userId, `Payment of PKR ${amount.toLocaleString()} received for bill #${b.billId}`);
    res.status(201).json({ message: 'Payment recorded and bill balance updated.', id: result.insertId });
  } catch (err) {
    await conn.rollback();
    handleDbError(res, err);
  } finally {
    conn.release();
  }
});

// PUT /api/payments/:id
router.put('/:id', allowRoles('admin', 'staff'), async (req, res) => {
  const error = validatePayment(req.body);
  if (error) return res.status(400).json({ message: error });
  const b = req.body;
  const amount = Number(b.amount);

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[old]] = await conn.query('SELECT bill_id, amount, status FROM payments WHERE payment_id = ?', [req.params.id]);
    if (!old) {
      await conn.rollback();
      return res.status(404).json({ message: 'Payment not found.' });
    }
    const [[bill]] = await conn.query('SELECT total_amount, amount_paid FROM bills WHERE bill_id = ? FOR UPDATE', [b.billId]);
    if (!bill) {
      await conn.rollback();
      return res.status(400).json({ message: 'Select a valid bill for this payment.' });
    }
    // If this payment was already counted in the same bill, add it back before checking
    const alreadyCounted = old.status === 'Completed' && Number(old.bill_id) === Number(b.billId) ? Number(old.amount) : 0;
    const available = Number(bill.total_amount) - Number(bill.amount_paid) + alreadyCounted;
    if (b.status === 'Completed' && amount > available) {
      await conn.rollback();
      return res.status(400).json({ message: `Payment exceeds the outstanding balance of PKR ${available.toLocaleString()}.` });
    }
    await conn.query(
      'UPDATE payments SET bill_id = ?, payment_date = ?, amount = ?, method = ?, status = ?, reference_no = ? WHERE payment_id = ?',
      [b.billId, b.paymentDate, amount, b.method, b.status, emptyToNull(b.reference) || makeReference(), req.params.id]
    );
    // Recalculate the old bill and (if it changed) the new bill
    await recalculateBill(conn, old.bill_id);
    if (Number(old.bill_id) !== Number(b.billId)) await recalculateBill(conn, b.billId);
    await conn.commit();

    await logActivity(req.user.userId, `Payment #${req.params.id} updated (${b.status})`);
    res.json({ message: 'Payment updated and bill balance recalculated.' });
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
    const [[old]] = await conn.query('SELECT bill_id FROM payments WHERE payment_id = ?', [req.params.id]);
    if (!old) {
      await conn.rollback();
      return res.status(404).json({ message: 'Payment not found.' });
    }
    await conn.query('DELETE FROM payments WHERE payment_id = ?', [req.params.id]);
    await recalculateBill(conn, old.bill_id);
    await conn.commit();
    await logActivity(req.user.userId, `Payment #${req.params.id} deleted`);
    res.json({ message: 'Payment deleted and bill balance recalculated.' });
  } catch (error) {
    await conn.rollback();
    handleDbError(res, error);
  } finally {
    conn.release();
  }
});

module.exports = router;
