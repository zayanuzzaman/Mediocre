-- =====================================================================
--  MediCore Hospital Management System  -  Sample (seed) data
--
--  Run AFTER schema.sql:   mysql -u root -p medicore_db < database/seed.sql
--
--  Dates use DATE_ADD(CURDATE(), INTERVAL n DAY) so that the demo data
--  always looks "current" (e.g. upcoming appointments stay upcoming).
--
--  Demo logins (passwords are stored as bcrypt hashes):
--    admin@medicore.com    / admin123
--    doctor@medicore.com   / doctor123
--    patient@medicore.com  / patient123
--    staff@medicore.com    / staff123
--  Every other seeded doctor, patient and staff member can log in with
--  their email and the default password  Welcome@123
-- =====================================================================

USE medicore_db;

-- 1. Departments (head doctors are assigned further below, after the
--    doctors exist, because the two tables reference each other)
INSERT INTO departments (department_id, name, head_doctor_id, location, phone, description) VALUES
(1, 'Cardiology',        NULL, 'East Wing · Floor 2',  '042-35871201', 'Heart and cardiovascular care'),
(2, 'Neurology',         NULL, 'West Wing · Floor 3',  '042-35871202', 'Neurological diagnosis and treatment'),
(3, 'Pediatrics',        NULL, 'North Wing · Floor 1', '042-35871203', 'Healthcare for infants and children'),
(4, 'Internal Medicine', NULL, 'East Wing · Floor 1',  '042-35871204', 'Adult primary and preventive care');

-- 2. Doctors
INSERT INTO doctors (doctor_id, first_name, last_name, email, phone, specialization, department_id, availability, years_experience) VALUES
(1, 'Ayesha', 'Rauf',   'doctor@medicore.com',      '0301-4567892', 'Cardiology',        1, 'Available', 12),
(2, 'Hamza',  'Ahmed',  'hamza.ahmed@medicore.com', '0321-5678903', 'Neurology',         2, 'Available', 9),
(3, 'Fatima', 'Shah',   'fatima.shah@medicore.com', '0334-6789014', 'Pediatrics',        3, 'On leave',  15),
(4, 'Zain',   'Hassan', 'zain.hassan@medicore.com', '0305-7890125', 'Internal Medicine', 4, 'Available', 7);

-- Now assign department heads
UPDATE departments SET head_doctor_id = 1 WHERE department_id = 1;
UPDATE departments SET head_doctor_id = 2 WHERE department_id = 2;
UPDATE departments SET head_doctor_id = 3 WHERE department_id = 3;
UPDATE departments SET head_doctor_id = 4 WHERE department_id = 4;

-- 3. Staff
INSERT INTO staff (staff_id, first_name, last_name, job_title, email, phone, department_id, shift, status) VALUES
(1, 'Usman',  'Malik',     'Patient Services Coordinator', 'staff@medicore.com',          '0302-4567893', 4, 'Day',     'Active'),
(2, 'Mariam', 'Ahmed',     'Registered Nurse',             'mariam.ahmed@medicore.com',   '0333-5678904', 1, 'Evening', 'Active'),
(3, 'Bilal',  'Siddiqui',  'Pharmacy Technician',          'bilal.siddiqui@medicore.com', '0322-8901236', 4, 'Day',     'Active');

-- 4. Patients
INSERT INTO patients (patient_id, first_name, last_name, email, phone, date_of_birth, gender, blood_group, address, status) VALUES
(1, 'Ayesha', 'Malik',    'patient@medicore.com',      '0301-4567890', '1988-04-15', 'Female', 'O+',  'House 28, Johar Town, Lahore',   'Active'),
(2, 'Hamza',  'Ahmed',    'hamza.ahmed@example.com',   '0321-5678901', '1974-09-22', 'Male',   'A+',  'House 91, Model Town, Lahore',   'In treatment'),
(3, 'Fatima', 'Shah',     'fatima.shah@example.com',   '0334-6789012', '1996-12-03', 'Female', 'B+',  'House 6, Garden Town, Lahore',   'Active'),
(4, 'Zain',   'Hassan',   'zain.hassan@example.com',   '0305-7890123', '1962-02-11', 'Male',   'AB+', 'House 413, DHA Phase 5, Lahore', 'In treatment'),
(5, 'Hira',   'Siddiqui', 'hira.siddiqui@example.com', '0345-8901234', '2001-06-27', 'Female', 'A-',  'House 77, Faisal Town, Lahore',  'Discharged'),
(6, 'Omar',   'Farooq',   'omar.farooq@example.com',   '0312-9012345', '1990-08-19', 'Male',   'O-',  'House 15, Bahria Town, Lahore',  'Active');

