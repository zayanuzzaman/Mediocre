# MediCore – Hospital Management System

Database Systems term project. A web-based hospital management system with an
**HTML/CSS/JavaScript frontend**, a **Node.js + Express backend** and a **MySQL
database**.

Everything you see on screen is read from and saved to MySQL: patients, doctors,
admissions, bills, payments, appointments, dashboards and logins.

---

## 1. What is inside

```
medicore/
├── database/
│   ├── schema.sql          ← creates the database and all 14 tables
│   └── seed.sql            ← sample data + 4 demo accounts
├── backend/
│   ├── config/db.js        ← MySQL connection pool
│   ├── middleware/
│   │   ├── authMiddleware.js   ← checks the login token (JWT)
│   │   └── roleMiddleware.js   ← checks the user's role (admin/doctor/…)
│   ├── routes/             ← one file per module (the REST API)
│   ├── utils/
│   │   ├── helpers.js          ← validation, error messages, activity log
│   │   └── hospitalLogic.js    ← business rules (bills, rooms, assigned patients)
│   ├── tests/apiTest.js    ← automatic test of the whole API (npm test)
│   ├── server.js           ← starts the server
│   ├── package.json        ← list of packages
│   └── .env.example        ← settings template (copy to .env)
├── frontend/
│   ├── index.html          ← your original page (unchanged)
│   ├── styles.css          ← your original styles (unchanged)
│   └── app.js              ← your original UI, now talking to the API
└── docs/
    ├── VIVA_GUIDE.md       ← database design + architecture explained simply
    └── SQL_QUERIES.md      ← every important SQL query used
```

---

## 2. Requirements

| Software | Version | Download |
|---|---|---|
| Node.js | 18 or newer (LTS recommended) | https://nodejs.org |
| MySQL Server | 8.0 or newer | https://dev.mysql.com/downloads/ (MySQL Installer on Windows) |
| A browser | Chrome, Edge or Firefox | |

Check Node is installed: open a terminal and run `node -v`.

---

## 3. Setup – step by step

### Step 1 – Install the backend packages

```bash
cd medicore/backend
npm install
```

This downloads `express`, `mysql2`, `bcryptjs`, `jsonwebtoken`, `dotenv` and
`cors` into a `node_modules` folder.

### Step 2 – Create the database and tables (schema.sql)

**Option A – Terminal**

```bash
cd medicore
mysql -u root -p < database/schema.sql
```

**Option B – MySQL Workbench**

1. Open Workbench and connect to your local server.
2. *File → Open SQL Script…* → choose `database/schema.sql`.
3. Click the ⚡ (Execute) button.

`schema.sql` starts with `DROP DATABASE IF EXISTS medicore_db`, so running it
again **resets everything**.

### Step 3 – Import the sample data (seed.sql)

```bash
mysql -u root -p medicore_db < database/seed.sql
```

(Workbench: open `database/seed.sql` and execute it the same way.)

Always run `schema.sql` **before** `seed.sql`.

### Step 4 – Configure `.env`

In the `backend` folder, copy `.env.example` to a new file called `.env`:

```bash
# macOS / Linux
cp .env.example .env
# Windows (Command Prompt)
copy .env.example .env
```

Open `.env` and set at least:

```
DB_USER=root
DB_PASSWORD=the password you chose when installing MySQL
JWT_SECRET=any long random text, e.g. medicore_2026_k8Fq2LmZ91xR
```

### Step 5 – Start the backend

```bash
cd medicore/backend
npm start
```

You should see:

```
MySQL connected.
MediCore is running at http://localhost:3000
```

Leave this terminal open. (`npm run dev` restarts automatically when you edit a file.)

### Step 6 – Open the frontend

Open **http://localhost:3000** in your browser. The backend also serves the
frontend files, so nothing else is needed.

> You *can* also open `frontend/index.html` with VS Code Live Server. It will
> still call the backend at `http://localhost:3000`, so the backend must be running.

### Step 7 – Log in with a demo account

| Role | Email | Password |
|---|---|---|
| Administrator | admin@medicore.com | admin123 |
| Doctor (Dr. Ayesha Rauf) | doctor@medicore.com | doctor123 |
| Patient (Ayesha Malik) | patient@medicore.com | patient123 |
| Staff (Usman Malik) | staff@medicore.com | staff123 |

Select the matching role in the "Demo role" dropdown.

Every other seeded doctor, patient and staff member can also log in with their
email and the password **`Welcome@123`**, e.g. `hamza.ahmed@example.com` (patient)
or `zain.hassan@medicore.com` (doctor). New patients/doctors/staff created in the
app get the same default password (set by `DEFAULT_PASSWORD` in `.env`).

### Step 8 – Test the API

