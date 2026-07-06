/**
 * Sid 2.0 Backend Server
 * 
 * Standalone backend server for Sid 2.0 Voice AI Browser Orchestrator
 * 
 * Features:
 * - Fastify web framework (high performance)
 * - WebSocket support for real-time communication
 * - JWT authentication
 * - OpenAI API integration with dynamic model selection
 * - State shadow management
 * - Tool execution orchestration with 65+ tools
 * - Screenshot service for URL previews
 * - SQLite database for persistence
 * - Multi-source search integration
 * 
 * @module sid-2.0-backend
 */

import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import jwt from '@fastify/jwt';
import cors from '@fastify/cors';
import healthRoute from './routes/health.js';
import authRoutes from './routes/auth.js';
import { screenshotRoutes } from './routes/screenshot.js';
import { WebSocketGateway } from './websocket/gateway.js';
import { initializeScreenshotService, shutdownScreenshotService } from './services/screenshot-service.js';
import { initializeDatabaseService, shutdownDatabaseService } from './services/database-service.js';
import { getOpenAIService } from './services/openai-service.js';
import { getToolNames } from './services/tool-schemas.js';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

// ============= Server Configuration =============

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';
const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production';
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS?.split(',') || ['lockin://', 'http://localhost:5173', 'http://localhost:3000'];
const DB_PATH = process.env.DB_PATH || './data/sid2.db';
const DATA_RETENTION_DAYS = parseInt(process.env.DATA_RETENTION_DAYS || '90', 10);

// ============= Build Server =============

async function buildServer() {
  const isDev = process.env.NODE_ENV === 'development';
  const fastify = Fastify({
    logger: isDev ? {
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'HH:MM:ss.l',
          ignore: 'pid,hostname',
        },
      },
    } : true,
  });

  // ============= Register Plugins =============

  // CORS plugin
  await fastify.register(cors, {
    origin: (origin, cb) => {
      // Allow requests from Lockin Browser and development origins
      if (!origin || ALLOWED_ORIGINS.some(allowed => origin.startsWith(allowed))) {
        cb(null, true);
      } else if (isDev) {
        // In development, allow all origins
        cb(null, true);
      } else {
        cb(new Error('Not allowed by CORS'), false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  });

  // JWT plugin
  await fastify.register(jwt, {
    secret: JWT_SECRET,
    sign: {
      expiresIn: process.env.JWT_EXPIRES_IN || '24h',
    },
  });

  // WebSocket plugin
  await fastify.register(websocket);

  // ============= Initialize Services =============

  // Initialize Database service
  try {
    await initializeDatabaseService({
      path: DB_PATH,
      walMode: true,
      retentionDays: DATA_RETENTION_DAYS,
    });
    fastify.log.info({ path: DB_PATH }, 'Database service initialized');
  } catch (err: any) {
    fastify.log.error({ error: err.message }, 'Database service initialization failed');
    throw err; // Database is required
  }

  // Initialize Screenshot service
  try {
    await initializeScreenshotService();
    fastify.log.info('Screenshot service initialized');
  } catch (err: any) {
    fastify.log.warn({ error: err.message }, 'Screenshot service initialization failed (may need Puppeteer dependencies)');
    // Continue without screenshot service - it's optional
  }

  // Verify OpenAI service
  const openaiService = getOpenAIService();
  if (openaiService.isAvailable()) {
    fastify.log.info('OpenAI service available');
    fastify.log.info({ tools: getToolNames().length }, 'Tool schemas loaded');
  } else {
    fastify.log.warn('OpenAI service not available - check OPENAI_API_KEY');
  }

  // ============= Register Routes =============

  // Health check routes
  await fastify.register(healthRoute, { prefix: '/health' });

  // Auth routes
  await fastify.register(authRoutes, { prefix: '/auth' });

  // Screenshot routes
  await fastify.register(screenshotRoutes);

  // API info endpoint
  fastify.get('/api/info', async () => {
    const openai = getOpenAIService();
    return {
      name: 'Sid 2.0 Backend',
      version: '1.0.0',
      status: 'operational',
      features: {
        openai: openai.isAvailable(),
        tools: getToolNames().length,
        models: openai.getAvailableModels(),
      },
      timestamp: Date.now(),
    };
  });

  // Tools list endpoint
  fastify.get('/api/tools', async () => {
    return {
      tools: getToolNames(),
      count: getToolNames().length,
      categories: {
        tab: 15,
        navigation: 10,
        browser: 15,
        research: 10,
        session: 3,
        utility: 4,
      },
    };
  });

  // ============= WebSocket Gateway =============

  const wsGateway = new WebSocketGateway(fastify);

  // Register WebSocket endpoint
  await fastify.register(async function (fastifyInstance) {
    fastifyInstance.get('/ws', { websocket: true }, (connection, request) => {
      const socket = (connection as any).socket || connection;
      const token = (request.query as Record<string, string>).token;

      if (!token) {
        fastify.log.warn('WebSocket connection attempt without token');
        socket.close(4001, 'Missing authentication token');
        return;
      }

      try {
        // Verify JWT token
        fastify.jwt.verify(token, (err, decoded) => {
          if (err) {
            fastify.log.error({ error: err.message }, 'WebSocket auth failed');
            socket.close(4002, 'Invalid or expired token');
            return;
          }

          const payload = decoded as { userId?: string; deviceId?: string };
          
          if (!payload || typeof payload === 'string' || !payload.userId || !payload.deviceId) {
            fastify.log.error('Invalid token payload');
            socket.close(4002, 'Invalid token payload');
            return;
          }

          // Handle connection
          wsGateway.handleConnection(socket, payload.userId, payload.deviceId)
            .catch((connectionErr: Error) => {
              fastify.log.error({ error: connectionErr.message }, 'Error in handleConnection');
            });
        });
      } catch (authError: any) {
        fastify.log.error({ error: authError.message }, 'WebSocket auth error');
        socket.close(4002, 'Authentication error');
      }
    });
  });

  // ============= Graceful Shutdown Handler =============

  fastify.addHook('onClose', async () => {
    fastify.log.info('Cleaning up services...');
    await shutdownScreenshotService();
    await shutdownDatabaseService();
    fastify.log.info('Cleanup complete');
  });

  return fastify;
}

// ============= Start Server =============

async function start() {
  try {
    const server = await buildServer();
    
    await server.listen({ port: PORT, host: HOST });
    
    console.log('\n' + '='.repeat(60));
    console.log('  🚀 Sid 2.0 Backend Server Started');
    console.log('='.repeat(60));
    console.log(`  ► HTTP:      http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
    console.log(`  ► WebSocket: ws://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/ws`);
    console.log(`  ► Health:    http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/health/ready`);
    console.log(`  ► API Info:  http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/api/info`);
    console.log('='.repeat(60) + '\n');
  } catch (err: any) {
    console.error('Error starting server:', err);
    process.exit(1);
  }
}

// ============= Process Signal Handlers =============

process.on('SIGINT', async () => {
  console.log('\nReceived SIGINT, shutting down gracefully...');
  await shutdownScreenshotService();
  await shutdownDatabaseService();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\nReceived SIGTERM, shutting down gracefully...');
  await shutdownScreenshotService();
  await shutdownDatabaseService();
  process.exit(0);
});

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

// Start the server
start();