-- 5. Users (login accounts) - passwords are bcrypt hashes
--    admin123 / doctor123 / patient123 / staff123 / Welcome@123
INSERT INTO users (user_id, name, email, password_hash, role, patient_id, doctor_id, staff_id) VALUES
(1,  'Imran Qureshi',   'admin@medicore.com',          '$2a$10$hlgD5GkEgy17WF3KmbMYJewM.VCvhoNtuxTsLbyKbUYxDBEXfyE86', 'admin',   NULL, NULL, NULL),
(2,  'Dr. Ayesha Rauf', 'doctor@medicore.com',         '$2a$10$96iti4yGJfGbAAk.cZe64uF/MdLUigXTSuODOPzFICM/Bzj02w6A.', 'doctor',  NULL, 1,    NULL),
(3,  'Ayesha Malik',    'patient@medicore.com',        '$2a$10$/dz7/8PDqYA5FCdW5IEwKuJHi7TbULui5f.xlVOLg0JJAYedcu3Ve', 'patient', 1,    NULL, NULL),
(4,  'Usman Malik',     'staff@medicore.com',          '$2a$10$C3cOKVKQGzeP03tCTjGSquKoNaHSVGcKYDjs8oUWDMQ52QLQ6KakG', 'staff',   NULL, NULL, 1),
(5,  'Dr. Hamza Ahmed', 'hamza.ahmed@medicore.com',    '$2a$10$rCS0cpvZJqcUAraPZxpdieTrEsFi6o4xkPYAk74aNfh0rPCbQqt.u', 'doctor',  NULL, 2,    NULL),
(6,  'Dr. Fatima Shah', 'fatima.shah@medicore.com',    '$2a$10$rCS0cpvZJqcUAraPZxpdieTrEsFi6o4xkPYAk74aNfh0rPCbQqt.u', 'doctor',  NULL, 3,    NULL),
(7,  'Dr. Zain Hassan', 'zain.hassan@medicore.com',    '$2a$10$rCS0cpvZJqcUAraPZxpdieTrEsFi6o4xkPYAk74aNfh0rPCbQqt.u', 'doctor',  NULL, 4,    NULL),
(8,  'Hamza Ahmed',     'hamza.ahmed@example.com',     '$2a$10$rCS0cpvZJqcUAraPZxpdieTrEsFi6o4xkPYAk74aNfh0rPCbQqt.u', 'patient', 2,    NULL, NULL),
(9,  'Fatima Shah',     'fatima.shah@example.com',     '$2a$10$rCS0cpvZJqcUAraPZxpdieTrEsFi6o4xkPYAk74aNfh0rPCbQqt.u', 'patient', 3,    NULL, NULL),
(10, 'Zain Hassan',     'zain.hassan@example.com',     '$2a$10$rCS0cpvZJqcUAraPZxpdieTrEsFi6o4xkPYAk74aNfh0rPCbQqt.u', 'patient', 4,    NULL, NULL),
(11, 'Hira Siddiqui',   'hira.siddiqui@example.com',   '$2a$10$rCS0cpvZJqcUAraPZxpdieTrEsFi6o4xkPYAk74aNfh0rPCbQqt.u', 'patient', 5,    NULL, NULL),
(12, 'Omar Farooq',     'omar.farooq@example.com',     '$2a$10$rCS0cpvZJqcUAraPZxpdieTrEsFi6o4xkPYAk74aNfh0rPCbQqt.u', 'patient', 6,    NULL, NULL),
(13, 'Mariam Ahmed',    'mariam.ahmed@medicore.com',   '$2a$10$rCS0cpvZJqcUAraPZxpdieTrEsFi6o4xkPYAk74aNfh0rPCbQqt.u', 'staff',   NULL, NULL, 2),
(14, 'Bilal Siddiqui',  'bilal.siddiqui@medicore.com', '$2a$10$rCS0cpvZJqcUAraPZxpdieTrEsFi6o4xkPYAk74aNfh0rPCbQqt.u', 'staff',   NULL, NULL, 3);

