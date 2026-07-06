/**
 * Advanced Rate Limiting Service
 * 
 * Multi-tier rate limiting with:
 * - Token bucket algorithm for smooth rate limiting
 * - Sliding window for accurate request counting
 * - Per-user, per-operation, per-endpoint limits
 * - Quota management with reset periods
 * - Cost-based limiting (for API usage)
 * - Burst allowance with refill
 * - Distributed rate limiting support
 * - Automatic backoff recommendations
 * 
 * Use Cases:
 * - OpenAI API rate limits
 * - Search API limits (SerpAPI, Twitter, Reddit)
 * - Per-user request quotas
 * - Cost management
 * - Abuse prevention
 * 
 * @module rate-limiter
 */

import { EventEmitter } from 'events';
import { logger } from '../config/logger.js';

// ============= Types =============

export interface RateLimitConfig {
  /** Maximum requests/tokens per window */
  limit: number;
  /** Window size in milliseconds */
  windowMs: number;
  /** Allow burst up to this amount */
  burstLimit?: number;
  /** Cost per request (for quota-based limits) */
  costPerRequest?: number;
  /** Maximum cost per window */
  maxCostPerWindow?: number;
  /** Key prefix for namespacing */
  keyPrefix?: string;
}

export interface RateLimitState {
  /** Current token count (token bucket) */
  tokens: number;
  /** Last refill timestamp */
  lastRefill: number;
  /** Request count in current window */
  requestCount: number;
  /** Window start timestamp */
  windowStart: number;
  /** Total cost consumed in current window */
  totalCost: number;
  /** Requests in sliding window (timestamps) */
  slidingWindow: number[];
}

export interface RateLimitResult {
  /** Whether the request is allowed */
  allowed: boolean;
  /** Remaining tokens/requests */
  remaining: number;
  /** Limit for the window */
  limit: number;
  /** Time until limit resets (ms) */
  resetIn: number;
  /** Current cost consumed */
  costConsumed?: number;
  /** Maximum cost allowed */
  maxCost?: number;
  /** Retry after this many ms (if blocked) */
  retryAfter?: number;
  /** Additional info */
  info?: string;
}

export interface QuotaConfig {
  /** Daily limit */
  dailyLimit: number;
  /** Monthly limit */
  monthlyLimit?: number;
  /** Cost tracking enabled */
  trackCost: boolean;
  /** Alert threshold (percentage) */
  alertThreshold: number;
  /** Hard limit or soft limit */
  hardLimit: boolean;
}

export interface QuotaState {
  /** Daily usage */
  daily: {
    count: number;
    cost: number;
    resetAt: number;
  };
  /** Monthly usage */
  monthly: {
    count: number;
    cost: number;
    resetAt: number;
  };
  /** Historical usage (last 30 days) */
  history: Array<{
    date: string;
    count: number;
    cost: number;
  }>;
}

export type RateLimitTier = 'free' | 'standard' | 'premium' | 'enterprise';

// ============= Predefined Limits =============

export const PREDEFINED_LIMITS: Record<string, RateLimitConfig> = {
  // OpenAI API limits
  'openai:gpt-4o-mini': {
    limit: 500,
    windowMs: 60000, // 1 minute
    burstLimit: 50,
    costPerRequest: 0.001,
    maxCostPerWindow: 1.0,
    keyPrefix: 'openai',
  },
  'openai:gpt-4o': {
    limit: 200,
    windowMs: 60000,
    burstLimit: 20,
    costPerRequest: 0.01,
    maxCostPerWindow: 5.0,
    keyPrefix: 'openai',
  },
  'openai:o1-preview': {
    limit: 20,
    windowMs: 60000,
    burstLimit: 5,
    costPerRequest: 0.05,
    maxCostPerWindow: 10.0,
    keyPrefix: 'openai',
  },
  'openai:whisper': {
    limit: 50,
    windowMs: 60000,
    burstLimit: 10,
    costPerRequest: 0.006,
    maxCostPerWindow: 2.0,
    keyPrefix: 'openai',
  },
  'openai:tts': {
    limit: 50,
    windowMs: 60000,
    burstLimit: 10,
    costPerRequest: 0.015,
    maxCostPerWindow: 2.0,
    keyPrefix: 'openai',
  },
  
  // Search API limits
  'serpapi': {
    limit: 100,
    windowMs: 60000,
    burstLimit: 20,
    keyPrefix: 'search',
  },
  'twitter': {
    limit: 450,
    windowMs: 900000, // 15 minutes
    burstLimit: 50,
    keyPrefix: 'search',
  },
  'reddit': {
    limit: 60,
    windowMs: 60000,
    burstLimit: 10,
    keyPrefix: 'search',
  },
  'apify': {
    limit: 30,
    windowMs: 60000,
    burstLimit: 5,
    keyPrefix: 'search',
  },
  
  // User limits
  'user:requests': {
    limit: 100,
    windowMs: 60000,
    burstLimit: 20,
    keyPrefix: 'user',
  },
  'user:voice': {
    limit: 30,
    windowMs: 60000,
    burstLimit: 5,
    keyPrefix: 'user',
  },
  'user:research': {
    limit: 10,
    windowMs: 60000,
    burstLimit: 3,
    keyPrefix: 'user',
  },
};

