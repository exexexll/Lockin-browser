/**
 * Metrics and Analytics Service
 * 
 * Comprehensive metrics collection and analysis:
 * - Request/response metrics
 * - Latency tracking (p50, p95, p99)
 * - Error rates and types
 * - API usage and costs
 * - User engagement metrics
 * - Performance monitoring
 * - Real-time dashboards support
 * 
 * Metric Types:
 * - Counter: Monotonically increasing (requests, errors)
 * - Gauge: Point-in-time value (active connections, queue size)
 * - Histogram: Distribution (latency, response sizes)
 * - Summary: Similar to histogram with percentiles
 * 
 * @module metrics-service
 */

import { EventEmitter } from 'events';
import { logger } from '../config/logger.js';

// ============= Types =============

export type MetricType = 'counter' | 'gauge' | 'histogram' | 'summary';

export interface MetricLabel {
  [key: string]: string;
}

export interface MetricValue {
  value: number;
  timestamp: number;
  labels: MetricLabel;
}

export interface HistogramBucket {
  le: number; // Less than or equal
  count: number;
}

export interface HistogramMetric {
  sum: number;
  count: number;
  buckets: HistogramBucket[];
  values: number[]; // Raw values for percentile calculation
}

export interface SummaryMetric {
  sum: number;
  count: number;
  values: number[];
  percentiles: Map<number, number>; // p50, p95, p99, etc.
}

export interface MetricDefinition {
  name: string;
  type: MetricType;
  help: string;
  labels?: string[];
  buckets?: number[]; // For histograms
  maxAge?: number; // For summaries, max age of observations in ms
}

export interface MetricsConfig {
  /** Prefix for all metric names */
  prefix: string;
  /** Default histogram buckets */
  defaultBuckets: number[];
  /** Enable real-time metrics emission */
  enableRealtime: boolean;
  /** Metrics retention period (ms) */
  retentionPeriod: number;
  /** Aggregation interval (ms) */
  aggregationInterval: number;
}

// ============= Constants =============

const DEFAULT_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const DEFAULT_PERCENTILES = [0.5, 0.9, 0.95, 0.99];

const DEFAULT_CONFIG: MetricsConfig = {
  prefix: 'sid',
  defaultBuckets: DEFAULT_BUCKETS,
  enableRealtime: true,
  retentionPeriod: 24 * 60 * 60 * 1000, // 24 hours
  aggregationInterval: 60 * 1000, // 1 minute
};

// ============= Predefined Metrics =============

