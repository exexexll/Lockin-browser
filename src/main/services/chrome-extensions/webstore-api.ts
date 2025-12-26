/**
 * Chrome Web Store API Service
 * Fetches extension metadata, ratings, and details from Chrome Web Store
 * 
 * Advanced Anti-Rate-Limiting Features:
 * - Request queuing with intelligent delays
 * - Exponential backoff on failures
 * - Rotating user agents
 * - Persistent disk caching
 * - Request deduplication
 * - Staggered batch fetching
 * - Circuit breaker pattern
 */

import * as cheerio from 'cheerio';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';

export interface WebStoreExtension {
  id: string;
  name: string;
  shortName?: string;
  description: string;
  version: string;
  author: string;
  authorUrl?: string;
  iconUrl: string;
  largeIconUrl?: string;
  screenshotUrls?: string[];
  rating: number;
  ratingCount: number;
  userCount: string;
  userCountNumber: number;
  category: string;
  categorySlug: string;
  lastUpdated?: string;
  size?: string;
  languages?: string[];
  permissions?: string[];
  offeredBy: string;
  websiteUrl?: string;
  privacyPolicyUrl?: string;
  isFeatured?: boolean;
  manifestVersion?: number;
  webStoreUrl: string;
}

export interface WebStoreSearchResult {
  extensions: WebStoreExtension[];
  totalCount: number;
  hasMore: boolean;
}

export interface WebStoreCategory {
  name: string;
  slug: string;
  iconUrl?: string;
}

// Rotating User Agents - appear as different browsers/devices
const USER_AGENTS = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:121.0) Gecko/20100101 Firefox/121.0',
];

// For backwards compatibility
const USER_AGENT = USER_AGENTS[0];

// Common extension categories
export const WEBSTORE_CATEGORIES: WebStoreCategory[] = [
  { name: 'Productivity', slug: 'ext/7-productivity' },
  { name: 'Developer Tools', slug: 'ext/11-web-development' },
  { name: 'Shopping', slug: 'ext/12-shopping' },
  { name: 'Social & Communication', slug: 'ext/1-communication' },
  { name: 'News & Weather', slug: 'ext/6-news' },
  { name: 'Search Tools', slug: 'ext/38-search-tools' },
  { name: 'Accessibility', slug: 'ext/22-accessibility' },
  { name: 'Fun', slug: 'ext/14-fun' },
  { name: 'Photos', slug: 'ext/28-photos' },
  { name: 'Sports', slug: 'ext/8-sports' },
];

// Popular/recommended extensions for quick access
export const POPULAR_EXTENSIONS = [
  'cjpalhdlnbpafiamejdnhcphjbkeiagm', // uBlock Origin
  'eimadpbcbfnmbkopoojfekhnkhdbieeh', // Dark Reader
  'nngceckbapebfimnlniiiahkandclblb', // Bitwarden
  'hdokiejnpimakedhajhdlcegeplioahd', // LastPass
  'fmkadmapgofadopljbjfkapdkoienihi', // React Developer Tools
  'lmhkpmbekcpmknklioeibfkpmmfibljd', // Redux DevTools
  'bmnlcjabgnpnenekpadlanbbkooimhnj', // Honey
  'gighmmpiobklfepjocnamgkkbiglidom', // AdBlock
  'gcbommkclmclpchllfjekcdonpmejbdp', // HTTPS Everywhere
  'pkehgijcmpdhfbdbbnkijodmdjhbjlgp', // Privacy Badger
  'aapbdbdomjkkjkaonfhkkikfgjllcleb', // Google Translate
  'efaidnbmnnnibpcajpcglclefindmkaj', // Adobe Acrobat
  'jnkmfdileelhofjcijamephohjechhna', // Tampermonkey
  'chphlpgkkbolifaimnlloiipkdnihall', // OneTab
  'ghbmnnjooekpmoecnnnilnnbdlolhkhi', // Google Docs Offline
];

// Extension ID regex - uses base16 a-p encoding, but accept a-z for edge cases
const EXTENSION_ID_REGEX = /^[a-z]{32}$/;

// Circuit breaker states
type CircuitState = 'closed' | 'open' | 'half-open';

interface RequestQueueItem {
  url: string;
  resolve: (value: Response | null) => void;
  reject: (error: Error) => void;
  retries: number;
  priority: number;
}

interface DiskCache {
  version: number;
  entries: Record<string, { data: WebStoreExtension; timestamp: number }>;
}

export class WebStoreApi {
  // Memory cache
  private cache: Map<string, { data: WebStoreExtension; timestamp: number }> = new Map();
  private cacheTimeout = 60 * 60 * 1000; // 1 hour (extended for rate limit protection)
  private diskCacheTimeout = 24 * 60 * 60 * 1000; // 24 hours for disk cache
  private requestTimeout = 20000; // 20 seconds
  private maxCacheSize = 500;
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;

