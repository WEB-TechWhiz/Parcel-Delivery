// services/return-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');

dotenv.config();

const { Database, Logger, AuthMiddleware } = require('../../../shared');

// Controllers
const ReturnController = require('./controllers/return.controller');
const RTOCcontroller = require('./controllers/rto.controller');
const RefundController = require('./controllers/refund.controller');

// Repositories
const ReturnRepository = require('./repositories/return.repository');
const RTORepository = require('./repositories/rto.repository');
const RefundRepository = require('./repositories/refund.repository');

// Services
const ReturnService = require('./services/return.service');
const RTOService = require('./services/rto.service');
const RefundService = require('./services/refund.service');
const ReverseLogisticsService = require('./services/reverse-logistics.service');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('return-service');

// Database
const db = Database();

// Repositories
const returnRepository = new ReturnRepository(db);
const rtoRepository = new RTORepository(db);
const refundRepository = new RefundRepository(db);

// Services
const returnService = new ReturnService({
  returnRepository,
  refundRepository,
  db
});

const rtoService = new RTOService({
  rtoRepository,
  returnRepository,
  db
});

const refundService = new RefundService({
  refundRepository,
  returnRepository,
  db
});

const reverseLogisticsService = new ReverseLogisticsService({
  returnRepository,
  rtoRepository,
  db
});

// Controllers
const returnController = new ReturnController({
  returnRepository,
  returnService,
  refundService,
  db
});

const rtoController = new RTOCcontroller({
  rtoRepository,
  rtoService,
  reverseLogisticsService,
  db
});

const refundController = new RefundController({
  refundRepository,
  refundService,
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
    service: 'return-service',
    timestamp: new Date().toISOString()
  });
});

// ============================================================
// PROTECTED ROUTES
// ============================================================

// Customer Returns
app.post('/api/v1/returns',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:create'),
  returnController.createReturn.bind(returnController)
);

app.get('/api/v1/returns',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:read'),
  returnController.listReturns.bind(returnController)
);

app.get('/api/v1/returns/:returnId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:read'),
  returnController.getReturn.bind(returnController)
);

app.put('/api/v1/returns/:returnId/approve',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:write'),
  returnController.approveReturn.bind(returnController)
);

app.put('/api/v1/returns/:returnId/reject',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:write'),
  returnController.rejectReturn.bind(returnController)
);

app.put('/api/v1/returns/:returnId/complete',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:write'),
  returnController.completeReturn.bind(returnController)
);

// RTO (Return to Origin)
app.post('/api/v1/rto',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:create'),
  rtoController.createRTO.bind(rtoController)
);

app.get('/api/v1/rto',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:read'),
  rtoController.listRTO.bind(rtoController)
);

app.get('/api/v1/rto/:rtoId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:read'),
  rtoController.getRTO.bind(rtoController)
);

app.put('/api/v1/rto/:rtoId/process',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:write'),
  rtoController.processRTO.bind(rtoController)
);

app.put('/api/v1/rto/:rtoId/complete',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:write'),
  rtoController.completeRTO.bind(rtoController)
);

// Refunds
app.get('/api/v1/refunds',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:read'),
  refundController.listRefunds.bind(refundController)
);

app.get('/api/v1/refunds/:refundId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:read'),
  refundController.getRefund.bind(refundController)
);

app.post('/api/v1/refunds/:refundId/process',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:write'),
  refundController.processRefund.bind(refundController)
);

// Reverse Logistics
app.post('/api/v1/reverse-logistics/initiate',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:write'),
  reverseLogisticsService.initiateReverseLogistics.bind(reverseLogisticsService)
);

app.get('/api/v1/reverse-logistics/tracking/:returnId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('return:read'),
  reverseLogisticsService.getReturnTracking.bind(reverseLogisticsService)
);

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8088;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    app.listen(PORT, () => {
      logger.info(`Return service running on port ${PORT}`);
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