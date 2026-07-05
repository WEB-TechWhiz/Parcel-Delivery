// services/delivery-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');

dotenv.config();

const { Database, Logger, AuthMiddleware, SecurePODStorage } = require('../../../shared');

// Controllers
const DeliveryController = require('./controllers/delivery.controller');
const DriverController = require('./controllers/driver.controller');
const PODController = require('./controllers/pod.controller');

// Repositories
const DeliveryTaskRepository = require('./repositories/delivery-task.repository');
const DriverRepository = require('./repositories/driver.repository');
const PODRepository = require('./repositories/pod.repository');
const RouteRepository = require('./repositories/route.repository');

// Services
const RouteOptimizerService = require('./services/route-optimizer.service');
const PODService = require('./services/pod.service');
const OTPService = require('./services/otp.service');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('delivery-service');

// Database
const db = Database();

// Secure POD Storage
const podStorage = new SecurePODStorage();

// Multer for file uploads
const upload = multer({
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB
  },
  fileFilter: (req, file, cb) => {
    const allowedMimes = ['image/jpeg', 'image/png', 'application/pdf'];
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type'));
    }
  }
});

// Repositories
const deliveryTaskRepository = new DeliveryTaskRepository(db);
const driverRepository = new DriverRepository(db);
const podRepository = new PODRepository(db);
const routeRepository = new RouteRepository(db);

// Services
const routeOptimizer = new RouteOptimizerService({
  deliveryTaskRepository,
  routeRepository,
  db
});

const podService = new PODService({
  podRepository,
  deliveryTaskRepository,
  podStorage,
  db
});

const otpService = new OTPService({
  deliveryTaskRepository,
  db
});

// Controllers
const deliveryController = new DeliveryController({
  deliveryTaskRepository,
  driverRepository,
  routeRepository,
  routeOptimizer,
  podService,
  otpService,
  db
});

const driverController = new DriverController({
  driverRepository,
  deliveryTaskRepository,
  db
});

const podController = new PODController({
  podRepository,
  deliveryTaskRepository,
  podService,
  db
});

const authMiddleware = new AuthMiddleware();

// ============================================================
// MIDDLEWARE
// ============================================================

app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use((req, res, next) => {
  req.requestId = uuidv4();
  res.setHeader('X-Request-ID', req.requestId);
  next();
});

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.info(`${req.method} ${req.path}`, {
      statusCode: res.statusCode,
      duration,
      requestId: req.requestId
    });
  });
  next();
});

// ============================================================
// PUBLIC ROUTES
// ============================================================

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'delivery-service',
    timestamp: new Date().toISOString()
  });
});

// ============================================================
// PROTECTED ROUTES
// ============================================================

// Driver Management
app.post('/api/v1/drivers',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  driverController.createDriver.bind(driverController)
);

app.get('/api/v1/drivers',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:read'),
  driverController.listDrivers.bind(driverController)
);

app.get('/api/v1/drivers/:driverId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:read'),
  driverController.getDriver.bind(driverController)
);

app.put('/api/v1/drivers/:driverId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  driverController.updateDriver.bind(driverController)
);

app.put('/api/v1/drivers/:driverId/location',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  driverController.updateLocation.bind(driverController)
);

// Delivery Tasks
app.post('/api/v1/delivery/tasks',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  deliveryController.createDeliveryTask.bind(deliveryController)
);

app.get('/api/v1/delivery/tasks',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:read'),
  deliveryController.listTasks.bind(deliveryController)
);

app.get('/api/v1/delivery/tasks/:taskId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:read'),
  deliveryController.getTask.bind(deliveryController)
);

app.put('/api/v1/delivery/tasks/:taskId/assign',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  deliveryController.assignTask.bind(deliveryController)
);

app.put('/api/v1/delivery/tasks/:taskId/accept',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  deliveryController.acceptTask.bind(deliveryController)
);

app.put('/api/v1/delivery/tasks/:taskId/start',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  deliveryController.startTask.bind(deliveryController)
);

app.put('/api/v1/delivery/tasks/:taskId/complete',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  deliveryController.completeTask.bind(deliveryController)
);

app.put('/api/v1/delivery/tasks/:taskId/fail',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  deliveryController.failTask.bind(deliveryController)
);

// Route Optimization
app.post('/api/v1/delivery/routes/optimize',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  routeOptimizer.optimizeRoute.bind(routeOptimizer)
);

app.get('/api/v1/delivery/routes/:routeId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:read'),
  deliveryController.getRoute.bind(deliveryController)
);

// POD (Proof of Delivery)
app.post('/api/v1/delivery/pod/upload/:taskId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('pod:upload'),
  upload.single('pod'),
  podController.uploadPOD.bind(podController)
);

app.get('/api/v1/delivery/pod/:taskId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('pod:read'),
  podController.getPOD.bind(podController)
);

app.get('/api/v1/delivery/pod/:taskId/download',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('pod:read'),
  podController.downloadPOD.bind(podController)
);

app.delete('/api/v1/delivery/pod/:taskId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('pod:delete'),
  podController.deletePOD.bind(podController)
);

// OTP Verification
app.post('/api/v1/delivery/otp/generate/:taskId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  otpService.generateOTP.bind(otpService)
);

app.post('/api/v1/delivery/otp/verify/:taskId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('delivery:write'),
  otpService.verifyOTP.bind(otpService)
);

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8085;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    app.listen(PORT, () => {
      logger.info(`Delivery service running on port ${PORT}`);
    });
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down');
  await db.disconnect();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down');
  await db.disconnect();
  process.exit(0);
});

startServer();

module.exports = app;