// shared/common/logger/index.js
const winston = require('winston');
const path = require('path');

const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.errors({ stack: true }),
  winston.format.splat(),
  winston.format.json()
);

const consoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.printf(({ level, message, timestamp, service, ...meta }) => {
    const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    return `[${timestamp}] ${level} [${service || 'app'}]: ${message}${metaStr}`;
  })
);

class Logger {
  constructor(service = 'app') {
    this.service = service;
    this.logger = winston.createLogger({
      level: process.env.LOG_LEVEL || 'info',
      defaultMeta: { service },
      format: logFormat,
      transports: [
        // Console transport
        new winston.transports.Console({
          format: consoleFormat
        })
      ]
    });

    // Add file transport in production
    if (process.env.NODE_ENV === 'production') {
      this.logger.add(new winston.transports.File({
        filename: path.join('logs', `${service}-error.log`),
        level: 'error'
      }));
      this.logger.add(new winston.transports.File({
        filename: path.join('logs', `${service}-combined.log`)
      }));
    }
  }

  info(message, meta = {}) {
    this.logger.info(message, meta);
  }

  error(message, meta = {}) {
    this.logger.error(message, meta);
  }

  warn(message, meta = {}) {
    this.logger.warn(message, meta);
  }

  debug(message, meta = {}) {
    this.logger.debug(message, meta);
  }

  verbose(message, meta = {}) {
    this.logger.verbose(message, meta);
  }

  // Audit log (special format)
  audit(action, data = {}) {
    this.logger.info('AUDIT', {
      action,
      timestamp: new Date().toISOString(),
      ...data
    });
  }

  // Performance log
  performance(operation, duration, data = {}) {
    this.logger.info('PERFORMANCE', {
      operation,
      duration,
      timestamp: new Date().toISOString(),
      ...data
    });
  }

  // Create child logger for specific context
  child(meta) {
    const childLogger = this.logger.child(meta);
    const instance = new Logger(this.service);
    instance.logger = childLogger;
    return instance;
  }
}

module.exports = Logger;