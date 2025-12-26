import type { SyncChange } from '@lockin/shared';

export interface QueuedChange {
  change: SyncChange;
  retries: number;
  lastRetry: number;
  error?: string;
}

export interface SyncQueueOptions {
  maxRetries: number;
  retryDelayMs: number;
  batchSize: number;
  onBatchReady?: (changes: SyncChange[]) => Promise<void>;
}

/**
 * Manages a queue of changes to be synced
 */
export class SyncQueue {
  private queue: Map<string, QueuedChange> = new Map();
  private maxRetries: number;
  private retryDelayMs: number;
  private batchSize: number;
  private onBatchReady?: (changes: SyncChange[]) => Promise<void>;
  private processing = false;
  private processInterval: ReturnType<typeof setInterval> | null = null;

  constructor(options: SyncQueueOptions) {
    this.maxRetries = options.maxRetries;
    this.retryDelayMs = options.retryDelayMs;
    this.batchSize = options.batchSize;
    this.onBatchReady = options.onBatchReady;
  }

  /**
   * Add a change to the queue
   */
  enqueue(change: SyncChange): void {
    if (!this.queue.has(change.id)) {
      this.queue.set(change.id, {
        change,
        retries: 0,
        lastRetry: 0,
      });
    }
  }

  /**
   * Add multiple changes to the queue
   */
  enqueueMany(changes: SyncChange[]): void {
    for (const change of changes) {
      this.enqueue(change);
    }
  }

  /**
   * Remove a change from the queue (e.g., after successful sync)
   */
  dequeue(changeId: string): void {
    this.queue.delete(changeId);
  }

  /**
   * Remove multiple changes from the queue
   */
  dequeueMany(changeIds: string[]): void {
    for (const id of changeIds) {
      this.dequeue(id);
    }
  }

  /**
   * Mark a change as failed
   */
  markFailed(changeId: string, error: string): void {
    const queued = this.queue.get(changeId);
    if (queued) {
      queued.retries++;
      queued.lastRetry = Date.now();
      queued.error = error;

      // Remove if max retries exceeded
      if (queued.retries >= this.maxRetries) {
        this.queue.delete(changeId);
        // Could emit event for failed sync
      }
    }
  }

  /**
   * Get changes ready to be synced
   */
  getReadyBatch(): SyncChange[] {
    const now = Date.now();
    const ready: SyncChange[] = [];

    for (const [id, queued] of this.queue) {
      // Skip if recently retried
      if (queued.retries > 0 && now - queued.lastRetry < this.retryDelayMs) {
        continue;
      }

      ready.push(queued.change);

      if (ready.length >= this.batchSize) {
        break;
      }
    }

    // Sort by timestamp for consistent ordering
    return ready.sort((a, b) => a.timestamp - b.timestamp);
  }

  /**
   * Get the count of pending changes
   */
  getPendingCount(): number {
    return this.queue.size;
  }

  /**
   * Check if there are any pending changes
   */
  hasPending(): boolean {
    return this.queue.size > 0;
  }

  /**
   * Start automatic batch processing
   */
  startProcessing(intervalMs: number = 1000): void {
    if (this.processInterval) return;

    this.processInterval = setInterval(async () => {
      if (this.processing || !this.hasPending()) return;

      this.processing = true;
      try {
        const batch = this.getReadyBatch();
        if (batch.length > 0 && this.onBatchReady) {
          await this.onBatchReady(batch);
        }
      } finally {
        this.processing = false;
      }
    }, intervalMs);
  }

  /**
   * Stop automatic batch processing
   */
  stopProcessing(): void {
    if (this.processInterval) {
      clearInterval(this.processInterval);
      this.processInterval = null;
    }
  }

  /**
   * Clear all queued changes
   */
  clear(): void {
    this.queue.clear();
  }

  /**
   * Export queue state for persistence
   */
  export(): SyncChange[] {
    return Array.from(this.queue.values())
      .filter(q => q.retries < this.maxRetries)
      .map(q => q.change);
  }

  /**
   * Import queue state from persistence
   */
  import(changes: SyncChange[]): void {
    for (const change of changes) {
      this.enqueue(change);
    }
  }
}

