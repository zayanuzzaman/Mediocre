// =====================================================================
// MediCore frontend  -  app.js
//
// The page layout, styles, navigation, tables, forms and modals are the
// original MediCore prototype. What changed:
//   - data no longer lives in localStorage: every list, form, delete and
//     dashboard number now comes from the Node.js + MySQL backend via fetch()
//   - login is real (email + password checked by the server, JWT token)
//   - the logged-in user's real patient/doctor id is used (no more p1 / d1)
//   - new Appointments module, discharge / cancel / history actions
// =====================================================================

// ---------------------------------------------------------------------
// 1. API SETTINGS
// If the page is served by the backend (http://localhost:3000) we call
// "/api". If it is opened another way (Live Server, file://) we call the
// backend's full address.
// ---------------------------------------------------------------------
const BACKEND_URL = "http://localhost:3000";
const API_BASE = window.location.origin === BACKEND_URL || window.location.port === "3000" ? "/api" : `${BACKEND_URL}/api`;
const TOKEN_KEY = "medicore-token";

// Frontend section name -> backend URL
const endpoints = {
  patients: "patients", appointments: "appointments", doctors: "doctors", departments: "departments", staff: "staff",
  medicalRecords: "medical-records", rooms: "rooms", admissions: "admissions", bills: "bills", payments: "payments",
  diagnosis: "diagnosis", surgeries: "surgeries"
};

// ---------------------------------------------------------------------
// 2. MODULE DEFINITIONS (fields shown in forms, columns shown in tables)
// Field format: [name, label, type, required, options]
// "ref:xyz" = dropdown filled from the database list "xyz"
// ---------------------------------------------------------------------
const definitions = {
  patients: { label: "Patients", singular: "Patient", icon: "♙", roles: ["admin", "doctor", "patient", "staff"], fields: [
    ["firstName", "First name", "text", true], ["lastName", "Last name", "text", true], ["email", "Email address", "email", true], ["phone", "Phone number", "tel", true], ["dateOfBirth", "Date of birth", "date", true], ["gender", "Gender", "select", true, ["Female", "Male", "Other"]], ["bloodGroup", "Blood group", "select", true, ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]], ["address", "Address", "text"], ["status", "Patient status", "select", true, ["Active", "In treatment", "Discharged"]] ], columns: ["name", "phone", "age", "gender", "bloodGroup", "status"] },
  appointments: { label: "Appointments", singular: "Appointment", icon: "◷", roles: ["admin", "doctor", "patient", "staff"], fields: [
    ["patientId", "Patient", "ref:patients", true], ["doctorId", "Doctor", "ref:doctors", true], ["appointmentDate", "Date", "date", true], ["appointmentTime", "Time", "time", true], ["reason", "Reason for visit", "textarea", true], ["status", "Status", "select", true, ["Scheduled", "Completed", "Cancelled"]] ], columns: ["patientId", "doctorId", "appointmentDate", "appointmentTime", "reason", "status"] },
  doctors: { label: "Doctors", singular: "Doctor", icon: "⚕", roles: ["admin"], fields: [
    ["firstName", "First name", "text", true], ["lastName", "Last name", "text", true], ["email", "Email address", "email", true], ["phone", "Phone number", "tel", true], ["specialization", "Specialization", "text", true], ["departmentId", "Department", "ref:departments", true], ["availability", "Availability", "select", true, ["Available", "On leave", "In surgery"]], ["yearsExperience", "Years of experience", "number", true] ], columns: ["name", "specialization", "departmentId", "phone", "availability"] },
  departments: { label: "Departments", singular: "Department", icon: "▦", roles: ["admin"], fields: [
    ["name", "Department name", "text", true], ["headDoctorId", "Department head", "ref:doctors"], ["location", "Location", "text", true], ["phone", "Contact number", "tel"], ["description", "Description", "textarea"] ], columns: ["name", "headDoctorId", "location", "phone", "doctorCount", "staffCount"] },
  staff: { label: "Staff", singular: "Staff member", icon: "♧", roles: ["admin"], fields: [
    ["firstName", "First name", "text", true], ["lastName", "Last name", "text", true], ["role", "Job title", "text", true], ["email", "Email address", "email", true], ["phone", "Phone number", "tel"], ["departmentId", "Department", "ref:departments"], ["shift", "Shift", "select", true, ["Day", "Evening", "Night"]], ["status", "Status", "select", true, ["Active", "On leave"]] ], columns: ["name", "role", "departmentId", "shift", "phone", "status"] },
  medicalRecords: { label: "Medical Records", singular: "Medical record", icon: "▤", roles: ["admin", "doctor", "patient"], fields: [
    ["patientId", "Patient", "ref:patients", true], ["doctorId", "Doctor", "ref:doctors", true], ["visitDate", "Visit date", "date", true], ["diagnosisId", "Diagnosis", "ref:diagnosis"], ["treatment", "Treatment details", "textarea", true], ["prescription", "Prescription", "textarea"], ["followUpDate", "Follow-up date", "date"] ], columns: ["patientId", "doctorId", "visitDate", "diagnosisId", "treatment", "prescription"] },
  rooms: { label: "Rooms", singular: "Room", icon: "▣", roles: ["admin", "staff"], fields: [
    ["roomNumber", "Room number", "text", true], ["type", "Room type", "select", true, ["General", "Private", "ICU", "Maternity", "Operating"]], ["floor", "Floor", "number", true], ["dailyRate", "Daily rate (PKR)", "number", true], ["status", "Availability", "select", true, ["Available", "Occupied", "Maintenance"]] ], columns: ["roomNumber", "type", "floor", "dailyRate", "status", "currentPatient"] },
  admissions: { label: "Admissions", singular: "Admission", icon: "⇥", roles: ["admin", "doctor", "patient", "staff"], fields: [
    ["patientId", "Patient", "ref:patients", true], ["roomId", "Room", "ref:rooms", true], ["admittingDoctorId", "Admitting doctor", "ref:doctors", true], ["admissionDate", "Admission date", "date", true], ["dischargeDate", "Discharge date", "date"], ["reason", "Reason for admission", "textarea", true], ["status", "Admission status", "select", true, ["Admitted", "Discharged"]] ], columns: ["patientId", "roomId", "admissionDate", "dischargeDate", "status"] },
  bills: { label: "Bills", singular: "Bill", icon: "₨", roles: ["admin", "patient", "staff"], fields: [
    ["patientId", "Patient", "ref:patients", true], ["admissionId", "Related admission (optional)", "ref:admissions"], ["billDate", "Bill date", "date", true], ["description", "Description", "text", true], ["totalAmount", "Total amount (PKR)", "number", true], ["dueDate", "Due date", "date"] ], columns: ["patientId", "billDate", "description", "totalAmount", "amountPaid", "balance", "status"], filters: ["Pending", "Partially paid", "Paid", "Overdue"] },
  payments: { label: "Payments", singular: "Payment", icon: "↗", roles: ["admin", "patient", "staff"], fields: [
    ["billId", "Bill", "ref:bills", true], ["paymentDate", "Payment date", "date", true], ["amount", "Amount (PKR)", "number", true], ["method", "Payment method", "select", true, ["Credit card", "Debit card", "Cash", "Bank transfer", "Insurance"]], ["status", "Status", "select", true, ["Completed", "Pending", "Refunded"]], ["reference", "Reference number", "text"] ], columns: ["billId", "paymentDate", "amount", "method", "reference", "status"] },
  diagnosis: { label: "Diagnosis", singular: "Diagnosis", icon: "✚", roles: ["admin", "doctor", "patient"], fields: [
    ["patientId", "Patient", "ref:patients", true], ["doctorId", "Diagnosing doctor", "ref:doctors", true], ["date", "Diagnosis date", "date", true], ["condition", "Condition", "text", true], ["severity", "Severity", "select", true, ["Low", "Moderate", "High", "Critical"]], ["notes", "Clinical notes", "textarea"] ], columns: ["patientId", "condition", "doctorId", "date", "severity"] },
  surgeries: { label: "Surgery Operations", singular: "Surgery operation", icon: "⚕", roles: ["admin", "doctor"], fields: [
    ["patientId", "Patient", "ref:patients", true], ["doctorId", "Lead surgeon", "ref:doctors", true], ["procedure", "Procedure", "text", true], ["operationDate", "Operation date", "date", true], ["roomId", "Operating room", "ref:rooms"], ["status", "Status", "select", true, ["Scheduled", "In progress", "Completed", "Cancelled"]], ["notes", "Notes", "textarea"] ], columns: ["patientId", "procedure", "doctorId", "operationDate", "roomId", "status"] }
};

