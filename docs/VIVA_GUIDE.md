# MediCore – Viva Preparation Guide

This guide explains the database design and the backend in simple language,
with the questions examiners usually ask.

---

## 1. The system in one picture

```
 Browser (index.html + styles.css + app.js)
      │   fetch('/api/patients', { headers: { Authorization: 'Bearer <token>' } })
      ▼
 Express server (server.js)
      │   1. authMiddleware  → is the token valid? who is the user?
      │   2. roleMiddleware  → is this role allowed?
      │   3. route handler   → validate input, run SQL
      ▼
 mysql2  ──►  MySQL database medicore_db (20 tables)
      │
      ▼
 JSON answer goes back to the browser, which redraws the table
```

This is a **three-tier architecture**: presentation (frontend), application logic
(Node/Express), data (MySQL).

---

## 2. Tables and why each one exists

| # | Table | Why it exists | Primary key | Foreign keys |
|---|---|---|---|---|
| 1 | departments | hospital units (Cardiology…) | department_id | head_doctor_id → doctors |
| 2 | doctors | physician profiles | doctor_id | department_id → departments |
| 3 | staff | non-doctor employees | staff_id | department_id → departments |
| 4 | patients | registered patients | patient_id | – |
| 5 | users | login accounts for all 4 roles | user_id | patient_id, doctor_id, staff_id |
| 6 | emergency_contacts | people to call for a patient | contact_id | patient_id |
| 7 | insurance | patient insurance policies | insurance_id | patient_id |
| 8 | rooms | wards, ICU, operating theatres | room_id | – |
| 9 | admissions | a patient's hospital stay | admission_id | patient_id, room_id, doctor_id |
| 10 | diagnosis | conditions found by doctors | diagnosis_id | patient_id, doctor_id |
| 11 | medical_records | notes from each visit | record_id | patient_id, doctor_id, diagnosis_id |
| 12 | bills | charges to a patient | bill_id | patient_id, admission_id |
| 13 | payments | money received against a bill | payment_id | bill_id |
| 14 | suppliers | medicine companies | supplier_id | – |
| 15 | medicines | pharmacy inventory | medicine_id | supplier_id |
| 16 | ambulances | vehicle fleet | ambulance_id | – |
| 17 | surgeries | operations | surgery_id | patient_id, doctor_id, room_id |
| 18 | feedback | patient ratings/comments | feedback_id | patient_id, doctor_id |
| 19 | appointments | doctor bookings (**new**) | appointment_id | patient_id, doctor_id |
| 20 | activity_log | "recent activity" on dashboards | activity_id | user_id |

Tables 1–4 and 6–18 are the 17 entities of the ER diagram. `appointments` was
added because the proposal promises appointment scheduling. `users` stores
logins, and `activity_log` feeds the dashboard.

### Why these primary keys?

Every table uses a **surrogate key**: an `INT AUTO_INCREMENT` number.

- Natural values like email, phone or policy number **can change**. A primary key should never change, because other tables point to it.
- An integer is small and fast to compare in joins.
- MySQL generates it automatically, so it is always unique and never NULL.

Values that must be unique but can change get a separate `UNIQUE` constraint:
`patients.email`, `rooms.room_number`, `insurance.policy_number`,
`ambulances.vehicle_number`, `payments.reference_no`, `users.email`,
`medicines.name`, `suppliers.name`, `departments.name`.

### Why foreign keys?

A foreign key makes MySQL guarantee that a reference points to a real row
(**referential integrity**):

- You cannot create an admission for patient 99 if patient 99 does not exist (MySQL error → our API returns 400).
- You cannot delete a patient who still has bills (MySQL error `ER_ROW_IS_REFERENCED` → our API returns 409 "linked to other records").

Delete rules used:

- **RESTRICT** (default) almost everywhere, so you cannot delete a parent that has children.
- **CASCADE** on `users.patient_id/doctor_id/staff_id`: deleting a patient profile also deletes their login.
- **SET NULL** on `departments.head_doctor_id` and `activity_log.user_id`: the department/log entry stays, it just loses the link.

---

## 3. Relationships (cardinality)

