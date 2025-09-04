const knex = require('knex');
const Redis = require('redis');
const config = require('../config');
const logger = require('../utils/logger');

// PostgreSQL connection with Knex
const dbConfig = {
  client: 'pg',
  connection: config.database.url || {
    host: config.database.host,
    port: config.database.port,
    user: config.database.user,
    password: config.database.password,
    database: config.database.name,
    ssl: config.database.ssl
  },
  pool: config.database.pool,
  migrations: {
    directory: './src/database/migrations',
    tableName: 'knex_migrations'
  },
  seeds: {
    directory: './src/database/seeds'
  },
  debug: config.nodeEnv === 'development'
};

// Create Knex instance
const knexInstance = knex(dbConfig);

// Redis client
let redisClient = null;

// Initialize Redis connection
async function initializeRedis() {
  try {
    redisClient = Redis.createClient({
      url: config.redis.url,
      socket: {
        host: config.redis.host,
        port: config.redis.port,
        password: config.redis.password,
        retryDelayOnFailover: config.redis.retryDelayOnFailover,
        maxRetriesPerRequest: config.redis.maxRetriesPerRequest
      }
    });

    redisClient.on('error', (err) => {
      logger.error('Redis Client Error:', err);
    });

    redisClient.on('connect', () => {
      logger.info('Redis client connected');
    });

    redisClient.on('ready', () => {
      logger.info('Redis client ready');
    });

    await redisClient.connect();
    return redisClient;
  } catch (error) {
    logger.error('Failed to connect to Redis:', error);
    throw error;
  }
}

// Test database connection
async function testConnection() {
  try {
    // Test PostgreSQL connection
    await knexInstance.raw('SELECT 1');
    logger.info('PostgreSQL connection successful');
    
    // Test Redis connection
    if (redisClient) {
      await redisClient.ping();
      logger.info('Redis connection successful');
    }
    
    return true;
  } catch (error) {
    logger.error('Database connection test failed:', error);
    throw error;
  }
}

// Close database connections
async function closeConnections() {
  try {
    await knexInstance.destroy();
    if (redisClient) {
      await redisClient.quit();
    }
    logger.info('Database connections closed');
  } catch (error) {
    logger.error('Error closing database connections:', error);
  }
}

// Health check
async function healthCheck() {
  try {
    const postgresHealth = await knexInstance.raw('SELECT 1');
    const redisHealth = redisClient ? await redisClient.ping() : 'Redis not connected';
    
    return {
      postgres: postgresHealth ? 'healthy' : 'unhealthy',
      redis: redisHealth === 'PONG' ? 'healthy' : 'unhealthy',
      timestamp: new Date().toISOString()
    };
  } catch (error) {
    logger.error('Health check failed:', error);
    return {
      postgres: 'unhealthy',
      redis: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString()
    };
  }
}

// Initialize connections on module load
initializeRedis().catch(err => {
  logger.error('Failed to initialize Redis:', err);
});

module.exports = {
  knex: knexInstance,
  redis: redisClient,
  testConnection,
  closeConnections,
  healthCheck,
  initializeRedis
};
