/**
 * Health Check Route
 * 
 * Provides health check endpoint for monitoring and load balancers.
 * Includes real health checks for external services.
 */

import { FastifyPluginAsync } from 'fastify';
import { getOpenAIService } from '../services/openai-service.js';
import { getScreenshotService } from '../services/screenshot-service.js';

interface HealthCheck {
  status: 'ok' | 'degraded' | 'error';
  latency?: number;
  message?: string;
}

interface ReadinessResponse {
  status: 'ready' | 'not_ready';
  checks: {
    openai: HealthCheck;
    screenshot: HealthCheck;
    memory: HealthCheck;
  };
  timestamp: string;
}

/**
 * Check OpenAI API health by making a minimal API call
 */
async function checkOpenAI(): Promise<HealthCheck> {
  const openaiService = getOpenAIService();
  
  if (!openaiService.isAvailable()) {
    return {
      status: 'error',
      message: 'OpenAI API key not configured',
    };
  }

  const startTime = Date.now();
  
  try {
    // Make a minimal API call to verify connectivity
    await openaiService.createChatCompletion({
      model: 'gpt-4o-mini',
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
      temperature: 0,
    });
    
    return {
      status: 'ok',
      latency: Date.now() - startTime,
    };
  } catch (error: any) {
    // Check for rate limiting or temporary errors
    if (error.status === 429) {
      return {
        status: 'degraded',
        latency: Date.now() - startTime,
        message: 'Rate limited',
      };
    }
    
    return {
      status: 'error',
      latency: Date.now() - startTime,
      message: error.message || 'Unknown error',
    };
  }
}

/**
 * Check screenshot service health
 */
function checkScreenshotService(): HealthCheck {
  try {
    const screenshotService = getScreenshotService();
    const stats = screenshotService.getCacheStats();
    
    if (!screenshotService.isReady()) {
      return {
        status: 'degraded',
        message: 'Browser not initialized',
      };
    }
    
    // Check if there's a backlog
    if (stats.queueLength > 10) {
      return {
        status: 'degraded',
        message: `Queue backlog: ${stats.queueLength} items`,
      };
    }
    
    return {
      status: 'ok',
      message: `Cache: ${stats.size}/${stats.maxSize}, Hit rate: ${stats.hitRate}%`,
    };
  } catch (error: any) {
    return {
      status: 'error',
      message: error.message || 'Unknown error',
    };
  }
}

/**
 * Check memory usage
 */
function checkMemory(): HealthCheck {
  const usage = process.memoryUsage();
  const heapUsedMB = Math.round(usage.heapUsed / 1024 / 1024);
  const heapTotalMB = Math.round(usage.heapTotal / 1024 / 1024);
  const usagePercent = Math.round((usage.heapUsed / usage.heapTotal) * 100);
  
  // Warning at 80%, error at 95%
  if (usagePercent > 95) {
    return {
      status: 'error',
      message: `High memory: ${heapUsedMB}MB/${heapTotalMB}MB (${usagePercent}%)`,
    };
  }
  
  if (usagePercent > 80) {
    return {
      status: 'degraded',
      message: `Elevated memory: ${heapUsedMB}MB/${heapTotalMB}MB (${usagePercent}%)`,
    };
  }
  
  return {
    status: 'ok',
    message: `${heapUsedMB}MB/${heapTotalMB}MB (${usagePercent}%)`,
  };
}

const healthRoute: FastifyPluginAsync = async (fastify) => {
  // Basic health check - always returns ok if server is running
  fastify.get('/', async (_request, _reply) => {
    return {
      status: 'ok',
      service: 'Sid 2.0 Backend',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    };
  });

  // Readiness check - verifies all dependencies are available
  fastify.get('/ready', async (_request, reply) => {
    const [openaiCheck, screenshotCheck, memoryCheck] = await Promise.all([
      checkOpenAI(),
      Promise.resolve(checkScreenshotService()),
      Promise.resolve(checkMemory()),
    ]);

    const checks = {
      openai: openaiCheck,
      screenshot: screenshotCheck,
      memory: memoryCheck,
    };

    // Determine overall status
    const hasError = Object.values(checks).some(c => c.status === 'error');
    const hasDegraded = Object.values(checks).some(c => c.status === 'degraded');
    
    const response: ReadinessResponse = {
      status: hasError ? 'not_ready' : 'ready',
      checks,
      timestamp: new Date().toISOString(),
    };

    // Return 503 if not ready
    if (hasError) {
      reply.code(503);
    } else if (hasDegraded) {
      // Still ready but with warnings
      response.status = 'ready';
    }

    return response;
  });

  // Liveness check - just return ok if process is running
  fastify.get('/live', async (_request, _reply) => {
    return { 
      status: 'alive',
      pid: process.pid,
      uptime: process.uptime(),
    };
  });

  // Detailed stats endpoint
  fastify.get('/stats', async (_request, _reply) => {
    const screenshotService = getScreenshotService();
    const memUsage = process.memoryUsage();
    
    return {
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      memory: {
        heapUsed: Math.round(memUsage.heapUsed / 1024 / 1024),
        heapTotal: Math.round(memUsage.heapTotal / 1024 / 1024),
        external: Math.round(memUsage.external / 1024 / 1024),
        rss: Math.round(memUsage.rss / 1024 / 1024),
      },
      screenshot: screenshotService.getCacheStats(),
    };
  });
};

export default healthRoute;