| Relationship | Type | Implemented by |
|---|---|---|
| Department – Doctor | 1 : N | doctors.department_id |
| Department – Staff | 1 : N | staff.department_id (nullable) |
| Department – Head doctor | 1 : 1 (optional) | departments.head_doctor_id |
| Patient – Medical record | 1 : N | medical_records.patient_id |
| Doctor – Medical record | 1 : N | medical_records.doctor_id |
| Patient – Diagnosis | 1 : N | diagnosis.patient_id |
| Doctor – Diagnosis | 1 : N | diagnosis.doctor_id |
| Diagnosis – Medical record | 1 : N (optional) | medical_records.diagnosis_id |
| Patient – Admission | 1 : N | admissions.patient_id |
| Room – Admission | 1 : N over time, max 1 active | admissions.room_id + backend rule |
| Doctor – Admission | 1 : N | admissions.doctor_id |
| Patient – Bill | 1 : N | bills.patient_id |
| Admission – Bill | 1 : N (optional) | bills.admission_id |
| Bill – Payment | 1 : N | payments.bill_id |
| Supplier – Medicine | 1 : N | medicines.supplier_id |
| Patient – Insurance | 1 : N | insurance.patient_id |
| Patient – Feedback | 1 : N | feedback.patient_id |
| Doctor – Feedback | 1 : N (optional) | feedback.doctor_id |
| Patient – Emergency contact | 1 : N | emergency_contacts.patient_id |
| Patient – Surgery / Doctor – Surgery | 1 : N each | surgeries.patient_id, surgeries.doctor_id |
| Room – Surgery | 1 : N | surgeries.room_id |
| Patient – Appointment / Doctor – Appointment | 1 : N each | appointments.patient_id, appointments.doctor_id |

**Rule to remember:** in a 1 : N relationship the foreign key always goes in the
table on the **"many"** side.

**Patients ↔ Doctors is many-to-many.** One patient sees many doctors and one
doctor sees many patients. A M:N relationship needs a junction table. Here
`appointments`, `medical_records`, `admissions`, `diagnosis` and `surgeries`
each act as one, holding both `patient_id` and `doctor_id`.

### Corrected ER diagram

```mermaid
erDiagram
  DEPARTMENTS ||--o{ DOCTORS : employs
  DEPARTMENTS ||--o{ STAFF : employs
  DOCTORS |o--o| DEPARTMENTS : heads
  PATIENTS ||--o{ MEDICAL_RECORDS : has
  DOCTORS ||--o{ MEDICAL_RECORDS : writes
  DIAGNOSIS |o--o{ MEDICAL_RECORDS : "referenced by"
  PATIENTS ||--o{ DIAGNOSIS : has
  DOCTORS ||--o{ DIAGNOSIS : records
  PATIENTS ||--o{ ADMISSIONS : has
  ROOMS ||--o{ ADMISSIONS : hosts
  DOCTORS ||--o{ ADMISSIONS : admits
  PATIENTS ||--o{ BILLS : receives
  ADMISSIONS |o--o{ BILLS : "billed for"
  BILLS ||--o{ PAYMENTS : "paid by"
  SUPPLIERS |o--o{ MEDICINES : supplies
  PATIENTS ||--o{ INSURANCE : holds
  PATIENTS ||--o{ FEEDBACK : submits
  DOCTORS |o--o{ FEEDBACK : about
  PATIENTS ||--o{ EMERGENCY_CONTACTS : lists
  PATIENTS ||--o{ SURGERIES : undergoes
  DOCTORS ||--o{ SURGERIES : performs
  ROOMS |o--o{ SURGERIES : "operating room"
  PATIENTS ||--o{ APPOINTMENTS : books
  DOCTORS ||--o{ APPOINTMENTS : attends
  PATIENTS |o--o| USERS : "logs in as"
  DOCTORS |o--o| USERS : "logs in as"
  STAFF |o--o| USERS : "logs in as"
```

(Paste this into https://mermaid.live to see it drawn. Ambulances has no
relationships, so it is not shown.)

---

## 4. Changes to the original ER diagram, and why

