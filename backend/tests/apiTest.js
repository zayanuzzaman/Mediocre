// =====================================================================
// tests/apiTest.js  -  automatic test of the MediCore API
//
// 1. Import schema.sql and seed.sql (fresh demo data)
// 2. Start the backend in one terminal:   npm start
// 3. In another terminal run:             npm test
//
// The script logs in as every role, tries allowed and forbidden actions,
// checks the business rules (rooms, bills, appointments...) and prints
// PASS / FAIL for each check. Everything it creates is deleted again at
// the end, so the demo data stays the same.
// Requires Node.js 18+ (built-in fetch).
// =====================================================================
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const BASE = `http://localhost:${process.env.PORT || 3000}/api`;
let passed = 0;
let failed = 0;

function check(description, condition, extra = '') {
  if (condition) {
    passed++;
    console.log(`  PASS  ${description}`);
  } else {
    failed++;
    console.log(`  FAIL  ${description} ${extra}`);
  }
}

async function call(method, path, token, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await response.json(); } catch (error) { data = null; }
  return { status: response.status, data };
}

function dayOffset(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function login(email, password, role) {
  const res = await call('POST', '/auth/login', null, { email, password, role });
  return res;
}

async function main() {
  console.log(`Testing ${BASE}\n`);

  // ------------------------------------------------------------------
  console.log('1. Server and database');
  const health = await call('GET', '/health');
  check('GET /api/health reports database connected', health.status === 200 && health.data.database === 'connected');

  // ------------------------------------------------------------------
  console.log('\n2. Authentication');
  const tokens = {};
  for (const [role, password] of [['admin', 'admin123'], ['doctor', 'doctor123'], ['patient', 'patient123'], ['staff', 'staff123']]) {
    const res = await login(`${role}@medicore.com`, password, role);
    check(`${role} can log in`, res.status === 200 && res.data.token && res.data.user.role === role);
    tokens[role] = res.data && res.data.token;
  }
  const patientUser = (await call('GET', '/auth/me', tokens.patient)).data.user;
  const doctorUser = (await call('GET', '/auth/me', tokens.doctor)).data.user;
  check('patient token belongs to patient_id 1 (Ayesha Malik)', patientUser.patientId === 1);
  check('doctor token belongs to doctor_id 1 (Dr. Ayesha Rauf)', doctorUser.doctorId === 1);
  check('wrong password is rejected (401)', (await login('admin@medicore.com', 'wrong', 'admin')).status === 401);
  check('unknown email is rejected (401)', (await login('nobody@medicore.com', 'admin123', 'admin')).status === 401);
  check('correct password but wrong role is rejected (401)', (await login('admin@medicore.com', 'admin123', 'doctor')).status === 401);
  check('missing password is rejected (400)', (await call('POST', '/auth/login', null, { email: 'admin@medicore.com' })).status === 400);
  check('request without token is rejected (401)', (await call('GET', '/patients')).status === 401);
  check('request with fake token is rejected (401)', (await call('GET', '/patients', 'abc.def.ghi')).status === 401);

  // ------------------------------------------------------------------
  console.log('\n3. Role-based authorization');
  check('patient cannot list doctors (403)', (await call('GET', '/doctors', tokens.patient)).status === 403);
  check('patient cannot create bills (403)', (await call('POST', '/bills', tokens.patient, {})).status === 403);
  check('staff cannot read medical records (403)', (await call('GET', '/medical-records', tokens.staff)).status === 403);
  check('doctor cannot register patients (403)', (await call('POST', '/patients', tokens.doctor, {})).status === 403);
  check('doctor cannot open billing (403)', (await call('GET', '/bills', tokens.doctor)).status === 403);
  check('staff cannot manage departments (403)', (await call('GET', '/departments', tokens.staff)).status === 403);
  check('staff cannot delete patients (403)', (await call('DELETE', '/patients/1', tokens.staff)).status === 403);

  // ------------------------------------------------------------------
  console.log('\n4. Patients only see their own records');
  const myPatients = await call('GET', '/patients', tokens.patient);
  check('patient sees exactly one patient (self)', myPatients.data.length === 1 && myPatients.data[0].id === 1);
  for (const path of ['/medical-records', '/bills', '/payments', '/admissions', '/diagnosis', '/appointments']) {
    const res = await call('GET', path, tokens.patient);
    check(`patient ${path} contains only patient 1 rows`, res.status === 200 && res.data.every((row) => row.patientId === 1));
  }
  check('patient cannot open another patient (403)', (await call('GET', '/patients/2', tokens.patient)).status === 403);
  check('patient cannot open another patient\'s bill (404)', (await call('GET', '/bills/2', tokens.patient)).status === 404);

  // ------------------------------------------------------------------
  console.log('\n5. Doctors only access assigned patients');
  const docPatients = await call('GET', '/patients', tokens.doctor);
  const docPatientIds = docPatients.data.map((p) => p.id).sort();
  check('doctor 1 sees assigned patients 1, 4, 6 only', JSON.stringify(docPatientIds) === JSON.stringify([1, 4, 6]), JSON.stringify(docPatientIds));
  check('doctor cannot open unassigned patient 2 (403)', (await call('GET', '/patients/2', tokens.doctor)).status === 403);
  const docRecords = await call('GET', '/medical-records', tokens.doctor);
  check('doctor sees records only for assigned patients', docRecords.data.every((r) => [1, 4, 6].includes(r.patientId)));
  const badRecord = await call('POST', '/medical-records', tokens.doctor, { patientId: 2, visitDate: dayOffset(0), treatment: 'x' });
  check('doctor cannot add record for unassigned patient (403)', badRecord.status === 403);
  const newRecord = await call('POST', '/medical-records', tokens.doctor, {
    patientId: 6, doctorId: 2, visitDate: dayOffset(0), treatment: 'Test consultation', prescription: 'Aspirin 75 mg', followUpDate: dayOffset(7)
  });
  check('doctor can add record for assigned patient (201)', newRecord.status === 201);
  const createdRecord = await call('GET', `/medical-records/${newRecord.data.id}`, tokens.admin);
  check('server stored the LOGGED-IN doctor id, not the one sent by the form', createdRecord.data.doctorId === 1);
  check('doctor cannot edit another doctor\'s record (403)',
    (await call('PUT', '/medical-records/2', tokens.doctor, { patientId: 2, visitDate: dayOffset(0), treatment: 'x' })).status === 403);
  const mismatch = await call('POST', '/medical-records', tokens.admin, { patientId: 2, doctorId: 2, visitDate: dayOffset(0), treatment: 'x', diagnosisId: 1 });
  check('diagnosis from a different patient is rejected (400)', mismatch.status === 400);
  check('doctor can delete own record', (await call('DELETE', `/medical-records/${newRecord.data.id}`, tokens.doctor)).status === 200);

  // ------------------------------------------------------------------
  console.log('\n6. Patient CRUD, validation, search and login accounts');
  const newPatientBody = {
    firstName: 'Test', lastName: 'Patient', email: 'test.patient@example.com', phone: '0300-0000000',
    dateOfBirth: '1995-05-05', gender: 'Male', bloodGroup: 'B+', address: 'Test Street', status: 'Active'
  };
  check('invalid email is rejected (400)', (await call('POST', '/patients', tokens.staff, { ...newPatientBody, email: 'not-an-email' })).status === 400);
  check('future date of birth is rejected (400)', (await call('POST', '/patients', tokens.staff, { ...newPatientBody, dateOfBirth: dayOffset(5) })).status === 400);
  check('missing required fields are rejected (400)', (await call('POST', '/patients', tokens.staff, { firstName: 'A' })).status === 400);
  const created = await call('POST', '/patients', tokens.staff, newPatientBody);
  check('staff can register a patient (201)', created.status === 201);
  const newPatientId = created.data.id;
  check('duplicate patient email is rejected (409)', (await call('POST', '/patients', tokens.staff, newPatientBody)).status === 409);
  const newLogin = await login('test.patient@example.com', process.env.DEFAULT_PASSWORD || 'Welcome@123', 'patient');
  check('new patient can log in with the default password', newLogin.status === 200 && newLogin.data.user.patientId === newPatientId);
  const fetched = await call('GET', `/patients/${newPatientId}`, tokens.admin);
  check('age is calculated from date of birth', typeof fetched.data.age === 'number' && fetched.data.age >= 30);
  check('staff can update a patient', (await call('PUT', `/patients/${newPatientId}`, tokens.staff, { ...newPatientBody, phone: '0300-1111111' })).status === 200);
  const updated = await call('GET', `/patients/${newPatientId}`, tokens.admin);
  check('update is saved in MySQL', updated.data.phone === '0300-1111111');
  const search = await call('GET', '/patients?search=Test%20Pat', tokens.admin);
  check('search finds the patient by name', search.data.some((p) => p.id === newPatientId));
  const filtered = await call('GET', '/patients?status=Discharged', tokens.admin);
  check('status filter returns only Discharged patients', filtered.data.length > 0 && filtered.data.every((p) => p.status === 'Discharged'));

  // ------------------------------------------------------------------
  console.log('\n7. Admissions update room availability');
  const roomsBefore = (await call('GET', '/rooms', tokens.staff)).data;
  const room101 = roomsBefore.find((r) => r.roomNumber === '101');
  check('room 101 starts Available', room101.status === 'Available');
  const admit = await call('POST', '/admissions', tokens.staff, {
    patientId: newPatientId, roomId: room101.id, admittingDoctorId: 1, admissionDate: dayOffset(0), reason: 'Test observation'
  });
  check('staff can admit a patient (201)', admit.status === 201);
  const room101After = (await call('GET', `/rooms/${room101.id}`, tokens.staff)).data;
  check('room 101 became Occupied automatically', room101After.status === 'Occupied');
  const doubleRoom = await call('POST', '/admissions', tokens.staff, {
    patientId: 3, roomId: room101.id, admittingDoctorId: 1, admissionDate: dayOffset(0), reason: 'x'
  });
  check('second patient cannot be admitted to an occupied room (409)', doubleRoom.status === 409);
  const doublePatient = await call('POST', '/admissions', tokens.staff, {
    patientId: newPatientId, roomId: 8, admittingDoctorId: 1, admissionDate: dayOffset(0), reason: 'x'
  });
  check('an already admitted patient cannot be admitted twice (409)', doublePatient.status === 409);
  const maintenance = await call('POST', '/admissions', tokens.staff, { patientId: 3, roomId: 5, admittingDoctorId: 1, admissionDate: dayOffset(0), reason: 'x' });
  check('room under maintenance cannot be used (409)', maintenance.status === 409);
  const operating = await call('POST', '/admissions', tokens.staff, { patientId: 3, roomId: 6, admittingDoctorId: 1, admissionDate: dayOffset(0), reason: 'x' });
  check('operating room cannot be used for admission (409)', operating.status === 409);
  const freeOccupied = await call('PUT', `/rooms/${room101.id}`, tokens.staff, { roomNumber: '101', type: 'General', floor: 1, dailyRate: 6000, status: 'Available' });
  check('occupied room cannot be manually set Available (409)', freeOccupied.status === 409);
  const discharge = await call('PUT', `/admissions/${admit.data.id}/discharge`, tokens.staff, {});
  check('staff can discharge the patient', discharge.status === 200);
  const room101Final = (await call('GET', `/rooms/${room101.id}`, tokens.staff)).data;
  check('room 101 became Available again after discharge', room101Final.status === 'Available');
  const dischargedAdmission = (await call('GET', `/admissions/${admit.data.id}`, tokens.staff)).data;
  check('discharge date was recorded', dischargedAdmission.status === 'Discharged' && dischargedAdmission.dischargeDate === dayOffset(0));
  check('discharging twice is rejected (400)', (await call('PUT', `/admissions/${admit.data.id}/discharge`, tokens.staff, {})).status === 400);

  // ------------------------------------------------------------------
  console.log('\n8. Bills and payments');
  const bill = await call('POST', '/bills', tokens.staff, {
    patientId: newPatientId, admissionId: admit.data.id, billDate: dayOffset(0), description: 'Test stay', totalAmount: 1000, dueDate: dayOffset(10)
  });
  check('staff can generate a bill (201)', bill.status === 201);
  let billData = (await call('GET', `/bills/${bill.data.id}`, tokens.staff)).data;
  check('new bill is Pending with balance 1000', billData.status === 'Pending' && billData.balance === 1000);
  const wrongAdmission = await call('POST', '/bills', tokens.staff, { patientId: 3, admissionId: 1, billDate: dayOffset(0), description: 'x', totalAmount: 10 });
  check('bill linked to another patient\'s admission is rejected (400)', wrongAdmission.status === 400);
  check('zero bill total is rejected (400)', (await call('POST', '/bills', tokens.staff, { patientId: 3, billDate: dayOffset(0), description: 'x', totalAmount: 0 })).status === 400);
  const tooMuch = await call('POST', '/payments', tokens.staff, { billId: bill.data.id, paymentDate: dayOffset(0), amount: 1500, method: 'Cash', status: 'Completed' });
  check('payment larger than the balance is rejected (400)', tooMuch.status === 400);
  check('negative payment is rejected (400)', (await call('POST', '/payments', tokens.staff, { billId: bill.data.id, paymentDate: dayOffset(0), amount: -5, method: 'Cash', status: 'Completed' })).status === 400);
  const pay1 = await call('POST', '/payments', tokens.staff, { billId: bill.data.id, paymentDate: dayOffset(0), amount: 400, method: 'Cash', status: 'Completed' });
  check('payment of 400 is recorded (201)', pay1.status === 201);
  billData = (await call('GET', `/bills/${bill.data.id}`, tokens.staff)).data;
  check('bill is now Partially paid, paid 400, balance 600', billData.status === 'Partially paid' && billData.amountPaid === 400 && billData.balance === 600);
  check('bill total cannot be lowered below the amount paid (400)',
    (await call('PUT', `/bills/${bill.data.id}`, tokens.staff, { patientId: newPatientId, billDate: dayOffset(0), description: 'Test stay', totalAmount: 300 })).status === 400);
  const pay2 = await call('POST', '/payments', tokens.staff, { billId: bill.data.id, paymentDate: dayOffset(0), amount: 600, method: 'Debit card', status: 'Completed', reference: 'TEST-REF-1' });
  billData = (await call('GET', `/bills/${bill.data.id}`, tokens.staff)).data;
  check('second payment makes the bill Paid with balance 0', pay2.status === 201 && billData.status === 'Paid' && billData.balance === 0);
  check('duplicate payment reference is rejected (409)',
    (await call('POST', '/payments', tokens.staff, { billId: 4, paymentDate: dayOffset(0), amount: 1, method: 'Cash', status: 'Completed', reference: 'TEST-REF-1' })).status === 409);
  await call('PUT', `/payments/${pay1.data.id}`, tokens.staff, { billId: bill.data.id, paymentDate: dayOffset(0), amount: 400, method: 'Cash', status: 'Refunded' });
  billData = (await call('GET', `/bills/${bill.data.id}`, tokens.staff)).data;
  check('refunding a payment recalculates the bill (Partially paid, 600 paid)', billData.status === 'Partially paid' && billData.amountPaid === 600);
  const overdue = (await call('GET', '/bills/5', tokens.admin)).data;
  check('unpaid bill past its due date is shown as Overdue', overdue.status === 'Overdue');
  check('bill with payments cannot be deleted (409)', (await call('DELETE', `/bills/${bill.data.id}`, tokens.admin)).status === 409);

  // ------------------------------------------------------------------
  console.log('\n9. Appointments prevent double-booking');
  const clash = await call('POST', '/appointments', tokens.staff, { patientId: 2, doctorId: 1, appointmentDate: dayOffset(1), appointmentTime: '09:00', reason: 'Clash test' });
  check('doctor already booked at that time -> rejected (409)', clash.status === 409);
  const ok = await call('POST', '/appointments', tokens.staff, { patientId: newPatientId, doctorId: 1, appointmentDate: dayOffset(1), appointmentTime: '15:00', reason: 'Free slot' });
  check('free slot can be booked (201)', ok.status === 201);
  const own = await call('POST', '/appointments', tokens.patient, { patientId: 2, doctorId: 2, appointmentDate: dayOffset(2), appointmentTime: '10:30', reason: 'Own booking' });
  const ownData = (await call('GET', `/appointments/${own.data.id}`, tokens.admin)).data;
  check('patient booking is saved under the logged-in patient (not the id sent)', own.status === 201 && ownData.patientId === 1);
  check('doctor on leave cannot be booked (400)',
    (await call('POST', '/appointments', tokens.patient, { doctorId: 3, appointmentDate: dayOffset(2), appointmentTime: '11:00', reason: 'x' })).status === 400);
  check('past date cannot be booked (400)',
    (await call('POST', '/appointments', tokens.patient, { doctorId: 2, appointmentDate: dayOffset(-1), appointmentTime: '11:00', reason: 'x' })).status === 400);
  check('patient cannot cancel someone else\'s appointment (404)', (await call('PUT', '/appointments/4/cancel', tokens.patient)).status === 404);
  check('patient can cancel own appointment', (await call('PUT', `/appointments/${own.data.id}/cancel`, tokens.patient)).status === 200);
  const rebook = await call('POST', '/appointments', tokens.staff, { patientId: 3, doctorId: 2, appointmentDate: dayOffset(2), appointmentTime: '10:30', reason: 'Rebook freed slot' });
  check('cancelled slot can be booked again (201)', rebook.status === 201);
  const doctorAppointments = (await call('GET', '/appointments', tokens.doctor)).data;
  check('doctor sees only own appointments', doctorAppointments.length > 0 && doctorAppointments.every((a) => a.doctorId === 1));

  // ------------------------------------------------------------------
  console.log('\n10. Surgery scheduling conflicts');
  const surgeryClash = await call('POST', '/surgeries', tokens.doctor, { patientId: 1, procedure: 'Test', operationDate: dayOffset(2), roomId: 7, status: 'Scheduled' });
  check('surgeon already operating that day -> rejected (400)', surgeryClash.status === 400);
  const roomClash = await call('POST', '/surgeries', tokens.admin, { patientId: 3, doctorId: 4, procedure: 'Test', operationDate: dayOffset(2), roomId: 6, status: 'Scheduled' });
  check('operating room already booked that day -> rejected (400)', roomClash.status === 400);
  const generalRoom = await call('POST', '/surgeries', tokens.doctor, { patientId: 1, procedure: 'Test', operationDate: dayOffset(3), roomId: 1, status: 'Scheduled' });
  check('non-operating room is rejected (400)', generalRoom.status === 400);
  const surgery = await call('POST', '/surgeries', tokens.doctor, { patientId: 1, procedure: 'Test procedure', operationDate: dayOffset(3), roomId: 7, status: 'Scheduled' });
  check('valid surgery is scheduled (201)', surgery.status === 201);

  // ------------------------------------------------------------------
  console.log('\n12. Dashboard statistics match the database');
  const stats = (await call('GET', '/dashboard/stats', tokens.admin)).data;
  const allPatients = (await call('GET', '/patients', tokens.admin)).data;
  const allRooms = (await call('GET', '/rooms', tokens.admin)).data;
  const allBills = (await call('GET', '/bills', tokens.admin)).data;
  const allAdmissions = (await call('GET', '/admissions', tokens.admin)).data;
  check('total patients matches', stats.totalPatients === allPatients.length);
  check('available rooms matches', stats.availableRooms === allRooms.filter((r) => r.status === 'Available').length);
  check('active admissions matches', stats.activeAdmissions === allAdmissions.filter((a) => a.status === 'Admitted').length);
  check('outstanding amount matches sum of balances', Math.abs(stats.outstandingAmount - allBills.reduce((s, b) => s + b.balance, 0)) < 0.01);
  const pStats = (await call('GET', '/dashboard/stats', tokens.patient)).data;
  check('patient outstanding balance = 4000 (bill #1: 6500 - 2500)', pStats.outstandingBalance === 4000);
  check('patient care team includes Dr. Ayesha Rauf', pStats.careTeam.some((d) => d.name === 'Dr. Ayesha Rauf'));
  const dStats = (await call('GET', '/dashboard/stats', tokens.doctor)).data;
  const docPatientsNow = (await call('GET', '/patients', tokens.doctor)).data;
  check('doctor dashboard assigned patients matches the doctor\'s patient list', dStats.assignedPatients === docPatientsNow.length);
  check('activity log records actions', stats.recentActivity.length > 0);

  // ------------------------------------------------------------------
  console.log('\n13. Foreign keys prevent deleting linked records');
  check('department with doctors cannot be deleted (409)', (await call('DELETE', '/departments/1', tokens.admin)).status === 409);
  check('patient with records cannot be deleted (409)', (await call('DELETE', '/patients/1', tokens.admin)).status === 409);
  check('diagnosis used by a medical record cannot be deleted (409)', (await call('DELETE', '/diagnosis/1', tokens.admin)).status === 409);
  check('department head must work in that department (400)',
    (await call('PUT', '/departments/1', tokens.admin, { name: 'Cardiology', headDoctorId: 2, location: 'East Wing · Floor 2' })).status === 400);

  // ------------------------------------------------------------------
  console.log('\n15. Cleaning up test data');
  const cleanup = [
    ['DELETE', `/surgeries/${surgery.data.id}`],
    ['DELETE', `/appointments/${ok.data.id}`], ['DELETE', `/appointments/${own.data.id}`], ['DELETE', `/appointments/${rebook.data.id}`],
    ['DELETE', `/payments/${pay1.data.id}`], ['DELETE', `/payments/${pay2.data.id}`], ['DELETE', `/bills/${bill.data.id}`],
    ['DELETE', `/admissions/${admit.data.id}`], ['DELETE', `/patients/${newPatientId}`]
  ];
  let cleanOk = true;
  for (const [method, path] of cleanup) {
    const res = await call(method, path, tokens.admin);
    if (res.status !== 200) { cleanOk = false; console.log(`        could not ${method} ${path}: ${res.status}`); }
  }
  check('all test records deleted', cleanOk);
  check('deleted patient\'s login account was removed too (ON DELETE CASCADE)',
    (await login('test.patient@example.com', process.env.DEFAULT_PASSWORD || 'Welcome@123', 'patient')).status === 401);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error('\nTest run stopped:', error.message);
  console.error('Is the backend running (npm start) and was seed.sql imported?');
  process.exit(1);
});
