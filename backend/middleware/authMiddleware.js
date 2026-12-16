// =====================================================================
// middleware/authMiddleware.js  -  "Are you logged in?"
//
// After login the browser receives a JWT (JSON Web Token). It sends the
// token back with every request in the header:
//     Authorization: Bearer <token>
// This middleware checks that the token is genuine and not expired,
// then stores the logged-in user's details in req.user so that the
// route handlers know WHO is making the request.
// =====================================================================
const jwt = require('jsonwebtoken');

function verifyToken(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ message: 'Please log in to continue.' });
  }

  try {
    // jwt.verify throws an error if the token was changed or has expired
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    // payload = { userId, name, email, role, patientId, doctorId, staffId }
    req.user = payload;
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Your session has expired. Please log in again.' });
  }
}

module.exports = { verifyToken };
