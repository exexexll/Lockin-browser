/**
 * Resilience Patterns Service
 * 
 * Production-grade resilience patterns:
 * - Circuit Breaker: Prevent cascading failures
 * - Retry with exponential backoff
 * - Timeout handling
 * - Fallback strategies
 * - Bulkhead isolation
 * - Health monitoring
 * 
 * Use Cases:
 * - External API calls (OpenAI, search APIs)
 * - Database connections
 * - Screenshot service
 * - Any unreliable operation
 * 
 * @module resilience
 */

import { EventEmitter } from 'events';
import { logger } from '../config/logger.js';

// ============= Types =============

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitBreakerConfig {
  /** Name for logging */
  name: string;
  /** Failure threshold to open circuit */
  failureThreshold: number;
  /** Success threshold to close circuit from half-open */
  successThreshold: number;
  /** Time to wait before attempting recovery (ms) */
  resetTimeout: number;
  /** Time window for failure counting (ms) */
  failureWindow: number;
  /** Error types to count as failures (default: all) */
  errorFilter?: (error: Error) => boolean;
  /** Optional fallback function */
  fallback?: (...args: any[]) => any;
  /** Enable detailed logging */
  debug?: boolean;
}

export interface RetryConfig {
  /** Maximum retry attempts */
  maxAttempts: number;
  /** Initial delay in ms */
  initialDelay: number;
  /** Maximum delay in ms */
  maxDelay: number;
  /** Multiplier for exponential backoff */
  multiplier: number;
  /** Add jitter to prevent thundering herd */
  jitter: boolean;
  /** Error types to retry on */
  retryOn?: (error: Error) => boolean;
  /** Callback on each retry */
  onRetry?: (error: Error, attempt: number) => void;
}

export interface TimeoutConfig {
  /** Timeout in milliseconds */
  timeout: number;
  /** Error message on timeout */
  message?: string;
}

export interface BulkheadConfig {
  /** Name for logging */
  name: string;
  /** Maximum concurrent executions */
  maxConcurrent: number;
  /** Maximum queue size (0 = no queue) */
  maxQueue: number;
  /** Queue timeout in ms */
  queueTimeout: number;
}

export interface CircuitBreakerStats {
  state: CircuitState;
  failures: number;
  successes: number;
  lastFailure: number | null;
  lastSuccess: number | null;
  totalRequests: number;
  rejectedRequests: number;
}

// ============= Circuit Breaker =============

export class CircuitBreaker extends EventEmitter {
  private state: CircuitState = 'closed';
  private failures: number = 0;
  private successes: number = 0;
  private lastFailure: number | null = null;
  private lastSuccess: number | null = null;
  private failureTimestamps: number[] = [];
  private totalRequests: number = 0;
  private rejectedRequests: number = 0;
  private resetTimer: NodeJS.Timeout | null = null;
  private config: CircuitBreakerConfig;

  constructor(config: CircuitBreakerConfig) {
    super();
    this.config = {
      errorFilter: () => true, // Count all errors by default
      debug: false,
      ...config,
    };
  }

  /**
   * Execute a function through the circuit breaker
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    this.totalRequests++;

    // Check circuit state
    if (this.state === 'open') {
      // Check if reset timeout has passed
      if (this.lastFailure && Date.now() - this.lastFailure >= this.config.resetTimeout) {
        this.transitionTo('half-open');
      } else {
        this.rejectedRequests++;
        
        // Try fallback if available
        if (this.config.fallback) {
          return this.config.fallback();
        }
        
        throw new CircuitOpenError(
          `Circuit breaker '${this.config.name}' is open`,
          this.getTimeUntilReset()
        );
      }
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error: any) {
      // Check if this error should count as a failure
      if (this.config.errorFilter!(error)) {
        this.onFailure(error);
      }
      throw error;
    }
  }

  /**
   * Get circuit breaker statistics
   */
  getStats(): CircuitBreakerStats {
    return {
      state: this.state,
      failures: this.failures,
      successes: this.successes,
      lastFailure: this.lastFailure,
      lastSuccess: this.lastSuccess,
      totalRequests: this.totalRequests,
      rejectedRequests: this.rejectedRequests,
    };
  }

