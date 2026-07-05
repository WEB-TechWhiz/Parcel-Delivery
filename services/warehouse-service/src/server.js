// services/warehouse-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');

dotenv.config();

const { Database, Logger, AuthMiddleware } = require('../../../shared');

// Controllers
const WarehouseController = require('./controllers/warehouse.controller');
const InventoryController = require('./controllers/inventory.controller');
const AllocationController = require('./controllers/allocation.controller');

// Repositories
const WarehouseRepository = require('./repositories/warehouse.repository');
const InventoryRepository = require('./repositories/inventory.repository');
const StockMovementRepository = require('./repositories/stock-movement.repository');
const PincodeRepository = require('./repositories/pincode.repository');

// Services
const AllocationEngine = require('./services/allocation-engine.service');
const InventoryService = require('./services/inventory.service');
const SlottingService = require('./services/slotting.service');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('warehouse-service');

// Database
const db = Database();

// Repositories
const warehouseRepository = new WarehouseRepository(db);
const inventoryRepository = new InventoryRepository(db);
const stockMovementRepository = new StockMovementRepository(db);
const pincodeRepository = new PincodeRepository(db);

// Services
const allocationEngine = new AllocationEngine({
  warehouseRepository,
  inventoryRepository,
  pincodeRepository,
  db
});

const inventoryService = new InventoryService({
  inventoryRepository,
  stockMovementRepository,
  db
});

const slottingService = new SlottingService({
  warehouseRepository,
  inventoryRepository,
  db
});

// Controllers
const warehouseController = new WarehouseController({
  warehouseRepository,
  pincodeRepository,
  db
});

const inventoryController = new InventoryController({
  inventoryRepository,
  stockMovementRepository,
  inventoryService,
  db
});

const allocationController = new AllocationController({
  allocationEngine,
  warehouseRepository,
  inventoryRepository,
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
    service: 'warehouse-service',
    timestamp: new Date().toISOString()
  });
});

// ============================================================
// PROTECTED ROUTES
// ============================================================

// Warehouse CRUD
app.post('/api/v1/warehouses',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('warehouse:write'),
  warehouseController.createWarehouse.bind(warehouseController)
);

app.get('/api/v1/warehouses',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('warehouse:read'),
  warehouseController.listWarehouses.bind(warehouseController)
);

app.get('/api/v1/warehouses/:warehouseId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('warehouse:read'),
  warehouseController.getWarehouse.bind(warehouseController)
);

app.put('/api/v1/warehouses/:warehouseId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('warehouse:write'),
  warehouseController.updateWarehouse.bind(warehouseController)
);

app.delete('/api/v1/warehouses/:warehouseId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('warehouse:write'),
  warehouseController.deleteWarehouse.bind(warehouseController)
);

// Pincode mapping
app.post('/api/v1/warehouses/:warehouseId/pincodes',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('warehouse:write'),
  warehouseController.addPincode.bind(warehouseController)
);

app.delete('/api/v1/warehouses/:warehouseId/pincodes/:pincode',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('warehouse:write'),
  warehouseController.removePincode.bind(warehouseController)
);

// Inventory
app.post('/api/v1/inventory',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('inventory:write'),
  inventoryController.addInventory.bind(inventoryController)
);

app.get('/api/v1/inventory',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('inventory:read'),
  inventoryController.listInventory.bind(inventoryController)
);

app.get('/api/v1/inventory/:inventoryId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('inventory:read'),
  inventoryController.getInventory.bind(inventoryController)
);

app.put('/api/v1/inventory/:inventoryId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('inventory:write'),
  inventoryController.updateInventory.bind(inventoryController)
);

app.post('/api/v1/inventory/reserve',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('inventory:write'),
  inventoryController.reserveInventory.bind(inventoryController)
);

app.post('/api/v1/inventory/release',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('inventory:write'),
  inventoryController.releaseInventory.bind(inventoryController)
);

app.post('/api/v1/inventory/restock',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('inventory:write'),
  inventoryController.restockInventory.bind(inventoryController)
);

// Allocation (Internal)
app.post('/api/v1/allocation/warehouse',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:read'),
  allocationController.findWarehouse.bind(allocationController)
);

app.post('/api/v1/allocation/order/:orderId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('order:update_status'),
  allocationController.allocateOrder.bind(allocationController)
);

// Warehouse zones
app.get('/api/v1/warehouses/:warehouseId/zones',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('warehouse:read'),
  warehouseController.getZones.bind(warehouseController)
);

app.put('/api/v1/warehouses/:warehouseId/zones',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('warehouse:write'),
  warehouseController.updateZones.bind(warehouseController)
);

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8083;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    app.listen(PORT, () => {
      logger.info(`Warehouse service running on port ${PORT}`);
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