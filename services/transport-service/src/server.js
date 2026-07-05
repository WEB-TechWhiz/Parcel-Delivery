// services/transport-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');

dotenv.config();

const { Database, Logger, AuthMiddleware } = require('../../../shared');

// Controllers
const TripController = require('./controllers/trip.controller');
const VehicleController = require('./controllers/vehicle.controller');
const LoadController = require('./controllers/load.controller');

// Repositories
const TripRepository = require('./repositories/trip.repository');
const VehicleRepository = require('./repositories/vehicle.repository');
const DriverRepository = require('./repositories/driver.repository');
const LoadPlanRepository = require('./repositories/load-plan.repository');

// Services
const LoadConsolidationService = require('./services/load-consolidation.service');
const TripPlanningService = require('./services/trip-planning.service');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('transport-service');

// Database
const db = Database();

// Repositories
const tripRepository = new TripRepository(db);
const vehicleRepository = new VehicleRepository(db);
const driverRepository = new DriverRepository(db);
const loadPlanRepository = new LoadPlanRepository(db);

// Services
const loadConsolidation = new LoadConsolidationService({
  tripRepository,
  loadPlanRepository,
  db
});

const tripPlanning = new TripPlanningService({
  tripRepository,
  vehicleRepository,
  driverRepository,
  loadPlanRepository,
  db
});

// Controllers
const tripController = new TripController({
  tripRepository,
  vehicleRepository,
  driverRepository,
  tripPlanning,
  db
});

const vehicleController = new VehicleController({
  vehicleRepository,
  db
});

const loadController = new LoadController({
  loadPlanRepository,
  loadConsolidation,
  tripRepository,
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
    service: 'transport-service',
    timestamp: new Date().toISOString()
  });
});

// ============================================================
// PROTECTED ROUTES
// ============================================================

// Vehicle Management
app.post('/api/v1/vehicles',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  vehicleController.createVehicle.bind(vehicleController)
);

app.get('/api/v1/vehicles',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:read'),
  vehicleController.listVehicles.bind(vehicleController)
);

app.get('/api/v1/vehicles/:vehicleId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:read'),
  vehicleController.getVehicle.bind(vehicleController)
);

app.put('/api/v1/vehicles/:vehicleId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  vehicleController.updateVehicle.bind(vehicleController)
);

app.delete('/api/v1/vehicles/:vehicleId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  vehicleController.deleteVehicle.bind(vehicleController)
);

// Trip Management
app.post('/api/v1/trips',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  tripController.createTrip.bind(tripController)
);

app.get('/api/v1/trips',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:read'),
  tripController.listTrips.bind(tripController)
);

app.get('/api/v1/trips/:tripId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:read'),
  tripController.getTrip.bind(tripController)
);

app.put('/api/v1/trips/:tripId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  tripController.updateTrip.bind(tripController)
);

app.post('/api/v1/trips/:tripId/depart',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  tripController.departTrip.bind(tripController)
);

app.post('/api/v1/trips/:tripId/arrive',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  tripController.arriveTrip.bind(tripController)
);

app.post('/api/v1/trips/:tripId/cancel',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  tripController.cancelTrip.bind(tripController)
);

// Load Planning
app.post('/api/v1/loads/consolidate',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  loadController.consolidateLoad.bind(loadController)
);

app.get('/api/v1/loads',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:read'),
  loadController.listLoads.bind(loadController)
);

app.post('/api/v1/loads/:loadId/dispatch',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  loadController.dispatchLoad.bind(loadController)
);

// E-Waybill
app.post('/api/v1/ewaybill',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('transport:write'),
  tripController.generateEWaybill.bind(tripController)
);

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8084;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    app.listen(PORT, () => {
      logger.info(`Transport service running on port ${PORT}`);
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