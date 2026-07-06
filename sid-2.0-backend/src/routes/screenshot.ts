/**
 * Screenshot API Routes
 * 
 * REST endpoints for screenshot capture and retrieval.
 * Used by Link Cards for visual URL previews.
 * 
 * Endpoints:
 * - POST /api/screenshot - Capture a screenshot of a URL
 * - POST /api/screenshot/batch - Capture screenshots for multiple URLs
 * - GET /api/screenshot/cache-stats - Get cache statistics
 * - DELETE /api/screenshot/cache - Clear screenshot cache
 * 
 * @module routes/screenshot
 */

import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { getScreenshotService, ScreenshotOptions } from '../services/screenshot-service.js';
import { logger } from '../config/logger.js';

// ============= Types =============

interface CaptureRequest {
  url: string;
  options?: Partial<ScreenshotOptions>;
}

interface BatchCaptureRequest {
  urls: string[];
  options?: Partial<ScreenshotOptions>;
}

interface CaptureResponse {
  success: boolean;
  data?: {
    url: string;
    screenshot: string;
    thumbnail: string;
    width: number;
    height: number;
    format: string;
    title: string;
    favicon?: string;
    capturedAt: number;
  };
  error?: {
    code: string;
    message: string;
  };
}

interface BatchCaptureResponse {
  success: boolean;
  results: Map<string, CaptureResponse['data'] | { error: string }>;
  stats: {
    total: number;
    successful: number;
    failed: number;
    durationMs: number;
  };
}

// ============= Route Registration =============