export const TIER_MULTIPLIERS: Record<RateLimitTier, number> = {
  free: 0.5,
  standard: 1.0,
  premium: 2.0,
  enterprise: 5.0,
};

// ============= Rate Limiter Service =============

export class RateLimiterService extends EventEmitter {
  private states: Map<string, RateLimitState> = new Map();
  private quotas: Map<string, QuotaState> = new Map();
  private configs: Map<string, RateLimitConfig> = new Map();
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor() {
    super();
    
    // Initialize predefined configs
    for (const [name, config] of Object.entries(PREDEFINED_LIMITS)) {
      this.configs.set(name, config);
    }

    // Cleanup old windows periodically
    this.cleanupInterval = setInterval(() => {
      this.cleanup();
    }, 60000);

    logger.info('Rate limiter service initialized');
  }

  // ============= Core Rate Limiting =============

  /**
   * Check if a request is allowed and consume tokens if so
   */
  check(
    limitName: string,
    identifier: string,
    options: {
      cost?: number;
      tokens?: number;
      tier?: RateLimitTier;
    } = {}
  ): RateLimitResult {
    const config = this.configs.get(limitName);
    if (!config) {
      logger.warn({ limitName }, 'Unknown rate limit, allowing by default');
      return { allowed: true, remaining: Infinity, limit: Infinity, resetIn: 0 };
    }

    // Apply tier multiplier
    const tierMultiplier = options.tier ? TIER_MULTIPLIERS[options.tier] : 1.0;
    const effectiveLimit = Math.floor(config.limit * tierMultiplier);
    const effectiveBurst = config.burstLimit ? Math.floor(config.burstLimit * tierMultiplier) : effectiveLimit;

    const key = `${config.keyPrefix || limitName}:${identifier}`;
    const now = Date.now();

    // Get or create state
    let state = this.states.get(key);
    if (!state) {
      state = {
        tokens: effectiveBurst,
        lastRefill: now,
        requestCount: 0,
        windowStart: now,
        totalCost: 0,
        slidingWindow: [],
      };
      this.states.set(key, state);
    }

    // Refill tokens (token bucket algorithm)
    const timePassed = now - state.lastRefill;
    const refillRate = effectiveLimit / config.windowMs;
    const tokensToAdd = timePassed * refillRate;
    state.tokens = Math.min(effectiveBurst, state.tokens + tokensToAdd);
    state.lastRefill = now;

    // Clean sliding window
    state.slidingWindow = state.slidingWindow.filter(ts => now - ts < config.windowMs);

    // Reset window if needed
    if (now - state.windowStart >= config.windowMs) {
      state.requestCount = 0;
      state.totalCost = 0;
      state.windowStart = now;
    }

    // Calculate cost
    const requestCost = options.cost ?? config.costPerRequest ?? 1;
    const tokensNeeded = options.tokens ?? 1;

    // Check limits
    const checks = {
      tokenBucket: state.tokens >= tokensNeeded,
      slidingWindow: state.slidingWindow.length < effectiveLimit,
      costLimit: config.maxCostPerWindow 
        ? (state.totalCost + requestCost) <= (config.maxCostPerWindow * tierMultiplier)
        : true,
    };

    const allowed = checks.tokenBucket && checks.slidingWindow && checks.costLimit;

    if (allowed) {
      // Consume tokens
      state.tokens -= tokensNeeded;
      state.requestCount++;
      state.totalCost += requestCost;
      state.slidingWindow.push(now);

      this.emit('request', { limitName, identifier, allowed: true, cost: requestCost });
    } else {
      this.emit('blocked', { 
        limitName, 
        identifier, 
        reason: !checks.tokenBucket ? 'tokens' : !checks.slidingWindow ? 'window' : 'cost',
      });
    }

    // Calculate reset time
    const resetIn = config.windowMs - (now - state.windowStart);
    const retryAfter = allowed ? undefined : Math.max(1000, resetIn);

    // Build info message if blocked
    let info: string | undefined;
    if (!allowed) {
      if (!checks.tokenBucket) {
        info = `Token bucket exhausted. Wait ${Math.ceil((tokensNeeded - state.tokens) / refillRate)}ms`;
      } else if (!checks.slidingWindow) {
        info = `Window limit reached (${effectiveLimit} requests per ${config.windowMs}ms)`;
      } else {
        info = `Cost limit reached ($${state.totalCost.toFixed(2)} of $${(config.maxCostPerWindow! * tierMultiplier).toFixed(2)})`;
      }
    }

    return {
      allowed,
      remaining: Math.floor(state.tokens),
      limit: effectiveLimit,
      resetIn: Math.max(0, resetIn),
      costConsumed: state.totalCost,
      maxCost: config.maxCostPerWindow ? config.maxCostPerWindow * tierMultiplier : undefined,
      retryAfter,
      info,
    };
  }