-- 8. Rooms
--    Rooms 102 and 203 are 'Occupied' because admissions 1 and 2 below
--    are still active.
INSERT INTO rooms (room_id, room_number, room_type, floor, daily_rate, status) VALUES
(1, '101',  'General',   1, 6000,  'Available'),
(2, '102',  'Private',   1, 15000, 'Occupied'),
(3, '203',  'ICU',       2, 45000, 'Occupied'),
(4, '205',  'General',   2, 6000,  'Available'),
(5, '301',  'Maternity', 3, 18000, 'Maintenance'),
(6, 'OT-1', 'Operating', 2, 80000, 'Available'),
(7, 'OT-2', 'Operating', 2, 80000, 'Available'),
(8, '104',  'Private',   1, 15000, 'Available');

-- 9. Admissions
INSERT INTO admissions (admission_id, patient_id, room_id, doctor_id, admission_date, discharge_date, reason, status) VALUES
(1, 1, 2, 1, DATE_ADD(CURDATE(), INTERVAL -2 DAY),  NULL,                                  'Blood pressure observation', 'Admitted'),
(2, 4, 3, 1, DATE_ADD(CURDATE(), INTERVAL -6 DAY),  NULL,                                  'Cardiac monitoring',         'Admitted'),
(3, 5, 4, 4, DATE_ADD(CURDATE(), INTERVAL -14 DAY), DATE_ADD(CURDATE(), INTERVAL -10 DAY), 'Post-operative observation', 'Discharged');

-- 10. Diagnosis
INSERT INTO diagnosis (diagnosis_id, patient_id, doctor_id, diagnosis_date, condition_name, severity, notes) VALUES
(1, 1, 1, DATE_ADD(CURDATE(), INTERVAL -2 DAY),  'Essential hypertension',     'Moderate', 'Blood pressure elevated; monitoring plan started.'),
(2, 2, 2, DATE_ADD(CURDATE(), INTERVAL -4 DAY),  'Migraine',                   'Moderate', 'Intermittent headaches; review in two weeks.'),
(3, 3, 4, DATE_ADD(CURDATE(), INTERVAL -1 DAY),  'Seasonal allergic rhinitis', 'Low',      'Symptoms managed with medication.'),
(4, 4, 1, DATE_ADD(CURDATE(), INTERVAL -7 DAY),  'Atrial fibrillation',        'High',     'Ongoing cardiology follow-up required.'),
(5, 5, 4, DATE_ADD(CURDATE(), INTERVAL -15 DAY), 'Acute appendicitis',         'High',     'Surgery recommended.');

-- 11. Medical records
INSERT INTO medical_records (record_id, patient_id, doctor_id, diagnosis_id, visit_date, treatment, prescription, follow_up_date) VALUES
(1, 1, 1, 1, DATE_ADD(CURDATE(), INTERVAL -2 DAY),  'Blood pressure monitoring and lifestyle counselling.',                  'Lisinopril 10 mg once daily',  DATE_ADD(CURDATE(), INTERVAL 12 DAY)),
(2, 2, 2, 2, DATE_ADD(CURDATE(), INTERVAL -4 DAY),  'Neurological assessment completed; hydration and sleep plan discussed.', 'Sumatriptan 50 mg as needed',  DATE_ADD(CURDATE(), INTERVAL 8 DAY)),
(3, 3, 4, 3, DATE_ADD(CURDATE(), INTERVAL -1 DAY),  'Allergy management plan reviewed.',                                    'Cetirizine 10 mg once daily',  DATE_ADD(CURDATE(), INTERVAL 28 DAY)),
(4, 4, 1, 4, DATE_ADD(CURDATE(), INTERVAL -7 DAY),  'ECG reviewed; continue cardiac monitoring.',                           'Metoprolol 25 mg twice daily', DATE_ADD(CURDATE(), INTERVAL 4 DAY)),
(5, 5, 4, 5, DATE_ADD(CURDATE(), INTERVAL -15 DAY), 'Pre-operative assessment; admitted for appendectomy.',                  'Amoxicillin 500 mg three times daily', NULL);