  /**
   * Force circuit state (for testing/admin)
   */
  forceState(state: CircuitState): void {
    this.transitionTo(state);
    logger.warn({ name: this.config.name, state }, 'Circuit state forced');
  }

  /**
   * Reset circuit breaker
   */
  reset(): void {
    this.state = 'closed';
    this.failures = 0;
    this.successes = 0;
    this.failureTimestamps = [];
    if (this.resetTimer) {
      clearTimeout(this.resetTimer);
      this.resetTimer = null;
    }
    logger.info({ name: this.config.name }, 'Circuit breaker reset');
  }

  // ============= Private Methods =============

  private onSuccess(): void {
    this.lastSuccess = Date.now();
    this.successes++;

    if (this.state === 'half-open') {
      if (this.successes >= this.config.successThreshold) {
        this.transitionTo('closed');
      }
    } else {
      // In closed state, clear failure count on success
      this.failures = 0;
      this.failureTimestamps = [];
    }

    this.log('success');
  }

  private onFailure(error: Error): void {
    const now = Date.now();
    this.lastFailure = now;
    this.failures++;
    this.failureTimestamps.push(now);

    // Clean old failures outside window
    this.failureTimestamps = this.failureTimestamps.filter(
      ts => now - ts < this.config.failureWindow
    );

    if (this.state === 'half-open') {
      // Any failure in half-open state opens the circuit
      this.transitionTo('open');
    } else if (this.state === 'closed') {
      // Check if we've exceeded failure threshold in window
      if (this.failureTimestamps.length >= this.config.failureThreshold) {
        this.transitionTo('open');
      }
    }

    this.log('failure', error);
  }

  private transitionTo(newState: CircuitState): void {
    const oldState = this.state;
    this.state = newState;

    if (newState === 'open') {
      // Schedule transition to half-open
      if (this.resetTimer) clearTimeout(this.resetTimer);
      this.resetTimer = setTimeout(() => {
        if (this.state === 'open') {
          this.transitionTo('half-open');
        }
      }, this.config.resetTimeout);
    } else if (newState === 'closed') {
      this.failures = 0;
      this.successes = 0;
      this.failureTimestamps = [];
      if (this.resetTimer) {
        clearTimeout(this.resetTimer);
        this.resetTimer = null;
      }
    } else if (newState === 'half-open') {
      this.successes = 0;
    }

    this.emit('stateChange', { from: oldState, to: newState });
    logger.info({ 
      name: this.config.name, 
      from: oldState, 
      to: newState,
    }, 'Circuit breaker state changed');
  }

  private getTimeUntilReset(): number {
    if (!this.lastFailure) return 0;
    const elapsed = Date.now() - this.lastFailure;
    return Math.max(0, this.config.resetTimeout - elapsed);
  }

  private log(event: string, error?: Error): void {
    if (!this.config.debug) return;

    logger.debug({
      name: this.config.name,
      event,
      state: this.state,
      failures: this.failures,
      successes: this.successes,
      error: error?.message,
    }, `Circuit breaker: ${event}`);
  }
}

/**
 * Error thrown when circuit is open
 */
export class CircuitOpenError extends Error {
  public retryAfter: number;

  constructor(message: string, retryAfter: number) {
    super(message);
    this.name = 'CircuitOpenError';
    this.retryAfter = retryAfter;
  }
}

// ============= Retry =============

/**
 * Execute a function with retry logic
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  config: Partial<RetryConfig> = {}
): Promise<T> {
  const fullConfig: RetryConfig = {
    maxAttempts: 3,
    initialDelay: 1000,
    maxDelay: 30000,
    multiplier: 2,
    jitter: true,
    retryOn: () => true, // Retry on all errors by default
    ...config,
  };

  let lastError: Error | null = null;
  let delay = fullConfig.initialDelay;

  for (let attempt = 1; attempt <= fullConfig.maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;

      // Check if we should retry this error
      if (!fullConfig.retryOn!(error)) {
        throw error;
      }

      // Check if we've exhausted attempts
      if (attempt === fullConfig.maxAttempts) {
        throw error;
      }

      // Call onRetry callback
      if (fullConfig.onRetry) {
        fullConfig.onRetry(error, attempt);
      }

      // Calculate delay with jitter
      let actualDelay = delay;
      if (fullConfig.jitter) {
        // Add random jitter of ±25%
        const jitterFactor = 0.75 + Math.random() * 0.5;
        actualDelay = Math.round(delay * jitterFactor);
      }

      logger.debug({
        attempt,
        maxAttempts: fullConfig.maxAttempts,
        delay: actualDelay,
        error: error.message,
      }, 'Retrying after error');

      // Wait before retry
      await sleep(actualDelay);

      // Increase delay for next attempt
      delay = Math.min(fullConfig.maxDelay, delay * fullConfig.multiplier);
    }
  }

  // Should never reach here, but TypeScript needs it
  throw lastError || new Error('Retry failed');
}

// ============= Timeout =============

/**
 * Execute a function with timeout
 */
