// services/auth-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');

// Load environment variables
dotenv.config();

// Shared libraries
const { Database, Logger } = require('../../../shared');
const AuthMiddleware = require('../../../shared/security/auth.middleware');

// Controllers
const UserController = require('./controllers/user.controller');
const AuthController = require('./controllers/auth.controller');

// Repositories
const UserRepository = require('./repositories/user.repository');
const RoleRepository = require('./repositories/role.repository');
const AuditRepository = require('./repositories/audit.repository');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('auth-service');

// Database
const db = Database();

// Repositories
const userRepository = new UserRepository(db);
const roleRepository = new RoleRepository(db);
const auditRepository = new AuditRepository(db);

// Controllers
const userController = new UserController({
  userRepository,
  roleRepository,
  auditRepository
});

const authController = new AuthController({
  userRepository,
  roleRepository,
  auditRepository
});

const authMiddleware = new AuthMiddleware();

// ============================================================
// MIDDLEWARE
// ============================================================

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request ID middleware
app.use((req, res, next) => {
  req.requestId = uuidv4();
  res.setHeader('X-Request-ID', req.requestId);
  next();
});

// Logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.info(`${req.method} ${req.path}`, {
      statusCode: res.statusCode,
      duration,
      requestId: req.requestId,
      ip: req.ip
    });
  });
  next();
});

// ============================================================
// PUBLIC ROUTES
// ============================================================

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'auth-service',
    timestamp: new Date().toISOString()
  });
});

// Auth routes
app.post('/api/v1/auth/login', authController.login.bind(authController));
app.post('/api/v1/auth/register', authController.register.bind(authController));
app.post('/api/v1/auth/refresh', authController.refresh.bind(authController));
app.post('/api/v1/auth/logout', authController.logout.bind(authController));
app.post('/api/v1/auth/verify', authController.verify.bind(authController));
app.post('/api/v1/auth/forgot-password', authController.forgotPassword.bind(authController));
app.post('/api/v1/auth/reset-password', authController.resetPassword.bind(authController));

// ============================================================
// PROTECTED ROUTES (Admin only)
// ============================================================

// User management
app.get('/api/v1/users',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('user:read'),
  userController.listUsers.bind(userController)
);

app.post('/api/v1/users',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('user:create'),
  userController.createUser.bind(userController)
);

app.get('/api/v1/users/:userId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('user:read'),
  userController.getUser.bind(userController)
);

app.put('/api/v1/users/:userId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('user:update'),
  userController.updateUser.bind(userController)
);

app.delete('/api/v1/users/:userId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('user:delete'),
  userController.deleteUser.bind(userController)
);

app.get('/api/v1/users/:userId/permissions',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('user:read'),
  userController.getUserPermissions.bind(userController)
);

// Role management
app.get('/api/v1/roles',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('role:read'),
  userController.listRoles.bind(userController)
);

app.post('/api/v1/roles',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('role:create'),
  userController.createRole.bind(userController)
);

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8081;

async function startServer() {
  try {
    // Connect to database
    await db.connect();
    logger.info('Database connected');

    // Start server
    app.listen(PORT, () => {
      logger.info(`Auth service running on port ${PORT}`);
    });
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  await db.disconnect();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down gracefully');
  await db.disconnect();
  process.exit(0);
});

startServer();

module.exports = app;