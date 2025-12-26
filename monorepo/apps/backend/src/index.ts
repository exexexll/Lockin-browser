// Environment variables are loaded in config/env.ts
import Fastify, { FastifyRequest, FastifyReply } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import websocket from '@fastify/websocket';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { env, isDevelopment } from './config/env.js';
import { createDatabaseClient, getDatabase } from './config/database.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { researchRoutes } from './modules/research/research.routes.js';
import { syncRoutes } from './modules/sync/sync.routes.js';
import { tabsRoutes } from './modules/tabs/tabs.routes.js';
import { SyncGateway } from './websocket/sync.gateway.js';

// Log API key status at startup
console.log('[Backend] OPENAI_API_KEY:', env.OPENAI_API_KEY ? `Set (${env.OPENAI_API_KEY.substring(0, 10)}...)` : 'NOT SET');
console.log('[Backend] SERPAPI_KEY:', env.SERPAPI_KEY ? `Set (${env.SERPAPI_KEY.substring(0, 10)}...)` : 'NOT SET');

// Extend Fastify types
declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    authenticateOptional: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    syncGateway: SyncGateway;
  }
  interface FastifyRequest {
    userId?: string;
    deviceId?: string;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { userId: string; deviceId: string };
    user: { userId: string; deviceId: string };
  }
}

