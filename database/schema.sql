-- =====================================================================
--  MediCore Hospital Management System  -  MySQL Database Schema
--  Database Systems Term Project
--
--  How to run:   mysql -u root -p < database/schema.sql
--  (This file DROPS and re-creates the database, so all data is reset.)
--
--  Tables (14):
--    11 entities from the ER diagram
--     + appointments  (required by the proposal, missing from ER)
--     + users         (login accounts for the four roles)
--     + activity_log  (recent hospital activity shown on dashboards)
-- =====================================================================

DROP DATABASE IF EXISTS medicore_db;
CREATE DATABASE medicore_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE medicore_db;

-- ---------------------------------------------------------------------
-- 1. DEPARTMENTS
--    One department has many doctors and many staff members.
--    head_doctor_id is added as a FOREIGN KEY later (see ALTER TABLE
--    below) because doctors and departments reference each other.
-- ---------------------------------------------------------------------
CREATE TABLE departments (
  department_id   INT AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(100) NOT NULL UNIQUE,
  head_doctor_id  INT NULL,
  location        VARCHAR(100) NOT NULL,
  phone           VARCHAR(20),
  description     TEXT
);

-- ---------------------------------------------------------------------
-- 2. DOCTORS   (many doctors -> one department)
-- ---------------------------------------------------------------------
CREATE TABLE doctors (
  doctor_id         INT AUTO_INCREMENT PRIMARY KEY,
  first_name        VARCHAR(50)  NOT NULL,
  last_name         VARCHAR(50)  NOT NULL,
  email             VARCHAR(100) NOT NULL UNIQUE,
  phone             VARCHAR(20)  NOT NULL,
  specialization    VARCHAR(100) NOT NULL,
  department_id     INT NOT NULL,
  availability      ENUM('Available', 'On leave', 'In surgery') NOT NULL DEFAULT 'Available',
  years_experience  INT NOT NULL DEFAULT 0,
  CONSTRAINT chk_doctor_experience CHECK (years_experience >= 0),
  CONSTRAINT fk_doctor_department FOREIGN KEY (department_id) REFERENCES departments(department_id)
);