**Automatic test (recommended before your viva)**

With the backend running, open a second terminal:

```bash
cd medicore/backend
npm test
```

It logs in as all four roles and runs 102 checks (permissions, room status,
bill balances, double-booking, foreign keys…). It deletes everything it creates,
so your demo data stays the same. Expected last line: `102 passed, 0 failed`.

**Manual test with Postman / Thunder Client**

1. `POST http://localhost:3000/api/auth/login`
   Body (JSON): `{ "email": "admin@medicore.com", "password": "admin123", "role": "admin" }`
2. Copy the `token` from the response.
3. For any other request add the header `Authorization: Bearer <token>`, e.g.
   `GET http://localhost:3000/api/patients`.

**Quick check in the browser:** http://localhost:3000/api/health should show
`{"status":"ok","database":"connected"}`.

---

## 4. Troubleshooting

| Problem | Fix |
|---|---|
| `Could not connect to MySQL: Access denied for user 'root'` | Wrong `DB_USER` / `DB_PASSWORD` in `backend/.env`. |
| `Unknown database 'medicore_db'` | You did not run `schema.sql` (Step 2). |
| `connect ECONNREFUSED 127.0.0.1:3306` | MySQL is not running. Windows: *Services → MySQL80 → Start*. macOS: System Settings → MySQL → Start. |
| `...caching_sha2_password, which needs the server's RSA public key` | Only happens if `DB_HOST` is not `localhost`. Use `DB_HOST=localhost`, or add `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true` to `.env` (local computers only). |
| `JWT_SECRET is missing` | You have no `.env` file, or it is not in the `backend` folder (Step 4). |
| `Error: listen EADDRINUSE :::3000` | Port 3000 is in use. Close the other program or set `PORT=3001` in `.env` (then also change `BACKEND_URL` at the top of `frontend/app.js` if you use Live Server). |
| `'npm' is not recognized` | Node.js is not installed, or you need to restart the terminal after installing it. |
| Login page says "Cannot reach the MediCore server" | The backend is not running. Run `npm start` in `backend`. |
| "Invalid email or password" for the demo accounts | `seed.sql` was not imported, or was imported before `schema.sql`. Run both again in order. |
| Login works but shows "selected role do not match" | Pick the right role in the "Demo role" dropdown. |
| `ERROR 1064` when importing SQL in Workbench | Make sure you opened the file and ran the whole script (⚡), not a single line. |
| Data looks strange after testing | Reset: run `schema.sql` then `seed.sql` again. |
| `npm test` shows FAIL on checks about the seeded patients or bills | The test expects the original demo data. Reset the database (schema + seed), then run `npm test` again. |

---

## 5. Roles and permissions

The backend checks every permission. The frontend only hides buttons the user may
not use.

| Module | Admin | Doctor | Patient | Staff |
|---|---|---|---|---|
| Patients | full | view assigned + history | view self | register, edit, view |
| Appointments | full | own: book (assigned patients), edit, cancel | own: book, cancel | full |
| Doctors, Departments, Staff | full | – | – | – |
| Medical Records | full | view assigned patients' history; add; edit/delete own | view own | – |
| Diagnosis | full | same as medical records | view own | – |
| Surgery Operations | full | view assigned; schedule; edit/delete own | – | – |
| Rooms | full | – | – | add, edit |
| Admissions | full | view own admissions | view own | admit, edit, discharge |
| Bills | full | – | view own | generate, edit |
| Payments | full | – | view own | record, edit |

"Full" = view, add, edit and delete.

**Assigned patients:** a patient is assigned to a doctor if the doctor has a
medical record, diagnosis, admission, appointment or surgery with that patient.

---

## 6. Business rules implemented

- **Admission** → room becomes *Occupied*. **Discharge** → room becomes *Available* (if nobody else is in it).
- A room can have only one active admission; a patient can have only one active admission.
- Rooms under *Maintenance* and *Operating* rooms cannot be used for admissions.
- An occupied room cannot be manually set to Available/Maintenance.
- **Payment** → bill's `amount_paid` = SUM of completed payments; status becomes *Pending / Partially paid / Paid* automatically.
- A payment larger than the outstanding balance is rejected. Refunding or deleting a payment recalculates the bill.
- Unpaid bills past their due date are shown as *Overdue*; policies past `valid_until` as *Expired*.
- **Appointments**: a doctor (or patient) cannot have two non-cancelled appointments at the same date and time; no booking in the past or with a doctor on leave.
- **Surgeries**: one surgery per operating room per day and one per surgeon per day; only *Operating* rooms allowed.
- **Deleting** a record that other records depend on is blocked by foreign keys ("linked to other records").
- Patients and doctors can never act on behalf of someone else: the server uses the id inside the login token, not ids sent by the browser.