| # | Original ER diagram | Final database | Reason |
|---|---|---|---|
| 1 | Diagnosis had `rec_ID` (FK to Medical Record) | Diagnosis has `patient_id` + `doctor_id`; Medical Record has an optional `diagnosis_id` | The requirements say "one patient has many diagnoses" and "one doctor records many diagnoses". The frontend also lets a record pick a diagnosis. A diagnosis can now exist on its own, and many visits can refer to the same diagnosis. |
| 2 | Admission had no doctor | Added `admissions.doctor_id` (admitting doctor) | The frontend has an "Admitting doctor" field, and doctors must see "their" admissions. |
| 3 | Department ↔ Doctor both pointed at each other | Kept both, but `head_doctor_id` is added with `ALTER TABLE` after `doctors` exists, and is nullable | Circular foreign keys: neither table can be created first with both FKs. Seed data inserts departments with no head, then doctors, then `UPDATE`s the heads. |
| 4 | Emergency Contacts had `Patient_Name` | Renamed to `contact_name` | Storing the patient's name again would repeat data that is already in `patients` (breaks 3NF). The column really holds the contact person's name. |
| 5 | Patient form had a free-text "Emergency contact" | Removed from `patients` | The same fact would be stored in two places (patients + emergency_contacts), which can become inconsistent. |
| 6 | Supplier form had a free-text "Supplied medicines" | Removed; calculated with `GROUP_CONCAT` from `medicines` | The supplier→medicine relationship already exists through `medicines.supplier_id`. |
| 7 | Bill had `Tax`, `Discount`, `Payment_Status`; frontend typed "Amount paid" | `total_amount` (final payable amount), `amount_paid` and `status` maintained automatically from `payments` | Paid amount comes from the payments table, so users should not type it. Tax and discount are not used anywhere in the frontend, so `total_amount` is the final amount. |
| 8 | Surgery `operat_Room` was text | `room_id` FK → rooms (type must be Operating) | Prevents misspelled rooms, and lets us check scheduling conflicts. |
| 9 | Feedback had `doctor_ID` | Kept, but optional | Not every feedback is about a doctor (e.g. Facilities). |
| 10 | Ambulance had a relationship line but no FK column | Standalone fleet table (driver stored as name + phone) | The frontend only manages the fleet itself. |
| 11 | No Appointment entity | `appointments` table added | Required by the proposal. |
| 12 | No login entity | `users` table added | Real authentication for 4 roles. |
| 13 | Medical Record had `Symptoms`, `Records_notes`; Doctor had `qualification` | Frontend fields used instead (`treatment`, `prescription`, `follow_up_date`; `years_experience`) | The working frontend is the source of truth for which fields are entered. |
| 14 | Names were `first_Name` / `last_Name` | Kept as two columns; the frontend form now has two boxes | Atomic values (1NF). The full name is built with `CONCAT` when reading. |

---

## 5. Normalization (why the database is in 3NF)

**1NF – atomic values, no repeating groups**
- Every column holds one value. Name is split into `first_name` and `last_name`.
- A patient's several emergency contacts are **rows** in `emergency_contacts`, not columns like `contact1`, `contact2`. The same goes for multiple insurance policies, bills and payments.

**2NF – no partial dependency**
- Every table has a single-column primary key, so no column can depend on only *part* of the key. 2NF is automatically satisfied once 1NF holds.

**3NF – no transitive dependency (non-key → non-key)**
- `doctors` stores `department_id`, **not** the department name or location. Those depend on the department, not the doctor, so they live in `departments` and are fetched with a JOIN.
- `payments` stores only `bill_id`, not the patient. The patient is reached through `bills`.
- **Age** is not stored: it depends on `date_of_birth` and today's date, so it is calculated (`TIMESTAMPDIFF`).
- **Balance** is not stored: it is calculated as `total_amount - amount_paid`.
- **Low stock** is not stored: it is calculated as `stock <= reorder_level`.

**Deliberate exceptions (be ready to explain):**
- `bills.amount_paid` and `bills.status` could be calculated from `payments` every time. We keep them as **controlled redundancy** so lists and dashboards are simple and fast. They are only ever changed by `recalculateBill()` inside the same transaction as the payment, so they cannot drift.
- `users.name` and `users.email` repeat the profile's name/email so admins (who have no profile row) also have a name. They are updated in the same transaction whenever the profile changes.

---

## 6. JOINs used (with real examples)

**INNER JOIN** returns only rows that have a match on both sides.

```sql
-- Each doctor with the name of his/her department
SELECT d.first_name, d.last_name, dep.name AS department
FROM doctors d
INNER JOIN departments dep ON dep.department_id = d.department_id;
```

**LEFT JOIN** returns all rows from the left table, with NULLs if there is no match.

