/**
 * Advanced Caching Service
 * 
 * High-performance in-memory cache with:
 * - LRU eviction policy
 * - TTL support with automatic cleanup
 * - Namespace isolation
 * - Cache statistics and monitoring
 * - Serialization for complex objects
 * - Cache warmup and preloading
 * - Event-driven invalidation
 * - Memory usage limits
 * - Redis-compatible interface (for future migration)
 * 
 * Use Cases:
 * - LLM response caching (reduce API costs)
 * - Search result caching
 * - Screenshot caching
 * - Session state caching
 * - Rate limit state
 * 
 * @module cache-service
 */

import { EventEmitter } from 'events';
import { logger } from '../config/logger.js';

// ============= Types =============

export interface CacheEntry<T> {
  key: string;
  value: T;
  namespace: string;
  createdAt: number;
  expiresAt: number | null; // null = no expiry
  lastAccessedAt: number;
  accessCount: number;
  size: number; // Estimated size in bytes
  tags: string[];
}

export interface CacheOptions {
  /** Time-to-live in milliseconds (0 = no expiry) */
  ttl?: number;
  /** Tags for batch invalidation */
  tags?: string[];
  /** Override default namespace */
  namespace?: string;
  /** Skip if exists */
  nx?: boolean;
  /** Only set if exists */
  xx?: boolean;
}

export interface CacheConfig {
  /** Maximum entries per namespace */
  maxEntriesPerNamespace: number;
  /** Maximum total memory in bytes */
  maxMemoryBytes: number;
  /** Default TTL in ms (0 = no expiry) */
  defaultTtlMs: number;
  /** Cleanup interval in ms */
  cleanupIntervalMs: number;
  /** Enable cache statistics */
  enableStats: boolean;
  /** Default namespace */
  defaultNamespace: string;
}

export interface CacheStats {
  hits: number;
  misses: number;
  hitRate: number;
  totalEntries: number;
  totalMemoryBytes: number;
  oldestEntryAge: number;
  namespaceBreakdown: Record<string, {
    entries: number;
    memoryBytes: number;
    hitRate: number;
  }>;
}

export interface CacheEvents {
  set: { key: string; namespace: string };
  get: { key: string; namespace: string; hit: boolean };
  delete: { key: string; namespace: string };
  evict: { key: string; namespace: string; reason: 'ttl' | 'lru' | 'memory' };
  clear: { namespace?: string };
}

// ============= Constants =============

const DEFAULT_CONFIG: CacheConfig = {
  maxEntriesPerNamespace: 10000,
  maxMemoryBytes: 100 * 1024 * 1024, // 100MB
  defaultTtlMs: 30 * 60 * 1000, // 30 minutes
  cleanupIntervalMs: 60 * 1000, // 1 minute
  enableStats: true,
  defaultNamespace: 'default',
};

// ============= Utility Functions =============

/**
 * Estimate size of a value in bytes
 */
function estimateSize(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'string') return value.length * 2; // UTF-16
  if (typeof value === 'number') return 8;
  if (typeof value === 'boolean') return 4;
  if (Buffer.isBuffer(value)) return value.length;
  if (ArrayBuffer.isView(value)) return value.byteLength;
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value).length * 2;
    } catch {
      return 1024; // Default estimate for non-serializable objects
    }
  }
  return 64; // Default estimate
}

/**
 * Generate a cache key with namespace
 */
function makeKey(namespace: string, key: string): string {
  return `${namespace}:${key}`;
}

// ============= Cache Service =============

export class CacheService extends EventEmitter {
  private cache: Map<string, CacheEntry<any>> = new Map();
  private keysByNamespace: Map<string, Set<string>> = new Map();
  private keysByTag: Map<string, Set<string>> = new Map();
  private config: CacheConfig;
  private cleanupInterval: NodeJS.Timeout | null = null;
  
  // Statistics
  private stats = {
    hits: 0,
    misses: 0,
    evictions: 0,
    totalMemoryBytes: 0,
  };
  private namespaceStats: Map<string, { hits: number; misses: number }> = new Map();

  constructor(config: Partial<CacheConfig> = {}) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    // Start cleanup interval
    if (this.config.cleanupIntervalMs > 0) {
      this.cleanupInterval = setInterval(() => {
        this.cleanup();
      }, this.config.cleanupIntervalMs);
    }

