// shared/database/connection.js
const { Pool } = require('pg');
const redis = require('redis');
const Logger = require('../../common/logger');

const logger = new Logger('database');

class DatabaseConnection {
  constructor() {
    this.pool = null;
    this.redis = null;
    this.isConnected = false;
  }

  async connect() {
    try {
      // PostgreSQL connection
      this.pool = new Pool({
        host: process.env.DB_HOST || 'localhost',
        port: parseInt(process.env.DB_PORT || '5432'),
        database: process.env.DB_NAME || 'logistics_db',
        user: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || 'postgres',
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 2000,
        ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false
      });

      // Test PostgreSQL connection
      await this.pool.query('SELECT NOW()');
      logger.info('PostgreSQL connected successfully');

      // Redis connection
      const redisConfig = {
        url: process.env.REDIS_URL || 'redis://localhost:6379'
      };

      this.redis = redis.createClient(redisConfig);
      
      await this.redis.connect();
      logger.info('Redis connected successfully');

      this.isConnected = true;

      // Handle PostgreSQL errors
      this.pool.on('error', (err) => {
        logger.error('PostgreSQL error:', err);
      });

      // Handle Redis errors
      this.redis.on('error', (err) => {
        logger.error('Redis error:', err);
      });

      return this;
    } catch (error) {
      logger.error('Database connection failed:', error);
      throw error;
    }
  }

  async disconnect() {
    try {
      if (this.pool) {
        await this.pool.end();
        logger.info('PostgreSQL disconnected');
      }
      if (this.redis) {
        await this.redis.quit();
        logger.info('Redis disconnected');
      }
      this.isConnected = false;
    } catch (error) {
      logger.error('Disconnect error:', error);
    }
  }

  // Get PostgreSQL pool
  getPool() {
    if (!this.pool) {
      throw new Error('Database not connected. Call connect() first.');
    }
    return this.pool;
  }

  // Get Redis client
  getRedis() {
    if (!this.redis) {
      throw new Error('Redis not connected. Call connect() first.');
    }
    return this.redis;
  }

  // Execute query with logging
  async query(text, params) {
    const start = Date.now();
    try {
      const result = await this.pool.query(text, params);
      const duration = Date.now() - start;
      
      // Log slow queries
      if (duration > 1000) {
        logger.warn('Slow query', {
          text,
          params,
          duration
        });
      }
      
      return result;
    } catch (error) {
      logger.error('Query error:', {
        text,
        params,
        error: error.message
      });
      throw error;
    }
  }

  // Get client for transactions
  async getClient() {
    return await this.pool.connect();
  }

  // Redis helper methods
  async setCache(key, value, ttl = 3600) {
    try {
      const serialized = JSON.stringify(value);
      await this.redis.set(key, serialized, { EX: ttl });
    } catch (error) {
      logger.error('Cache set error:', { key, error: error.message });
    }
  }

  async getCache(key) {
    try {
      const data = await this.redis.get(key);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      logger.error('Cache get error:', { key, error: error.message });
      return null;
    }
  }

  async deleteCache(key) {
    try {
      await this.redis.del(key);
    } catch (error) {
      logger.error('Cache delete error:', { key, error: error.message });
    }
  }

  async deleteCachePattern(pattern) {
    try {
      const keys = await this.redis.keys(pattern);
      if (keys.length > 0) {
        await this.redis.del(keys);
      }
    } catch (error) {
      logger.error('Cache delete pattern error:', { pattern, error: error.message });
    }
  }
}

// Singleton instance
let instance = null;

function getDatabaseConnection() {
  if (!instance) {
    instance = new DatabaseConnection();
  }
  return instance;
}

module.exports = getDatabaseConnection;
