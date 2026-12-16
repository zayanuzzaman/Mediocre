# MediCore – SQL Queries Used

All queries below are taken from the backend route files. In the code, values
are never pasted into the SQL text: they are sent as `?` placeholders (prepared
statements). In this document `?` marks those places.

The DDL (`CREATE DATABASE`, `CREATE TABLE`, `PRIMARY KEY`, `FOREIGN KEY`,
`NOT NULL`, `UNIQUE`, `DEFAULT`, `CHECK`, `ALTER TABLE`) is in
`database/schema.sql`, and the sample `INSERT`s are in `database/seed.sql`.

---

## 1. Authentication (`authRoutes.js`)

```sql
-- Login: find the account (password is then checked with bcrypt in Node.js)
SELECT * FROM users WHERE email = ?;

-- Restore session
SELECT * FROM users WHERE user_id = ?;

-- Create a login account when a patient/doctor/staff member is registered (hospitalLogic.js)
INSERT INTO users (name, email, password_hash, role, patient_id, doctor_id, staff_id)
VALUES (?, ?, ?, ?, ?, ?, ?);
```

## 2. Patients (`patientRoutes.js`)

```sql
-- List with calculated full name and age; optional search and status filter
SELECT p.patient_id AS id, CONCAT(p.first_name, ' ', p.last_name) AS name, p.email, p.phone,
       p.date_of_birth AS dateOfBirth, TIMESTAMPDIFF(YEAR, p.date_of_birth, CURDATE()) AS age,
       p.gender, p.blood_group AS bloodGroup, p.address, p.status
FROM patients p
WHERE 1 = 1
  AND (CONCAT(p.first_name, ' ', p.last_name) LIKE ? OR p.email LIKE ? OR p.phone LIKE ?)   -- ?search=
  AND p.status = ?                                                                         -- ?status=
ORDER BY p.created_at DESC;

-- Register (inside a transaction, followed by INSERT INTO users)
INSERT INTO patients (first_name, last_name, email, phone, date_of_birth, gender, blood_group, address, status)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);

-- Update profile + keep login in sync
UPDATE patients SET first_name = ?, last_name = ?, email = ?, phone = ?, date_of_birth = ?,
       gender = ?, blood_group = ?, address = ?, status = ?
WHERE patient_id = ?;
UPDATE users SET name = ?, email = ? WHERE patient_id = ?;

-- Delete (blocked by foreign keys if the patient has records)
DELETE FROM patients WHERE patient_id = ?;

-- Medical history of one patient (INNER JOIN + LEFT JOIN)
SELECT m.visit_date, m.treatment, m.prescription, m.follow_up_date,
       CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS doctorName, dg.condition_name AS diagnosisName
FROM medical_records m
INNER JOIN doctors d ON d.doctor_id = m.doctor_id
LEFT JOIN diagnosis dg ON dg.diagnosis_id = m.diagnosis_id
WHERE m.patient_id = ?
ORDER BY m.visit_date DESC;
```

## 3. Assigned patients of a doctor (`hospitalLogic.js`) – subquery with UNION

```sql
SELECT ... FROM patients p
WHERE p.patient_id IN (
  SELECT patient_id FROM medical_records WHERE doctor_id = ?
  UNION SELECT patient_id FROM diagnosis    WHERE doctor_id = ?
  UNION SELECT patient_id FROM admissions   WHERE doctor_id = ?
  UNION SELECT patient_id FROM appointments WHERE doctor_id = ?
  UNION SELECT patient_id FROM surgeries    WHERE doctor_id = ?);

-- "Is patient X assigned to doctor Y?"
SELECT COUNT(*) AS total FROM ( <the UNION above> ) AS assigned WHERE patient_id = ?;
```

## 4. Doctors, departments, staff

```sql
-- Doctors with department name (INNER JOIN)
SELECT d.doctor_id, CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS name, d.specialization,
       dep.name AS departmentName, d.availability, d.years_experience
FROM doctors d
INNER JOIN departments dep ON dep.department_id = d.department_id
ORDER BY d.first_name, d.last_name;

INSERT INTO doctors (first_name, last_name, email, phone, specialization, department_id, availability, years_experience)
VALUES (?, ?, ?, ?, ?, ?, ?, ?);
UPDATE doctors SET first_name = ?, last_name = ?, email = ?, phone = ?, specialization = ?,
       department_id = ?, availability = ?, years_experience = ? WHERE doctor_id = ?;
DELETE FROM doctors WHERE doctor_id = ?;

-- Departments with head doctor (LEFT JOIN) and counts (correlated subqueries)
SELECT dep.department_id, dep.name, CONCAT('Dr. ', h.first_name, ' ', h.last_name) AS headDoctorName,
       dep.location, dep.phone,
       (SELECT COUNT(*) FROM doctors d WHERE d.department_id = dep.department_id) AS doctorCount,
       (SELECT COUNT(*) FROM staff s   WHERE s.department_id = dep.department_id) AS staffCount
FROM departments dep
LEFT JOIN doctors h ON h.doctor_id = dep.head_doctor_id
ORDER BY dep.name;

-- Rule check: department head must work in the department
SELECT department_id FROM doctors WHERE doctor_id = ?;
UPDATE departments SET name = ?, head_doctor_id = ?, location = ?, phone = ?, description = ? WHERE department_id = ?;

-- Staff with department (LEFT JOIN because department is optional)
SELECT s.staff_id, CONCAT(s.first_name, ' ', s.last_name) AS name, s.job_title, dep.name AS departmentName, s.shift, s.status
FROM staff s
LEFT JOIN departments dep ON dep.department_id = s.department_id;
```