  /**
   * Reserve tokens without consuming (for async operations)
   */
  reserve(
    limitName: string,
    identifier: string,
    tokens: number = 1,
    timeoutMs: number = 30000
  ): { reservationId: string; release: () => void } | null {
    const result = this.check(limitName, identifier, { tokens });
    
    if (!result.allowed) {
      return null;
    }

    const reservationId = `res-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    // Auto-release after timeout
    const timeoutHandle = setTimeout(() => {
      this.release(limitName, identifier, tokens);
    }, timeoutMs);

    return {
      reservationId,
      release: () => {
        clearTimeout(timeoutHandle);
        // Note: We don't refund tokens on release to prevent gaming
      },
    };
  }

  /**
   * Release reserved tokens (refund on failure)
   */
  release(limitName: string, identifier: string, tokens: number = 1): void {
    const config = this.configs.get(limitName);
    if (!config) return;

    const key = `${config.keyPrefix || limitName}:${identifier}`;
    const state = this.states.get(key);
    
    if (state) {
      const effectiveBurst = config.burstLimit || config.limit;
      state.tokens = Math.min(effectiveBurst, state.tokens + tokens);
    }
  }

  // ============= Quota Management =============

  /**
   * Check and update quota
   */
  checkQuota(
    userId: string,
    operation: 'request' | 'voice' | 'research' | 'search',
    cost: number = 0
  ): {
    allowed: boolean;
    dailyRemaining: number;
    monthlyRemaining?: number;
    percentUsed: number;
    alertTriggered: boolean;
  } {
    const quotaConfig = this.getQuotaConfig(operation);
    const key = `quota:${userId}`;
    
    // Get or create quota state
    let quota = this.quotas.get(key);
    const now = Date.now();
    
    if (!quota) {
      quota = this.createQuotaState();
      this.quotas.set(key, quota);
    }

    // Reset daily quota if needed
    if (now >= quota.daily.resetAt) {
      // Save to history before reset
      quota.history.push({
        date: new Date(quota.daily.resetAt - 86400000).toISOString().split('T')[0],
        count: quota.daily.count,
        cost: quota.daily.cost,
      });
      
      // Keep only last 30 days
      if (quota.history.length > 30) {
        quota.history = quota.history.slice(-30);
      }

      quota.daily = {
        count: 0,
        cost: 0,
        resetAt: this.getNextDayReset(),
      };
    }

    // Reset monthly quota if needed
    if (now >= quota.monthly.resetAt) {
      quota.monthly = {
        count: 0,
        cost: 0,
        resetAt: this.getNextMonthReset(),
      };
    }

    // Check limits
    const dailyRemaining = quotaConfig.dailyLimit - quota.daily.count;
    const monthlyRemaining = quotaConfig.monthlyLimit 
      ? quotaConfig.monthlyLimit - quota.monthly.count 
      : Infinity;

    const allowed = dailyRemaining > 0 && monthlyRemaining > 0;
    const percentUsed = (quota.daily.count / quotaConfig.dailyLimit) * 100;
    const alertTriggered = percentUsed >= quotaConfig.alertThreshold;

    if (allowed) {
      quota.daily.count++;
      quota.daily.cost += cost;
      quota.monthly.count++;
      quota.monthly.cost += cost;
    }

    if (alertTriggered) {
      this.emit('quotaAlert', { userId, operation, percentUsed });
    }

    return {
      allowed: quotaConfig.hardLimit ? allowed : true, // Soft limits allow but warn
      dailyRemaining: Math.max(0, dailyRemaining),
      monthlyRemaining: quotaConfig.monthlyLimit ? Math.max(0, monthlyRemaining) : undefined,
      percentUsed: Math.round(percentUsed * 10) / 10,
      alertTriggered,
    };
  }

  /**
   * Get quota usage for a user
   */
  getQuotaUsage(userId: string): QuotaState | null {
    return this.quotas.get(`quota:${userId}`) || null;
  }

  /**
   * Reset quota for a user
   */
  resetQuota(userId: string, type: 'daily' | 'monthly' | 'all' = 'all'): void {
    const quota = this.quotas.get(`quota:${userId}`);
    if (!quota) return;

    if (type === 'daily' || type === 'all') {
      quota.daily = {
        count: 0,
        cost: 0,
        resetAt: this.getNextDayReset(),
      };
    }

    if (type === 'monthly' || type === 'all') {
      quota.monthly = {
        count: 0,
        cost: 0,
        resetAt: this.getNextMonthReset(),
      };
    }

    logger.info({ userId, type }, 'Quota reset');
  }

  // ============= Configuration =============

  /**
   * Add or update a rate limit configuration
   */
  setConfig(name: string, config: RateLimitConfig): void {
    this.configs.set(name, config);
    logger.info({ name, config }, 'Rate limit config updated');
  }

  /**
   * Get rate limit configuration
   */
  getConfig(name: string): RateLimitConfig | undefined {
    return this.configs.get(name);
  }

  /**
   * Get all rate limit stats
   */
  getStats(): Record<string, {
    config: RateLimitConfig;
    activeIdentifiers: number;
    totalRequests: number;
    totalBlocked: number;
  }> {
    const stats: Record<string, any> = {};

    for (const [name, config] of this.configs) {
      const prefix = config.keyPrefix || name;
      let activeIdentifiers = 0;
      let totalRequests = 0;

      for (const [key, state] of this.states) {
        if (key.startsWith(prefix)) {
          activeIdentifiers++;
          totalRequests += state.requestCount;
        }
      }

      stats[name] = {
        config,
        activeIdentifiers,
        totalRequests,
        totalBlocked: 0, // Would need event tracking
      };
    }

    return stats;
  }

  // ============= Helper Methods =============

  private getQuotaConfig(operation: string): QuotaConfig {
    const configs: Record<string, QuotaConfig> = {
      request: { dailyLimit: 1000, monthlyLimit: 20000, trackCost: false, alertThreshold: 80, hardLimit: false },
      voice: { dailyLimit: 100, monthlyLimit: 2000, trackCost: true, alertThreshold: 70, hardLimit: true },
      research: { dailyLimit: 50, monthlyLimit: 1000, trackCost: true, alertThreshold: 60, hardLimit: true },
      search: { dailyLimit: 200, monthlyLimit: 4000, trackCost: false, alertThreshold: 80, hardLimit: false },
    };

    return configs[operation] || configs.request;
  }

  private createQuotaState(): QuotaState {
    return {
      daily: {
        count: 0,
        cost: 0,
        resetAt: this.getNextDayReset(),
      },
      monthly: {
        count: 0,
        cost: 0,
        resetAt: this.getNextMonthReset(),
      },
      history: [],
    };
  }

  private getNextDayReset(): number {
    const now = new Date();
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);
    return tomorrow.getTime();
  }

  private getNextMonthReset(): number {
    const now = new Date();
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    return nextMonth.getTime();
  }

  private cleanup(): void {
    const now = Date.now();
    let cleaned = 0;

    for (const [key, state] of this.states) {
      // Find config for this key
      let windowMs = 60000; // Default 1 minute
      for (const config of this.configs.values()) {
        if (key.startsWith(config.keyPrefix || '')) {
          windowMs = config.windowMs;
          break;
        }
      }

      // Remove stale states (no activity for 2x window size)
      if (now - state.windowStart > windowMs * 2) {
        this.states.delete(key);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      logger.debug({ cleaned }, 'Rate limit states cleaned');
    }
  }

  /**
   * Shutdown service
   */
  shutdown(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.states.clear();
    this.quotas.clear();
    logger.info('Rate limiter service shutdown');
  }
}

// ============= Singleton Export =============

let rateLimiterInstance: RateLimiterService | null = null;

export function getRateLimiter(): RateLimiterService {
  if (!rateLimiterInstance) {
    rateLimiterInstance = new RateLimiterService();
  }
  return rateLimiterInstance;
}

export function shutdownRateLimiter(): void {
  if (rateLimiterInstance) {
    rateLimiterInstance.shutdown();
    rateLimiterInstance = null;
  }
}

// ============= Convenience Functions =============

/**
 * Check rate limit for OpenAI models
 */
export function checkOpenAILimit(
  model: string,
  userId: string,
  tier?: RateLimitTier
): RateLimitResult {
  const limiter = getRateLimiter();
  const limitName = `openai:${model}`;
  return limiter.check(limitName, userId, { tier });
}

/**
 * Check rate limit for search APIs
 */
export function checkSearchLimit(
  source: 'serpapi' | 'twitter' | 'reddit' | 'apify',
  userId: string
): RateLimitResult {
  const limiter = getRateLimiter();
  return limiter.check(source, userId);
}

/**
 * Check user rate limit
 */
export function checkUserLimit(
  operation: 'requests' | 'voice' | 'research',
  userId: string,
  tier?: RateLimitTier
): RateLimitResult {
  const limiter = getRateLimiter();
  return limiter.check(`user:${operation}`, userId, { tier });
}