async function buildServer() {
  const fastify = Fastify({
    logger: {
      level: isDevelopment ? 'debug' : 'info',
      transport: isDevelopment
        ? {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'SYS:standard',
              ignore: 'pid,hostname',
            },
          }
        : undefined,
    },
    trustProxy: true, // For proper IP detection behind proxies
    bodyLimit: 50 * 1024 * 1024, // 50MB limit for file uploads (base64 images)
  });

  // Initialize database
  createDatabaseClient();
  fastify.log.info('Database initialized');

  // Register CORS first
  await fastify.register(cors, {
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, curl, etc.)
      if (!origin) {
        callback(null, true);
        return;
      }
      
      const allowedOrigins = env.CORS_ORIGIN.split(',').map(o => o.trim());
      
      // Check exact match or pattern match
      const isAllowed = allowedOrigins.some(allowed => {
        if (allowed === origin) return true;
        if (allowed.includes('*')) {
          const pattern = new RegExp('^' + allowed.replace(/\*/g, '.*') + '$');
          return pattern.test(origin);
        }
        return false;
      });
      
      callback(null, isAllowed);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Device-Id', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id', 'X-RateLimit-Limit', 'X-RateLimit-Remaining'],
  });

  // Register JWT
  await fastify.register(jwt, {
    secret: env.JWT_SECRET,
    sign: {
      algorithm: 'HS256',
    },
    verify: {
      algorithms: ['HS256'],
    },
  });

  // Register cookie
  await fastify.register(cookie, {
    secret: env.JWT_SECRET,
    parseOptions: {
      httpOnly: true,
      secure: !isDevelopment,
      sameSite: 'lax',
    },
  });

  // Rate limiting with exemptions for authenticated sync
  await fastify.register(rateLimit, {
    global: true,
    max: (request: FastifyRequest) => {
      // Higher limits for authenticated users
      if (request.userId) {
        return 1000; // 1000 requests per minute for authenticated users
      }
      return 60; // 60 requests per minute for unauthenticated
    },
    timeWindow: '1 minute',
    keyGenerator: (request: FastifyRequest) => {
      // Use user ID for authenticated requests, IP for others
      return request.userId || request.ip;
    },
    skipOnError: true,
    addHeadersOnExceeding: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
  });

  // Register WebSocket
  await fastify.register(websocket, {
    options: {
      maxPayload: 1048576, // 1MB max message size
      clientTracking: true,
    },
  });

  // Request ID hook
  fastify.addHook('onRequest', async (request) => {
    request.headers['x-request-id'] = request.headers['x-request-id'] || 
      `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  });

  // Authentication decorator - required
  fastify.decorate('authenticate', async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const decoded = await request.jwtVerify<{ userId: string; deviceId: string }>();
      request.userId = decoded.userId;
      request.deviceId = decoded.deviceId;
    } catch (err) {
      reply.status(401).send({
        success: false,
        error: 'Authentication required',
        code: 'UNAUTHORIZED',
      });
      throw err;
    }
  });

  // Authentication decorator - optional (sets user info if available)
  fastify.decorate('authenticateOptional', async (request: FastifyRequest, _reply: FastifyReply) => {
    try {
      const authHeader = request.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const decoded = await request.jwtVerify<{ userId: string; deviceId: string }>();
        request.userId = decoded.userId;
        request.deviceId = decoded.deviceId;
      }
    } catch {
      // Ignore auth errors for optional auth
    }
  });

  // Initialize sync gateway
  const syncGateway = new SyncGateway(fastify);
  fastify.decorate('syncGateway', syncGateway);

  // Health check
  fastify.get('/health', async () => {
    const db = getDatabase();
    let dbStatus = 'ok';
    
    try {
      // Simple query to check DB connection
      await db.query.users.findFirst();
    } catch {
      dbStatus = 'error';
    }
    
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      services: {
        database: dbStatus,
        websocket: syncGateway.getConnectionCount() >= 0 ? 'ok' : 'error',
      },
      connections: {
        websocket: syncGateway.getConnectionCount(),
      },
    };
  });

  // API routes
  await fastify.register(authRoutes, { prefix: '/api/auth' });
  await fastify.register(researchRoutes, { prefix: '/api/research' });
  await fastify.register(syncRoutes, { prefix: '/api/sync' });
  await fastify.register(tabsRoutes, { prefix: '/api/tabs' });

  // WebSocket endpoint for real-time sync
  fastify.register(async (app) => {
    app.get('/ws', { websocket: true }, (connection, request) => {
      // In @fastify/websocket, connection can be the socket itself or have a .socket property
      const socket = (connection as any).socket || connection;
      
      const token = (request.query as Record<string, string>).token;
      
      if (!token) {
        fastify.log.warn('WebSocket connection attempt without token');
        socket.close(4001, 'Missing authentication token');
        return;
      }

      try {
        // Verify token synchronously
        const decoded = fastify.jwt.verify<{ userId: string; deviceId: string }>(token);
        
        if (!decoded || typeof decoded === 'string' || !decoded.userId || !decoded.deviceId) {
          throw new Error('Invalid token payload');
        }
        
        fastify.log.info({ userId: decoded.userId, deviceId: decoded.deviceId }, 'WebSocket authenticated');
        
        // Handle connection with the correct socket reference
        syncGateway.handleConnection(socket, decoded.userId, decoded.deviceId)
          .catch((err: Error) => {
            fastify.log.error({ error: err.message, stack: err.stack }, 'Error in handleConnection');
          });
      } catch (error: unknown) {
        const err = error as Error;
        fastify.log.error({ error: err.message }, 'WebSocket auth failed');
        socket.close(4002, 'Invalid or expired token');
      }
    });
  });

  // Error handler
  fastify.setErrorHandler((error, request, reply) => {
    fastify.log.error({ error, requestId: request.headers['x-request-id'] }, 'Request error');
    
    // Handle validation errors
    if (error.validation) {
      return reply.status(400).send({
        success: false,
        error: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: error.validation,
      });
    }
    
    // Handle JWT errors
    if (error.code === 'FST_JWT_NO_AUTHORIZATION_IN_HEADER' || 
        error.code === 'FST_JWT_AUTHORIZATION_TOKEN_INVALID') {
      return reply.status(401).send({
        success: false,
        error: 'Authentication required',
        code: 'UNAUTHORIZED',
      });
    }
    
    // Handle rate limit errors
    if (error.statusCode === 429) {
      return reply.status(429).send({
        success: false,
        error: 'Too many requests. Please slow down.',
        code: 'RATE_LIMITED',
        retryAfter: error.message,
      });
    }
    
    // Default error response
    const statusCode = error.statusCode || 500;
    return reply.status(statusCode).send({
      success: false,
      error: isDevelopment ? error.message : 'Internal server error',
      code: 'INTERNAL_ERROR',
    });
  });

  // Not found handler
  fastify.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      success: false,
      error: `Route ${request.method} ${request.url} not found`,
      code: 'NOT_FOUND',
    });
  });

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    fastify.log.info({ signal }, 'Shutting down...');
    
    // Close WebSocket connections gracefully
    syncGateway.destroy();
    
    // Close server
    await fastify.close();
    
    fastify.log.info('Shutdown complete');
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return fastify;
}

async function start() {
  try {
    const server = await buildServer();
    
    await server.listen({ 
      port: env.PORT, 
      host: env.HOST,
    });
    
    server.log.info(`
╔══════════════════════════════════════════════════════════════╗
║                    🔒 Lockin API Server                      ║
╠══════════════════════════════════════════════════════════════╣
║  HTTP:      http://${env.HOST}:${env.PORT}                          ║
║  WebSocket: ws://${env.HOST}:${env.PORT}/ws                         ║
║  Docs:      http://${env.HOST}:${env.PORT}/health                   ║
║  Mode:      ${isDevelopment ? 'Development' : 'Production'}                               ║
╚══════════════════════════════════════════════════════════════╝
    `);
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

start();