```sql
-- Every medical record, with the diagnosis name if one is linked
SELECT m.visit_date, dg.condition_name
FROM medical_records m
LEFT JOIN diagnosis dg ON dg.diagnosis_id = m.diagnosis_id;
```
A record without a diagnosis still appears, with `condition_name` = NULL.

**LEFT JOIN + GROUP BY + aggregate**

```sql
-- Suppliers with the number of medicines each supplies (0 if none)
SELECT s.name, COUNT(m.medicine_id) AS medicine_count
FROM suppliers s
LEFT JOIN medicines m ON m.supplier_id = s.supplier_id
GROUP BY s.supplier_id;
```

**Subquery with UNION – "assigned patients" of a doctor**

```sql
SELECT * FROM patients
WHERE patient_id IN (
  SELECT patient_id FROM medical_records WHERE doctor_id = 1
  UNION SELECT patient_id FROM diagnosis    WHERE doctor_id = 1
  UNION SELECT patient_id FROM admissions   WHERE doctor_id = 1
  UNION SELECT patient_id FROM appointments WHERE doctor_id = 1
  UNION SELECT patient_id FROM surgeries    WHERE doctor_id = 1);
```

---

## 7. How CRUD works (Create, Read, Update, Delete)

| Operation | HTTP method | SQL | Example URL |
|---|---|---|---|
| Create | POST | INSERT | POST /api/patients |
| Read | GET | SELECT | GET /api/patients, GET /api/patients/3 |
| Update | PUT | UPDATE | PUT /api/patients/3 |
| Delete | DELETE | DELETE | DELETE /api/patients/3 |

---

## 8. "What happens in MySQL when I click…?"

### …"Sign in"
1. `app.js` sends `POST /api/auth/login` with email, password and role.
2. `SELECT * FROM users WHERE email = ?`
3. `bcrypt.compare(typedPassword, password_hash)`: is the password right?
4. Role must match. The server creates a JWT containing `userId, role, patientId/doctorId/staffId`.
5. The browser saves the token in `sessionStorage` and sends it with every later request.

### …"Create record" on the Patients form (staff)
1. `POST /api/patients` with the form values.
2. `authMiddleware` checks the token; `allowRoles('admin','staff')` checks the role.
3. Validation: required fields, email format, date of birth not in the future.
4. **Transaction:**
   ```sql
   INSERT INTO patients (...) VALUES (...);
   INSERT INTO users (name, email, password_hash, role, patient_id) VALUES (..., 'patient', <new id>);
   COMMIT;
   ```
5. A duplicate email makes MySQL raise `ER_DUP_ENTRY` → `ROLLBACK` → the form shows "already exists".
6. `INSERT INTO activity_log ...`, then the table reloads with `SELECT ... FROM patients`.

### …admitting a patient
```sql
START TRANSACTION;
SELECT room_type, status FROM rooms WHERE room_id = ? FOR UPDATE;          -- lock the room row
SELECT COUNT(*) FROM admissions WHERE room_id = ? AND status = 'Admitted';  -- must be 0
SELECT COUNT(*) FROM admissions WHERE patient_id = ? AND status = 'Admitted'; -- must be 0
INSERT INTO admissions (...) VALUES (..., 'Admitted');
UPDATE rooms SET status = 'Occupied' WHERE room_id = ?;
COMMIT;
```

### …"Discharge"
```sql
START TRANSACTION;
UPDATE admissions SET status = 'Discharged', discharge_date = CURDATE() WHERE admission_id = ?;
SELECT COUNT(*) FROM admissions WHERE room_id = ? AND status = 'Admitted';  -- anyone else?
UPDATE rooms SET status = 'Available' WHERE room_id = ? AND status = 'Occupied';  -- if 0
COMMIT;
```

### …recording a payment
```sql
START TRANSACTION;
SELECT total_amount, amount_paid FROM bills WHERE bill_id = ? FOR UPDATE;
-- reject if amount > total_amount - amount_paid
INSERT INTO payments (bill_id, payment_date, amount, method, status, reference_no) VALUES (...);
SELECT COALESCE(SUM(amount), 0) FROM payments WHERE bill_id = ? AND status = 'Completed';
UPDATE bills SET amount_paid = <sum>, status = 'Paid' | 'Partially paid' | 'Pending' WHERE bill_id = ?;
COMMIT;
```