const navOrder = ["patients", "appointments", "doctors", "departments", "staff", "medicalRecords", "rooms", "admissions", "bills", "payments", "diagnosis", "surgeries"];

// Sensible starting values when a NEW record form opens
function createDefaults(key) {
  const defaults = {
    patients: { status: "Active" }, doctors: { availability: "Available" }, staff: { shift: "Day", status: "Active" },
    rooms: { status: "Available" }, admissions: { admissionDate: today() }, bills: { billDate: today() },
    payments: { paymentDate: today(), status: "Completed" }, medicalRecords: { visitDate: today() }, diagnosis: { date: today() },
    surgeries: { status: "Scheduled" }
  };
  return { ...(defaults[key] || {}) };
}

// ---------------------------------------------------------------------
// 3. APPLICATION STATE (kept in memory only - the database is the source of truth)
// ---------------------------------------------------------------------
let state = { data: {}, lookups: {}, dashboard: null };
let currentUser = null;  // { userId, name, role, title, patientId, doctorId, staffId }
let activeRole = null;
let activeSection = "dashboard";
let toastTimer;

// ---------------------------------------------------------------------
// 4. FETCH HELPER - every request to the backend goes through here
// ---------------------------------------------------------------------
async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json" };
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined
    });
  } catch (error) {
    throw new Error("Cannot reach the MediCore server. Make sure the backend is running (npm start).");
  }

  let data = {};
  try { data = await response.json(); } catch (error) { data = {}; }

  // Token missing/expired -> back to the login screen
  if (response.status === 401 && path !== "/auth/login") {
    endSession(data.message || "Your session has expired. Please log in again.");
    throw new Error(data.message || "Please log in again.");
  }
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status}).`);
  return data;
}

async function loadLookups() {
  state.lookups = await api("/lookups");
}

// ---------------------------------------------------------------------
// 5. SMALL UTILITIES (mostly unchanged from the prototype)
// ---------------------------------------------------------------------
function getRows(key) { return state.data[key] || []; }
function getRecord(key, id) { return getRows(key).find((row) => String(row.id) === String(id)); }
function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
function formatDate(value) {
  if (!value) return "—";
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
function formatMoney(value) { return `PKR ${Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2 })}`; }
function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function initials(name = "") { return name.replace(/^Dr\.\s*/, "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "?"; }
function ageFromDob(value) {
  if (!value) return "—";
  const birth = new Date(`${value}T12:00:00`);
  if (Number.isNaN(birth.getTime())) return "—";
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  if (now.getMonth() < birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())) age--;
  return `${age} yrs`;
}
// Turns an id into a readable name using the /api/lookups lists
function labelFor(key, id) {
  if (id === null || id === undefined || id === "") return "—";
  const item = (state.lookups[key] || []).find((entry) => String(entry.id) === String(id));
  if (item) return item.label;
  const record = getRecord(key, id);
  if (record) return record.name || record.label || `#${id}`;
  return `#${id}`;
}
function displayValue(key, field, row) {
  const value = row[field];
  if (field === "age") return ageFromDob(row.dateOfBirth);
  if (value === undefined || value === null || value === "") return "—";
  if (field === "balance") return formatMoney(Number(row.totalAmount || 0) - Number(row.amountPaid || 0));
  if (["amount", "totalAmount", "amountPaid", "unitPrice", "dailyRate", "coverage"].includes(field)) return formatMoney(value);
  const def = definitions[key];
  const fieldDef = def?.fields.find((item) => item[0] === field);
  if (fieldDef?.[2]?.startsWith("ref:")) return labelFor(fieldDef[2].slice(4), value);
  if (field.toLowerCase().includes("date") || field === "validUntil" || field === "expiryDate") return formatDate(value);
  return String(value);
}
// The server already returns only the rows this user may see
function listForRole(key) { return getRows(key); }
function permittedSections() { return navOrder.filter((key) => definitions[key].roles.includes(activeRole)); }

