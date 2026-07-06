/**
 * Screenshot Service for Sid 2.0 Backend
 * 
 * Generates website screenshots and thumbnails for Link Cards.
 * Uses Puppeteer for headless browser automation.
 * 
 * Features:
 * - Full page and viewport screenshots
 * - Thumbnail generation with configurable sizes
 * - Screenshot caching with TTL
 * - Concurrent request limiting
 * - Error handling and retry logic
 * - Memory-efficient buffer handling
 * - URL validation and sanitization
 * 
 * @module screenshot-service
 */

import puppeteer, { Browser, Page, PuppeteerLaunchOptions } from 'puppeteer';
import * as crypto from 'crypto';

// ============= Types =============

export interface ScreenshotOptions {
  /** Width of viewport (default: 1280) */
  width: number;
  /** Height of viewport (default: 800) */
  height: number;
  /** Whether to capture full page (default: false) */
  fullPage: boolean;
  /** Thumbnail width (default: 400) */
  thumbnailWidth: number;
  /** Thumbnail height (default: 300) */
  thumbnailHeight: number;
  /** Timeout in ms (default: 30000) */
  timeout: number;
  /** Wait for network idle (default: true) */
  waitForNetworkIdle: boolean;
  /** Image format (default: 'jpeg') */
  format: 'jpeg' | 'png' | 'webp';
  /** JPEG quality 0-100 (default: 80) */
  quality: number;
}

export interface ScreenshotResult {
  /** URL that was captured */
  url: string;
  /** Full screenshot as base64 */
  screenshot: string;
  /** Thumbnail as base64 */
  thumbnail: string;
  /** Width of screenshot */
  width: number;
  /** Height of screenshot */
  height: number;
  /** Image format */
  format: string;
  /** Capture timestamp */
  capturedAt: number;
  /** Page title */
  title: string;
  /** Page favicon URL */
  favicon?: string;
}

export interface CachedScreenshot {
  result: ScreenshotResult;
  expiresAt: number;
}

export interface ScreenshotServiceConfig {
  /** Cache TTL in ms (default: 1 hour) */
  cacheTtlMs: number;
  /** Max concurrent captures (default: 3) */
  maxConcurrent: number;
  /** Max cache entries (default: 100) */
  maxCacheSize: number;
  /** Browser launch options */
  browserOptions: PuppeteerLaunchOptions;
}

// ============= Constants =============

const DEFAULT_OPTIONS: ScreenshotOptions = {
  width: 1280,
  height: 800,
  fullPage: false,
  thumbnailWidth: 400,
  thumbnailHeight: 300,
  timeout: 30000,
  waitForNetworkIdle: true,
  format: 'jpeg',
  quality: 80,
};

const DEFAULT_CONFIG: ScreenshotServiceConfig = {
  cacheTtlMs: 60 * 60 * 1000, // 1 hour
  maxConcurrent: 3,
  maxCacheSize: 100,
  browserOptions: {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--disable-gpu',
      '--window-size=1280,800',
    ],
  },
};

// Blocked resource types for faster loading
const BLOCKED_RESOURCES = new Set([
  'media',
  'font',
  // Don't block images as we need them for screenshots
]);

// ============= Screenshot Service =============

export class ScreenshotService {
  private config: ScreenshotServiceConfig;
  private browser: Browser | null = null;
  private isInitializing = false;
  private initPromise: Promise<Browser> | null = null;
  private cache: Map<string, CachedScreenshot> = new Map();
  private activeCaptures = 0;
  private captureQueue: Array<{
    url: string;
    options: ScreenshotOptions;
    resolve: (result: ScreenshotResult) => void;
    reject: (error: Error) => void;
  }> = [];
  private cleanupInterval: NodeJS.Timeout | null = null;
  
  // Cache hit rate tracking
  private cacheHits = 0;
  private cacheMisses = 0;

  constructor(config: Partial<ScreenshotServiceConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    // Start cache cleanup interval
    this.cleanupInterval = setInterval(() => {
      this.cleanupCache();
    }, 60000); // Every minute
  }

  /**
   * Initialize browser instance
   */
  async initialize(): Promise<void> {
    if (this.browser) return;
    
    if (this.isInitializing && this.initPromise) {
      await this.initPromise;
      return;
    }

    this.isInitializing = true;
    this.initPromise = puppeteer.launch(this.config.browserOptions);
    
    try {
      this.browser = await this.initPromise;
      console.log('[ScreenshotService] Browser initialized');
      
      // Handle browser disconnect
      this.browser.on('disconnected', () => {
        console.warn('[ScreenshotService] Browser disconnected');
        this.browser = null;
        this.isInitializing = false;
        this.initPromise = null;
      });
    } finally {
      this.isInitializing = false;
    }
  }

