// services/analytics-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');
const cron = require('node-cron');

dotenv.config();

const { Database, Logger, AuthMiddleware } = require('../../../shared');

// Controllers
const AnalyticsController = require('./controllers/analytics.controller');
const ReportController = require('./controllers/report.controller');
const DashboardController = require('./controllers/dashboard.controller');

// Repositories
const AnalyticsRepository = require('./repositories/analytics.repository');
const ReportRepository = require('./repositories/report.repository');
const KPIRepository = require('./repositories/kpi.repository');

// Services
const AggregationService = require('./services/aggregation.service');
const ReportGeneratorService = require('./services/report-generator.service');
const KPIService = require('./services/kpi.service');
const PredictiveService = require('./services/predictive.service');

// Cron Jobs
const DailySummaryJob = require('./cron/daily-summary.job');
const WeeklyReportJob = require('./cron/weekly-report.job');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('analytics-service');

// Database
const db = Database();

// Repositories
const analyticsRepository = new AnalyticsRepository(db);
const reportRepository = new ReportRepository(db);
const kpiRepository = new KPIRepository(db);

// Services
const aggregationService = new AggregationService({
  analyticsRepository,
  db
});

const reportGeneratorService = new ReportGeneratorService({
  reportRepository,
  analyticsRepository,
  db
});

const kpiService = new KPIService({
  kpiRepository,
  analyticsRepository,
  db
});

const predictiveService = new PredictiveService({
  analyticsRepository,
  db
});

// Controllers
const analyticsController = new AnalyticsController({
  analyticsRepository,
  aggregationService,
  kpiService,
  predictiveService,
  db
});

const reportController = new ReportController({
  reportRepository,
  reportGeneratorService,
  db
});

const dashboardController = new DashboardController({
  kpiService,
  analyticsRepository,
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
    service: 'analytics-service',
    timestamp: new Date().toISOString()
  });
});

// ============================================================
// PROTECTED ROUTES
// ============================================================

// Dashboard
app.get('/api/v1/analytics/dashboard/executive',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  dashboardController.getExecutiveDashboard.bind(dashboardController)
);

app.get('/api/v1/analytics/dashboard/operations',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  dashboardController.getOperationsDashboard.bind(dashboardController)
);

app.get('/api/v1/analytics/dashboard/driver/:driverId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  dashboardController.getDriverDashboard.bind(dashboardController)
);

app.get('/api/v1/analytics/dashboard/warehouse/:warehouseId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  dashboardController.getWarehouseDashboard.bind(dashboardController)
);

// KPIs
app.get('/api/v1/analytics/kpis',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  analyticsController.getKPIs.bind(analyticsController)
);

app.get('/api/v1/analytics/kpis/trends',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  analyticsController.getKPITrends.bind(analyticsController)
);

// Reports
app.post('/api/v1/analytics/reports/generate',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:generate'),
  reportController.generateReport.bind(reportController)
);

app.get('/api/v1/analytics/reports',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:read'),
  reportController.listReports.bind(reportController)
);

app.get('/api/v1/analytics/reports/:reportId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:read'),
  reportController.getReport.bind(reportController)
);

app.get('/api/v1/analytics/reports/:reportId/download',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:read'),
  reportController.downloadReport.bind(reportController)
);

app.delete('/api/v1/analytics/reports/:reportId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('report:write'),
  reportController.deleteReport.bind(reportController)
);

// Analytics
app.get('/api/v1/analytics/orders',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  analyticsController.getOrderAnalytics.bind(analyticsController)
);

app.get('/api/v1/analytics/deliveries',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  analyticsController.getDeliveryAnalytics.bind(analyticsController)
);

app.get('/api/v1/analytics/finance',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  analyticsController.getFinanceAnalytics.bind(analyticsController)
);

app.get('/api/v1/analytics/drivers',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  analyticsController.getDriverAnalytics.bind(analyticsController)
);

app.get('/api/v1/analytics/warehouses',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  analyticsController.getWarehouseAnalytics.bind(analyticsController)
);

// Predictive
app.get('/api/v1/analytics/predictive/demand',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  analyticsController.getDemandForecast.bind(analyticsController)
);

app.get('/api/v1/analytics/predictive/delivery-time',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  analyticsController.getDeliveryTimePrediction.bind(analyticsController)
);

app.get('/api/v1/analytics/predictive/rto-risk',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  analyticsController.getRTORiskPrediction.bind(analyticsController)
);

// ============================================================
// CRON JOBS
// ============================================================

// Run daily summary at 2 AM
cron.schedule('0 2 * * *', async () => {
  logger.info('Running daily summary job');
  try {
    const job = new DailySummaryJob({ aggregationService, kpiService, db, logger });
    await job.run();
    logger.info('Daily summary job completed');
  } catch (error) {
    logger.error('Daily summary job failed:', error);
  }
});

// Run weekly report at 5 AM Monday
cron.schedule('0 5 * * 1', async () => {
  logger.info('Running weekly report job');
  try {
    const job = new WeeklyReportJob({ reportGeneratorService, db, logger });
    await job.run();
    logger.info('Weekly report job completed');
  } catch (error) {
    logger.error('Weekly report job failed:', error);
  }
});

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8090;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    app.listen(PORT, () => {
      logger.info(`Analytics service running on port ${PORT}`);
      logger.info('Cron jobs scheduled: Daily (2AM), Weekly (5AM Monday)');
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