function showToast(message, isError = false) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.style.background = isError ? "#9d3e3a" : "#173b4c";
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 3200);
}

// ---------------------------------------------------------------------
// 6. PERMISSIONS (UI only - the backend checks the same rules again)
// ---------------------------------------------------------------------
const STAFF_MODULES = ["patients", "appointments", "rooms", "admissions", "bills", "payments"];
const DOCTOR_MODULES = ["appointments", "medicalRecords", "diagnosis", "surgeries"];

function isOwnDoctorRow(row) { return String(row.doctorId) === String(currentUser?.doctorId); }

function roleCanCreate(key) {
  if (activeRole === "admin") return true;
  if (activeRole === "staff") return STAFF_MODULES.includes(key);
  if (activeRole === "doctor") return DOCTOR_MODULES.includes(key);
  if (activeRole === "patient") return key === "appointments";
  return false;
}
function roleCanEditRow(key, row) {
  if (activeRole === "admin") return true;
  if (activeRole === "staff") return STAFF_MODULES.includes(key);
  if (activeRole === "doctor") return DOCTOR_MODULES.includes(key) && isOwnDoctorRow(row);
  return false;
}
function roleCanDeleteRow(key, row) {
  if (activeRole === "admin") return true;
  if (activeRole === "staff") return key === "appointments";
  if (activeRole === "doctor") return ["medicalRecords", "diagnosis", "surgeries"].includes(key) && isOwnDoctorRow(row);
  return false;
}
// All buttons shown in the "Actions" column of one row
function rowButtons(key, row) {
  const singular = escapeHtml(definitions[key].singular);
  const id = escapeHtml(row.id);
  const buttons = [];
  if (key === "patients") buttons.push(`<button class="row-action history-row" data-id="${id}" aria-label="View medical history">History</button>`);
  if (key === "admissions" && row.status === "Admitted" && (activeRole === "admin" || activeRole === "staff")) {
    buttons.push(`<button class="row-action discharge-row" data-id="${id}" aria-label="Discharge patient">Discharge</button>`);
  }
  if (key === "appointments" && row.status === "Scheduled") {
    buttons.push(`<button class="row-action delete cancel-row" data-id="${id}" aria-label="Cancel appointment">Cancel</button>`);
  }
  if (roleCanEditRow(key, row)) buttons.push(`<button class="row-action edit-row" data-id="${id}" aria-label="Edit ${singular}">Edit</button>`);
  if (roleCanDeleteRow(key, row)) buttons.push(`<button class="row-action delete delete-row" data-id="${id}" aria-label="Delete ${singular}">Delete</button>`);
  return buttons;
}

// ---------------------------------------------------------------------
// 7. LOGIN / LOGOUT
// ---------------------------------------------------------------------
async function login(event) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  const errorBox = document.getElementById("login-error");
  const button = formElement.querySelector("button[type=submit]");
  errorBox.textContent = "";
  button.disabled = true;
  try {
    const result = await api("/auth/login", {
      method: "POST",
      body: { email: form.get("email").trim(), password: form.get("password"), role: form.get("role") }
    });
    sessionStorage.setItem(TOKEN_KEY, result.token);
    await startSession(result.user);
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function startSession(user) {
  currentUser = user;
  activeRole = user.role;
  activeSection = "dashboard";
  document.getElementById("login-screen").classList.add("hidden");
  document.getElementById("app-shell").classList.remove("hidden");
  await initializeApp();
}

// Clears everything and shows the login screen
function endSession(message) {
  sessionStorage.removeItem(TOKEN_KEY);
  currentUser = null;
  activeRole = null;
  state = { data: {}, lookups: {}, dashboard: null };
  closeModal();
  const page = document.getElementById("page-content");
  page.innerHTML = "";
  delete page.dataset.section;
  document.getElementById("app-shell").classList.add("hidden");
  document.getElementById("login-screen").classList.remove("hidden");
  document.getElementById("login-form").reset();
  document.getElementById("login-error").textContent = message || "";
}

async function logout() {
  try { await api("/auth/logout", { method: "POST" }); } catch (error) { /* logging out anyway */ }
  endSession("");
  showToast("You have been logged out.");
}

async function initializeApp() {
  document.getElementById("profile-name").textContent = currentUser.name;
  document.getElementById("profile-role").textContent = currentUser.title;
  document.getElementById("profile-avatar").textContent = initials(currentUser.name);
  document.getElementById("today-label").textContent = new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  renderNavigation();
  try {
    await loadLookups();
  } catch (error) {
    showToast(error.message, true);
  }
  await renderPage();
}

// ---------------------------------------------------------------------
// 8. NAVIGATION AND PAGE LOADING
// ---------------------------------------------------------------------
function renderNavigation() {
  const nav = document.getElementById("navigation");
  nav.innerHTML = `<button class="nav-item ${activeSection === "dashboard" ? "active" : ""}" data-section="dashboard"><span class="nav-icon">⌂</span>Overview</button>` +
    permittedSections().map((key) => `<button class="nav-item ${activeSection === key ? "active" : ""}" data-section="${key}"><span class="nav-icon">${definitions[key].icon}</span>${definitions[key].label}</button>`).join("");
  nav.querySelectorAll("[data-section]").forEach((button) => button.addEventListener("click", () => {
    activeSection = button.dataset.section;
    document.getElementById("sidebar").classList.remove("open");
    renderNavigation();
    renderPage();
  }));
}

function loadingMarkup() {
  return `<section class="panel"><div class="empty-state"><strong>Loading…</strong>Fetching the latest data from the database.</div></section>`;
}
function errorMarkup(message) {
  return `<section class="panel"><div class="empty-state"><strong>Could not load this page</strong>${escapeHtml(message)}<br /><br /><button class="button button-secondary" id="retry-button">Try again</button></div></section>`;
}

// Fetches the data for the current section from the API, then draws it
async function renderPage() {
  const page = document.getElementById("page-content");
  const section = activeSection;
  const sectionName = section === "dashboard" ? "Overview" : definitions[section]?.label;
  document.getElementById("breadcrumb-current").textContent = sectionName || "Overview";
  if (!page.innerHTML.trim() || !page.dataset.section || page.dataset.section !== section) page.innerHTML = loadingMarkup();

  try {
    if (section === "dashboard") state.dashboard = await api("/dashboard/stats");
    else state.data[section] = await api(`/${endpoints[section]}`);
  } catch (error) {
    if (section !== activeSection || !currentUser) return;
    page.innerHTML = errorMarkup(error.message);
    document.getElementById("retry-button")?.addEventListener("click", renderPage);
    return;
  }
  if (section !== activeSection || !currentUser) return; // user clicked somewhere else meanwhile

  page.dataset.section = section;
  page.innerHTML = section === "dashboard" ? renderDashboard() : renderEntityPage(section);
  if (section !== "dashboard") attachEntityHandlers(section);
  document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.go)));
  document.querySelectorAll("[data-quick-add]").forEach((button) => button.addEventListener("click", () => openForm(button.dataset.quickAdd)));
  document.getElementById("add-record-button")?.addEventListener("click", () => openForm(activeSection));
  document.getElementById("book-button")?.addEventListener("click", () => openForm("appointments"));
}
function navigate(section) {
  if (section !== "dashboard" && !permittedSections().includes(section)) return;
  activeSection = section;
  renderNavigation();
  renderPage();
}