    logger.info({ config: this.config }, 'Cache service initialized');
  }

  // ============= Core Operations =============

  /**
   * Set a value in the cache
   */
  set<T>(key: string, value: T, options: CacheOptions = {}): boolean {
    const namespace = options.namespace || this.config.defaultNamespace;
    const fullKey = makeKey(namespace, key);

    // Check nx/xx conditions
    const exists = this.cache.has(fullKey);
    if (options.nx && exists) return false;
    if (options.xx && !exists) return false;

    // Calculate size
    const size = estimateSize(value);

    // Check memory limit
    if (this.stats.totalMemoryBytes + size > this.config.maxMemoryBytes) {
      this.evictLRU(size);
    }

    // Check namespace entry limit
    const namespaceKeys = this.keysByNamespace.get(namespace) || new Set();
    if (namespaceKeys.size >= this.config.maxEntriesPerNamespace && !exists) {
      this.evictFromNamespace(namespace);
    }

    // Calculate expiry
    const ttl = options.ttl ?? this.config.defaultTtlMs;
    const expiresAt = ttl > 0 ? Date.now() + ttl : null;

    // Create entry
    const entry: CacheEntry<T> = {
      key,
      value,
      namespace,
      createdAt: Date.now(),
      expiresAt,
      lastAccessedAt: Date.now(),
      accessCount: 0,
      size,
      tags: options.tags || [],
    };

    // Update old entry size tracking
    const oldEntry = this.cache.get(fullKey);
    if (oldEntry) {
      this.stats.totalMemoryBytes -= oldEntry.size;
    }

    // Store entry
    this.cache.set(fullKey, entry);
    this.stats.totalMemoryBytes += size;

    // Update namespace index
    if (!this.keysByNamespace.has(namespace)) {
      this.keysByNamespace.set(namespace, new Set());
    }
    this.keysByNamespace.get(namespace)!.add(fullKey);

    // Update tag indices
    for (const tag of entry.tags) {
      if (!this.keysByTag.has(tag)) {
        this.keysByTag.set(tag, new Set());
      }
      this.keysByTag.get(tag)!.add(fullKey);
    }

    this.emit('set', { key, namespace });

    logger.debug({ key, namespace, ttl, size }, 'Cache set');
    return true;
  }

  /**
   * Get a value from the cache
   */
  get<T>(key: string, namespace?: string): T | undefined {
    const ns = namespace || this.config.defaultNamespace;
    const fullKey = makeKey(ns, key);
    const entry = this.cache.get(fullKey);

    // Update namespace stats
    if (!this.namespaceStats.has(ns)) {
      this.namespaceStats.set(ns, { hits: 0, misses: 0 });
    }
    const nsStats = this.namespaceStats.get(ns)!;

    if (!entry) {
      this.stats.misses++;
      nsStats.misses++;
      this.emit('get', { key, namespace: ns, hit: false });
      return undefined;
    }

    // Check expiry
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.delete(key, ns);
      this.stats.misses++;
      nsStats.misses++;
      this.emit('get', { key, namespace: ns, hit: false });
      return undefined;
    }

    // Update access tracking
    entry.lastAccessedAt = Date.now();
    entry.accessCount++;

    this.stats.hits++;
    nsStats.hits++;
    this.emit('get', { key, namespace: ns, hit: true });

    return entry.value as T;
  }

  /**
   * Get or set a value (cache-aside pattern)
   */
  async getOrSet<T>(
    key: string,
    factory: () => T | Promise<T>,
    options: CacheOptions = {}
  ): Promise<T> {
    const namespace = options.namespace || this.config.defaultNamespace;
    const cached = this.get<T>(key, namespace);

    if (cached !== undefined) {
      return cached;
    }

    const value = await factory();
    this.set(key, value, options);
    return value;
  }

  /**
   * Check if a key exists
   */
  has(key: string, namespace?: string): boolean {
    const ns = namespace || this.config.defaultNamespace;
    const fullKey = makeKey(ns, key);
    const entry = this.cache.get(fullKey);

    if (!entry) return false;

    // Check expiry
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.delete(key, ns);
      return false;
    }

    return true;
  }

  /**
   * Delete a key
   */
  delete(key: string, namespace?: string): boolean {
    const ns = namespace || this.config.defaultNamespace;
    const fullKey = makeKey(ns, key);
    const entry = this.cache.get(fullKey);

    if (!entry) return false;

    // Update memory tracking
    this.stats.totalMemoryBytes -= entry.size;

    // Remove from indices
    this.keysByNamespace.get(ns)?.delete(fullKey);
    for (const tag of entry.tags) {
      this.keysByTag.get(tag)?.delete(fullKey);
    }

    this.cache.delete(fullKey);
    this.emit('delete', { key, namespace: ns });

    return true;
  }

  /**
   * Delete all keys with a specific tag
   */
  deleteByTag(tag: string): number {
    const keys = this.keysByTag.get(tag);
    if (!keys || keys.size === 0) return 0;

    let deleted = 0;
    for (const fullKey of keys) {
      const entry = this.cache.get(fullKey);
      if (entry) {
        this.delete(entry.key, entry.namespace);
        deleted++;
      }
    }

    this.keysByTag.delete(tag);
    return deleted;
  }

  /**
   * Clear a namespace or all cache
   */
  clear(namespace?: string): void {
    if (namespace) {
      const keys = this.keysByNamespace.get(namespace);
      if (keys) {
        for (const fullKey of keys) {
          const entry = this.cache.get(fullKey);
          if (entry) {
            this.stats.totalMemoryBytes -= entry.size;
            this.cache.delete(fullKey);
          }
        }
        this.keysByNamespace.delete(namespace);
      }
      this.namespaceStats.delete(namespace);
    } else {
      this.cache.clear();
      this.keysByNamespace.clear();
      this.keysByTag.clear();
      this.namespaceStats.clear();
      this.stats.totalMemoryBytes = 0;
    }

    this.emit('clear', { namespace });
    logger.info({ namespace }, namespace ? 'Namespace cleared' : 'Cache cleared');
  }

  // ============= Batch Operations =============

  /**
   * Get multiple keys
   */
  mget<T>(keys: string[], namespace?: string): Map<string, T | undefined> {
    const results = new Map<string, T | undefined>();
    for (const key of keys) {
      results.set(key, this.get<T>(key, namespace));
    }
    return results;
  }

  /**
   * Set multiple keys
   */
  mset<T>(entries: Array<{ key: string; value: T }>, options: CacheOptions = {}): void {
    for (const { key, value } of entries) {
      this.set(key, value, options);
    }
  }

  // ============= TTL Operations =============

  /**
   * Get remaining TTL for a key (in ms)
   */
  ttl(key: string, namespace?: string): number | null {
    const ns = namespace || this.config.defaultNamespace;
    const fullKey = makeKey(ns, key);
    const entry = this.cache.get(fullKey);

    if (!entry) return null;
    if (entry.expiresAt === null) return -1; // No expiry

    const remaining = entry.expiresAt - Date.now();
    return remaining > 0 ? remaining : 0;
  }

  /**
   * Set TTL for an existing key
   */
  expire(key: string, ttlMs: number, namespace?: string): boolean {
    const ns = namespace || this.config.defaultNamespace;
    const fullKey = makeKey(ns, key);
    const entry = this.cache.get(fullKey);

    if (!entry) return false;

    entry.expiresAt = ttlMs > 0 ? Date.now() + ttlMs : null;
    return true;
  }

  /**
   * Remove TTL from a key (make persistent)
   */
  persist(key: string, namespace?: string): boolean {
    return this.expire(key, 0, namespace);
  }

  // ============= Statistics =============

  /**
   * Get cache statistics
   */
  getStats(): CacheStats {
    const totalRequests = this.stats.hits + this.stats.misses;
    const hitRate = totalRequests > 0 ? this.stats.hits / totalRequests : 0;

    // Calculate oldest entry
    let oldestAge = 0;
    for (const entry of this.cache.values()) {
      const age = Date.now() - entry.createdAt;
      if (age > oldestAge) oldestAge = age;
    }

    // Namespace breakdown
    const namespaceBreakdown: CacheStats['namespaceBreakdown'] = {};
    for (const [ns, keys] of this.keysByNamespace) {
      let nsMemory = 0;
      for (const fullKey of keys) {
        const entry = this.cache.get(fullKey);
        if (entry) nsMemory += entry.size;
      }

      const nsStats = this.namespaceStats.get(ns) || { hits: 0, misses: 0 };
      const nsTotal = nsStats.hits + nsStats.misses;

      namespaceBreakdown[ns] = {
        entries: keys.size,
        memoryBytes: nsMemory,
        hitRate: nsTotal > 0 ? nsStats.hits / nsTotal : 0,
      };
    }

    return {
      hits: this.stats.hits,
      misses: this.stats.misses,
      hitRate: Math.round(hitRate * 10000) / 100, // Percentage with 2 decimals
      totalEntries: this.cache.size,
      totalMemoryBytes: this.stats.totalMemoryBytes,
      oldestEntryAge: oldestAge,
      namespaceBreakdown,
    };
  }

  /**
   * Reset statistics
   */
  resetStats(): void {
    this.stats.hits = 0;
    this.stats.misses = 0;
    this.stats.evictions = 0;
    this.namespaceStats.clear();
    logger.info('Cache stats reset');
  }

  // ============= Internal Methods =============

  /**
   * Cleanup expired entries
   */
  private cleanup(): void {
    const now = Date.now();
    let cleaned = 0;

    for (const [fullKey, entry] of this.cache) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        this.stats.totalMemoryBytes -= entry.size;
        this.cache.delete(fullKey);
        this.keysByNamespace.get(entry.namespace)?.delete(fullKey);
        for (const tag of entry.tags) {
          this.keysByTag.get(tag)?.delete(fullKey);
        }
        cleaned++;
        this.stats.evictions++;
        this.emit('evict', { key: entry.key, namespace: entry.namespace, reason: 'ttl' });
      }
    }

    if (cleaned > 0) {
      logger.debug({ cleaned }, 'Cache cleanup completed');
    }
  }

  /**
   * Evict entries to free memory
   */
  private evictLRU(neededBytes: number): void {
    // Sort entries by last access time (oldest first)
    const entries = Array.from(this.cache.entries())
      .sort(([, a], [, b]) => a.lastAccessedAt - b.lastAccessedAt);

    let freedBytes = 0;
    for (const [fullKey, entry] of entries) {
      if (freedBytes >= neededBytes) break;

      this.stats.totalMemoryBytes -= entry.size;
      freedBytes += entry.size;
      this.cache.delete(fullKey);
      this.keysByNamespace.get(entry.namespace)?.delete(fullKey);
      for (const tag of entry.tags) {
        this.keysByTag.get(tag)?.delete(fullKey);
      }
      this.stats.evictions++;
      this.emit('evict', { key: entry.key, namespace: entry.namespace, reason: 'memory' });
    }

    logger.debug({ freedBytes, neededBytes }, 'LRU eviction completed');
  }

  /**
   * Evict oldest entry from a namespace
   */
  private evictFromNamespace(namespace: string): void {
    const keys = this.keysByNamespace.get(namespace);
    if (!keys || keys.size === 0) return;

    let oldest: { fullKey: string; entry: CacheEntry<any> } | null = null;

    for (const fullKey of keys) {
      const entry = this.cache.get(fullKey);
      if (entry && (!oldest || entry.lastAccessedAt < oldest.entry.lastAccessedAt)) {
        oldest = { fullKey, entry };
      }
    }

    if (oldest) {
      this.delete(oldest.entry.key, namespace);
      this.stats.evictions++;
      this.emit('evict', { key: oldest.entry.key, namespace, reason: 'lru' });
    }
  }

  /**
   * Shutdown cache service
   */
  shutdown(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.cache.clear();
    this.keysByNamespace.clear();
    this.keysByTag.clear();
    logger.info('Cache service shutdown');
  }

  // ============= Keys Enumeration =============

  /**
   * Get all keys in a namespace (pattern matching)
   */
  keys(pattern: string = '*', namespace?: string): string[] {
    const ns = namespace || this.config.defaultNamespace;
    const keys = this.keysByNamespace.get(ns);
    if (!keys) return [];

    const result: string[] = [];
    const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');

    for (const fullKey of keys) {
      const entry = this.cache.get(fullKey);
      if (entry && regex.test(entry.key)) {
        result.push(entry.key);
      }
    }

    return result;
  }

  /**
   * Get total entry count
   */
  size(namespace?: string): number {
    if (namespace) {
      return this.keysByNamespace.get(namespace)?.size || 0;
    }
    return this.cache.size;
  }
}