## 5. Medical records and diagnosis

```sql
SELECT m.record_id, CONCAT(p.first_name, ' ', p.last_name) AS patientName,
       CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS doctorName, dg.condition_name AS diagnosisName,
       m.visit_date, m.treatment, m.prescription, m.follow_up_date
FROM medical_records m
INNER JOIN patients p ON p.patient_id = m.patient_id
INNER JOIN doctors d  ON d.doctor_id  = m.doctor_id
LEFT JOIN diagnosis dg ON dg.diagnosis_id = m.diagnosis_id
WHERE m.patient_id = ?                      -- patient role
ORDER BY m.visit_date DESC;

-- Rule: chosen diagnosis must belong to the same patient
SELECT patient_id FROM diagnosis WHERE diagnosis_id = ?;

-- Ownership check before a doctor edits/deletes
SELECT doctor_id FROM medical_records WHERE record_id = ?;

INSERT INTO medical_records (patient_id, doctor_id, diagnosis_id, visit_date, treatment, prescription, follow_up_date)
VALUES (?, ?, ?, ?, ?, ?, ?);
UPDATE medical_records SET patient_id = ?, doctor_id = ?, diagnosis_id = ?, visit_date = ?,
       treatment = ?, prescription = ?, follow_up_date = ? WHERE record_id = ?;
DELETE FROM medical_records WHERE record_id = ?;

INSERT INTO diagnosis (patient_id, doctor_id, diagnosis_date, condition_name, severity, notes) VALUES (?, ?, ?, ?, ?, ?);
UPDATE diagnosis SET patient_id = ?, doctor_id = ?, diagnosis_date = ?, condition_name = ?, severity = ?, notes = ?
WHERE diagnosis_id = ?;
DELETE FROM diagnosis WHERE diagnosis_id = ?;   -- blocked if a medical record references it
```

## 6. Rooms and admissions (transactions)

```sql
-- Rooms with the patient currently in them (scalar subquery)
SELECT r.room_id, r.room_number, r.room_type, r.floor, r.daily_rate, r.status,
       (SELECT CONCAT(p.first_name, ' ', p.last_name)
          FROM admissions a INNER JOIN patients p ON p.patient_id = a.patient_id
         WHERE a.room_id = r.room_id AND a.status = 'Admitted' LIMIT 1) AS currentPatient
FROM rooms r
ORDER BY r.floor, r.room_number;

-- Admit (transaction)
START TRANSACTION;
SELECT room_type, status FROM rooms WHERE room_id = ? FOR UPDATE;
SELECT COUNT(*) AS total FROM admissions WHERE room_id = ? AND status = 'Admitted' AND admission_id <> ?;
SELECT COUNT(*) AS total FROM admissions WHERE patient_id = ? AND status = 'Admitted' AND admission_id <> ?;
INSERT INTO admissions (patient_id, room_id, doctor_id, admission_date, discharge_date, reason, status)
VALUES (?, ?, ?, ?, NULL, ?, 'Admitted');
UPDATE rooms SET status = 'Occupied' WHERE room_id = ?;
COMMIT;

-- Discharge (transaction)
START TRANSACTION;
UPDATE admissions SET status = 'Discharged', discharge_date = ? WHERE admission_id = ?;
SELECT COUNT(*) AS active FROM admissions WHERE room_id = ? AND status = 'Admitted';
UPDATE rooms SET status = 'Available' WHERE room_id = ? AND status = 'Occupied';   -- when active = 0
COMMIT;

-- Admissions list with names (three INNER JOINs)
SELECT a.admission_id, CONCAT(p.first_name, ' ', p.last_name) AS patientName, r.room_number,
       CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS doctorName, a.admission_date, a.discharge_date, a.status
FROM admissions a
INNER JOIN patients p ON p.patient_id = a.patient_id
INNER JOIN rooms r    ON r.room_id    = a.room_id
INNER JOIN doctors d  ON d.doctor_id  = a.doctor_id
ORDER BY a.status = 'Admitted' DESC, a.admission_date DESC;
```