export const PREDEFINED_METRICS: MetricDefinition[] = [
  // Request metrics
  { name: 'http_requests_total', type: 'counter', help: 'Total HTTP requests', labels: ['method', 'path', 'status'] },
  { name: 'http_request_duration_seconds', type: 'histogram', help: 'HTTP request latency', labels: ['method', 'path'], buckets: [0.01, 0.05, 0.1, 0.5, 1, 2, 5, 10] },
  
  // WebSocket metrics
  { name: 'ws_connections_total', type: 'counter', help: 'Total WebSocket connections', labels: ['status'] },
  { name: 'ws_connections_active', type: 'gauge', help: 'Active WebSocket connections' },
  { name: 'ws_messages_total', type: 'counter', help: 'Total WebSocket messages', labels: ['direction', 'type'] },
  
  // LLM metrics
  { name: 'llm_requests_total', type: 'counter', help: 'Total LLM API requests', labels: ['model', 'status'] },
  { name: 'llm_request_duration_seconds', type: 'histogram', help: 'LLM request latency', labels: ['model'], buckets: [0.5, 1, 2, 5, 10, 30, 60] },
  { name: 'llm_tokens_total', type: 'counter', help: 'Total tokens used', labels: ['model', 'type'] },
  { name: 'llm_cost_dollars', type: 'counter', help: 'Total LLM API cost', labels: ['model'] },
  
  // Voice metrics
  { name: 'voice_sessions_total', type: 'counter', help: 'Total voice sessions', labels: ['type', 'status'] },
  { name: 'voice_session_duration_seconds', type: 'histogram', help: 'Voice session duration', labels: ['type'], buckets: [1, 5, 10, 30, 60, 120, 300] },
  { name: 'voice_audio_duration_seconds', type: 'histogram', help: 'Voice audio duration', labels: ['type'], buckets: [1, 5, 10, 30, 60] },
  
  // Research metrics
  { name: 'research_sessions_total', type: 'counter', help: 'Total research sessions', labels: ['mode', 'status'] },
  { name: 'research_duration_seconds', type: 'histogram', help: 'Research duration', labels: ['mode'], buckets: [1, 5, 10, 30, 60, 120] },
  { name: 'research_sources_used', type: 'histogram', help: 'Number of sources used per research', labels: ['mode'], buckets: [1, 2, 3, 4, 5] },
  
  // Tool metrics
  { name: 'tool_executions_total', type: 'counter', help: 'Total tool executions', labels: ['tool', 'status'] },
  { name: 'tool_execution_duration_seconds', type: 'histogram', help: 'Tool execution duration', labels: ['tool'], buckets: [0.01, 0.05, 0.1, 0.5, 1, 5, 10] },
  
  // Error metrics
  { name: 'errors_total', type: 'counter', help: 'Total errors', labels: ['type', 'source'] },
  
  // Cache metrics
  { name: 'cache_hits_total', type: 'counter', help: 'Cache hits', labels: ['namespace'] },
  { name: 'cache_misses_total', type: 'counter', help: 'Cache misses', labels: ['namespace'] },
  { name: 'cache_size_bytes', type: 'gauge', help: 'Cache size in bytes', labels: ['namespace'] },
  
  // Rate limit metrics
  { name: 'rate_limit_hits_total', type: 'counter', help: 'Rate limit hits', labels: ['limit_name'] },
  { name: 'rate_limit_blocks_total', type: 'counter', help: 'Rate limit blocks', labels: ['limit_name'] },
];

// ============= Metrics Service =============

export class MetricsService extends EventEmitter {
  private config: MetricsConfig;
  private counters: Map<string, Map<string, number>> = new Map();
  private gauges: Map<string, Map<string, number>> = new Map();
  private histograms: Map<string, Map<string, HistogramMetric>> = new Map();
  private summaries: Map<string, Map<string, SummaryMetric>> = new Map();
  private definitions: Map<string, MetricDefinition> = new Map();
  private aggregationInterval: NodeJS.Timeout | null = null;
  private lastAggregation: number = Date.now();

