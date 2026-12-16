// =====================================================================
// server.js  -  starting point of the MediCore backend
//
// Run with:  npm start      then open  http://localhost:3000
//
// 1. Loads settings from .env
// 2. Creates the Express app and adds middleware (CORS, JSON body)
// 3. Connects every /api/... URL to its route file
// 4. Serves the frontend (index.html, styles.css, app.js)
// 5. Checks the MySQL connection and starts listening
// =====================================================================
require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const db = require('./config/db');

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is missing. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const app = express();

// ---- Middleware: code that runs before every route ----
app.use(cors());                          // allow the frontend to call the API from another origin (e.g. Live Server)
app.use(express.json({ limit: '1mb' }));  // read JSON request bodies into req.body

// ---- API routes ----
app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/patients', require('./routes/patientRoutes'));
app.use('/api/doctors', require('./routes/doctorRoutes'));
app.use('/api/departments', require('./routes/departmentRoutes'));
app.use('/api/staff', require('./routes/staffRoutes'));
app.use('/api/medical-records', require('./routes/medicalRecordRoutes'));
app.use('/api/rooms', require('./routes/roomRoutes'));
app.use('/api/admissions', require('./routes/admissionRoutes'));
app.use('/api/bills', require('./routes/billRoutes'));
app.use('/api/payments', require('./routes/paymentRoutes'));
app.use('/api/diagnosis', require('./routes/diagnosisRoutes'));
app.use('/api/surgeries', require('./routes/surgeryRoutes'));
app.use('/api/appointments', require('./routes/appointmentRoutes'));
app.use('/api/dashboard', require('./routes/dashboardRoutes'));
app.use('/api/lookups', require('./routes/lookupRoutes'));

// Simple health check: GET /api/health
app.get('/api/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    res.status(500).json({ status: 'error', database: 'not connected', message: error.message });
  }
});

// Unknown /api URL -> 404 JSON
app.use('/api', (req, res) => {
  res.status(404).json({ message: `API route not found: ${req.method} ${req.originalUrl}` });
});

// ---- Frontend: serve the files in ../frontend ----
app.use(express.static(path.join(__dirname, '..', 'frontend')));

// Invalid JSON or any unexpected error -> JSON message instead of an HTML page
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON in request body.' });
  console.error(err);
  res.status(500).json({ message: 'Unexpected server error.' });
});

const PORT = Number(process.env.PORT || 3000);

// Check MySQL first, so connection problems show a clear message
db.query('SELECT 1')
  .then(() => {
    app.listen(PORT, () => {
      console.log('MySQL connected.');
      console.log(`MediCore is running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error('Could not connect to MySQL:', error.message);
    console.error('Check DB_HOST, DB_USER, DB_PASSWORD and DB_NAME in backend/.env and make sure MySQL is running.');
    process.exit(1);
  });