## 7. Bills and payments

```sql
-- Bills with calculated balance and Overdue status (CASE expression)
SELECT b.bill_id, CONCAT(p.first_name, ' ', p.last_name) AS patientName, b.description,
       b.total_amount, b.amount_paid, (b.total_amount - b.amount_paid) AS balance, b.due_date,
       CASE WHEN b.status <> 'Paid' AND b.due_date < CURDATE() THEN 'Overdue' ELSE b.status END AS status
FROM bills b
INNER JOIN patients p ON p.patient_id = b.patient_id
ORDER BY b.bill_date DESC;

INSERT INTO bills (patient_id, admission_id, bill_date, description, total_amount, amount_paid, due_date, status)
VALUES (?, ?, ?, ?, ?, 0, ?, 'Pending');

-- Record a payment (transaction)
START TRANSACTION;
SELECT total_amount, amount_paid FROM bills WHERE bill_id = ? FOR UPDATE;
INSERT INTO payments (bill_id, payment_date, amount, method, status, reference_no) VALUES (?, ?, ?, ?, ?, ?);
-- recalculateBill():
SELECT total_amount FROM bills WHERE bill_id = ?;
SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE bill_id = ? AND status = 'Completed';
UPDATE bills SET amount_paid = ?, status = ? WHERE bill_id = ?;
COMMIT;

-- Payments a patient may see (JOIN through bills)
SELECT pay.payment_id, pay.bill_id, b.description, pay.payment_date, pay.amount, pay.method, pay.status, pay.reference_no
FROM payments pay
INNER JOIN bills b    ON b.bill_id = pay.bill_id
INNER JOIN patients p ON p.patient_id = b.patient_id
WHERE b.patient_id = ?;
```

## 8. Suppliers, medicines, appointments, surgeries

```sql
-- Suppliers with their medicines (LEFT JOIN + GROUP BY + COUNT + GROUP_CONCAT)
SELECT s.supplier_id, s.name, s.contact_person, s.email, s.phone, s.status,
       COUNT(m.medicine_id) AS medicineCount,
       GROUP_CONCAT(m.name ORDER BY m.name SEPARATOR ', ') AS suppliedMedicines
FROM suppliers s
LEFT JOIN medicines m ON m.supplier_id = s.supplier_id
GROUP BY s.supplier_id
ORDER BY s.name;

-- Medicines with calculated low-stock flag
SELECT m.medicine_id, m.name, s.name AS supplierName, m.stock, m.reorder_level, (m.stock <= m.reorder_level) AS lowStock
FROM medicines m
LEFT JOIN suppliers s ON s.supplier_id = m.supplier_id
ORDER BY m.name;

-- Low-stock report
SELECT ... FROM medicines m LEFT JOIN suppliers s ON s.supplier_id = m.supplier_id
WHERE m.stock <= m.reorder_level ORDER BY m.stock;

-- Appointment double-booking checks
SELECT COUNT(*) AS total FROM appointments
WHERE doctor_id = ? AND appointment_date = ? AND appointment_time = ? AND status <> 'Cancelled' AND appointment_id <> ?;
SELECT COUNT(*) AS total FROM appointments
WHERE patient_id = ? AND appointment_date = ? AND appointment_time = ? AND status <> 'Cancelled' AND appointment_id <> ?;
INSERT INTO appointments (patient_id, doctor_id, appointment_date, appointment_time, reason, status)
VALUES (?, ?, ?, ?, ?, 'Scheduled');
UPDATE appointments SET status = 'Cancelled' WHERE appointment_id = ?;

-- Surgery conflicts (per day)
SELECT room_type, status FROM rooms WHERE room_id = ?;
SELECT COUNT(*) AS total FROM surgeries
WHERE room_id = ? AND operation_date = ? AND status <> 'Cancelled' AND surgery_id <> ?;
SELECT COUNT(*) AS total FROM surgeries
WHERE doctor_id = ? AND operation_date = ? AND status <> 'Cancelled' AND surgery_id <> ?;
```

## 9. Dashboards (`dashboardRoutes.js`) – aggregate functions

