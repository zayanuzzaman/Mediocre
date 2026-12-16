// =====================================================================
// middleware/roleMiddleware.js  -  "Is your role allowed to do this?"
//
// Usage inside a route file:
//     router.post('/', allowRoles('admin', 'staff'), async (req, res) => {...})
// Only admins and staff can reach that handler; everyone else gets 403.
// Must be used AFTER verifyToken (which fills req.user).
// =====================================================================
function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have permission to perform this action.' });
    }
    next();
  };
}

module.exports = { allowRoles };
