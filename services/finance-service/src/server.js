// services/finance-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');

dotenv.config();

const { Database, Logger, AuthMiddleware, PIIMasker } = require('../../../shared');

// Controllers
const CODController = require('./controllers/cod.controller');
const SettlementController = require('./controllers/settlement.controller');
const InvoiceController = require('./controllers/invoice.controller');
const ReportController = require('./controllers/report.controller');

// Repositories
const CODTransactionRepository = require('./repositories/cod-transaction.repository');
const SettlementRepository = require('./repositories/settlement.repository');
const DriverPayoutRepository = require('./repositories/driver-payout.repository');
const InvoiceRepository = require('./repositories/invoice.repository');

// Services
const ReconciliationService = require('./services/reconciliation.service');
const SettlementService = require('./services/settlement.service');
const InvoiceService = require('./services/invoice.service');
const TaxCalculatorService = require('./services/tax-calculator.service');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('finance-service');

// Database
const db = Database();

// Repositories
const codTransactionRepository = new CODTransactionRepository(db);
const settlementRepository = new SettlementRepository(db);
const driverPayoutRepository = new DriverPayoutRepository(db);
const invoiceRepository = new InvoiceRepository(db);

// Services
const reconciliationService = new ReconciliationService({
  codTransactionRepository,
  settlementRepository,
  db
});

const settlementService = new SettlementService({
  settlementRepository,
  driverPayoutRepository,
  codTransactionRepository,
  db
});

const invoiceService = new InvoiceService({
  invoiceRepository,
  codTransactionRepository,
  db
});

const taxCalculatorService = new TaxCalculatorService({
  db
});

// Controllers
const codController = new CODController({
  codTransactionRepository,
  reconciliationService,
  db
});

const settlementController = new SettlementController({
  settlementRepository,
  driverPayoutRepository,
  settlementService,
  db
});

const invoiceController = new InvoiceController({
  invoiceRepository,
  invoiceService,
  db
});

const reportController = new ReportController({
  codTransactionRepository,
  settlementRepository,
  driverPayoutRepository,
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

// PII masking for finance data (masked_financial level)
app.use((req, res, next) => {
  const originalSend = res.send;
  res.send = function(data) {
    if (res.statusCode === 200 && data) {
      try {
        const jsonData = typeof data === 'string' ? JSON.parse(data) : data;
        if (jsonData && jsonData.data) {
          // Mask customer PII in finance responses
          const masked = piiMasker.maskData(
            jsonData.data,
            'masked_financial',
            req.user?.userId
          );
          jsonData.data = masked;
          return originalSend.call(this, JSON.stringify(jsonData));
        }
      } catch (e) {
        // If masking fails, return original
      }
    }
    return originalSend.call(this, data);
  };
  next();
});

// ============================================================
// PUBLIC ROUTES
// ============================================================

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'finance-service',
    timestamp: new Date().toISOString()
  });
});

// ============================================================
// PROTECTED ROUTES
// ============================================================

// COD Transactions
app.post('/api/v1/finance/cod',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('cod:create'),
  codController.createCOD.bind(codController)
);

app.get('/api/v1/finance/cod',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('cod:read'),
  codController.listCOD.bind(codController)
);

app.get('/api/v1/finance/cod/:codId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('cod:read'),
  codController.getCOD.bind(codController)
);

app.put('/api/v1/finance/cod/:codId/collect',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('cod:write'),
  codController.collectCOD.bind(codController)
);

app.put('/api/v1/finance/cod/:codId/fail',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('cod:write'),
  codController.failCOD.bind(codController)
);

app.post('/api/v1/finance/cod/:codId/reconcile',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('cod:write'),
  codController.reconcileCOD.bind(codController)
);

// Settlements
app.post('/api/v1/finance/settlements',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('settlement:write'),
  settlementController.createSettlement.bind(settlementController)
);

app.get('/api/v1/finance/settlements',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('settlement:read'),
  settlementController.listSettlements.bind(settlementController)
);

app.get('/api/v1/finance/settlements/:settlementId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('settlement:read'),
  settlementController.getSettlement.bind(settlementController)
);

app.put('/api/v1/finance/settlements/:settlementId/process',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('settlement:write'),
  settlementController.processSettlement.bind(settlementController)
);

app.put('/api/v1/finance/settlements/:settlementId/complete',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('settlement:write'),
  settlementController.completeSettlement.bind(settlementController)
);

// Driver Payouts
app.get('/api/v1/finance/drivers/:driverId/payouts',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('finance:read'),
  settlementController.getDriverPayouts.bind(settlementController)
);

app.post('/api/v1/finance/drivers/:driverId/payouts',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('finance:write'),
  settlementController.createDriverPayout.bind(settlementController)
);

// Invoices
app.post('/api/v1/finance/invoices',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('finance:write'),
  invoiceController.createInvoice.bind(invoiceController)
);

app.get('/api/v1/finance/invoices',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('finance:read'),
  invoiceController.listInvoices.bind(invoiceController)
);

app.get('/api/v1/finance/invoices/:invoiceId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('finance:read'),
  invoiceController.getInvoice.bind(invoiceController)
);

app.get('/api/v1/finance/invoices/:invoiceId/download',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('finance:read'),
  invoiceController.downloadInvoice.bind(invoiceController)
);

// Reports
app.get('/api/v1/finance/reports/daily',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:read'),
  reportController.getDailyReport.bind(reportController)
);

app.get('/api/v1/finance/reports/driver',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:read'),
  reportController.getDriverReport.bind(reportController)
);

app.get('/api/v1/finance/reports/cod-summary',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:read'),
  reportController.getCODSummary.bind(reportController)
);

app.get('/api/v1/finance/reports/settlement-summary',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:read'),
  reportController.getSettlementSummary.bind(reportController)
);

app.post('/api/v1/finance/reports/export',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:generate'),
  reportController.exportReport.bind(reportController)
);

// Tax
app.get('/api/v1/finance/tax/calculate',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('finance:read'),
  taxCalculatorService.calculateTax.bind(taxCalculatorService)
);

app.get('/api/v1/finance/tax/gst-report',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:read'),
  taxCalculatorService.getGSTReport.bind(taxCalculatorService)
);

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8087;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    app.listen(PORT, () => {
      logger.info(`Finance service running on port ${PORT}`);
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