```sql
-- Administrator
SELECT
  (SELECT COUNT(*) FROM patients)                                  AS totalPatients,
  (SELECT COUNT(*) FROM doctors)                                   AS totalDoctors,
  (SELECT COUNT(*) FROM staff)                                     AS totalStaff,
  (SELECT COUNT(*) FROM departments)                               AS totalDepartments,
  (SELECT COUNT(*) FROM rooms WHERE status = 'Available')          AS availableRooms,
  (SELECT COUNT(*) FROM admissions WHERE status = 'Admitted')      AS activeAdmissions,
  (SELECT COUNT(*) FROM bills WHERE status <> 'Paid')              AS outstandingBills,
  (SELECT COALESCE(SUM(total_amount - amount_paid), 0) FROM bills) AS outstandingAmount,
  (SELECT COALESCE(SUM(stock), 0) FROM medicines)                  AS medicineStock,
  (SELECT COUNT(*) FROM medicines WHERE stock <= reorder_level)    AS reorderCount;

-- Recent activity (minutes calculated by MySQL)
SELECT a.message, u.name AS userName, TIMESTAMPDIFF(MINUTE, a.created_at, NOW()) AS minutesAgo
FROM activity_log a LEFT JOIN users u ON u.user_id = a.user_id
ORDER BY a.created_at DESC LIMIT 6;

-- Doctor: upcoming follow-ups and appointments
SELECT COUNT(*) FROM medical_records WHERE doctor_id = ? AND follow_up_date >= CURDATE();
SELECT COUNT(*) FROM appointments WHERE doctor_id = ? AND status = 'Scheduled' AND appointment_date >= CURDATE();

-- Patient: outstanding balance and care team (DISTINCT + subquery)
SELECT COALESCE(SUM(total_amount - amount_paid), 0) FROM bills WHERE patient_id = ?;
SELECT DISTINCT d.doctor_id, CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS name, d.specialization, dep.name
FROM doctors d INNER JOIN departments dep ON dep.department_id = d.department_id
WHERE d.doctor_id IN (SELECT doctor_id FROM medical_records WHERE patient_id = ?
                      UNION SELECT doctor_id FROM appointments WHERE patient_id = ?
                      UNION SELECT doctor_id FROM admissions WHERE patient_id = ?);
```

## 10. Extra report queries (GROUP BY / HAVING) for your viva demo

These are not called by the app, but they run on the same database. Try them
in MySQL Workbench to show GROUP BY and HAVING.

```sql
USE medicore_db;

-- 1. Number of doctors in each department
SELECT dep.name AS department, COUNT(d.doctor_id) AS doctors
FROM departments dep
LEFT JOIN doctors d ON d.department_id = dep.department_id
GROUP BY dep.department_id, dep.name
ORDER BY doctors DESC;

-- 2. Patients who owe more than PKR 10,000 in total (HAVING filters groups)
SELECT p.patient_id, CONCAT(p.first_name, ' ', p.last_name) AS patient,
       SUM(b.total_amount - b.amount_paid) AS total_due
FROM patients p
INNER JOIN bills b ON b.patient_id = p.patient_id
GROUP BY p.patient_id, p.first_name, p.last_name
HAVING SUM(b.total_amount - b.amount_paid) > 10000
ORDER BY total_due DESC;

-- 3. Doctors with more than 2 non-cancelled appointments
SELECT CONCAT('Dr. ', d.first_name, ' ', d.last_name) AS doctor, COUNT(*) AS appointments
FROM appointments a
INNER JOIN doctors d ON d.doctor_id = a.doctor_id
WHERE a.status <> 'Cancelled'
GROUP BY d.doctor_id, d.first_name, d.last_name
HAVING COUNT(*) > 2;

-- 4. Revenue received per payment method
SELECT method, COUNT(*) AS payments, SUM(amount) AS total_received
FROM payments
WHERE status = 'Completed'
GROUP BY method
ORDER BY total_received DESC;

-- 5. Average feedback rating per service
SELECT service, ROUND(AVG(rating), 1) AS average_rating, COUNT(*) AS responses
FROM feedback
GROUP BY service;

-- 6. Room occupancy summary by room type
SELECT room_type,
       COUNT(*) AS total_rooms,
       SUM(status = 'Occupied') AS occupied,
       SUM(status = 'Available') AS available
FROM rooms
GROUP BY room_type;

-- 7. Total stock value per supplier (stock × unit price)
SELECT s.name AS supplier, SUM(m.stock * m.unit_price) AS stock_value
FROM suppliers s
INNER JOIN medicines m ON m.supplier_id = s.supplier_id
GROUP BY s.supplier_id, s.name
ORDER BY stock_value DESC;

-- 8. Patients who have never had an appointment (subquery with NOT IN)
SELECT CONCAT(first_name, ' ', last_name) AS patient
FROM patients
WHERE patient_id NOT IN (SELECT patient_id FROM appointments);

-- 9. Medicines priced above the average price (subquery in WHERE)
SELECT name, unit_price
FROM medicines
WHERE unit_price > (SELECT AVG(unit_price) FROM medicines);

-- 10. Each patient's number of admissions, including patients with none (LEFT JOIN)
SELECT CONCAT(p.first_name, ' ', p.last_name) AS patient, COUNT(a.admission_id) AS admissions
FROM patients p
LEFT JOIN admissions a ON a.patient_id = p.patient_id
GROUP BY p.patient_id, p.first_name, p.last_name
ORDER BY admissions DESC;
```
