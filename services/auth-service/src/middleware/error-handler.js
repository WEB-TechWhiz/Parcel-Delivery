// services/auth-service/src/middleware/error-handler.js
const { Logger } = require('../../../../shared');
const logger = new Logger('auth-service');

function errorHandler(err, req, res, next) {
  logger.error('Unhandled error:', {
    error: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method,
    ip: req.ip,
    userId: req.user?.userId
  });

  // Send appropriate response
  const statusCode = err.statusCode || 500;
  const message = err.message || 'Internal server error';

  res.status(statusCode).json({
    success: false,
    error: message,
    code: err.code || 'INTERNAL_ERROR',
    requestId: req.requestId
  });
}

module.exports = errorHandler;