  constructor(config: Partial<MetricsConfig> = {}) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...config };

    // Register predefined metrics
    for (const def of PREDEFINED_METRICS) {
      this.register(def);
    }

    // Start aggregation interval
    if (this.config.aggregationInterval > 0) {
      this.aggregationInterval = setInterval(() => {
        this.aggregate();
      }, this.config.aggregationInterval);
    }

    logger.info({ config: this.config }, 'Metrics service initialized');
  }

  // ============= Metric Registration =============

  /**
   * Register a new metric
   */
  register(definition: MetricDefinition): void {
    const fullName = `${this.config.prefix}_${definition.name}`;
    this.definitions.set(fullName, { ...definition, name: fullName });
    
    // Initialize storage based on type
    switch (definition.type) {
      case 'counter':
        this.counters.set(fullName, new Map());
        break;
      case 'gauge':
        this.gauges.set(fullName, new Map());
        break;
      case 'histogram':
        this.histograms.set(fullName, new Map());
        break;
      case 'summary':
        this.summaries.set(fullName, new Map());
        break;
    }
  }

  // ============= Counter Operations =============

  /**
   * Increment a counter
   */
  inc(name: string, labels: MetricLabel = {}, value: number = 1): void {
    const fullName = this.getFullName(name);
    const counter = this.counters.get(fullName);
    if (!counter) {
      logger.warn({ name: fullName }, 'Counter not found');
      return;
    }

    const key = this.labelsToKey(labels);
    const current = counter.get(key) || 0;
    counter.set(key, current + value);

    this.emitMetric(fullName, 'counter', current + value, labels);
  }

  /**
   * Get counter value
   */
  getCounter(name: string, labels: MetricLabel = {}): number {
    const fullName = this.getFullName(name);
    const counter = this.counters.get(fullName);
    if (!counter) return 0;

    const key = this.labelsToKey(labels);
    return counter.get(key) || 0;
  }

  // ============= Gauge Operations =============

  /**
   * Set a gauge value
   */
  set(name: string, value: number, labels: MetricLabel = {}): void {
    const fullName = this.getFullName(name);
    const gauge = this.gauges.get(fullName);
    if (!gauge) {
      logger.warn({ name: fullName }, 'Gauge not found');
      return;
    }

    const key = this.labelsToKey(labels);
    gauge.set(key, value);

    this.emitMetric(fullName, 'gauge', value, labels);
  }

  /**
   * Increment a gauge
   */
  incGauge(name: string, labels: MetricLabel = {}, value: number = 1): void {
    const fullName = this.getFullName(name);
    const gauge = this.gauges.get(fullName);
    if (!gauge) return;

    const key = this.labelsToKey(labels);
    const current = gauge.get(key) || 0;
    gauge.set(key, current + value);

    this.emitMetric(fullName, 'gauge', current + value, labels);
  }

  /**
   * Decrement a gauge
   */
  decGauge(name: string, labels: MetricLabel = {}, value: number = 1): void {
    this.incGauge(name, labels, -value);
  }

  /**
   * Get gauge value
   */
  getGauge(name: string, labels: MetricLabel = {}): number {
    const fullName = this.getFullName(name);
    const gauge = this.gauges.get(fullName);
    if (!gauge) return 0;

    const key = this.labelsToKey(labels);
    return gauge.get(key) || 0;
  }

  // ============= Histogram Operations =============

  /**
   * Observe a value for a histogram
   */
  observe(name: string, value: number, labels: MetricLabel = {}): void {
    const fullName = this.getFullName(name);
    const histogramMap = this.histograms.get(fullName);
    if (!histogramMap) {
      logger.warn({ name: fullName }, 'Histogram not found');
      return;
    }

    const key = this.labelsToKey(labels);
    let histogram = histogramMap.get(key);

    if (!histogram) {
      const def = this.definitions.get(fullName);
      const buckets = (def?.buckets || this.config.defaultBuckets).map(le => ({
        le,
        count: 0,
      }));
      histogram = { sum: 0, count: 0, buckets, values: [] };
      histogramMap.set(key, histogram);
    }

    // Update histogram
    histogram.sum += value;
    histogram.count++;
    histogram.values.push(value);

    // Limit stored values for memory efficiency
    if (histogram.values.length > 10000) {
      histogram.values = histogram.values.slice(-10000);
    }

    // Update buckets
    for (const bucket of histogram.buckets) {
      if (value <= bucket.le) {
        bucket.count++;
      }
    }

    this.emitMetric(fullName, 'histogram', value, labels);
  }

  /**
   * Get histogram statistics
   */
  getHistogram(name: string, labels: MetricLabel = {}): {
    sum: number;
    count: number;
    mean: number;
    p50: number;
    p95: number;
    p99: number;
    buckets: HistogramBucket[];
  } | null {
    const fullName = this.getFullName(name);
    const histogramMap = this.histograms.get(fullName);
    if (!histogramMap) return null;

    const key = this.labelsToKey(labels);
    const histogram = histogramMap.get(key);
    if (!histogram) return null;

    const sorted = [...histogram.values].sort((a, b) => a - b);
    const percentile = (p: number) => {
      if (sorted.length === 0) return 0;
      const index = Math.ceil(p * sorted.length) - 1;
      return sorted[Math.max(0, index)];
    };

    return {
      sum: histogram.sum,
      count: histogram.count,
      mean: histogram.count > 0 ? histogram.sum / histogram.count : 0,
      p50: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
      buckets: histogram.buckets,
    };
  }

  // ============= Timer Helpers =============

  /**
   * Create a timer for measuring duration
   */
  startTimer(name: string, labels: MetricLabel = {}): () => number {
    const start = process.hrtime.bigint();
    
    return () => {
      const end = process.hrtime.bigint();
      const duration = Number(end - start) / 1e9; // Convert to seconds
      this.observe(name, duration, labels);
      return duration;
    };
  }

  /**
   * Time an async function
   */
  async time<T>(
    name: string,
    fn: () => Promise<T>,
    labels: MetricLabel = {}
  ): Promise<T> {
    const endTimer = this.startTimer(name, labels);
    try {
      return await fn();
    } finally {
      endTimer();
    }
  }

  // ============= Convenience Methods =============

  /**
   * Record an HTTP request
   */
  recordHttpRequest(
    method: string,
    path: string,
    status: number,
    duration: number
  ): void {
    this.inc('http_requests_total', { method, path, status: String(status) });
    this.observe('http_request_duration_seconds', duration, { method, path });
  }

  /**
   * Record an LLM request
   */
  recordLLMRequest(
    model: string,
    success: boolean,
    duration: number,
    promptTokens: number,
    completionTokens: number,
    cost: number
  ): void {
    const status = success ? 'success' : 'error';
    this.inc('llm_requests_total', { model, status });
    this.observe('llm_request_duration_seconds', duration, { model });
    this.inc('llm_tokens_total', { model, type: 'prompt' }, promptTokens);
    this.inc('llm_tokens_total', { model, type: 'completion' }, completionTokens);
    this.inc('llm_cost_dollars', { model }, cost);
  }

  /**
   * Record an error
   */
  recordError(type: string, source: string): void {
    this.inc('errors_total', { type, source });
  }

  /**
   * Record tool execution
   */
  recordToolExecution(tool: string, success: boolean, duration: number): void {
    const status = success ? 'success' : 'error';
    this.inc('tool_executions_total', { tool, status });
    this.observe('tool_execution_duration_seconds', duration, { tool });
  }

  /**
   * Record cache operation
   */
  recordCacheOperation(namespace: string, hit: boolean): void {
    if (hit) {
      this.inc('cache_hits_total', { namespace });
    } else {
      this.inc('cache_misses_total', { namespace });
    }
  }

  // ============= Export and Aggregation =============

  /**
   * Get all metrics in Prometheus format
   */
  getPrometheusFormat(): string {
    const lines: string[] = [];

    // Export counters
    for (const [name, values] of this.counters) {
      const def = this.definitions.get(name);
      if (def) {
        lines.push(`# HELP ${name} ${def.help}`);
        lines.push(`# TYPE ${name} counter`);
      }
      for (const [key, value] of values) {
        const labels = key ? `{${key}}` : '';
        lines.push(`${name}${labels} ${value}`);
      }
    }

    // Export gauges
    for (const [name, values] of this.gauges) {
      const def = this.definitions.get(name);
      if (def) {
        lines.push(`# HELP ${name} ${def.help}`);
        lines.push(`# TYPE ${name} gauge`);
      }
      for (const [key, value] of values) {
        const labels = key ? `{${key}}` : '';
        lines.push(`${name}${labels} ${value}`);
      }
    }

    // Export histograms
    for (const [name, values] of this.histograms) {
      const def = this.definitions.get(name);
      if (def) {
        lines.push(`# HELP ${name} ${def.help}`);
        lines.push(`# TYPE ${name} histogram`);
      }
      for (const [key, histogram] of values) {
        const labelStr = key ? `${key},` : '';
        for (const bucket of histogram.buckets) {
          lines.push(`${name}_bucket{${labelStr}le="${bucket.le}"} ${bucket.count}`);
        }
        lines.push(`${name}_bucket{${labelStr}le="+Inf"} ${histogram.count}`);
        lines.push(`${name}_sum{${key || ''}} ${histogram.sum}`);
        lines.push(`${name}_count{${key || ''}} ${histogram.count}`);
      }
    }

    return lines.join('\n');
  }

  /**
   * Get all metrics as JSON
   */
  getJSON(): Record<string, any> {
    const result: Record<string, any> = {
      timestamp: Date.now(),
      counters: {},
      gauges: {},
      histograms: {},
    };

    for (const [name, values] of this.counters) {
      result.counters[name] = Object.fromEntries(values);
    }

    for (const [name, values] of this.gauges) {
      result.gauges[name] = Object.fromEntries(values);
    }

    for (const [name, values] of this.histograms) {
      result.histograms[name] = {};
      for (const [key, histogram] of values) {
        const stats = this.getHistogram(name.replace(`${this.config.prefix}_`, ''), this.keyToLabels(key));
        result.histograms[name][key || '_default'] = stats;
      }
    }

    return result;
  }

  /**
   * Get summary statistics
   */
  getSummary(): {
    totalRequests: number;
    errorRate: number;
    avgLatency: number;
    p99Latency: number;
    activeConnections: number;
    llmCost: number;
  } {
    const totalRequests = this.getCounter('http_requests_total');
    const totalErrors = this.getCounter('errors_total');
    const latencyStats = this.getHistogram('http_request_duration_seconds');
    const activeConnections = this.getGauge('ws_connections_active');
    const llmCost = this.getCounter('llm_cost_dollars');

    return {
      totalRequests,
      errorRate: totalRequests > 0 ? (totalErrors / totalRequests) * 100 : 0,
      avgLatency: latencyStats?.mean || 0,
      p99Latency: latencyStats?.p99 || 0,
      activeConnections,
      llmCost,
    };
  }

  // ============= Internal Methods =============

  private getFullName(name: string): string {
    if (name.startsWith(this.config.prefix)) return name;
    return `${this.config.prefix}_${name}`;
  }

  private labelsToKey(labels: MetricLabel): string {
    const entries = Object.entries(labels).sort(([a], [b]) => a.localeCompare(b));
    return entries.map(([k, v]) => `${k}="${v}"`).join(',');
  }

  private keyToLabels(key: string): MetricLabel {
    if (!key) return {};
    const labels: MetricLabel = {};
    const matches = key.matchAll(/(\w+)="([^"]+)"/g);
    for (const match of matches) {
      labels[match[1]] = match[2];
    }
    return labels;
  }

  private emitMetric(name: string, type: MetricType, value: number, labels: MetricLabel): void {
    if (this.config.enableRealtime) {
      this.emit('metric', { name, type, value, labels, timestamp: Date.now() });
    }
  }

  private aggregate(): void {
    const now = Date.now();
    const elapsed = now - this.lastAggregation;

    this.emit('aggregation', {
      timestamp: now,
      elapsed,
      summary: this.getSummary(),
    });

    this.lastAggregation = now;
  }

  /**
   * Reset all metrics
   */
  reset(): void {
    this.counters.clear();
    this.gauges.clear();
    this.histograms.clear();
    this.summaries.clear();

    // Re-initialize from definitions
    for (const [name, def] of this.definitions) {
      switch (def.type) {
        case 'counter':
          this.counters.set(name, new Map());
          break;
        case 'gauge':
          this.gauges.set(name, new Map());
          break;
        case 'histogram':
          this.histograms.set(name, new Map());
          break;
        case 'summary':
          this.summaries.set(name, new Map());
          break;
      }
    }

    logger.info('Metrics reset');
  }

  /**
   * Shutdown metrics service
   */
  shutdown(): void {
    if (this.aggregationInterval) {
      clearInterval(this.aggregationInterval);
      this.aggregationInterval = null;
    }
    logger.info('Metrics service shutdown');
  }
}

// ============= Singleton Export =============

let metricsInstance: MetricsService | null = null;

export function getMetrics(): MetricsService {
  if (!metricsInstance) {
    metricsInstance = new MetricsService();
  }
  return metricsInstance;
}

export function shutdownMetrics(): void {
  if (metricsInstance) {
    metricsInstance.shutdown();
    metricsInstance = null;
  }
}