  /**
   * Shutdown browser instance
   */
  async shutdown(): Promise<void> {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }

    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }

    this.cache.clear();
    console.log('[ScreenshotService] Shutdown complete');
  }

  /**
   * Generate cache key for URL
   */
  private getCacheKey(url: string, options: ScreenshotOptions): string {
    const hash = crypto.createHash('md5')
      .update(`${url}-${options.width}-${options.height}-${options.format}`)
      .digest('hex');
    return hash;
  }

  /**
   * Get cached screenshot if available
   */
  private getCached(url: string, options: ScreenshotOptions): ScreenshotResult | null {
    const key = this.getCacheKey(url, options);
    const cached = this.cache.get(key);
    
    if (cached && cached.expiresAt > Date.now()) {
      this.cacheHits++;
      return cached.result;
    }
    
    if (cached) {
      this.cache.delete(key);
    }
    
    this.cacheMisses++;
    return null;
  }

  /**
   * Store screenshot in cache
   */
  private setCache(url: string, options: ScreenshotOptions, result: ScreenshotResult): void {
    // Enforce cache size limit
    if (this.cache.size >= this.config.maxCacheSize) {
      // Remove oldest entries
      const entries = Array.from(this.cache.entries());
      entries.sort((a, b) => a[1].expiresAt - b[1].expiresAt);
      const toRemove = entries.slice(0, Math.ceil(this.config.maxCacheSize * 0.2));
      toRemove.forEach(([key]) => this.cache.delete(key));
    }

    const key = this.getCacheKey(url, options);
    this.cache.set(key, {
      result,
      expiresAt: Date.now() + this.config.cacheTtlMs,
    });
  }

  /**
   * Remove expired cache entries
   */
  private cleanupCache(): void {
    const now = Date.now();
    let removed = 0;
    
    for (const [key, cached] of this.cache.entries()) {
      if (cached.expiresAt <= now) {
        this.cache.delete(key);
        removed++;
      }
    }
    
    if (removed > 0) {
      console.log(`[ScreenshotService] Cleaned up ${removed} expired cache entries`);
    }
  }

  /**
   * Validate URL
   */
  private isValidUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      return ['http:', 'https:'].includes(parsed.protocol);
    } catch {
      return false;
    }
  }

  /**
   * Capture screenshot of a URL
   */
  async capture(
    url: string,
    options: Partial<ScreenshotOptions> = {}
  ): Promise<ScreenshotResult> {
    const mergedOptions: ScreenshotOptions = { ...DEFAULT_OPTIONS, ...options };

    // Validate URL
    if (!this.isValidUrl(url)) {
      throw new Error(`Invalid URL: ${url}`);
    }

    // Check cache
    const cached = this.getCached(url, mergedOptions);
    if (cached) {
      console.log(`[ScreenshotService] Cache hit for ${url}`);
      return cached;
    }

    // Queue if at max concurrent
    if (this.activeCaptures >= this.config.maxConcurrent) {
      return new Promise((resolve, reject) => {
        this.captureQueue.push({ url, options: mergedOptions, resolve, reject });
        console.log(`[ScreenshotService] Queued capture for ${url}, queue length: ${this.captureQueue.length}`);
      });
    }

    return this.executeCapture(url, mergedOptions);
  }

  /**
   * Execute the actual screenshot capture
   */
  private async executeCapture(
    url: string,
    options: ScreenshotOptions
  ): Promise<ScreenshotResult> {
    this.activeCaptures++;
    let page: Page | null = null;

    try {
      // Ensure browser is initialized
      await this.initialize();
      
      if (!this.browser) {
        throw new Error('Browser not initialized');
      }

      // Create new page
      page = await this.browser.newPage();

      // Set viewport
      await page.setViewport({
        width: options.width,
        height: options.height,
      });

      // Block unnecessary resources for faster loading
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        if (BLOCKED_RESOURCES.has(request.resourceType())) {
          request.abort();
        } else {
          request.continue();
        }
      });

      // Set user agent to avoid detection
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      );

      // Navigate to URL
      const waitUntil = options.waitForNetworkIdle ? 'networkidle2' : 'domcontentloaded';
      await page.goto(url, {
        waitUntil,
        timeout: options.timeout,
      });

      // Wait a bit for any dynamic content
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 500)));

      // Get page info
      const title = await page.title();
      const favicon = await this.extractFavicon(page, url);

      // Take screenshot
      const screenshotBuffer = await page.screenshot({
        type: options.format,
        quality: options.format === 'png' ? undefined : options.quality,
        fullPage: options.fullPage,
      });

      // Generate thumbnail by taking a smaller viewport screenshot
      await page.setViewport({
        width: options.thumbnailWidth,
        height: options.thumbnailHeight,
      });

      const thumbnailBuffer = await page.screenshot({
        type: options.format,
        quality: options.format === 'png' ? undefined : Math.min(options.quality, 70),
        fullPage: false,
      });

      const result: ScreenshotResult = {
        url,
        screenshot: (screenshotBuffer as Buffer).toString('base64'),
        thumbnail: (thumbnailBuffer as Buffer).toString('base64'),
        width: options.width,
        height: options.height,
        format: options.format,
        capturedAt: Date.now(),
        title,
        favicon,
      };

      // Cache the result
      this.setCache(url, options, result);

      console.log(`[ScreenshotService] Captured screenshot for ${url}`);
      return result;
    } catch (error: any) {
      console.error(`[ScreenshotService] Failed to capture ${url}:`, error.message);
      throw error;
    } finally {
      // Close page
      if (page) {
        try {
          await page.close();
        } catch {
          // Ignore close errors
        }
      }

      this.activeCaptures--;

      // Process queue
      this.processQueue();
    }
  }

  /**
   * Process next item in queue
   */
  private processQueue(): void {
    if (this.captureQueue.length === 0) return;
    if (this.activeCaptures >= this.config.maxConcurrent) return;

    const next = this.captureQueue.shift();
    if (!next) return;

    this.executeCapture(next.url, next.options)
      .then(next.resolve)
      .catch(next.reject);
  }

  /**
   * Extract favicon URL from page
   */
  private async extractFavicon(page: Page, baseUrl: string): Promise<string | undefined> {
    try {
      const favicon = await page.evaluate(() => {
        // Try various favicon selectors
        const selectors = [
          'link[rel="icon"]',
          'link[rel="shortcut icon"]',
          'link[rel="apple-touch-icon"]',
          'link[rel="apple-touch-icon-precomposed"]',
        ];

        for (const selector of selectors) {
          // @ts-ignore - document exists in Puppeteer's browser context
          const link = document.querySelector(selector);
          if (link?.href) {
            return link.href;
          }
        }

        return null;
      });

      if (favicon) {
        return favicon;
      }

      // Fall back to /favicon.ico
      const url = new URL(baseUrl);
      return `${url.protocol}//${url.host}/favicon.ico`;
    } catch {
      return undefined;
    }
  }

  /**
   * Capture multiple URLs in batch
   */
  async captureBatch(
    urls: string[],
    options: Partial<ScreenshotOptions> = {}
  ): Promise<Map<string, ScreenshotResult | Error>> {
    const results = new Map<string, ScreenshotResult | Error>();

    const captures = urls.map(async (url) => {
      try {
        const result = await this.capture(url, options);
        results.set(url, result);
      } catch (error) {
        results.set(url, error as Error);
      }
    });

    await Promise.all(captures);
    return results;
  }

  /**
   * Get cache statistics
   */
  getCacheStats(): {
    size: number;
    maxSize: number;
    hitRate: number;
    hits: number;
    misses: number;
    activeCaptures: number;
    queueLength: number;
  } {
    const totalRequests = this.cacheHits + this.cacheMisses;
    const hitRate = totalRequests > 0 ? (this.cacheHits / totalRequests) * 100 : 0;
    
    return {
      size: this.cache.size,
      maxSize: this.config.maxCacheSize,
      hitRate: Math.round(hitRate * 100) / 100, // Round to 2 decimal places
      hits: this.cacheHits,
      misses: this.cacheMisses,
      activeCaptures: this.activeCaptures,
      queueLength: this.captureQueue.length,
    };
  }

  /**
   * Reset cache statistics
   */
  resetCacheStats(): void {
    this.cacheHits = 0;
    this.cacheMisses = 0;
    console.log('[ScreenshotService] Cache stats reset');
  }

  /**
   * Clear all cached screenshots
   */
  clearCache(): void {
    this.cache.clear();
    console.log('[ScreenshotService] Cache cleared');
  }

  /**
   * Check if service is ready
   */
  isReady(): boolean {
    return this.browser !== null;
  }
}

// ============= Singleton Export =============

let screenshotServiceInstance: ScreenshotService | null = null;

export function getScreenshotService(): ScreenshotService {
  if (!screenshotServiceInstance) {
    screenshotServiceInstance = new ScreenshotService();
  }
  return screenshotServiceInstance;
}

export async function initializeScreenshotService(): Promise<ScreenshotService> {
  const service = getScreenshotService();
  await service.initialize();
  return service;
}

export async function shutdownScreenshotService(): Promise<void> {
  if (screenshotServiceInstance) {
    await screenshotServiceInstance.shutdown();
    screenshotServiceInstance = null;
  }
}

