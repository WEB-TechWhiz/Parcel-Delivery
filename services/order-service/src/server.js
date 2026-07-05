// services/order-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');

dotenv.config();

const { Database, Logger, AuthMiddleware } = require('../../../shared');

// Controllers
const OrderController = require('./controllers/order.controller');
const WaybillController = require('./controllers/waybill.controller');

// Repositories
const OrderRepository = require('./repositories/order.repository');
const WaybillRepository = require('./repositories/waybill.repository');
const CustomerRepository = require('./repositories/customer.repository');
const WarehouseRepository = require('./repositories/warehouse.repository');

// Services
const AllocationService = require('./services/allocation.service');
const WaybillService = require('./services/waybill.service');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('order-service');

// Database
const db = Database();

// Repositories
const orderRepository = new OrderRepository(db);
const waybillRepository = new WaybillRepository(db);
const customerRepository = new CustomerRepository(db);
const warehouseRepository = new WarehouseRepository(db);

// Services
const allocationService = new AllocationService({
  warehouseRepository,
  orderRepository,
  db
});

const waybillService = new WaybillService({
  waybillRepository,
  orderRepository,
  db
});

// Controllers
const orderController = new OrderController({
  orderRepository,
  customerRepository,
  warehouseRepository,
  allocationService,
  waybillService,
  db
});

const waybillController = new WaybillController({
  waybillRepository,
  orderRepository,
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
    service: 'order-service',
    timestamp: new Date().toISOString()
  });
});

// ============================================================
// PROTECTED ROUTES
// ============================================================

// Order routes
app.post('/api/v1/orders',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:create'),
  orderController.createOrder.bind(orderController)
);

app.get('/api/v1/orders',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:read'),
  orderController.listOrders.bind(orderController)
);

app.get('/api/v1/orders/:orderId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:read'),
  orderController.getOrder.bind(orderController)
);

app.put('/api/v1/orders/:orderId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:update'),
  orderController.updateOrder.bind(orderController)
);

app.delete('/api/v1/orders/:orderId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:cancel'),
  orderController.cancelOrder.bind(orderController)
);

app.post('/api/v1/orders/:orderId/cancel',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:cancel'),
  orderController.cancelOrder.bind(orderController)
);

// Waybill routes
app.get('/api/v1/waybills/:trackingNumber',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:read'),
  waybillController.getWaybillByTracking.bind(waybillController)
);

app.get('/api/v1/orders/:orderId/waybill',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:read'),
  waybillController.getWaybillByOrder.bind(waybillController)
);

// Allocation routes (internal)
app.post('/api/v1/orders/:orderId/allocate',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:update_status'),
  orderController.allocateOrder.bind(orderController)
);

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8082;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    app.listen(PORT, () => {
      logger.info(`Order service running on port ${PORT}`);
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