// =====================================================================
// config/db.js  -  MySQL connection
//
// A "connection pool" keeps a few MySQL connections open and re-uses
// them, so every request does not have to log in to MySQL again.
// We use the promise version of mysql2 so we can write:
//     const [rows] = await db.query('SELECT ...', [values]);
// =====================================================================
const mysql = require('mysql2/promise');
require('dotenv').config();

const host = process.env.DB_HOST || 'localhost';

// MySQL 8 logs users in with "caching_sha2_password". Without TLS, the
// driver must fetch the server's public key to send the password, which
// mysql2 blocks by default. That is safe when MySQL runs on YOUR OWN
// computer (localhost), so we allow it only for local connections.
// Set DB_ALLOW_PUBLIC_KEY_RETRIEVAL=false in .env to switch it off.
const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(host);
const allowKeyRetrieval = process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL
  ? process.env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === 'true'
  : isLocalHost;

const pool = mysql.createPool({
  host,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'medicore_db',
  waitForConnections: true,
  connectionLimit: 10,
  // Return DATE columns as plain 'YYYY-MM-DD' text instead of JavaScript
  // Date objects (avoids time-zone shifts in the browser).
  dateStrings: true,
  // Return DECIMAL columns (money) as numbers instead of strings.
  decimalNumbers: true,
  allowPublicKeyRetrieval: allowKeyRetrieval
});

module.exports = pool;
