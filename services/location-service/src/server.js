// services/location-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');

dotenv.config();

const { Database, Logger, AuthMiddleware, PIIMasker } = require('../../../shared');

// Controllers
const GeocodeController = require('./controllers/geocode.controller');
const DistanceController = require('./controllers/distance.controller');
const PincodeController = require('./controllers/pincode.controller');
const WarehouseLocationController = require('./controllers/warehouse-location.controller');

// Repositories
const GeocodeRepository = require('./repositories/geocode.repository');
const PincodeRepository = require('./repositories/pincode.repository');
const WarehouseRepository = require('./repositories/warehouse.repository');

// Services
const GeocodeService = require('./services/geocode.service');
const DistanceService = require('./services/distance.service');
const PincodeService = require('./services/pincode.service');

// Integrations
const GoogleGeocoding = require('./integrations/google-geocoding');
const OSMGeocoding = require('./integrations/osm-geocoding');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('location-service');

// Database
const db = Database();

// Repositories
const geocodeRepository = new GeocodeRepository(db);
const pincodeRepository = new PincodeRepository(db);
const warehouseRepository = new WarehouseRepository(db);

// Integrations
const geocoders = {
  google: new GoogleGeocoding({ logger }),
  osm: new OSMGeocoding({ logger })
};

// Services
const geocodeService = new GeocodeService({
  geocodeRepository,
  geocoders,
  db
});

const distanceService = new DistanceService({
  warehouseRepository,
  db
});

const pincodeService = new PincodeService({
  pincodeRepository,
  geocodeService,
  db
});

// Controllers
const geocodeController = new GeocodeController({
  geocodeService,
  db
});

const distanceController = new DistanceController({
  distanceService,
  db
});

const pincodeController = new PincodeController({
  pincodeService,
  db
});

const warehouseLocationController = new WarehouseLocationController({
  warehouseRepository,
  distanceService,
  db
});

const authMiddleware = new AuthMiddleware();
const piiMasker = PIIMasker;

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
// PUBLIC ROUTES (No auth required)
// ============================================================

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'location-service',
    timestamp: new Date().toISOString()
  });
});

// Public geocoding (rate limited)
app.get('/api/v1/geocode/address',
  geocodeController.geocodeAddress.bind(geocodeController)
);

app.get('/api/v1/geocode/reverse',
  geocodeController.reverseGeocode.bind(geocodeController)
);

app.get('/api/v1/pincode/:pincode',
  pincodeController.getPincodeInfo.bind(pincodeController)
);

app.get('/api/v1/pincode/:pincode/validate',
  pincodeController.validatePincode.bind(pincodeController)
);

// ============================================================
// PROTECTED ROUTES
// ============================================================

// Distance calculations
app.post('/api/v1/distance',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('location:read'),
  distanceController.calculateDistance.bind(distanceController)
);

app.post('/api/v1/distance/matrix',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('location:read'),
  distanceController.calculateDistanceMatrix.bind(distanceController)
);

app.post('/api/v1/distance/nearest-warehouse',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('location:read'),
  warehouseLocationController.findNearestWarehouse.bind(warehouseLocationController)
);

app.get('/api/v1/warehouses/nearby',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('location:read'),
  warehouseLocationController.getNearbyWarehouses.bind(warehouseLocationController)
);

app.get('/api/v1/warehouses/:warehouseId/coverage',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('location:read'),
  warehouseLocationController.getWarehouseCoverage.bind(warehouseLocationController)
);

// Pincode management (admin)
app.post('/api/v1/pincode',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('location:write'),
  pincodeController.addPincode.bind(pincodeController)
);

app.put('/api/v1/pincode/:pincode',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('location:write'),
  pincodeController.updatePincode.bind(pincodeController)
);

app.delete('/api/v1/pincode/:pincode',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('location:write'),
  pincodeController.deletePincode.bind(pincodeController)
);

// Bulk pincode upload
app.post('/api/v1/pincode/bulk',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('location:write'),
  pincodeController.bulkAddPincodes.bind(pincodeController)
);

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8092;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    // Initialize geocoding services
    await geocodeService.initialize();

    app.listen(PORT, () => {
      logger.info(`Location service running on port ${PORT}`);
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