-- Now that doctors exists, connect departments.head_doctor_id to it.
-- ON DELETE SET NULL: if the head doctor is deleted, the department
-- simply has no head until a new one is assigned.
ALTER TABLE departments
  ADD CONSTRAINT fk_department_head FOREIGN KEY (head_doctor_id)
  REFERENCES doctors(doctor_id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------
-- 3. STAFF   (many staff -> one department, department is optional)
-- ---------------------------------------------------------------------
CREATE TABLE staff (
  staff_id       INT AUTO_INCREMENT PRIMARY KEY,
  first_name     VARCHAR(50)  NOT NULL,
  last_name      VARCHAR(50)  NOT NULL,
  job_title      VARCHAR(100) NOT NULL,
  email          VARCHAR(100) NOT NULL UNIQUE,
  phone          VARCHAR(20),
  department_id  INT NULL,
  shift          ENUM('Day', 'Evening', 'Night') NOT NULL DEFAULT 'Day',
  status         ENUM('Active', 'On leave') NOT NULL DEFAULT 'Active',
  CONSTRAINT fk_staff_department FOREIGN KEY (department_id) REFERENCES departments(department_id)
);

-- ---------------------------------------------------------------------
-- 4. PATIENTS
--    Age is NOT stored: it is calculated from date_of_birth in SELECT
--    queries, so it can never become out of date.
-- ---------------------------------------------------------------------
CREATE TABLE patients (
  patient_id     INT AUTO_INCREMENT PRIMARY KEY,
  first_name     VARCHAR(50)  NOT NULL,
  last_name      VARCHAR(50)  NOT NULL,
  email          VARCHAR(100) NOT NULL UNIQUE,
  phone          VARCHAR(20)  NOT NULL,
  date_of_birth  DATE NOT NULL,
  gender         ENUM('Female', 'Male', 'Other') NOT NULL,
  blood_group    ENUM('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') NOT NULL,
  address        VARCHAR(255),
  status         ENUM('Active', 'In treatment', 'Discharged') NOT NULL DEFAULT 'Active',
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ---------------------------------------------------------------------
-- 5. USERS  (login accounts)
--    Every login belongs to exactly one role. Doctor/Patient/Staff
--    accounts point to their profile row; admin accounts point to none.
--    password_hash stores a bcrypt hash - never the plain password.
--    ON DELETE CASCADE: deleting a patient/doctor/staff profile also
--    deletes their login account.
-- ---------------------------------------------------------------------
CREATE TABLE users (
  user_id        INT AUTO_INCREMENT PRIMARY KEY,
  name           VARCHAR(100) NOT NULL,
  email          VARCHAR(100) NOT NULL UNIQUE,
  password_hash  VARCHAR(255) NOT NULL,
  role           ENUM('admin', 'doctor', 'patient', 'staff') NOT NULL,
  patient_id     INT NULL UNIQUE,
  doctor_id      INT NULL UNIQUE,
  staff_id       INT NULL UNIQUE,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_user_patient FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE,
  CONSTRAINT fk_user_doctor  FOREIGN KEY (doctor_id)  REFERENCES doctors(doctor_id)   ON DELETE CASCADE,
  CONSTRAINT fk_user_staff   FOREIGN KEY (staff_id)   REFERENCES staff(staff_id)      ON DELETE CASCADE
);

-- ---------------------------------------------------------------------
-- 8. ROOMS
--    'Operating' rooms are used for surgeries, the others for admissions.
-- ---------------------------------------------------------------------
CREATE TABLE rooms (
  room_id      INT AUTO_INCREMENT PRIMARY KEY,
  room_number  VARCHAR(10) NOT NULL UNIQUE,
  room_type    ENUM('General', 'Private', 'ICU', 'Maternity', 'Operating') NOT NULL,
  floor        INT NOT NULL,
  daily_rate   DECIMAL(10, 2) NOT NULL,
  status       ENUM('Available', 'Occupied', 'Maintenance') NOT NULL DEFAULT 'Available',
  CONSTRAINT chk_room_rate CHECK (daily_rate >= 0)
);

-- ---------------------------------------------------------------------
-- 9. ADMISSIONS
--    One patient -> many admissions. One room -> many admissions over
--    time (the backend makes sure only ONE is 'Admitted' at a time).
--    doctor_id = admitting doctor (added: missing from the ER diagram).
-- ---------------------------------------------------------------------
CREATE TABLE admissions (
  admission_id    INT AUTO_INCREMENT PRIMARY KEY,
  patient_id      INT NOT NULL,
  room_id         INT NOT NULL,
  doctor_id       INT NOT NULL,
  admission_date  DATE NOT NULL,
  discharge_date  DATE NULL,
  reason          TEXT NOT NULL,
  status          ENUM('Admitted', 'Discharged') NOT NULL DEFAULT 'Admitted',
  CONSTRAINT chk_discharge_after_admission CHECK (discharge_date IS NULL OR discharge_date >= admission_date),
  CONSTRAINT fk_admission_patient FOREIGN KEY (patient_id) REFERENCES patients(patient_id),
  CONSTRAINT fk_admission_room    FOREIGN KEY (room_id)    REFERENCES rooms(room_id),
  CONSTRAINT fk_admission_doctor  FOREIGN KEY (doctor_id)  REFERENCES doctors(doctor_id)
);

-- ---------------------------------------------------------------------
-- 10. DIAGNOSIS
--    One patient -> many diagnoses, one doctor -> many diagnoses.
--    (The ER diagram linked diagnosis to a medical record instead;
--     see README "ER diagram corrections".)
--    Column is called condition_name because CONDITION is a reserved
--    word in MySQL.
-- ---------------------------------------------------------------------
CREATE TABLE diagnosis (
  diagnosis_id    INT AUTO_INCREMENT PRIMARY KEY,
  patient_id      INT NOT NULL,
  doctor_id       INT NOT NULL,
  diagnosis_date  DATE NOT NULL,
  condition_name  VARCHAR(150) NOT NULL,
  severity        ENUM('Low', 'Moderate', 'High', 'Critical') NOT NULL DEFAULT 'Low',
  notes           TEXT,
  CONSTRAINT fk_diagnosis_patient FOREIGN KEY (patient_id) REFERENCES patients(patient_id),
  CONSTRAINT fk_diagnosis_doctor  FOREIGN KEY (doctor_id)  REFERENCES doctors(doctor_id)
);

-- ---------------------------------------------------------------------
-- 11. MEDICAL RECORDS
--    One patient -> many records, one doctor -> many records.
--    A record can optionally point to the diagnosis made at that visit.
-- ---------------------------------------------------------------------
CREATE TABLE medical_records (
  record_id       INT AUTO_INCREMENT PRIMARY KEY,
  patient_id      INT NOT NULL,
  doctor_id       INT NOT NULL,
  diagnosis_id    INT NULL,
  visit_date      DATE NOT NULL,
  treatment       TEXT NOT NULL,
  prescription    TEXT,
  follow_up_date  DATE NULL,
  CONSTRAINT fk_record_patient   FOREIGN KEY (patient_id)   REFERENCES patients(patient_id),
  CONSTRAINT fk_record_doctor    FOREIGN KEY (doctor_id)    REFERENCES doctors(doctor_id),
  CONSTRAINT fk_record_diagnosis FOREIGN KEY (diagnosis_id) REFERENCES diagnosis(diagnosis_id)
);

-- ---------------------------------------------------------------------
-- 12. BILLS
--    One patient -> many bills. A bill may be linked to an admission.
--    amount_paid is kept up to date by the backend every time a payment
--    is added/changed/deleted (it equals the SUM of completed payments).
--    The balance is NOT stored; it is calculated as
--    total_amount - amount_paid in SELECT queries.
-- ---------------------------------------------------------------------
CREATE TABLE bills (
  bill_id       INT AUTO_INCREMENT PRIMARY KEY,
  patient_id    INT NOT NULL,
  admission_id  INT NULL,
  bill_date     DATE NOT NULL,
  description   VARCHAR(255) NOT NULL,
  total_amount  DECIMAL(12, 2) NOT NULL,
  amount_paid   DECIMAL(12, 2) NOT NULL DEFAULT 0,
  due_date      DATE NULL,
  status        ENUM('Pending', 'Partially paid', 'Paid') NOT NULL DEFAULT 'Pending',
  CONSTRAINT chk_bill_total CHECK (total_amount > 0),
  CONSTRAINT chk_bill_paid  CHECK (amount_paid >= 0 AND amount_paid <= total_amount),
  CONSTRAINT fk_bill_patient   FOREIGN KEY (patient_id)   REFERENCES patients(patient_id),
  CONSTRAINT fk_bill_admission FOREIGN KEY (admission_id) REFERENCES admissions(admission_id)
);

-- ---------------------------------------------------------------------
-- 13. PAYMENTS   (one bill -> many payments)
-- ---------------------------------------------------------------------
CREATE TABLE payments (
  payment_id    INT AUTO_INCREMENT PRIMARY KEY,
  bill_id       INT NOT NULL,
  payment_date  DATE NOT NULL,
  amount        DECIMAL(12, 2) NOT NULL,
  method        ENUM('Credit card', 'Debit card', 'Cash', 'Bank transfer', 'Insurance') NOT NULL,
  status        ENUM('Completed', 'Pending', 'Refunded') NOT NULL DEFAULT 'Completed',
  reference_no  VARCHAR(50) NOT NULL UNIQUE,
  CONSTRAINT chk_payment_amount CHECK (amount > 0),
  CONSTRAINT fk_payment_bill FOREIGN KEY (bill_id) REFERENCES bills(bill_id)
);

-- ---------------------------------------------------------------------
-- 17. SURGERIES (Surgery Operations)
--    One patient -> many surgeries, one doctor -> many surgeries,
--    one operating room -> many surgeries (on different dates).
-- ---------------------------------------------------------------------
CREATE TABLE surgeries (
  surgery_id      INT AUTO_INCREMENT PRIMARY KEY,
  patient_id      INT NOT NULL,
  doctor_id       INT NOT NULL,
  procedure_name  VARCHAR(150) NOT NULL,
  operation_date  DATE NOT NULL,
  room_id         INT NULL,
  status          ENUM('Scheduled', 'In progress', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Scheduled',
  notes           TEXT,
  CONSTRAINT fk_surgery_patient FOREIGN KEY (patient_id) REFERENCES patients(patient_id),
  CONSTRAINT fk_surgery_doctor  FOREIGN KEY (doctor_id)  REFERENCES doctors(doctor_id),
  CONSTRAINT fk_surgery_room    FOREIGN KEY (room_id)    REFERENCES rooms(room_id)
);

-- ---------------------------------------------------------------------
-- 19. APPOINTMENTS   (NEW - required by the proposal)
--    One patient -> many appointments, one doctor -> many appointments.
--    The backend blocks double-booking: a doctor cannot have two
--    non-cancelled appointments on the same date and time.
-- ---------------------------------------------------------------------
CREATE TABLE appointments (
  appointment_id    INT AUTO_INCREMENT PRIMARY KEY,
  patient_id        INT NOT NULL,
  doctor_id         INT NOT NULL,
  appointment_date  DATE NOT NULL,
  appointment_time  TIME NOT NULL,
  reason            VARCHAR(255) NOT NULL,
  status            ENUM('Scheduled', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Scheduled',
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_appointment_patient FOREIGN KEY (patient_id) REFERENCES patients(patient_id),
  CONSTRAINT fk_appointment_doctor  FOREIGN KEY (doctor_id)  REFERENCES doctors(doctor_id)
);

-- ---------------------------------------------------------------------
-- 20. ACTIVITY LOG   (feeds the "Hospital Activity" dashboard panel)
-- ---------------------------------------------------------------------
CREATE TABLE activity_log (
  activity_id  INT AUTO_INCREMENT PRIMARY KEY,
  user_id      INT NULL,
  message      VARCHAR(255) NOT NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_activity_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
);
