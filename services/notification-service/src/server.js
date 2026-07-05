// services/notification-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');

dotenv.config();

const { Database, Logger, AuthMiddleware } = require('../../../shared');

// Controllers
const NotificationController = require('./controllers/notification.controller');
const TemplateController = require('./controllers/template.controller');
const WebhookController = require('./controllers/webhook.controller');

// Repositories
const NotificationRepository = require('./repositories/notification.repository');
const TemplateRepository = require('./repositories/template.repository');

// Services
const NotificationService = require('./services/notification.service');
const SMSService = require('./services/sms.service');
const EmailService = require('./services/email.service');
const PushService = require('./services/push.service');
const TemplateService = require('./services/template.service');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const logger = new Logger('notification-service');

// Database
const db = Database();

// Repositories
const notificationRepository = new NotificationRepository(db);
const templateRepository = new TemplateRepository(db);

// Services
const smsService = new SMSService({ db });
const emailService = new EmailService({ db });
const pushService = new PushService({ db });
const templateService = new TemplateService({ templateRepository });

const notificationService = new NotificationService({
  notificationRepository,
  smsService,
  emailService,
  pushService,
  templateService,
  db
});

// Controllers
const notificationController = new NotificationController({
  notificationRepository,
  notificationService,
  db
});

const templateController = new TemplateController({
  templateRepository,
  templateService,
  db
});

const webhookController = new WebhookController({
  notificationService,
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
    service: 'notification-service',
    timestamp: new Date().toISOString()
  });
});

// Webhooks (no auth required for incoming webhooks)
app.post('/api/v1/webhooks/sms', webhookController.handleSMSWebhook.bind(webhookController));
app.post('/api/v1/webhooks/email', webhookController.handleEmailWebhook.bind(webhookController));

// ============================================================
// PROTECTED ROUTES
// ============================================================

// Send notifications
app.post('/api/v1/notifications/send',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:create'),
  notificationController.sendNotification.bind(notificationController)
);

app.post('/api/v1/notifications/bulk',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:create'),
  notificationController.sendBulkNotifications.bind(notificationController)
);

app.post('/api/v1/notifications/order/:orderId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:create'),
  notificationController.sendOrderNotification.bind(notificationController)
);

// Notification history
app.get('/api/v1/notifications',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:read'),
  notificationController.listNotifications.bind(notificationController)
);

app.get('/api/v1/notifications/:notificationId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:read'),
  notificationController.getNotification.bind(notificationController)
);

app.get('/api/v1/notifications/order/:orderId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:read'),
  notificationController.getOrderNotifications.bind(notificationController)
);

// Templates
app.post('/api/v1/templates',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:create'),
  templateController.createTemplate.bind(templateController)
);

app.get('/api/v1/templates',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:read'),
  templateController.listTemplates.bind(templateController)
);

app.get('/api/v1/templates/:templateId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:read'),
  templateController.getTemplate.bind(templateController)
);

app.put('/api/v1/templates/:templateId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:write'),
  templateController.updateTemplate.bind(templateController)
);

app.delete('/api/v1/templates/:templateId',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('notification:write'),
  templateController.deleteTemplate.bind(templateController)
);

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8089;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    // Initialize services
    await smsService.initialize();
    await emailService.initialize();
    await pushService.initialize();

    app.listen(PORT, () => {
      logger.info(`Notification service running on port ${PORT}`);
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