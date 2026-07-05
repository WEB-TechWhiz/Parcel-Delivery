// services/api-gateway/src/server.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const { createProxyMiddleware } = require('http-proxy-middleware');
const dotenv = require('dotenv');
const { v4: uuidv4 } = require('uuid');

dotenv.config();

const { Logger, AuthMiddleware } = require('../../../shared');

// Initialize
const app = express();
const logger = new Logger('api-gateway');
const authMiddleware = new AuthMiddleware();

// ============================================================
// SERVICE CONFIGURATION
// ============================================================

const SERVICES = {
  auth: {
    host: process.env.AUTH_SERVICE_HOST || 'localhost',
    port: process.env.AUTH_SERVICE_PORT || 8081,
    routes: ['/api/v1/auth', '/api/v1/users', '/api/v1/roles'],
    authRequired: false
  },
  order: {
    host: process.env.ORDER_SERVICE_HOST || 'localhost',
    port: process.env.ORDER_SERVICE_PORT || 8082,
    routes: ['/api/v1/orders', '/api/v1/waybills'],
    authRequired: true
  },
  warehouse: {
    host: process.env.WAREHOUSE_SERVICE_HOST || 'localhost',
    port: process.env.WAREHOUSE_SERVICE_PORT || 8083,
    routes: ['/api/v1/warehouses', '/api/v1/inventory', '/api/v1/allocation'],
    authRequired: true
  },
  transport: {
    host: process.env.TRANSPORT_SERVICE_HOST || 'localhost',
    port: process.env.TRANSPORT_SERVICE_PORT || 8084,
    routes: ['/api/v1/trips', '/api/v1/vehicles', '/api/v1/loads'],
    authRequired: true
  },
  delivery: {
    host: process.env.DELIVERY_SERVICE_HOST || 'localhost',
    port: process.env.DELIVERY_SERVICE_PORT || 8085,
    routes: ['/api/v1/delivery', '/api/v1/drivers'],
    authRequired: true
  },
  tracking: {
    host: process.env.TRACKING_SERVICE_HOST || 'localhost',
    port: process.env.TRACKING_SERVICE_PORT || 8086,
    routes: ['/api/v1/tracking'],
    authRequired: false // Public tracking
  },
  finance: {
    host: process.env.FINANCE_SERVICE_HOST || 'localhost',
    port: process.env.FINANCE_SERVICE_PORT || 8087,
    routes: ['/api/v1/finance'],
    authRequired: true
  },
  return: {
    host: process.env.RETURN_SERVICE_HOST || 'localhost',
    port: process.env.RETURN_SERVICE_PORT || 8088,
    routes: ['/api/v1/returns', '/api/v1/rto', '/api/v1/refunds'],
    authRequired: true
  },
  notification: {
    host: process.env.NOTIFICATION_SERVICE_HOST || 'localhost',
    port: process.env.NOTIFICATION_SERVICE_PORT || 8089,
    routes: ['/api/v1/notifications', '/api/v1/templates'],
    authRequired: true
  },
  analytics: {
    host: process.env.ANALYTICS_SERVICE_HOST || 'localhost',
    port: process.env.ANALYTICS_SERVICE_PORT || 8090,
    routes: ['/api/v1/analytics', '/api/v1/reports'],
    authRequired: true
  },
  integration: {
    host: process.env.INTEGRATION_SERVICE_HOST || 'localhost',
    port: process.env.INTEGRATION_SERVICE_PORT || 8091,
    routes: ['/api/v1/carriers', '/api/v1/shipments', '/api/v1/rates'],
    authRequired: true
  }
};

// ============================================================
// MIDDLEWARE
// ============================================================

app.use(helmet());
app.use(compression());
app.use(cors());

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Request ID
app.use((req, res, next) => {
  req.requestId = uuidv4();
  res.setHeader('X-Request-ID', req.requestId);
  next();
});

// Logging
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.info(`${req.method} ${req.path}`, {
      statusCode: res.statusCode,
      duration,
      requestId: req.requestId,
      ip: req.ip
    });
  });
  next();
});

// Global Rate Limiting
const globalLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 100, // 100 requests per minute
  message: {
    success: false,
    error: 'Too many requests, please try again later'
  },
  keyGenerator: (req) => req.ip
});
app.use(globalLimiter);

// ============================================================
// PUBLIC ROUTES
// ============================================================

app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'api-gateway',
    timestamp: new Date().toISOString(),
    services: Object.keys(SERVICES).map(key => ({
      name: key,
      status: 'UP',
      authRequired: SERVICES[key].authRequired
    }))
  });
});

// ============================================================
// PROXY ROUTES
// ============================================================

Object.entries(SERVICES).forEach(([name, config]) => {
  const routes = config.routes;

  routes.forEach(route => {
    const target = `http://${config.host}:${config.port}`;
    
    // Create proxy middleware
    const proxy = createProxyMiddleware({
      target,
      changeOrigin: true,
      pathRewrite: {
        [`^${route}`]: route
      },
      onProxyReq: (proxyReq, req, res) => {
        // Forward request ID
        proxyReq.setHeader('X-Request-ID', req.requestId);
        
        // Forward user context if authenticated
        if (req.user) {
          proxyReq.setHeader('X-User-Id', req.user.userId);
          proxyReq.setHeader('X-User-Role', req.user.role);
        }
      },
      onError: (err, req, res) => {
        logger.error(`Proxy error for ${name}:`, err);
        res.status(503).json({
          success: false,
          error: `${name} service unavailable`,
          code: 'SERVICE_UNAVAILABLE'
        });
      },
      onProxyRes: (proxyRes, req, res) => {
        // Forward service response headers
        const requestId = req.requestId;
        if (requestId) {
          res.setHeader('X-Request-ID', requestId);
        }
      },
      logLevel: 'warn'
    });

    // Apply auth middleware if required
    const middleware = [];
    
    if (config.authRequired) {
      // Skip auth for specific paths
      const skipAuthPaths = ['/api/v1/tracking'];
      if (!skipAuthPaths.includes(route)) {
        middleware.push(authMiddleware.authenticate.bind(authMiddleware));
      }
    }

    // Apply proxy with middlewares
    app.use(route, ...middleware, proxy);
  });

  logger.info(`Registered ${name} service: ${routes.join(', ')}`);
});

// ============================================================
// ERROR HANDLING
// ============================================================

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint not found',
    code: 'NOT_FOUND',
    requestId: req.requestId
  });
});

// Global error handler
app.use((err, req, res, next) => {
  logger.error('Unhandled error:', {
    error: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method,
    requestId: req.requestId
  });

  res.status(err.status || 500).json({
    success: false,
    error: err.message || 'Internal server error',
    code: err.code || 'INTERNAL_ERROR',
    requestId: req.requestId
  });
});

// ============================================================
// START SERVER
// ============================================================

const PORT = process.env.PORT || 8080;

app.listen(PORT, () => {
  logger.info(`API Gateway running on port ${PORT}`);
  logger.info(`Registered ${Object.keys(SERVICES).length} services`);
});

module.exports = app;