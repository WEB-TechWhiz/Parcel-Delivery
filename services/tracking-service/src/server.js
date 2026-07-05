// services/tracking-service/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');
const http = require('http');
const { Server } = require('socket.io');

dotenv.config();

const { Database, Logger, AuthMiddleware } = require('../../../shared');

// Controllers
const TrackingController = require('./controllers/tracking.controller');
const EventController = require('./controllers/event.controller');
const TimelineController = require('./controllers/timeline.controller');

// Repositories
const TrackingEventRepository = require('./repositories/tracking-event.repository');
const EventCodeRepository = require('./repositories/event-code.repository');
const TimelineRepository = require('./repositories/timeline.repository');
const SessionRepository = require('./repositories/session.repository');

// Services
const EventProcessorService = require('./services/event-processor.service');
const TimelineService = require('./services/timeline.service');
const NotificationTriggerService = require('./services/notification-trigger.service');

// WebSocket Handlers
const WebSocketHandler = require('./websockets/handler');

// Middleware
const errorHandler = require('./middleware/error-handler');

// Initialize
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CORS_ORIGIN || '*',
    methods: ['GET', 'POST'],
    credentials: true
  },
  path: '/socket.io/'
});

const logger = new Logger('tracking-service');

// Database
const db = Database();

// Repositories
const trackingEventRepository = new TrackingEventRepository(db);
const eventCodeRepository = new EventCodeRepository(db);
const timelineRepository = new TimelineRepository(db);
const sessionRepository = new SessionRepository(db);

// Services
const eventProcessor = new EventProcessorService({
  trackingEventRepository,
  eventCodeRepository,
  db
});

const timelineService = new TimelineService({
  timelineRepository,
  trackingEventRepository,
  db
});

const notificationTrigger = new NotificationTriggerService({
  trackingEventRepository,
  db
});

// Controllers
const trackingController = new TrackingController({
  trackingEventRepository,
  timelineRepository,
  timelineService,
  db
});

const eventController = new EventController({
  trackingEventRepository,
  eventCodeRepository,
  eventProcessor,
  notificationTrigger,
  db
});

const timelineController = new TimelineController({
  timelineRepository,
  trackingEventRepository,
  db
});

const authMiddleware = new AuthMiddleware();

// WebSocket Handler
const wsHandler = new WebSocketHandler({
  io,
  sessionRepository,
  trackingEventRepository,
  timelineRepository,
  db,
  logger
});

// ============================================================
// MIDDLEWARE
// ============================================================

app.use(helmet());
app.use(compression());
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
// PUBLIC ROUTES
// ============================================================

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'tracking-service',
    websocket: io.engine.clientsCount > 0 ? 'connected' : 'idle',
    clients: io.engine.clientsCount,
    timestamp: new Date().toISOString()
  });
});

// Public tracking (no auth required)
app.get('/api/v1/tracking/:trackingNumber',
  trackingController.getTrackingByNumber.bind(trackingController)
);

app.get('/api/v1/tracking/:trackingNumber/live',
  trackingController.getLiveTracking.bind(trackingController)
);

app.get('/api/v1/tracking/:trackingNumber/timeline',
  timelineController.getTimeline.bind(timelineController)
);

app.get('/api/v1/tracking/:trackingNumber/events',
  trackingController.getTrackingEvents.bind(trackingController)
);

// ============================================================
// PROTECTED ROUTES
// ============================================================

// Internal event ingestion (from other services)
app.post('/api/v1/tracking/events',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('tracking:write'),
  eventController.ingestEvent.bind(eventController)
);

app.post('/api/v1/tracking/events/bulk',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('tracking:write'),
  eventController.ingestBulkEvents.bind(eventController)
);

// Event codes management (admin)
app.get('/api/v1/tracking/event-codes',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('tracking:read'),
  eventController.listEventCodes.bind(eventController)
);

app.post('/api/v1/tracking/event-codes',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('tracking:write'),
  eventController.createEventCode.bind(eventController)
);

// Admin tracking queries
app.get('/api/v1/tracking/orders',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('tracking:read'),
  trackingController.listOrdersWithTracking.bind(trackingController)
);

app.get('/api/v1/tracking/analytics',
  authMiddleware.authenticate.bind(authMiddleware),
  authMiddleware.authorize('analytics:read'),
  trackingController.getTrackingAnalytics.bind(trackingController)
);

// ============================================================
// WEBSOCKET ROUTES (Handled by Socket.IO)
// ============================================================

io.on('connection', (socket) => {
  wsHandler.handleConnection(socket);
});

// ============================================================
// ERROR HANDLING
// ============================================================

app.use(errorHandler);

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8086;

async function startServer() {
  try {
    await db.connect();
    logger.info('Database connected');

    // Initialize WebSocket handler
    await wsHandler.initialize();

    server.listen(PORT, () => {
      logger.info(`Tracking service running on port ${PORT}`);
      logger.info(`WebSocket server ready, path: /socket.io/`);
    });
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  await wsHandler.shutdown();
  await db.disconnect();
  server.close(() => {
    process.exit(0);
  });
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down gracefully');
  await wsHandler.shutdown();
  await db.disconnect();
  server.close(() => {
    process.exit(0);
  });
});

startServer();

module.exports = { app, server, io };