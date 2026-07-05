// services/integration-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');

dotenv.config();

const { Database, Logger, AuthMiddleware } = require('../../../shared');

// Controllers
const CarrierController = require('./controllers/carrier.controller');
const ShipmentController = require('./controllers/shipment.controller');
const LabelController = require('./controllers/label.controller');
const WebhookController = require('./controllers/webhook.controller');

// Repositories
const CarrierRepository = require('./repositories/carrier.repository');
const ShipmentRepository = require('./repositories/shipment.repository');
const RateRepository = require('./repositories/rate.repository');
const WebhookRepository = require('./repositories/webhook.repository');

// Services
const CarrierService = require('./services/carrier.service');
const RateShoppingService = require('./services/rate-shopping.service');
const LabelGenerationService = require('./services/label-generation.service');
const TrackingService = require('./services/tracking.service');
const FallbackService = require('./services/fallback.service');

// Integrations
const DHLIntegration = require('./integrations/dhl');
const FedExIntegration = require('./integrations/fedex');
const UPSIntegration = require('./integrations/ups');
const DelhiveryIntegration = require('./integrations/delhivery');
const BlueDartIntegration = require('./integrations/bluedart');
const XpressBeesIntegration = require('./integrations/xpressbees');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('integration-service');

// Database
const db = Database();

// Repositories
const carrierRepository = new CarrierRepository(db);
const shipmentRepository = new ShipmentRepository(db);
const rateRepository = new RateRepository(db);
const webhookRepository = new WebhookRepository(db);

// Carrier Integrations
const carriers = {
  dhl: new DHLIntegration({ db, logger }),
  fedex: new FedExIntegration({ db, logger }),
  ups: new UPSIntegration({ db, logger }),
  delhivery: new DelhiveryIntegration({ db, logger }),
  bluedart: new BlueDartIntegration({ db, logger }),
  xpressbees: new XpressBeesIntegration({ db, logger })
};

// Services
const carrierService = new CarrierService({
  carrierRepository,
  carriers,
  db
});

const rateShoppingService = new RateShoppingService({
  carrierRepository,
  carriers,
  rateRepository,
  db
});

const labelGenerationService = new LabelGenerationService({
  carrierRepository,
  carriers,
  shipmentRepository,
  db
});

const trackingService = new TrackingService({
  carrierRepository,
  carriers,
  shipmentRepository,
  db
});

const fallbackService = new FallbackService({
  carrierRepository,
  carriers,
  shipmentRepository,
  db
});

// Controllers
const carrierController = new CarrierController({
  carrierRepository,
  carrierService,
  db
});

const shipmentController = new ShipmentController({
  shipmentRepository,
  carrierRepository,
  carrierService,
  rateShoppingService,
  labelGenerationService,
  trackingService,
  fallbackService,
  db
});

const labelController = new LabelController({
  labelGenerationService,
  shipmentRepository,
  db
});

const webhookController = new WebhookController({
  webhookRepository,
  shipmentRepository,
  trackingService,
  db
});

const authMiddleware = new AuthMiddleware();

// ============================================================
// MIDDLEWARE
// ============================================================

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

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
// PUBLIC ROUTES (Webhooks - no auth required)
// ============================================================

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'integration-service',
    timestamp: new Date().toISOString()
  });
});

// Carrier webhooks (no auth)
app.post('/api/v1/webhooks/:carrierCode', webhookController.handleWebhook.bind(webhookController));
app.get('/api/v1/webhooks/:carrierCode/status', webhookController.getWebhookStatus.bind(webhookController));

// ============================================================
// PROTECTED ROUTES
// ============================================================

// Carrier Management
app.post('/api/v1/carriers',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:write'),
  carrierController.createCarrier.bind(carrierController)
);

app.get('/api/v1/carriers',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:read'),
  carrierController.listCarriers.bind(carrierController)
);

app.get('/api/v1/carriers/:carrierId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:read'),
  carrierController.getCarrier.bind(carrierController)
);

app.put('/api/v1/carriers/:carrierId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:write'),
  carrierController.updateCarrier.bind(carrierController)
);

app.put('/api/v1/carriers/:carrierId/activate',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:write'),
  carrierController.activateCarrier.bind(carrierController)
);

app.put('/api/v1/carriers/:carrierId/deactivate',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:write'),
  carrierController.deactivateCarrier.bind(carrierController)
);

// Rate Shopping
app.post('/api/v1/rates/shop',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:read'),
  shipmentController.shopRates.bind(shipmentController)
);

app.get('/api/v1/rates/:rateId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:read'),
  shipmentController.getRate.bind(shipmentController)
);

// Shipments
app.post('/api/v1/shipments',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:write'),
  shipmentController.createShipment.bind(shipmentController)
);

app.get('/api/v1/shipments',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:read'),
  shipmentController.listShipments.bind(shipmentController)
);

app.get('/api/v1/shipments/:shipmentId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:read'),
  shipmentController.getShipment.bind(shipmentController)
);

app.post('/api/v1/shipments/:shipmentId/cancel',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:write'),
  shipmentController.cancelShipment.bind(shipmentController)
);

// Labels
app.get('/api/v1/shipments/:shipmentId/label',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:read'),
  labelController.getLabel.bind(labelController)
);

app.get('/api/v1/shipments/:shipmentId/label/download',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:read'),
  labelController.downloadLabel.bind(labelController)
);

app.post('/api/v1/shipments/:shipmentId/label/regenerate',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:write'),
  labelController.regenerateLabel.bind(labelController)
);

// Tracking
app.get('/api/v1/tracking/:carrierCode/:trackingNumber',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:read'),
  trackingService.getTracking.bind(trackingService)
);

app.post('/api/v1/tracking/update',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:write'),
  trackingService.updateTracking.bind(trackingService)
);

// Fallback
app.post('/api/v1/shipments/:shipmentId/fallback',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('integration:write'),
  shipmentController.fallbackShipment.bind(shipmentController)
);

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8091;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    // Initialize carrier integrations
    for (const [code, carrier] of Object.entries(carriers)) {
      await carrier.initialize();
      logger.info(`Carrier ${code} initialized`);
    }

    app.listen(PORT, () => {
      logger.info(`Integration service running on port ${PORT}`);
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