// ---------------------------------------------------------------------
// 9. DASHBOARDS (all numbers come from GET /api/dashboard/stats)
// ---------------------------------------------------------------------
function roleWelcome() {
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const plainName = currentUser.name.replace(/^Dr\.\s*/, "");
  const firstName = plainName.split(" ")[0];
  const lastName = plainName.split(" ").slice(-1)[0];
  if (activeRole === "admin") return [`${greeting}, ${firstName}`, "Here’s what’s happening across your hospital today."];
  if (activeRole === "doctor") return [`${greeting}, Dr. ${lastName}`, "Your clinical schedule and patient updates at a glance."];
  if (activeRole === "patient") return [`Welcome back, ${firstName}`, "Your care information, appointments and health updates in one place."];
  return [`${greeting}, ${firstName}`, "Your patient services and hospital operations overview."];
}
function dashboardStats() {
  const d = state.dashboard || {};
  if (activeRole === "admin") return [
    ["Total Patients", d.totalPatients, "♙", "Registered patients"],
    ["Total Doctors", d.totalDoctors, "⚕", "Across all departments"],
    ["Total Staff", d.totalStaff, "♧", "Hospital team members"],
    ["Departments", d.totalDepartments, "▦", "Clinical departments"],
    ["Available Rooms", d.availableRooms, "▣", `${d.totalRooms} total rooms`],
    ["Active Admissions", d.activeAdmissions, "⇥", "Currently admitted"],
    ["Outstanding Bills", d.outstandingBills, "₨", `PKR ${Number(d.outstandingAmount || 0).toLocaleString()} outstanding`]
  ];
  if (activeRole === "doctor") return [
    ["Assigned Patients", d.assignedPatients, "♙", `${d.totalRecords} clinical records written`],
    ["Upcoming Follow-ups", d.upcomingFollowups, "◷", "Scheduled follow-ups"],
    ["Active Admissions", d.activeAdmissions, "⇥", "Under your care"],
    ["Upcoming Appointments", d.upcomingAppointments, "▤", "Scheduled visits"]
  ];
  if (activeRole === "patient") return [
    ["Medical Records", d.medicalRecords, "▤", "Personal health history"],
    ["Active Prescriptions", d.activePrescriptions, "⊕", "From your care team"],
    ["Admission History", d.admissionHistory, "⇥", "Hospital visits"],
    ["Outstanding Balance", `PKR ${Number(d.outstandingBalance || 0).toLocaleString()}`, "₨", "Across your bills"]
  ];
  return [
    ["Registered Patients", d.registeredPatients, "♙", "Patient records"],
    ["Available Rooms", d.availableRooms, "▣", "Ready for admission"],
    ["Active Admissions", d.activeAdmissions, "⇥", "Current inpatients"]
  ];
}
function appointmentsPanel(rows, subtitle) {
  return `<div class="panel" style="margin-bottom:16px"><div class="panel-header"><div><h2>Upcoming Appointments</h2><div class="subhead">${subtitle}</div></div><button class="text-button" data-go="appointments">View all →</button></div>${rows.length ? tableMarkup("appointments", rows, ["appointmentDate", "appointmentTime", activeRole === "doctor" ? "patientId" : "doctorId", "reason", "status"], false) : '<div class="empty-state">No upcoming appointments.</div>'}</div>`;
}
function renderDashboard() {
  const d = state.dashboard || {};
  const [greeting, description] = roleWelcome();
  const stats = dashboardStats();
  let upperContent = "";
  if (activeRole === "patient") {
    const patient = d.profile;
    upperContent = (patient ? `<div class="notice-card"><span>♙</span><span><strong>${escapeHtml(patient.name)}</strong> · ${escapeHtml(ageFromDob(patient.dateOfBirth))} · ${escapeHtml(patient.gender)} · Blood group ${escapeHtml(patient.bloodGroup)} · ${escapeHtml(patient.phone)}</span></div>` : "") +
      appointmentsPanel(d.appointments || [], "Your scheduled visits");
  } else if (activeRole === "doctor") {
    const doctor = d.profile;
    const followups = d.followups || [];
    upperContent = `${doctor ? `<div class="notice-card"><span>⚕</span><span><strong>${escapeHtml(doctor.name)} · ${escapeHtml(doctor.specialization)}</strong> ${escapeHtml(doctor.departmentName)} · ${escapeHtml(doctor.yearsExperience)} years experience · ${escapeHtml(doctor.phone)}</span></div>` : ""}<div class="panel" style="margin-bottom:16px"><div class="panel-header"><div><h2>Upcoming Follow-ups</h2><div class="subhead">Patients scheduled for review</div></div><button class="text-button" data-go="medicalRecords">View records →</button></div>${followups.length ? tableMarkup("medicalRecords", followups, ["patientId", "followUpDate", "diagnosisId", "doctorId"], false) : '<div class="empty-state">No upcoming follow-ups scheduled.</div>'}</div>` +
      appointmentsPanel(d.appointments || [], "Your next scheduled visits");
  } else if (activeRole === "staff") {
    upperContent = `<div class="quick-grid">
      <button class="quick-card" data-quick-add="patients"><span class="stat-icon">＋</span><span><strong>Register patient</strong><small>Create a patient record</small></span></button>
      <button class="quick-card" data-go="admissions"><span class="stat-icon">⇥</span><span><strong>Manage admissions</strong><small>Admit or discharge patients</small></span></button>
      <button class="quick-card" data-go="rooms"><span class="stat-icon">▣</span><span><strong>Room availability</strong><small>Check current room status</small></span></button>
    </div>`;
  } else {
    upperContent = `<div class="quick-grid">
      <button class="quick-card" data-quick-add="patients"><span class="stat-icon">＋</span><span><strong>Register patient</strong><small>Add a new patient</small></span></button>
      <button class="quick-card" data-go="admissions"><span class="stat-icon">⇥</span><span><strong>Admissions</strong><small>Manage patient stays</small></span></button>
      <button class="quick-card" data-go="bills"><span class="stat-icon">₨</span><span><strong>Billing</strong><small>View balances & payments</small></span></button>
    </div>`;
  }
  const tableTitle = activeRole === "patient" ? "Recent Medical Records" : "Patient Overview";
  const tableRows = activeRole === "patient" ? (d.recentRecords || []) : activeRole === "doctor" ? (d.patients || []) : (d.recentPatients || []);
  const tableKey = activeRole === "patient" ? "medicalRecords" : "patients";
  const tableCols = activeRole === "patient" ? ["visitDate", "doctorId", "diagnosisId", "prescription", "followUpDate"] : ["name", "age", "gender", "bloodGroup", "status"];
  const activities = d.recentActivity || [];

  let sidePanel;
  if (activeRole === "admin") {
    sidePanel = `<article class="panel"><div class="panel-header"><div><h2>Hospital Activity</h2><div class="subhead">Recent updates across your facility</div></div><span class="badge badge-active">Live</span></div><div class="activity-list">${activities.length ? activities.map(activityMarkup).join("") : '<div class="empty-state">No activity yet.</div>'}</div></article>`;
  } else if (activeRole === "patient") {
    const team = d.careTeam || [];
    sidePanel = `<article class="panel"><div class="panel-header"><div><h2>My Care Team</h2><div class="subhead">Your associated care providers</div></div></div><div class="activity-list">${team.map((doctor) => `<div class="activity-item"><span class="mini-avatar">${initials(doctor.name)}</span><div><strong>${escapeHtml(doctor.name)}</strong><p>${escapeHtml(doctor.specialization)} · ${escapeHtml(doctor.departmentName)}</p></div></div>`).join("") || '<div class="empty-state">Your care team will appear here.</div>'}</div></article>`;
  } else if (activeRole === "doctor") {
    const records = d.recentRecords || [];
    sidePanel = `<article class="panel"><div class="panel-header"><div><h2>Recent Medical Records</h2><div class="subhead">Latest patient visit summaries</div></div><button class="text-button" data-go="medicalRecords">View all →</button></div><div class="activity-list">${records.map((record) => `<div class="activity-item"><span class="activity-mark">▤</span><div><strong>${escapeHtml(record.patientName)}${record.diagnosisName ? ` · ${escapeHtml(record.diagnosisName)}` : ""}</strong><p>${escapeHtml(record.treatment)}</p></div><span class="activity-time">${escapeHtml(formatDate(record.visitDate))}</span></div>`).join("") || '<div class="empty-state">No records yet.</div>'}</div></article>`;
  } else {
    sidePanel = `<article class="panel"><div class="panel-header"><div><h2>Operations Updates</h2><div class="subhead">Recent activity in patient services</div></div><button class="text-button" data-go="admissions">View all →</button></div><div class="activity-list">${activities.length ? activities.slice(0, 5).map(activityMarkup).join("") : '<div class="empty-state">No activity yet.</div>'}</div></article>`;
  }

  const headingButtons = activeRole === "patient" ? '<button class="button button-secondary" id="book-button">＋ Book appointment</button>' : "";
  return `<section class="page-heading"><div><h1>${escapeHtml(greeting)}</h1><p>${description}</p></div><div class="heading-actions">${headingButtons}</div></section>
    <section class="stat-grid">${stats.map(([label, value, icon, foot]) => `<article class="stat-card"><div class="stat-top"><span>${label}</span><span class="stat-icon">${icon}</span></div><div class="stat-value">${escapeHtml(value ?? 0)}</div><div class="stat-foot">${escapeHtml(foot)}</div></article>`).join("")}</section>
    ${upperContent}
    <section class="dashboard-grid" style="margin-top:16px">
      <article class="panel"><div class="panel-header"><div><h2>${tableTitle}</h2><div class="subhead">${activeRole === "patient" ? "Your latest visit summaries" : activeRole === "doctor" ? "Patients in your care" : "Recently registered patients"}</div></div><button class="text-button" data-go="${tableKey}">View all →</button></div>${tableRows.length ? tableMarkup(tableKey, tableRows, tableCols, false) : '<div class="empty-state"><strong>No records yet</strong>Records will appear here when available.</div>'}</article>
      ${sidePanel}</section>`;
}
function activityMarkup(item) {
  const minutes = Math.max(0, Number(item.minutesAgo || 0));
  const ago = minutes < 60 ? `${minutes}m ago` : minutes < 1440 ? `${Math.floor(minutes / 60)}h ago` : `${Math.floor(minutes / 1440)}d ago`;
  return `<div class="activity-item"><span class="activity-mark">↗</span><div><strong>${escapeHtml(item.message)}</strong><p>${item.userName ? `By ${escapeHtml(item.userName)}` : "Hospital operations update"}</p></div><span class="activity-time">${ago}</span></div>`;
}