---

## 7. REST API summary

All routes except login require `Authorization: Bearer <token>`.

| Method | URL | Purpose |
|---|---|---|
| POST | /api/auth/login | log in, returns token |
| GET | /api/auth/me | current user |
| POST | /api/auth/logout | log out |
| GET | /api/dashboard/stats | role-specific dashboard numbers |
| GET | /api/lookups | small id/name lists for dropdowns |
| GET/POST | /api/patients | list (`?search=`, `?status=`) / register |
| GET/PUT/DELETE | /api/patients/:id | one patient |
| GET | /api/patients/:id/medical-records | medical history |
| GET/POST, GET/PUT/DELETE `/:id` | /api/doctors, /api/departments, /api/staff, /api/medical-records, /api/rooms, /api/admissions, /api/bills, /api/payments, /api/diagnosis, /api/surgeries, /api/appointments | standard CRUD for each module |
| PUT | /api/admissions/:id/discharge | discharge a patient |
| PUT | /api/appointments/:id/cancel | cancel an appointment |
| GET | /api/health | server + database check |

Status codes used: `200` OK, `201` created, `400` invalid input, `401` not logged
in, `403` not allowed, `404` not found, `409` conflict (duplicate, double-booking,
linked record), `500` server error.

---

## 8. What each backend file does (simple version)

| File | In one sentence |
|---|---|
| `server.js` | Creates the Express app, connects each `/api/...` path to its route file, serves the frontend, and starts listening on port 3000. |
| `config/db.js` | Opens a pool of MySQL connections using the settings from `.env`. |
| `middleware/authMiddleware.js` | Reads the token from the `Authorization` header, checks it is genuine, and puts the user's id and role in `req.user`. |
| `middleware/roleMiddleware.js` | `allowRoles('admin','staff')` stops everyone except those roles with a 403 error. |
| `routes/authRoutes.js` | Login (bcrypt password check + JWT creation), "who am I", logout. |
| `routes/<module>Routes.js` | The SQL for one module: SELECT for GET, INSERT for POST, UPDATE for PUT, DELETE for DELETE, plus validation. |
| `routes/dashboardRoutes.js` | COUNT/SUM queries for the four dashboards. |
| `routes/lookupRoutes.js` | Short lists used to fill dropdowns (e.g. all doctors, my patients). |
| `utils/helpers.js` | Re-usable checks (required fields, email, date), activity log, and turning MySQL errors into friendly messages. |
| `utils/hospitalLogic.js` | Shared business rules: "assigned patients" query, bill recalculation, room status refresh, creating login accounts. |
| `tests/apiTest.js` | Runs 102 automatic checks against the running server. |

### Unfamiliar JavaScript / Node.js words

- **`require('x')`** – imports a package or another file.
- **`async` / `await`** – MySQL queries take time; `await` waits for the result before the next line runs, without freezing the server.
- **`const [rows] = await db.query(sql, params)`** – runs SQL. The `?` marks in the SQL are filled from `params` safely (a *prepared statement*, which prevents SQL injection).
- **Express route** – `router.get('/', handler)` means "when a GET request arrives at this URL, run this function". `req` is the request, `res` is the response.
- **Middleware** – a function that runs *before* the route handler (e.g. checking the token).
- **`res.status(201).json({...})`** – sends an HTTP status code and a JSON answer back to the browser.
- **JWT** – a signed text token the browser keeps after login. It contains the user's id and role, and cannot be changed without the secret key.
- **bcrypt** – a one-way hash for passwords. The database stores the hash, never the password itself.
- **`fetch()`** (frontend) – the browser function that sends a request to the API and receives JSON back.
- **Transaction** – `beginTransaction()` … `commit()`: several SQL statements that must all succeed together. If anything fails, `rollback()` undoes all of them.

---

## 9. Changes made to the frontend

The visual design is untouched (`index.html` and `styles.css` are the original
files). In `app.js`:

- localStorage and the hard-coded `accounts`/`makeSeed` data were removed; every page now loads data with `fetch()` from the API.
- Login checks email, password and role against MySQL; the token is kept in `sessionStorage` so a page refresh keeps you logged in.
- Hard-coded ids `p1` / `d1` were replaced by the logged-in user's real `patientId` / `doctorId`.
- Name fields are split into **First name / Last name** (matches the ER diagram, 1NF).
- Bills: "Amount paid" and "Status" are no longer typed in. They are calculated from payments. A bill can optionally be linked to an admission.
- New **Appointments** module (sidebar, page, form, dashboard panels).
- New row buttons: **History** (patient's medical history), **Discharge** (admissions), **Cancel** (appointments).
- Loading and error messages, and server error messages shown inside forms.