  // Anti-rate-limiting: Request queue
  private requestQueue: RequestQueueItem[] = [];
  private isProcessingQueue = false;
  private minRequestDelay = 100; // Reduced: 100ms between requests for speed
  private maxRequestDelay = 300; // Reduced: 300ms max delay
  private lastRequestTime = 0;

  // Anti-rate-limiting: Exponential backoff
  private consecutiveFailures = 0;
  private maxRetries = 3;
  private baseBackoffDelay = 1000; // 1 second
  private maxBackoffDelay = 30000; // 30 seconds

  // Anti-rate-limiting: Circuit breaker
  private circuitState: CircuitState = 'closed';
  private circuitFailureThreshold = 5;
  private circuitResetTimeout = 60000; // 1 minute
  private circuitLastFailure = 0;
  private circuitFailureCount = 0;

  // Anti-rate-limiting: Request deduplication
  private pendingRequests: Map<string, Promise<WebStoreExtension | null>> = new Map();

  // Anti-rate-limiting: User agent rotation
  private userAgentIndex = 0;

  // Disk cache path
  private diskCachePath: string;

  constructor() {
    // Initialize disk cache path
    try {
      const userDataPath = app.getPath('userData');
      this.diskCachePath = path.join(userDataPath, 'webstore-cache.json');
      this.loadDiskCache();
    } catch (e) {
      // App not ready yet, will use memory cache only
      this.diskCachePath = '';
    }

    // Start cache cleanup interval
    this.cleanupInterval = setInterval(() => this.cleanupCache(), 5 * 60 * 1000);

    // Start queue processor
    this.startQueueProcessor();
  }

  /**
   * Get rotating user agent
   */
  private getNextUserAgent(): string {
    const ua = USER_AGENTS[this.userAgentIndex];
    this.userAgentIndex = (this.userAgentIndex + 1) % USER_AGENTS.length;
    return ua;
  }

  /**
   * Calculate random delay with jitter
   */
  private getRandomDelay(): number {
    const jitter = Math.random() * (this.maxRequestDelay - this.minRequestDelay);
    return this.minRequestDelay + jitter;
  }

  /**
   * Calculate exponential backoff delay
   */
  private getBackoffDelay(): number {
    const delay = this.baseBackoffDelay * Math.pow(2, this.consecutiveFailures);
    return Math.min(delay, this.maxBackoffDelay);
  }

  /**
   * Check circuit breaker state
   */
  private checkCircuitBreaker(): boolean {
    if (this.circuitState === 'closed') {
      return true; // Allow request
    }

    if (this.circuitState === 'open') {
      // Check if enough time has passed to try again
      if (Date.now() - this.circuitLastFailure > this.circuitResetTimeout) {
        console.log('[WebStoreApi] Circuit breaker: half-open, testing...');
        this.circuitState = 'half-open';
        return true;
      }
      return false; // Block request
    }

    // half-open state - allow request to test
    return true;
  }

  /**
   * Record circuit breaker success
   */
  private recordSuccess(): void {
    this.consecutiveFailures = 0;
    if (this.circuitState === 'half-open') {
      console.log('[WebStoreApi] Circuit breaker: closed (recovered)');
      this.circuitState = 'closed';
      this.circuitFailureCount = 0;
    }
  }

  /**
   * Record circuit breaker failure
   */
  private recordFailure(): void {
    this.consecutiveFailures++;
    this.circuitFailureCount++;
    this.circuitLastFailure = Date.now();

    if (this.circuitState === 'half-open') {
      console.log('[WebStoreApi] Circuit breaker: open (test failed)');
      this.circuitState = 'open';
    } else if (this.circuitFailureCount >= this.circuitFailureThreshold) {
      console.log('[WebStoreApi] Circuit breaker: open (threshold reached)');
      this.circuitState = 'open';
    }
  }

  /**
   * Load cache from disk
   */
  private loadDiskCache(): void {
    try {
      if (this.diskCachePath && fs.existsSync(this.diskCachePath)) {
        const data = fs.readFileSync(this.diskCachePath, 'utf-8');
        const diskCache: DiskCache = JSON.parse(data);
        
        if (diskCache.version === 1) {
          const now = Date.now();
          let loadedCount = 0;
          
          for (const [id, entry] of Object.entries(diskCache.entries)) {
            // Only load entries that haven't expired from disk cache
            if (now - entry.timestamp < this.diskCacheTimeout) {
              this.cache.set(id, entry);
              loadedCount++;
            }
          }
          
          if (loadedCount > 0) {
            console.log(`[WebStoreApi] Loaded ${loadedCount} entries from disk cache`);
          }
        }
      }
    } catch (e) {
      console.warn('[WebStoreApi] Failed to load disk cache:', e);
    }
  }

  /**
   * Save cache to disk
   */
  private saveDiskCache(): void {
    try {
      if (!this.diskCachePath) return;

      const diskCache: DiskCache = {
        version: 1,
        entries: Object.fromEntries(this.cache.entries()),
      };

      fs.writeFileSync(this.diskCachePath, JSON.stringify(diskCache), 'utf-8');
    } catch (e) {
      console.warn('[WebStoreApi] Failed to save disk cache:', e);
    }
  }