// ---------------------------------------------------------------------
// 10. MODULE PAGES (tables with search and filter)
// ---------------------------------------------------------------------
function renderEntityPage(key) {
  const def = definitions[key];
  const rows = listForRole(key);
  const canCreate = roleCanCreate(key);
  const addLabel = key === "appointments" ? "Book appointment" : `Add ${def.singular}`;
  let notice = "";
  if (key === "bills" && activeRole !== "patient") {
    notice = '<div class="notice-card"><span>ℹ</span><span>Amount paid, balance and status update automatically when payments are recorded.</span></div>';
  }
  return `<section class="page-heading"><div><h1>${def.label}</h1><p>${sectionDescription(key)}</p></div>${canCreate ? `<div class="heading-actions"><button class="button button-primary" id="add-record-button">＋ ${addLabel}</button></div>` : ""}</section>
    ${notice}
    <div class="toolbar"><div class="search-box"><span>⌕</span><input id="table-search" type="search" placeholder="Search ${def.label.toLowerCase()}..." /></div>
      <select id="table-filter" class="filter-select" aria-label="Filter by status"><option value="">All records</option>${filterOptions(key).map((value) => `<option>${escapeHtml(value)}</option>`).join("")}</select></div>
    <section class="panel data-panel" id="entity-table">${rows.length ? tableMarkup(key, rows, def.columns, true) : `<div class="empty-state"><strong>No ${def.label.toLowerCase()} found</strong>${activeRole === "patient" ? "Only your associated records are shown here." : canCreate ? "Create a record to get started." : "Records will appear here when available."}</div>`}<div class="table-footer" id="table-count">${rows.length} ${rows.length === 1 ? "record" : "records"}</div></section>`;
}
function sectionDescription(key) {
  const descriptions = {
    patients: "Manage patient profiles, contact information and care status.", appointments: "Book, reschedule and cancel patient appointments with doctors.", doctors: "Maintain physician profiles, specialties and department assignments.", departments: "Manage hospital departments and clinical leadership.", staff: "Manage staff profiles, responsibilities and shift assignments.",
    medicalRecords: "Review patient histories, diagnosis, treatment details and prescriptions.", rooms: "Track room types, rates and current availability.", admissions: "Coordinate patient admission, room allocation and discharge.", bills: "Review patient charges, payments and outstanding balances.", payments: "Track payment transactions and methods.", diagnosis: "Review and record patient diagnosis and clinical notes.",
    surgeries: "Coordinate procedures, operating rooms and surgical schedules."
  };
  return descriptions[key] || "";
}
function filterOptions(key) {
  const def = definitions[key];
  if (def.filters) return def.filters;
  const statusField = def.fields.find((item) => item[0] === "status" || item[0] === "availability");
  return statusField ? statusField[4] || [] : [];
}
function tableMarkup(key, rows, columns, actions) {
  const buttonsByRow = actions ? rows.map((row) => rowButtons(key, row)) : [];
  const showActions = actions && buttonsByRow.some((buttons) => buttons.length);
  return `<div class="table-wrap"><table><thead><tr>${columns.map((col) => `<th>${escapeHtml(columnTitle(key, col))}</th>`).join("")}${showActions ? "<th>Actions</th>" : ""}</tr></thead><tbody>${rows.map((row, index) => `<tr data-record-id="${escapeHtml(row.id)}">${columns.map((col) => `<td>${cellMarkup(key, col, row)}</td>`).join("")}${showActions ? `<td><div class="row-actions">${buttonsByRow[index].join("")}</div></td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}
function columnTitle(key, field) {
  const special = { age: "Age", balance: "Balance", amountPaid: "Amount paid", doctorCount: "Doctors", staffCount: "Staff", currentPatient: "Current patient", doctorName: "Doctor", diagnosisName: "Diagnosis" };
  if (special[field]) return special[field];
  if (field === "name" && !["staff", "departments"].includes(key)) return "Name";
  const item = definitions[key]?.fields.find((fieldDef) => fieldDef[0] === field);
  if (item) return item[1].replace(/\s*\(.*\)$/, "");
  return field.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase());
}
function cellMarkup(key, field, row) {
  if ((field === "name" && ["patients", "doctors", "staff"].includes(key))) {
    const name = row[field];
    return `<div class="person-cell"><span class="mini-avatar">${initials(name)}</span><span><strong>${escapeHtml(name)}</strong>${row.email ? `<small>${escapeHtml(row.email)}</small>` : ""}</span></div>`;
  }
  if (field === "status" || field === "availability") {
    const value = row[field] || "—";
    return `<span class="badge badge-${value.toLowerCase().replace(/[^a-z]+/g, "-")}">${escapeHtml(value)}</span>`;
  }
  if (["treatment", "reason", "prescription"].includes(field)) {
    const value = displayValue(key, field, row);
    return `<span title="${escapeHtml(value)}">${escapeHtml(value.length > 39 ? `${value.slice(0, 36)}…` : value)}</span>`;
  }
  return escapeHtml(displayValue(key, field, row));
}
function attachEntityHandlers(key) {
  document.getElementById("table-search")?.addEventListener("input", updateTable);
  document.getElementById("table-filter")?.addEventListener("change", updateTable);
  document.getElementById("entity-table")?.addEventListener("click", (event) => {
    const button = event.target.closest(".row-action");
    if (!button) return;
    const id = button.dataset.id;
    if (button.classList.contains("edit-row")) openForm(key, id);
    if (button.classList.contains("delete-row")) deleteRecord(key, id);
    if (button.classList.contains("discharge-row")) dischargeAdmission(id);
    if (button.classList.contains("cancel-row")) cancelAppointment(id);
    if (button.classList.contains("history-row")) showHistory(id);
  });
  function updateTable() {
    const query = document.getElementById("table-search").value.toLowerCase().trim();
    const filter = document.getElementById("table-filter").value;
    const rows = listForRole(key).filter((row) => {
      const haystack = Object.entries(row).map(([field, value]) => `${displayValue(key, field, row)} ${value ?? ""}`).join(" ").toLowerCase();
      const matchesQuery = !query || haystack.includes(query);
      const matchesFilter = !filter || row.status === filter || row.availability === filter;
      return matchesQuery && matchesFilter;
    });
    const table = document.getElementById("entity-table");
    table.querySelector(".table-wrap")?.remove();
    table.querySelector(".empty-state")?.remove();
    const markup = rows.length ? tableMarkup(key, rows, definitions[key].columns, true) : `<div class="empty-state"><strong>No matching records</strong>Try changing your search or filter.</div>`;
    table.insertAdjacentHTML("afterbegin", markup);
    document.getElementById("table-count").textContent = `${rows.length} ${rows.length === 1 ? "record" : "records"}`;
  }
}

// ---------------------------------------------------------------------
// 11. FORMS (add / edit)
// ---------------------------------------------------------------------
// Options for a "ref:" dropdown, with a few sensible filters
function refOptions(key, target, currentValue) {
  let options = state.lookups[target] || [];
  if (target === "rooms" && key === "admissions") {
    options = options.filter((room) => room.type !== "Operating" && (room.status === "Available" || String(room.id) === String(currentValue)));
  }
  if (target === "rooms" && key === "surgeries") options = options.filter((room) => room.type === "Operating");
  return options;
}
function fieldInput(key, item, value, prefix) {
  const [name, label, type, required, choices] = item;
  const id = `${prefix}-${name}`;
  const requiredAttr = required ? "required" : "";
  const full = type === "textarea" ? " full" : "";
  let input;
  if (type.startsWith("ref:")) {
    const target = type.slice(4);
    const options = refOptions(key, target, value);
    input = `<select id="${id}" name="${name}" ${requiredAttr}><option value="">Select ${escapeHtml(definitions[target]?.singular.toLowerCase() || "record")}</option>${options.map((option) => {
      const extra = target === "bills" ? ` · balance ${formatMoney(option.balance)}` : "";
      const patientAttr = option.patientId !== undefined ? ` data-patient="${escapeHtml(option.patientId)}"` : "";
      return `<option value="${escapeHtml(option.id)}"${patientAttr} ${String(value) === String(option.id) ? "selected" : ""}>${escapeHtml(option.label + extra)}</option>`;
    }).join("")}</select>`;
  } else if (type === "select") {
    input = `<select id="${id}" name="${name}" ${requiredAttr}><option value="">Select ${escapeHtml(label.toLowerCase())}</option>${choices.map((option) => `<option value="${escapeHtml(option)}" ${String(value) === option ? "selected" : ""}>${escapeHtml(option)}</option>`).join("")}</select>`;
  } else if (type === "textarea") {
    input = `<textarea id="${id}" name="${name}" placeholder="${escapeHtml(label)}" ${requiredAttr}>${escapeHtml(value || "")}</textarea>`;
  } else {
    const fieldValue = value ?? "";
    input = `<input id="${id}" name="${name}" type="${type}" value="${escapeHtml(fieldValue)}" ${type === "number" ? 'min="0" step="any"' : ""} ${requiredAttr} />`;
  }
  return `<div class="form-field${full}"><label for="${id}">${escapeHtml(label)}${required ? " *" : ""}</label>${input}</div>`;
}
// Which fields appear in the form for this role
function visibleFields(key, isEdit) {
  return definitions[key].fields.filter(([name]) => {
    if (activeRole === "doctor" && ["doctorId", "admittingDoctorId"].includes(name)) return false;     // doctor = logged-in doctor
    if (activeRole === "patient" && ["patientId", "status", "date"].includes(name)) return false;     // patient = logged-in patient
    if (!isEdit && key === "appointments" && name === "status") return false;                          // new bookings start as Scheduled
    if (!isEdit && key === "admissions" && ["status", "dischargeDate"].includes(name)) return false;   // new admissions start as Admitted
    return true;
  });
}
function openForm(key, id = null) {
  if (id ? !roleCanEditRow(key, getRecord(key, id) || {}) : !roleCanCreate(key)) return;
  const def = definitions[key];
  const current = id ? getRecord(key, id) : createDefaults(key);
  const fields = visibleFields(key, Boolean(id));
  const title = id ? `Edit ${def.singular}` : key === "appointments" ? "Book appointment" : `Add ${def.singular}`;
  const root = document.getElementById("modal-root");
  root.innerHTML = `<div class="modal-backdrop" id="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><header class="modal-header"><div><h2 id="modal-title">${title}</h2><p>Enter the details below. Fields marked * are required.</p></div><button class="modal-close" type="button" aria-label="Close dialog">×</button></header><form id="record-form" class="modal-form"><div class="form-grid">${fields.map((item) => fieldInput(key, item, current[item[0]], "record")).join("")}</div><p class="form-error" id="form-error" style="margin-top:14px"></p><div class="modal-actions"><button type="button" class="button button-secondary cancel-modal">Cancel</button><button type="submit" class="button button-primary">${id ? "Save changes" : key === "appointments" ? "Book appointment" : "Create record"}</button></div></form></section></div>`;
  root.querySelector(".modal-close").addEventListener("click", closeModal);
  root.querySelector(".cancel-modal").addEventListener("click", closeModal);
  root.querySelector("#modal-backdrop").addEventListener("click", (event) => { if (event.target.id === "modal-backdrop") closeModal(); });
  root.querySelector("#record-form").addEventListener("submit", (event) => saveRecord(event, key, id, fields));
  linkPatientDropdowns(root);
  root.querySelector("input,select,textarea")?.focus();
}
// When a patient is chosen, only show that patient's diagnoses / admissions
function linkPatientDropdowns(root) {
  const patientSelect = root.querySelector('select[name="patientId"]');
  const dependent = root.querySelectorAll('select[name="diagnosisId"], select[name="admissionId"]');
  if (!patientSelect || !dependent.length) return;
  const apply = () => dependent.forEach((select) => {
    select.querySelectorAll("option[data-patient]").forEach((option) => {
      const visible = !patientSelect.value || option.dataset.patient === patientSelect.value;
      option.hidden = !visible;
      if (!visible && option.selected) select.value = "";
    });
  });
  patientSelect.addEventListener("change", apply);
  apply();
}
function closeModal() { document.getElementById("modal-root").innerHTML = ""; }

// Sends the form to the server: POST for new records, PUT for edits
async function saveRecord(event, key, id, fields) {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const values = {};
  fields.forEach(([name]) => { values[name] = String(formData.get(name) ?? "").trim(); });
  // For edits, keep the values of fields that were hidden in the form
  const payload = id ? { ...getRecord(key, id), ...values } : values;

  const submit = form.querySelector("button[type=submit]");
  const errorBox = document.getElementById("form-error");
  submit.disabled = true;
  submit.textContent = "Saving…";
  errorBox.textContent = "";
  try {
    const path = id ? `/${endpoints[key]}/${id}` : `/${endpoints[key]}`;
    const result = await api(path, { method: id ? "PUT" : "POST", body: payload });
    closeModal();
    showToast(result.message || `${definitions[key].singular} saved.`);
    await refreshAfterChange();
  } catch (error) {
    errorBox.textContent = error.message;   // e.g. "This doctor is already booked at that date and time."
    showToast(error.message, true);
    submit.disabled = false;
    submit.textContent = id ? "Save changes" : key === "appointments" ? "Book appointment" : "Create record";
  }
}

// Reloads dropdown lists and the current page after any change
async function refreshAfterChange() {
  try { await loadLookups(); } catch (error) { /* lists will refresh next time */ }
  await renderPage();
}

async function deleteRecord(key, id) {
  if (!window.confirm(`Delete this ${definitions[key].singular.toLowerCase()}? This action cannot be undone.`)) return;
  try {
    const result = await api(`/${endpoints[key]}/${id}`, { method: "DELETE" });
    showToast(result.message || `${definitions[key].singular} deleted.`);
    await refreshAfterChange();
  } catch (error) {
    showToast(error.message, true);   // e.g. "This record is linked to other records and cannot be deleted."
  }
}

async function dischargeAdmission(id) {
  const admission = getRecord("admissions", id);
  if (!window.confirm(`Discharge ${admission?.patientName || "this patient"} today? The room will become available.`)) return;
  try {
    const result = await api(`/admissions/${id}/discharge`, { method: "PUT", body: {} });
    showToast(result.message);
    await refreshAfterChange();
  } catch (error) {
    showToast(error.message, true);
  }
}

async function cancelAppointment(id) {
  if (!window.confirm("Cancel this appointment?")) return;
  try {
    const result = await api(`/appointments/${id}/cancel`, { method: "PUT", body: {} });
    showToast(result.message);
    await refreshAfterChange();
  } catch (error) {
    showToast(error.message, true);
  }
}

// Shows a patient's full medical history in a modal
async function showHistory(patientId) {
  const patient = getRecord("patients", patientId);
  const root = document.getElementById("modal-root");
  const frame = (body) => `<div class="modal-backdrop" id="modal-backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" style="width:min(860px,100%)"><header class="modal-header"><div><h2 id="modal-title">Medical history</h2><p>${escapeHtml(patient?.name || "")} · ${escapeHtml(ageFromDob(patient?.dateOfBirth))} · Blood group ${escapeHtml(patient?.bloodGroup || "—")}</p></div><button class="modal-close" type="button" aria-label="Close dialog">×</button></header><div class="modal-form">${body}</div></section></div>`;
  const bind = () => {
    root.querySelector(".modal-close").addEventListener("click", closeModal);
    root.querySelector("#modal-backdrop").addEventListener("click", (event) => { if (event.target.id === "modal-backdrop") closeModal(); });
  };
  root.innerHTML = frame('<div class="empty-state"><strong>Loading…</strong></div>');
  bind();
  try {
    const rows = await api(`/patients/${patientId}/medical-records`);
    root.innerHTML = frame(rows.length ? `<div class="panel">${tableMarkup("medicalRecords", rows, ["visitDate", "doctorName", "diagnosisName", "treatment", "prescription", "followUpDate"], false)}</div>` : '<div class="empty-state"><strong>No medical records yet</strong>Records will appear here after the first visit.</div>');
  } catch (error) {
    root.innerHTML = frame(`<div class="empty-state"><strong>Could not load history</strong>${escapeHtml(error.message)}</div>`);
  }
  bind();
}

// ---------------------------------------------------------------------
// 12. START-UP
// ---------------------------------------------------------------------
document.getElementById("login-form").addEventListener("submit", login);
document.getElementById("logout-button").addEventListener("click", logout);
document.getElementById("mobile-menu").addEventListener("click", () => document.getElementById("sidebar").classList.toggle("open"));
document.querySelector(".notification-button").addEventListener("click", () => showToast("You’re all caught up."));
document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeModal(); });

// If a token is saved (page refresh), ask the server who we are
(async function restoreSession() {
  if (!sessionStorage.getItem(TOKEN_KEY)) return;
  try {
    const result = await api("/auth/me");
    await startSession(result.user);
  } catch (error) {
    endSession("");
  }
})();
