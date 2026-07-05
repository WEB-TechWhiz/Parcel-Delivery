const jwt = require('jsonwebtoken');
const { hasPermission } = require('./rbac.config');

class AuthMiddleware {
  constructor(options = {}) {
    this.secret = options.secret || process.env.JWT_SECRET;
    if (!this.secret && process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET is required in production');
    }
    this.secret = this.secret || 'development-only-secret-change-me';
  }

  authenticate(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ success: false, error: 'Authentication required' });
    try {
      req.user = jwt.verify(token, this.secret);
      return next();
    } catch (error) {
      return res.status(401).json({ success: false, error: 'Invalid or expired token' });
    }
  }

  authorize(permission) {
    return (req, res, next) => {
      if (!req.user) return res.status(401).json({ success: false, error: 'Authentication required' });
      if (!hasPermission(req.user.role, permission)) {
        return res.status(403).json({ success: false, error: 'Insufficient permissions' });
      }
      return next();
    };
  }
}

module.exports = AuthMiddleware;