  /**
   * Clean up expired cache entries
   */
  private cleanupCache(): void {
    const now = Date.now();
    let deletedCount = 0;
    
    for (const [key, value] of this.cache.entries()) {
      if (now - value.timestamp > this.cacheTimeout) {
        this.cache.delete(key);
        deletedCount++;
      }
    }
    
    // If still over max size, remove oldest entries
    if (this.cache.size > this.maxCacheSize) {
      const entries = Array.from(this.cache.entries())
        .sort((a, b) => a[1].timestamp - b[1].timestamp);
      
      const toDelete = entries.slice(0, entries.length - this.maxCacheSize);
      for (const [key] of toDelete) {
        this.cache.delete(key);
        deletedCount++;
      }
    }
    
    if (deletedCount > 0) {
      console.log(`[WebStoreApi] Cache cleanup: removed ${deletedCount} entries`);
      this.saveDiskCache();
    }
  }

  /**
   * Start the request queue processor
   */
  private startQueueProcessor(): void {
    setInterval(() => this.processQueue(), 100);
  }

  /**
   * Add request to queue
   */
  private queueRequest(url: string, priority: number = 0): Promise<Response | null> {
    return new Promise((resolve, reject) => {
      this.requestQueue.push({ url, resolve, reject, retries: 0, priority });
      // Sort by priority (higher first)
      this.requestQueue.sort((a, b) => b.priority - a.priority);
    });
  }

