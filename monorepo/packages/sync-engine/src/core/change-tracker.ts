import { generateUUID, nowTimestamp } from '@lockin/shared';
import type { SyncChange, SyncableTable } from '@lockin/shared';

export interface ChangeTrackerOptions {
  userId: string;
  deviceId: string;
  onChangeDetected?: (change: SyncChange) => void;
}

/**
 * Tracks local changes for synchronization
 */
export class ChangeTracker {
  private userId: string;
  private deviceId: string;
  private pendingChanges: Map<string, SyncChange> = new Map();
  private onChangeDetected?: (change: SyncChange) => void;

  constructor(options: ChangeTrackerOptions) {
    this.userId = options.userId;
    this.deviceId = options.deviceId;
    this.onChangeDetected = options.onChangeDetected;
  }

  /**
   * Record an INSERT operation
   */
  trackInsert<T extends Record<string, unknown>>(
    table: SyncableTable,
    rowId: string,
    data: T
  ): SyncChange {
    return this.recordChange(table, 'INSERT', rowId, data);
  }

  /**
   * Record an UPDATE operation
   */
  trackUpdate<T extends Record<string, unknown>>(
    table: SyncableTable,
    rowId: string,
    data: Partial<T>
  ): SyncChange {
    return this.recordChange(table, 'UPDATE', rowId, data);
  }

  /**
   * Record a DELETE operation
   */
  trackDelete(table: SyncableTable, rowId: string): SyncChange {
    return this.recordChange(table, 'DELETE', rowId, {});
  }

  /**
   * Get all pending changes that haven't been synced
   */
  getPendingChanges(): SyncChange[] {
    return Array.from(this.pendingChanges.values())
      .filter(c => !c.synced)
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  /**
   * Mark changes as synced
   */
  markSynced(changeIds: string[]): void {
    for (const id of changeIds) {
      const change = this.pendingChanges.get(id);
      if (change) {
        change.synced = true;
        change.acknowledged = true;
      }
    }
    
    // Clean up old synced changes
    this.cleanupOldChanges();
  }

  /**
   * Get a specific change by ID
   */
  getChange(changeId: string): SyncChange | undefined {
    return this.pendingChanges.get(changeId);
  }

  /**
   * Clear all changes (e.g., after a full sync)
   */
  clear(): void {
    this.pendingChanges.clear();
  }

  /**
   * Load changes from persistent storage
   */
  loadChanges(changes: SyncChange[]): void {
    for (const change of changes) {
      this.pendingChanges.set(change.id, change);
    }
  }

  /**
   * Export all changes for persistence
   */
  exportChanges(): SyncChange[] {
    return Array.from(this.pendingChanges.values());
  }

  private recordChange(
    table: SyncableTable,
    operation: 'INSERT' | 'UPDATE' | 'DELETE',
    rowId: string,
    data: Record<string, unknown>
  ): SyncChange {
    const change: SyncChange = {
      id: generateUUID(),
      table_name: table,
      operation,
      row_id: rowId,
      data,
      timestamp: nowTimestamp(),
      device_id: this.deviceId,
      user_id: this.userId,
      synced: false,
      acknowledged: false,
    };

    this.pendingChanges.set(change.id, change);
    
    if (this.onChangeDetected) {
      this.onChangeDetected(change);
    }

    return change;
  }

  private cleanupOldChanges(): void {
    const oneHourAgo = nowTimestamp() - (60 * 60 * 1000);
    
    for (const [id, change] of this.pendingChanges) {
      if (change.synced && change.timestamp < oneHourAgo) {
        this.pendingChanges.delete(id);
      }
    }
  }
}