export async function screenshotRoutes(fastify: FastifyInstance): Promise<void> {
  const screenshotService = getScreenshotService();

  /**
   * POST /api/screenshot - Capture a single URL screenshot
   */
  fastify.post<{
    Body: CaptureRequest;
  }>('/api/screenshot', {
    schema: {
      body: {
        type: 'object',
        required: ['url'],
        properties: {
          url: { type: 'string', format: 'uri' },
          options: {
            type: 'object',
            properties: {
              width: { type: 'number', minimum: 100, maximum: 3840 },
              height: { type: 'number', minimum: 100, maximum: 2160 },
              fullPage: { type: 'boolean' },
              thumbnailWidth: { type: 'number', minimum: 50, maximum: 800 },
              thumbnailHeight: { type: 'number', minimum: 50, maximum: 600 },
              timeout: { type: 'number', minimum: 1000, maximum: 120000 },
              waitForNetworkIdle: { type: 'boolean' },
              format: { type: 'string', enum: ['jpeg', 'png', 'webp'] },
              quality: { type: 'number', minimum: 1, maximum: 100 },
            },
          },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            success: { type: 'boolean' },
            data: {
              type: 'object',
              properties: {
                url: { type: 'string' },
                screenshot: { type: 'string' },
                thumbnail: { type: 'string' },
                width: { type: 'number' },
                height: { type: 'number' },
                format: { type: 'string' },
                title: { type: 'string' },
                favicon: { type: 'string' },
                capturedAt: { type: 'number' },
              },
            },
            error: {
              type: 'object',
              properties: {
                code: { type: 'string' },
                message: { type: 'string' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: CaptureRequest }>, reply: FastifyReply): Promise<CaptureResponse> => {
    const { url, options } = request.body;

    logger.info({ url }, 'Screenshot capture request');

    try {
      // Validate URL
      try {
        const parsed = new URL(url);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          return reply.status(400).send({
            success: false,
            error: {
              code: 'INVALID_PROTOCOL',
              message: 'URL must use http or https protocol',
            },
          });
        }
      } catch {
        return reply.status(400).send({
          success: false,
          error: {
            code: 'INVALID_URL',
            message: 'Invalid URL format',
          },
        });
      }

      // Check if service is ready
      if (!screenshotService.isReady()) {
        await screenshotService.initialize();
      }

      // Capture screenshot
      const result = await screenshotService.capture(url, options);

      return {
        success: true,
        data: {
          url: result.url,
          screenshot: result.screenshot,
          thumbnail: result.thumbnail,
          width: result.width,
          height: result.height,
          format: result.format,
          title: result.title,
          favicon: result.favicon,
          capturedAt: result.capturedAt,
        },
      };
    } catch (error: any) {
      logger.error({ error: error.message, url }, 'Screenshot capture failed');

      const statusCode = error.message.includes('timeout') ? 504 : 500;
      
      return reply.status(statusCode).send({
        success: false,
        error: {
          code: error.message.includes('timeout') ? 'CAPTURE_TIMEOUT' : 'CAPTURE_FAILED',
          message: error.message || 'Failed to capture screenshot',
        },
      });
    }
  });

  /**
   * POST /api/screenshot/batch - Capture screenshots for multiple URLs
   */
  fastify.post<{
    Body: BatchCaptureRequest;
  }>('/api/screenshot/batch', {
    schema: {
      body: {
        type: 'object',
        required: ['urls'],
        properties: {
          urls: {
            type: 'array',
            items: { type: 'string', format: 'uri' },
            minItems: 1,
            maxItems: 20, // Limit batch size
          },
          options: {
            type: 'object',
            properties: {
              width: { type: 'number' },
              height: { type: 'number' },
              thumbnailWidth: { type: 'number' },
              thumbnailHeight: { type: 'number' },
              format: { type: 'string', enum: ['jpeg', 'png', 'webp'] },
              quality: { type: 'number' },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest<{ Body: BatchCaptureRequest }>, _reply: FastifyReply): Promise<any> => {
    const { urls, options } = request.body;
    const startTime = Date.now();

    logger.info({ urlCount: urls.length }, 'Batch screenshot capture request');

    try {
      // Check if service is ready
      if (!screenshotService.isReady()) {
        await screenshotService.initialize();
      }

      // Capture all URLs
      const results = await screenshotService.captureBatch(urls, options);

      // Transform results
      const transformedResults: Record<string, any> = {};
      let successful = 0;
      let failed = 0;

      for (const [url, result] of results) {
        if (result instanceof Error) {
          failed++;
          transformedResults[url] = { error: result.message };
        } else {
          successful++;
          transformedResults[url] = {
            screenshot: result.screenshot,
            thumbnail: result.thumbnail,
            width: result.width,
            height: result.height,
            format: result.format,
            title: result.title,
            favicon: result.favicon,
            capturedAt: result.capturedAt,
          };
        }
      }

      return {
        success: true,
        results: transformedResults,
        stats: {
          total: urls.length,
          successful,
          failed,
          durationMs: Date.now() - startTime,
        },
      };
    } catch (error: any) {
      logger.error({ error: error.message }, 'Batch screenshot capture failed');

      return {
        success: false,
        results: {},
        stats: {
          total: urls.length,
          successful: 0,
          failed: urls.length,
          durationMs: Date.now() - startTime,
        },
        error: {
          code: 'BATCH_CAPTURE_FAILED',
          message: error.message,
        },
      };
    }
  });

  /**
   * GET /api/screenshot/cache-stats - Get cache statistics
   */
  fastify.get('/api/screenshot/cache-stats', async (_request: FastifyRequest, _reply: FastifyReply) => {
    const stats = screenshotService.getCacheStats();
    return {
      success: true,
      data: stats,
    };
  });

  /**
   * DELETE /api/screenshot/cache - Clear screenshot cache
   */
  fastify.delete('/api/screenshot/cache', async (_request: FastifyRequest, _reply: FastifyReply) => {
    screenshotService.clearCache();
    return {
      success: true,
      message: 'Screenshot cache cleared',
    };
  });

  /**
   * GET /api/screenshot/health - Check screenshot service health
   */
  fastify.get('/api/screenshot/health', async (_request: FastifyRequest, _reply: FastifyReply) => {
    const isReady = screenshotService.isReady();
    const stats = screenshotService.getCacheStats();

    return {
      success: true,
      data: {
        ready: isReady,
        activeCaptures: stats.activeCaptures,
        queueLength: stats.queueLength,
        cacheSize: stats.size,
        cacheHitRate: stats.hitRate,
      },
    };
  });

  logger.info('Screenshot routes registered');
}

export default screenshotRoutes;