  /**
   * Process request queue with rate limiting
   */
  private async processQueue(): Promise<void> {
    if (this.isProcessingQueue || this.requestQueue.length === 0) return;
    
    // Check circuit breaker
    if (!this.checkCircuitBreaker()) {
      return;
    }

    this.isProcessingQueue = true;

    try {
      const item = this.requestQueue.shift();
      if (!item) {
        this.isProcessingQueue = false;
        return;
      }

      // Enforce minimum delay between requests
      const timeSinceLastRequest = Date.now() - this.lastRequestTime;
      const requiredDelay = this.getRandomDelay();
      
      if (timeSinceLastRequest < requiredDelay) {
        await this.sleep(requiredDelay - timeSinceLastRequest);
      }

      // Add backoff delay if we've had failures
      if (this.consecutiveFailures > 0) {
        const backoffDelay = this.getBackoffDelay();
        console.log(`[WebStoreApi] Backoff delay: ${backoffDelay}ms (failures: ${this.consecutiveFailures})`);
        await this.sleep(backoffDelay);
      }

      this.lastRequestTime = Date.now();

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.requestTimeout);

        const response = await fetch(item.url, {
          signal: controller.signal,
          headers: {
            'User-Agent': this.getNextUserAgent(),
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
            'Accept-Encoding': 'gzip, deflate, br',
            'Cache-Control': 'no-cache',
            'Pragma': 'no-cache',
            'Sec-Fetch-Dest': 'document',
            'Sec-Fetch-Mode': 'navigate',
            'Sec-Fetch-Site': 'none',
            'Sec-Fetch-User': '?1',
            'Upgrade-Insecure-Requests': '1',
          },
        });

        clearTimeout(timeoutId);

        if (response.ok) {
          this.recordSuccess();
          item.resolve(response);
        } else if (response.status === 429) {
          // Rate limited - retry with longer delay
          console.warn(`[WebStoreApi] Rate limited (429), retrying with backoff...`);
          this.recordFailure();
          
          if (item.retries < this.maxRetries) {
            item.retries++;
            this.requestQueue.unshift(item); // Add back to front of queue
          } else {
            item.resolve(null);
          }
        } else {
          console.error(`[WebStoreApi] HTTP ${response.status} for ${item.url}`);
          item.resolve(null);
        }
      } catch (error: any) {
        if (error.name === 'AbortError') {
          console.warn(`[WebStoreApi] Request timeout for ${item.url}`);
        } else {
          console.error(`[WebStoreApi] Request error:`, error.message);
        }
        
        this.recordFailure();
        
        if (item.retries < this.maxRetries) {
          item.retries++;
          this.requestQueue.push(item); // Add back to queue
        } else {
          item.resolve(null);
        }
      }
    } finally {
      this.isProcessingQueue = false;
    }
  }

  /**
   * Sleep helper
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Destroy the API instance and clean up
   */
  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.saveDiskCache();
    this.cache.clear();
    this.pendingRequests.clear();
  }

  /**
   * Fetch extension details from Chrome Web Store
   * Uses request deduplication, caching, and rate limiting
   */
  async getExtensionDetails(extensionId: string): Promise<WebStoreExtension | null> {
    // Check memory cache first
    const cached = this.cache.get(extensionId);
    if (cached && Date.now() - cached.timestamp < this.cacheTimeout) {
      return cached.data;
    }

    // Validate extension ID
    if (!EXTENSION_ID_REGEX.test(extensionId)) {
      console.error(`[WebStoreApi] Invalid extension ID: ${extensionId}`);
      return null;
    }

    // Request deduplication - if already fetching this ID, return the pending promise
    const pending = this.pendingRequests.get(extensionId);
    if (pending) {
      console.log(`[WebStoreApi] Deduplicating request for ${extensionId}`);
      return pending;
    }

    // Check circuit breaker
    if (!this.checkCircuitBreaker()) {
      console.warn(`[WebStoreApi] Circuit breaker open, returning cached/fallback for ${extensionId}`);
      // Return stale cache if available
      if (cached) {
        return cached.data;
      }
      return null;
    }

    // Create and track the request promise
    const requestPromise = this.fetchExtensionDetails(extensionId);
    this.pendingRequests.set(extensionId, requestPromise);

    try {
      const result = await requestPromise;
      return result;
    } finally {
      this.pendingRequests.delete(extensionId);
    }
  }

  /**
   * Actually fetch extension details (internal)
   */
  private async fetchExtensionDetails(extensionId: string): Promise<WebStoreExtension | null> {
    const url = `https://chromewebstore.google.com/detail/${extensionId}`;
    
    try {
      // Use the queue for rate-limited requests
      const response = await this.queueRequest(url, 1); // Priority 1 for individual requests
      
      if (!response) {
        this.recordFailure();
        return null;
      }

      const html = await response.text();
      const extension = this.parseExtensionPage(extensionId, html);
      
      if (extension) {
        this.cache.set(extensionId, { data: extension, timestamp: Date.now() });
        this.saveDiskCache(); // Persist to disk
        this.recordSuccess();
      }

      return extension;

    } catch (error: any) {
      console.error(`[WebStoreApi] Error fetching ${extensionId}:`, error.message);
      this.recordFailure();
      return null;
    }
  }

  /**
   * Parse Chrome Web Store extension page HTML
   */
  private parseExtensionPage(extensionId: string, html: string): WebStoreExtension | null {
    try {
      const $ = cheerio.load(html);

      // Try to find structured data (JSON-LD)
      const jsonLdScript = $('script[type="application/ld+json"]').first().html();
      let structuredData: any = null;
      
      if (jsonLdScript) {
        try {
          structuredData = JSON.parse(jsonLdScript);
        } catch {
          // Ignore parse errors
        }
      }

      // Extract from page elements
      const name = $('h1').first().text().trim() || 
                   structuredData?.name ||
                   $('meta[property="og:title"]').attr('content') ||
                   'Unknown Extension';

      const description = $('meta[property="og:description"]').attr('content') ||
                          $('meta[name="description"]').attr('content') ||
                          structuredData?.description ||
                          '';

      // Try to extract version from various sources
      let version = '1.0.0';
      const versionMatch = html.match(/"version"\s*:\s*"([^"]+)"/);
      if (versionMatch) {
        version = versionMatch[1];
      }

      // Extract icon URL
      let iconUrl = $('meta[property="og:image"]').attr('content') || '';
      if (!iconUrl) {
        const iconMatch = html.match(/https:\/\/[^"]*icon[^"]*128[^"]*/i);
        if (iconMatch) {
          iconUrl = iconMatch[0];
        }
      }

      // Extract user count
      let userCount = 'Unknown';
      let userCountNumber = 0;
      const userCountMatch = html.match(/(\d[\d,]*)\+?\s*users?/i);
      if (userCountMatch) {
        userCount = userCountMatch[0];
        userCountNumber = parseInt(userCountMatch[1].replace(/,/g, ''), 10);
      }

      // Extract rating
      let rating = 0;
      let ratingCount = 0;
      const ratingMatch = html.match(/(\d+\.?\d*)\s*(?:out of 5|\/5|\s*stars?)/i);
      if (ratingMatch) {
        rating = parseFloat(ratingMatch[1]);
      }
      const ratingCountMatch = html.match(/(\d[\d,]*)\s*(?:ratings?|reviews?)/i);
      if (ratingCountMatch) {
        ratingCount = parseInt(ratingCountMatch[1].replace(/,/g, ''), 10);
      }

      // Extract author/offered by
      let author = 'Unknown';
      let offeredBy = 'Unknown';
      const offeredByMatch = html.match(/Offered by[:\s]*([^<\n]+)/i);
      if (offeredByMatch) {
        offeredBy = offeredByMatch[1].trim();
        author = offeredBy;
      }

      // Extract category
      let category = 'Extensions';
      let categorySlug = 'ext/10-blogging';
      const categoryMatch = html.match(/data-category="([^"]+)"/);
      if (categoryMatch) {
        categorySlug = categoryMatch[1];
        category = categorySlug.split('-').pop()?.replace(/-/g, ' ') || 'Extensions';
      }

      // Extract last updated
      let lastUpdated: string | undefined;
      const updatedMatch = html.match(/Updated[:\s]*([A-Za-z]+\s+\d+,?\s*\d*)/i);
      if (updatedMatch) {
        lastUpdated = updatedMatch[1];
      }

      // Extract size
      let size: string | undefined;
      const sizeMatch = html.match(/Size[:\s]*([\d.]+\s*[KMG]i?B)/i);
      if (sizeMatch) {
        size = sizeMatch[1];
      }

      // Extract manifest version
      let manifestVersion: number | undefined;
      const manifestMatch = html.match(/manifest[_\s]*version[:\s]*(\d)/i);
      if (manifestMatch) {
        manifestVersion = parseInt(manifestMatch[1], 10);
      }

      return {
        id: extensionId,
        name,
        description: description.substring(0, 500), // Limit description length
        version,
        author,
        iconUrl,
        largeIconUrl: iconUrl.replace('128', '256'),
        rating: Math.min(5, Math.max(0, rating)),
        ratingCount,
        userCount,
        userCountNumber,
        category,
        categorySlug,
        lastUpdated,
        size,
        offeredBy,
        manifestVersion,
        webStoreUrl: `https://chromewebstore.google.com/detail/${extensionId}`,
      };

    } catch (error: any) {
      console.error(`[WebStoreApi] Error parsing extension page:`, error.message);
      return null;
    }
  }

  /**
   * Search Chrome Web Store - FAST VERSION
   * Optimized for <2 second response time
   * - Returns cached results immediately
   * - Fetches uncached in parallel
   * - No artificial delays for cached items
   */
  async searchExtensions(query: string, limit: number = 20): Promise<WebStoreSearchResult> {
    const startTime = Date.now();
    
    try {
      // Sanitize and validate query
      const sanitizedQuery = query
        .trim()
        .slice(0, 100) // Limit query length
        .replace(/[<>\"']/g, ''); // Remove potentially dangerous characters
      
      if (!sanitizedQuery) {
        return { extensions: [], totalCount: 0, hasMore: false };
      }

      console.log(`[WebStoreApi] Searching for: "${sanitizedQuery}"`);
      
      const encodedQuery = encodeURIComponent(sanitizedQuery);
      const url = `https://chromewebstore.google.com/search/${encodedQuery}`;
      
      // Direct fast fetch without queue for search page
      const response = await this.fastFetch(url);

      if (!response) {
        return { extensions: [], totalCount: 0, hasMore: false };
      }

      const html = await response.text();
      const extensionIds = this.parseSearchResultIds(html, limit);

      console.log(`[WebStoreApi] Found ${extensionIds.length} extension IDs in ${Date.now() - startTime}ms`);

      if (extensionIds.length === 0) {
        return { extensions: [], totalCount: 0, hasMore: false };
      }

      // FAST: Fetch all details in parallel with no delays
      const extensions = await this.fetchParallel(extensionIds);

      console.log(`[WebStoreApi] Search complete: ${extensions.length} extensions in ${Date.now() - startTime}ms`);

      return {
        extensions,
        totalCount: extensions.length,
        hasMore: extensionIds.length >= limit,
      };

    } catch (error: any) {
      console.error(`[WebStoreApi] Search error:`, error.message);
      return { extensions: [], totalCount: 0, hasMore: false };
    }
  }
  
  /**
   * Fast fetch without queuing - for time-sensitive operations
   */
  private async fastFetch(url: string): Promise<Response | null> {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000); // 8 second timeout
      
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': this.getNextUserAgent(),
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Cache-Control': 'no-cache',
        },
      });
      
      clearTimeout(timeoutId);
      
      if (response.ok) {
        this.recordSuccess();
        return response;
      }
      
      console.error(`[WebStoreApi] HTTP ${response.status} for ${url}`);
      return null;
      
    } catch (error: any) {
      if (error.name === 'AbortError') {
        console.warn(`[WebStoreApi] Fast fetch timeout for ${url}`);
      } else {
        console.error(`[WebStoreApi] Fast fetch error:`, error.message);
      }
      return null;
    }
  }
  
  /**
   * Fetch multiple extensions in parallel - no delays
   * Prioritizes cache hits, fetches uncached simultaneously
   */
  private async fetchParallel(extensionIds: string[]): Promise<WebStoreExtension[]> {
    const results: WebStoreExtension[] = [];
    const uncachedIds: string[] = [];
    
    // First pass: collect all cached results immediately
    for (const id of extensionIds) {
      const cached = this.cache.get(id);
      if (cached && Date.now() - cached.timestamp < this.diskCacheTimeout) {
        results.push(cached.data);
      } else {
        uncachedIds.push(id);
      }
    }
    
    console.log(`[WebStoreApi] Parallel fetch: ${results.length} cached, ${uncachedIds.length} to fetch`);
    
    // If we have enough cached results, return immediately
    if (results.length >= 5 || uncachedIds.length === 0) {
      // Fetch remaining in background without waiting
      if (uncachedIds.length > 0) {
        this.fetchInBackground(uncachedIds);
      }
      return results;
    }
    
    // Fetch uncached in parallel with a reasonable concurrency limit
    const batchSize = 5;
    for (let i = 0; i < uncachedIds.length && results.length < 10; i += batchSize) {
      const batch = uncachedIds.slice(i, i + batchSize);
      
      const batchResults = await Promise.all(
        batch.map(id => this.fetchExtensionDetailsFast(id))
      );
      
      for (const ext of batchResults) {
        if (ext) {
          results.push(ext);
        }
      }
    }
    
    return results;
  }
  
  /**
   * Fetch extension details without queue - fast version
   */
  private async fetchExtensionDetailsFast(extensionId: string): Promise<WebStoreExtension | null> {
    // Check cache first
    const cached = this.cache.get(extensionId);
    if (cached && Date.now() - cached.timestamp < this.cacheTimeout) {
      return cached.data;
    }
    
    const url = `https://chromewebstore.google.com/detail/${extensionId}`;
    const response = await this.fastFetch(url);
    
    if (!response) {
      return null;
    }
    
    const html = await response.text();
    const extension = this.parseExtensionPage(extensionId, html);
    
    if (extension) {
      this.cache.set(extensionId, { data: extension, timestamp: Date.now() });
      // Don't save to disk on every fetch - do it periodically
    }
    
    return extension;
  }
  
  /**
   * Fetch extensions in background without blocking
   */
  private fetchInBackground(extensionIds: string[]): void {
    // Don't await - let it run in background
    Promise.all(
      extensionIds.slice(0, 10).map(id => this.fetchExtensionDetailsFast(id))
    ).then(() => {
      this.saveDiskCache(); // Save after background fetch completes
    }).catch(() => {
      // Ignore background errors
    });
  }

  /**
   * Parse search results HTML to extract extension IDs
   */
  private parseSearchResultIds(html: string, limit: number): string[] {
    const ids: string[] = [];
    
    try {
      // Extract extension IDs from the HTML
      // Chrome Web Store uses URLs like /detail/extension-name/extensionid
      const idMatches = html.matchAll(/detail\/[^\/]+\/([a-p]{32})/gi);
      const seenIds = new Set<string>();

      for (const match of idMatches) {
        const id = match[1].toLowerCase();
        // Validate the ID format
        if (!EXTENSION_ID_REGEX.test(id)) continue;
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        ids.push(id);

        if (ids.length >= limit) break;
      }

    } catch (error: any) {
      console.error(`[WebStoreApi] Error parsing search results:`, error.message);
    }

    return ids;
  }

  /**
   * Get popular/featured extensions - FAST VERSION
   * Returns cached results immediately, fetches uncached in parallel
   */
  async getPopularExtensions(): Promise<WebStoreExtension[]> {
    const startTime = Date.now();
    console.log('[WebStoreApi] Fetching popular extensions...');
    
    // First, check if we have any cached popular extensions
    const cachedExtensions: WebStoreExtension[] = [];
    const uncachedIds: string[] = [];
    
    for (const id of POPULAR_EXTENSIONS.slice(0, 12)) {
      const cached = this.cache.get(id);
      // Use disk cache timeout for popular extensions (longer validity)
      if (cached && Date.now() - cached.timestamp < this.diskCacheTimeout) {
        cachedExtensions.push(cached.data);
      } else {
        uncachedIds.push(id);
      }
    }

    console.log(`[WebStoreApi] Popular: ${cachedExtensions.length} cached, ${uncachedIds.length} to fetch`);

    // If we have enough cached, return immediately
    if (cachedExtensions.length >= 6) {
      console.log(`[WebStoreApi] Returning ${cachedExtensions.length} cached popular extensions in ${Date.now() - startTime}ms`);
      // Fetch uncached ones in background without blocking
      if (uncachedIds.length > 0) {
        this.fetchInBackground(uncachedIds);
      }
      return cachedExtensions;
    }

    // If we have some cached plus can quickly fetch a few more
    if (cachedExtensions.length > 0 && uncachedIds.length <= 6) {
      // Fetch uncached in parallel (fast)
      const fetchedExtensions = await this.fetchParallel(uncachedIds);
      const allExtensions = [...cachedExtensions, ...fetchedExtensions];
      console.log(`[WebStoreApi] Popular: ${allExtensions.length} total in ${Date.now() - startTime}ms`);
      return allExtensions.length > 0 ? allExtensions : this.getFallbackPopularExtensions();
    }

    // No cache - fetch in parallel quickly
    const fetchedExtensions = await this.fetchParallel(uncachedIds.slice(0, 8));
    const allExtensions = [...cachedExtensions, ...fetchedExtensions];

    console.log(`[WebStoreApi] Popular: ${allExtensions.length} total in ${Date.now() - startTime}ms`);

    // If still not enough, use fallback
    if (allExtensions.length === 0) {
      console.log('[WebStoreApi] Using fallback data for popular extensions');
      return this.getFallbackPopularExtensions();
    }

    return allExtensions;
  }

  /**
   * Fetch multiple extensions with minimal delays
   * Optimized for speed while avoiding rate limits
   */
  private async fetchStaggered(extensionIds: string[]): Promise<WebStoreExtension[]> {
    // Use the fast parallel fetch instead
    return this.fetchParallel(extensionIds);
  }

  /**
   * Get fallback static data for popular extensions (used when network fails)
   */
  private getFallbackPopularExtensions(): WebStoreExtension[] {
    return [
      {
        id: 'cjpalhdlnbpafiamejdnhcphjbkeiagm',
        name: 'uBlock Origin',
        description: 'An efficient blocker: easy on memory and CPU footprint.',
        version: '1.55.0',
        author: 'Raymond Hill',
        iconUrl: 'https://lh3.googleusercontent.com/rrgyVBVte7CfjjeTU-rCHDKba7vtgvPO04m3EqfWyPNYTEo4DwCHpI3YaRJ1t_g5SH3SWCQU0VDFsNzB_X3w2FfqIQ=s60',
        rating: 4.8,
        ratingCount: 50000,
        userCount: '10,000,000+ users',
        userCountNumber: 10000000,
        category: 'Productivity',
        categorySlug: 'ext/7-productivity',
        offeredBy: 'Raymond Hill',
        webStoreUrl: 'https://chromewebstore.google.com/detail/cjpalhdlnbpafiamejdnhcphjbkeiagm',
      },
      {
        id: 'eimadpbcbfnmbkopoojfekhnkhdbieeh',
        name: 'Dark Reader',
        description: 'Dark mode for every website. Take care of your eyes, use dark theme for night and daily browsing.',
        version: '4.9.80',
        author: 'Dark Reader Ltd',
        iconUrl: 'https://lh3.googleusercontent.com/xP7EhUqJUKkpwqHpsDqjiOyRlprfOT_MmBWQA0xVK3xGO0SzXxKME2vsPnKr5fK-bRXIgQc-9s4jHQ2dpOmXJm3x=s60',
        rating: 4.7,
        ratingCount: 30000,
        userCount: '5,000,000+ users',
        userCountNumber: 5000000,
        category: 'Accessibility',
        categorySlug: 'ext/22-accessibility',
        offeredBy: 'Dark Reader Ltd',
        webStoreUrl: 'https://chromewebstore.google.com/detail/eimadpbcbfnmbkopoojfekhnkhdbieeh',
      },
      {
        id: 'nngceckbapebfimnlniiiahkandclblb',
        name: 'Bitwarden - Free Password Manager',
        description: 'A secure and free password manager for all of your devices.',
        version: '2024.1.0',
        author: 'Bitwarden Inc.',
        iconUrl: 'https://lh3.googleusercontent.com/HnQHyUFwWZVoM4uuT-T-7f1IKWGzxBBMhtPT5l-e6wO9gWJ9MIDrmLqWVeR7Z9Wc5Xn1H_8YwAn7WSlKhHLLTA=s60',
        rating: 4.8,
        ratingCount: 20000,
        userCount: '3,000,000+ users',
        userCountNumber: 3000000,
        category: 'Productivity',
        categorySlug: 'ext/7-productivity',
        offeredBy: 'Bitwarden Inc.',
        webStoreUrl: 'https://chromewebstore.google.com/detail/nngceckbapebfimnlniiiahkandclblb',
      },
      {
        id: 'fmkadmapgofadopljbjfkapdkoienihi',
        name: 'React Developer Tools',
        description: 'Adds React debugging tools to the Chrome Developer Tools.',
        version: '4.28.4',
        author: 'Meta Platforms, Inc.',
        iconUrl: 'https://lh3.googleusercontent.com/TNijZW_Gp9MZ3eqXkve0YWDEiHV-a2IpSpD6IJzrV3Y76GJcLEyzX2regTLemXzBHbHVqkKuxnnWDT34Cp4sNh-Y=s60',
        rating: 4.5,
        ratingCount: 5000,
        userCount: '3,000,000+ users',
        userCountNumber: 3000000,
        category: 'Developer Tools',
        categorySlug: 'ext/11-web-development',
        offeredBy: 'Meta Platforms, Inc.',
        webStoreUrl: 'https://chromewebstore.google.com/detail/fmkadmapgofadopljbjfkapdkoienihi',
      },
      {
        id: 'gighmmpiobklfepjocnamgkkbiglidom',
        name: 'AdBlock',
        description: 'Block ads and pop-ups on YouTube, Facebook, Twitch, and all your favorite websites.',
        version: '5.17.0',
        author: 'getadblock.com',
        iconUrl: 'https://lh3.googleusercontent.com/Pq_1LoHlhVfklglzrNz6VBQvn9DfpwbI5NC9-3HuCSwCX2QXvYfwmL9MQs-WG5rHCQ-r2GNkRQ1s1I7Y-UJhLMmC=s60',
        rating: 4.5,
        ratingCount: 350000,
        userCount: '10,000,000+ users',
        userCountNumber: 10000000,
        category: 'Productivity',
        categorySlug: 'ext/7-productivity',
        offeredBy: 'getadblock.com',
        webStoreUrl: 'https://chromewebstore.google.com/detail/gighmmpiobklfepjocnamgkkbiglidom',
      },
      {
        id: 'gcbommkclmclpchllfjekcdonpmejbdp',
        name: 'HTTPS Everywhere',
        description: 'Encrypt the web! HTTPS Everywhere is a Firefox, Chrome, and Opera extension.',
        version: '2022.5.11',
        author: 'EFF',
        iconUrl: 'https://lh3.googleusercontent.com/N3CfOz8bVOVTl6v8uiAXY-J_iH0qDTQ0N6c0_mXVwVD7N6dEH0MPCh7Kco2sQaQ7Dc4XLqz_s8sQexbz4JD4rVDq=s60',
        rating: 4.5,
        ratingCount: 18000,
        userCount: '2,000,000+ users',
        userCountNumber: 2000000,
        category: 'Productivity',
        categorySlug: 'ext/7-productivity',
        offeredBy: 'EFF',
        webStoreUrl: 'https://chromewebstore.google.com/detail/gcbommkclmclpchllfjekcdonpmejbdp',
      },
      {
        id: 'pkehgijcmpdhfbdbbnkijodmdjhbjlgp',
        name: 'Privacy Badger',
        description: 'Privacy Badger automatically learns to block invisible trackers.',
        version: '2024.2.6',
        author: 'EFF',
        iconUrl: 'https://lh3.googleusercontent.com/KSfMQjKXQXnA3ZwvmQ2S7GZW3t3z5q8Y_VKj_K2q6rZ6yA3kB3h7d9g5mD2sFqT4-7vYmRZCkCx_z9Y5H6J_-8vL=s60',
        rating: 4.6,
        ratingCount: 10000,
        userCount: '1,000,000+ users',
        userCountNumber: 1000000,
        category: 'Productivity',
        categorySlug: 'ext/7-productivity',
        offeredBy: 'EFF',
        webStoreUrl: 'https://chromewebstore.google.com/detail/pkehgijcmpdhfbdbbnkijodmdjhbjlgp',
      },
      {
        id: 'aapbdbdomjkkjkaonfhkkikfgjllcleb',
        name: 'Google Translate',
        description: 'View translations easily as you browse the web. By the Google Translate team.',
        version: '2.0.13',
        author: 'translate.google.com',
        iconUrl: 'https://lh3.googleusercontent.com/ZoXZmtLvD3s6rN-EfXbmCr1hXj-v66rNLV5cM4r_xQ3e1DRhP-D3L-TE_MbMGnOGNyMB0XGWzJfMHDmGN5w3wF3g=s60',
        rating: 4.4,
        ratingCount: 45000,
        userCount: '10,000,000+ users',
        userCountNumber: 10000000,
        category: 'Productivity',
        categorySlug: 'ext/7-productivity',
        offeredBy: 'translate.google.com',
        webStoreUrl: 'https://chromewebstore.google.com/detail/aapbdbdomjkkjkaonfhkkikfgjllcleb',
      },
    ];
  }

  /**
   * Get extensions by category
   */
  async getExtensionsByCategory(categorySlug: string, limit: number = 20): Promise<WebStoreExtension[]> {
    try {
      const url = `https://chromewebstore.google.com/category/${categorySlug}`;
      
      // Use the queue for rate-limited requests
      const response = await this.queueRequest(url, 1);

      if (!response) {
        return [];
      }

      const html = await response.text();
      const extensionIds = this.parseSearchResultIds(html, limit);

      // Fetch full details with staggering
      return await this.fetchStaggered(extensionIds.slice(0, 8));

    } catch (error: any) {
      console.error(`[WebStoreApi] Category fetch error:`, error.message);
      return [];
    }
  }

  /**
   * Validate extension ID exists on Web Store
   */
  async validateExtensionId(extensionId: string): Promise<boolean> {
    const details = await this.getExtensionDetails(extensionId);
    return details !== null && details.name !== 'Unknown Extension';
  }

  /**
   * Get Chrome Web Store URL for extension
   */
  getWebStoreUrl(extensionId: string): string {
    return `https://chromewebstore.google.com/detail/${extensionId}`;
  }

  /**
   * Clear cache
   */
  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Get cached extension if available
   */
  getCached(extensionId: string): WebStoreExtension | null {
    const cached = this.cache.get(extensionId);
    if (cached && Date.now() - cached.timestamp < this.cacheTimeout) {
      return cached.data;
    }
    return null;
  }
}

export const webStoreApi = new WebStoreApi();