export async function withTimeout<T>(
  fn: () => Promise<T>,
  config: TimeoutConfig
): Promise<T> {
  const { timeout, message = 'Operation timed out' } = config;

  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new TimeoutError(message, timeout));
    }, timeout);

    fn()
      .then((result) => {
        clearTimeout(timer);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
}

/**
 * Timeout error
 */
export class TimeoutError extends Error {
  public timeout: number;

  constructor(message: string, timeout: number) {
    super(message);
    this.name = 'TimeoutError';
    this.timeout = timeout;
  }
}

// ============= Bulkhead =============

/**
 * Bulkhead for isolating concurrent operations
 */
export class Bulkhead {
  private activeCount: number = 0;
  private queue: Array<{
    fn: () => Promise<any>;
    resolve: (value: any) => void;
    reject: (error: any) => void;
    timeout: NodeJS.Timeout;
  }> = [];
  private config: BulkheadConfig;
  private totalExecuted: number = 0;
  private totalRejected: number = 0;
  private totalQueued: number = 0;

  constructor(config: BulkheadConfig) {
    this.config = config;
  }

  /**
   * Execute a function through the bulkhead
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    // Check if we can execute immediately
    if (this.activeCount < this.config.maxConcurrent) {
      return this.runTask(fn);
    }

    // Check if queue is full
    if (this.config.maxQueue === 0 || this.queue.length >= this.config.maxQueue) {
      this.totalRejected++;
      throw new BulkheadFullError(
        `Bulkhead '${this.config.name}' is full`,
        this.activeCount,
        this.queue.length
      );
    }

    // Queue the request
    return new Promise<T>((resolve, reject) => {
      const timeout = setTimeout(() => {
        // Remove from queue on timeout
        const index = this.queue.findIndex(item => item.resolve === resolve);
        if (index >= 0) {
          this.queue.splice(index, 1);
          reject(new BulkheadTimeoutError(
            `Bulkhead '${this.config.name}' queue timeout`,
            this.config.queueTimeout
          ));
        }
      }, this.config.queueTimeout);

      this.queue.push({
        fn,
        resolve,
        reject,
        timeout,
      });
      this.totalQueued++;
    });
  }

  /**
   * Get bulkhead statistics
   */
  getStats(): {
    active: number;
    queued: number;
    maxConcurrent: number;
    maxQueue: number;
    totalExecuted: number;
    totalRejected: number;
    totalQueued: number;
  } {
    return {
      active: this.activeCount,
      queued: this.queue.length,
      maxConcurrent: this.config.maxConcurrent,
      maxQueue: this.config.maxQueue,
      totalExecuted: this.totalExecuted,
      totalRejected: this.totalRejected,
      totalQueued: this.totalQueued,
    };
  }

  private async runTask<T>(fn: () => Promise<T>): Promise<T> {
    this.activeCount++;
    this.totalExecuted++;

    try {
      return await fn();
    } finally {
      this.activeCount--;
      this.processQueue();
    }
  }

  private processQueue(): void {
    if (this.queue.length === 0 || this.activeCount >= this.config.maxConcurrent) {
      return;
    }

    const item = this.queue.shift();
    if (!item) return;

    clearTimeout(item.timeout);

    this.runTask(item.fn)
      .then(item.resolve)
      .catch(item.reject);
  }
}

export class BulkheadFullError extends Error {
  public activeCount: number;
  public queueSize: number;

  constructor(message: string, activeCount: number, queueSize: number) {
    super(message);
    this.name = 'BulkheadFullError';
    this.activeCount = activeCount;
    this.queueSize = queueSize;
  }
}

export class BulkheadTimeoutError extends Error {
  public timeout: number;

  constructor(message: string, timeout: number) {
    super(message);
    this.name = 'BulkheadTimeoutError';
    this.timeout = timeout;
  }
}

// ============= Utility Functions =============

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ============= Composite Resilience =============

/**
 * Create a resilient function with multiple patterns
 */
export function createResilientOperation<T, Args extends any[]>(
  fn: (...args: Args) => Promise<T>,
  options: {
    name: string;
    circuitBreaker?: Partial<CircuitBreakerConfig>;
    retry?: Partial<RetryConfig>;
    timeout?: TimeoutConfig;
    bulkhead?: BulkheadConfig;
    fallback?: (...args: Args) => T | Promise<T>;
  }
): {
  execute: (...args: Args) => Promise<T>;
  getStats: () => {
    circuitBreaker?: CircuitBreakerStats;
    bulkhead?: ReturnType<Bulkhead['getStats']>;
  };
  reset: () => void;
} {
  // Create circuit breaker if configured
  const circuitBreaker = options.circuitBreaker
    ? new CircuitBreaker({
        name: options.name,
        failureThreshold: 5,
        successThreshold: 2,
        resetTimeout: 30000,
        failureWindow: 60000,
        ...options.circuitBreaker,
        fallback: options.fallback,
      })
    : null;

  // Create bulkhead if configured
  const bulkhead = options.bulkhead
    ? new Bulkhead(options.bulkhead)
    : null;

  const execute = async (...args: Args): Promise<T> => {
    // Build the operation chain
    let operation = () => fn(...args);

    // Add timeout if configured
    if (options.timeout) {
      const innerOp = operation;
      operation = () => withTimeout(innerOp, options.timeout!);
    }

    // Add retry if configured
    if (options.retry) {
      const innerOp = operation;
      operation = () => withRetry(innerOp, options.retry);
    }

    // Add circuit breaker if configured
    if (circuitBreaker) {
      const innerOp = operation;
      operation = () => circuitBreaker.execute(innerOp);
    }

    // Add bulkhead if configured
    if (bulkhead) {
      const innerOp = operation;
      operation = () => bulkhead.execute(innerOp);
    }

    try {
      return await operation();
    } catch (error: any) {
      // Try fallback on any error
      if (options.fallback && !(error instanceof CircuitOpenError)) {
        logger.warn({ name: options.name, error: error.message }, 'Using fallback');
        return options.fallback(...args);
      }
      throw error;
    }
  };

  const getStats = () => ({
    circuitBreaker: circuitBreaker?.getStats(),
    bulkhead: bulkhead?.getStats(),
  });

  const reset = () => {
    circuitBreaker?.reset();
  };

  return { execute, getStats, reset };
}

// ============= Pre-built Resilient Operations =============

/**
 * Create resilient OpenAI operation
 */
export function createResilientOpenAICall<T>(
  fn: () => Promise<T>,
  model: string
): Promise<T> {
  return createResilientOperation(
    fn,
    {
      name: `openai:${model}`,
      circuitBreaker: {
        failureThreshold: 3,
        resetTimeout: 60000,
        errorFilter: (error) => {
          // Don't count rate limits as failures (they're expected)
          return !error.message.includes('rate_limit');
        },
      },
      retry: {
        maxAttempts: 3,
        initialDelay: 1000,
        retryOn: (error) => {
          // Retry on network errors and rate limits
          return (
            error.message.includes('network') ||
            error.message.includes('timeout') ||
            error.message.includes('rate_limit') ||
            error.message.includes('503')
          );
        },
      },
      timeout: {
        timeout: 60000,
        message: `OpenAI ${model} request timed out`,
      },
    }
  ).execute();
}

/**
 * Create resilient search API operation
 */
export function createResilientSearchCall<T>(
  fn: () => Promise<T>,
  source: string
): Promise<T> {
  return createResilientOperation(
    fn,
    {
      name: `search:${source}`,
      circuitBreaker: {
        failureThreshold: 5,
        resetTimeout: 30000,
      },
      retry: {
        maxAttempts: 2,
        initialDelay: 500,
      },
      timeout: {
        timeout: 30000,
        message: `Search ${source} request timed out`,
      },
    }
  ).execute();
}