### …booking an appointment
```sql
SELECT availability FROM doctors WHERE doctor_id = ?;                       -- not 'On leave'
SELECT COUNT(*) FROM appointments
 WHERE doctor_id = ? AND appointment_date = ? AND appointment_time = ? AND status <> 'Cancelled';  -- must be 0
SELECT COUNT(*) FROM appointments
 WHERE patient_id = ? AND appointment_date = ? AND appointment_time = ? AND status <> 'Cancelled'; -- must be 0
INSERT INTO appointments (...) VALUES (..., 'Scheduled');
```

### …"Delete" on a department that still has doctors
```sql
DELETE FROM departments WHERE department_id = 1;
-- MySQL: ERROR 1451 Cannot delete or update a parent row: a foreign key constraint fails
```
The API turns this into `409 "This record is linked to other records and cannot be deleted."`

### …opening the dashboard
One query with sub-queries, for example (admin):
```sql
SELECT (SELECT COUNT(*) FROM patients) AS totalPatients,
       (SELECT COUNT(*) FROM rooms WHERE status = 'Available') AS availableRooms,
       (SELECT COALESCE(SUM(total_amount - amount_paid), 0) FROM bills) AS outstandingAmount, ...
```

---

## 9. Security in one minute

| Threat | Protection |
|---|---|
| Stolen database → passwords leaked | bcrypt hashes (one-way, salted), never plain text |
| Someone calls the API without logging in | every route uses `verifyToken` → 401 |
| A patient calls a staff-only URL | `allowRoles(...)` → 403 |
| A patient changes `patientId` in the request to see another patient | the server ignores it and uses `req.user.patientId` from the signed token |
| A doctor opens a patient who is not theirs | "assigned patients" subquery → 403 |
| SQL injection (`' OR 1=1 --`) | prepared statements: values are sent separately from the SQL (`?` placeholders) |
| Bad input (negative money, wrong dates, invalid email) | validation in every route + CHECK constraints in MySQL |
| Passwords/secrets in code | stored in `.env` (`DB_PASSWORD`, `JWT_SECRET`), which is not shared |

---

## 10. Likely viva questions – short answers

**Why MySQL and not MongoDB?** Hospital data is highly relational (patients ↔ doctors ↔ bills ↔ payments). A relational DBMS enforces keys, constraints and transactions.

**What is a transaction? Give an example.** A group of SQL statements that succeed or fail together (atomicity). Admitting a patient inserts the admission *and* marks the room Occupied. If the second step failed, `ROLLBACK` undoes the first, so the room can never be wrong.

**What does ACID mean?** Atomicity (all or nothing), Consistency (constraints always hold), Isolation (concurrent transactions don't interfere; we use `FOR UPDATE` row locks), Durability (committed data survives a crash).

**Difference between primary key and unique key?** Both are unique. A primary key cannot be NULL, there is only one per table, and it is what foreign keys reference. A table can have many UNIQUE keys, and they may allow NULL.

**Why `ON DELETE CASCADE` on users but not on bills?** A login has no meaning without its profile, so it should go with it. Bills are financial history and must never disappear silently, so the delete is blocked instead.

**How is double-booking prevented?** Before inserting, the backend counts existing non-cancelled appointments for that doctor at the same date and time; if the count > 0 the API returns 409.

**Why is age not a column?** It changes every year. Storing it would make it wrong over time (and it depends on `date_of_birth`, so it would break 3NF). We calculate it: `TIMESTAMPDIFF(YEAR, date_of_birth, CURDATE())`.

**Why do you store `amount_paid` if it can be calculated?** Controlled redundancy for simplicity and speed. It is only updated by one function (`recalculateBill`) inside the same transaction as the payment, so it always equals the SUM of completed payments.

**What is a JWT and why not sessions?** A signed token containing the user's id and role. The server can verify it without storing sessions. If someone edits the token, the signature no longer matches and it is rejected.

**What happens if I edit the token to say role = admin?** The signature check fails (`jwt.verify` throws) → 401.

**What is the difference between 401 and 403?** 401 = "I don't know who you are" (not logged in / bad token). 403 = "I know who you are, but you're not allowed".

**Why GROUP BY s.supplier_id when selecting s.name?** `name` depends on `supplier_id` (the primary key), so MySQL knows each group has exactly one name (functional dependency).

**Where is HAVING used?** See `docs/SQL_QUERIES.md` §9 (e.g. patients with more than one bill, doctors with more than 2 appointments).