// ============= Singleton Export =============

let cacheServiceInstance: CacheService | null = null;

export function getCacheService(): CacheService {
  if (!cacheServiceInstance) {
    cacheServiceInstance = new CacheService();
  }
  return cacheServiceInstance;
}

export function shutdownCacheService(): void {
  if (cacheServiceInstance) {
    cacheServiceInstance.shutdown();
    cacheServiceInstance = null;
  }
}

// ============= Namespaced Cache Factory =============

/**
 * Create a namespaced cache interface
 */
export function createNamespacedCache(namespace: string): {
  get: <T>(key: string) => T | undefined;
  set: <T>(key: string, value: T, options?: Omit<CacheOptions, 'namespace'>) => boolean;
  delete: (key: string) => boolean;
  has: (key: string) => boolean;
  clear: () => void;
  keys: (pattern?: string) => string[];
  size: () => number;
  getOrSet: <T>(key: string, factory: () => T | Promise<T>, options?: Omit<CacheOptions, 'namespace'>) => Promise<T>;
} {
  const cache = getCacheService();

  return {
    get: <T>(key: string) => cache.get<T>(key, namespace),
    set: <T>(key: string, value: T, options?: Omit<CacheOptions, 'namespace'>) => 
      cache.set(key, value, { ...options, namespace }),
    delete: (key: string) => cache.delete(key, namespace),
    has: (key: string) => cache.has(key, namespace),
    clear: () => cache.clear(namespace),
    keys: (pattern?: string) => cache.keys(pattern, namespace),
    size: () => cache.size(namespace),
    getOrSet: <T>(key: string, factory: () => T | Promise<T>, options?: Omit<CacheOptions, 'namespace'>) =>
      cache.getOrSet(key, factory, { ...options, namespace }),
  };
}

// ============= Predefined Caches =============

export const llmResponseCache = createNamespacedCache('llm-responses');
export const searchResultCache = createNamespacedCache('search-results');
export const screenshotCache = createNamespacedCache('screenshots');
export const sessionCache = createNamespacedCache('sessions');