-- 12. Bills  (amount_paid = sum of completed payments in table 13)
INSERT INTO bills (bill_id, patient_id, admission_id, bill_date, description, total_amount, amount_paid, due_date, status) VALUES
(1, 1, 1,    DATE_ADD(CURDATE(), INTERVAL -2 DAY),  'Consultation and diagnostics', 6500,   2500,   DATE_ADD(CURDATE(), INTERVAL 12 DAY), 'Partially paid'),
(2, 2, NULL, DATE_ADD(CURDATE(), INTERVAL -4 DAY),  'Neurology consultation',       3000,   3000,   DATE_ADD(CURDATE(), INTERVAL 10 DAY), 'Paid'),
(3, 4, 2,    DATE_ADD(CURDATE(), INTERVAL -6 DAY),  'Inpatient cardiac care',       250000, 100000, DATE_ADD(CURDATE(), INTERVAL 8 DAY),  'Partially paid'),
(4, 3, NULL, DATE_ADD(CURDATE(), INTERVAL -1 DAY),  'Outpatient visit',             2000,   0,      DATE_ADD(CURDATE(), INTERVAL 14 DAY), 'Pending'),
(5, 5, 3,    DATE_ADD(CURDATE(), INTERVAL -10 DAY), 'Appendectomy and ward stay',   45000,  0,      DATE_ADD(CURDATE(), INTERVAL -3 DAY), 'Pending');

-- 13. Payments
INSERT INTO payments (payment_id, bill_id, payment_date, amount, method, status, reference_no) VALUES
(1, 1, DATE_ADD(CURDATE(), INTERVAL -2 DAY), 2500,   'Debit card',  'Completed', 'MC-24091'),
(2, 2, DATE_ADD(CURDATE(), INTERVAL -3 DAY), 3000,   'Insurance',   'Completed', 'MC-24087'),
(3, 3, DATE_ADD(CURDATE(), INTERVAL -5 DAY), 100000, 'Credit card', 'Completed', 'MC-24066');

-- 17. Surgeries
INSERT INTO surgeries (surgery_id, patient_id, doctor_id, procedure_name, operation_date, room_id, status, notes) VALUES
(1, 5, 4, 'Laparoscopic appendectomy', DATE_ADD(CURDATE(), INTERVAL -12 DAY), 6, 'Completed', 'No complications reported.'),
(2, 4, 1, 'Cardiac catheterization',   DATE_ADD(CURDATE(), INTERVAL 2 DAY),   6, 'Scheduled', 'Pre-operative review scheduled.');

-- 19. Appointments
INSERT INTO appointments (appointment_id, patient_id, doctor_id, appointment_date, appointment_time, reason, status) VALUES
(1, 1, 1, DATE_ADD(CURDATE(), INTERVAL 3 DAY),   '10:00:00', 'Blood pressure follow-up',   'Scheduled'),
(2, 4, 1, DATE_ADD(CURDATE(), INTERVAL 1 DAY),   '11:30:00', 'Pre-operative cardiac review', 'Scheduled'),
(3, 6, 1, DATE_ADD(CURDATE(), INTERVAL 1 DAY),   '09:00:00', 'Chest pain consultation',    'Scheduled'),
(4, 2, 2, DATE_ADD(CURDATE(), INTERVAL 5 DAY),   '14:00:00', 'Migraine review',            'Scheduled'),
(5, 1, 1, DATE_ADD(CURDATE(), INTERVAL -10 DAY), '10:00:00', 'Initial cardiology visit',   'Completed'),
(6, 3, 4, DATE_ADD(CURDATE(), INTERVAL 7 DAY),   '12:00:00', 'Allergy check-up',           'Scheduled');

-- 20. Activity log
INSERT INTO activity_log (user_id, message, created_at) VALUES
(4, 'Payment received for bill MC-24087',                     NOW() - INTERVAL 3 HOUR),
(4, 'Room 205 marked available after discharge',              NOW() - INTERVAL 2 HOUR),
(2, 'New medical record added for Zain Hassan',               NOW() - INTERVAL 1 HOUR),
(4, 'Patient Ayesha Malik checked in for a cardiology follow-up', NOW() - INTERVAL 24 MINUTE);
