import type { SyncChange, VectorClock } from '@lockin/shared';
import { generateUUID, nowMs } from '@lockin/shared';

export interface SyncEngineConfig {
  userId: string;
  deviceId: string;
  conflictStrategy: 'last_write_wins' | 'first_write_wins' | 'custom';
  onLocalChange?: (change: SyncChange) => void;
  onConflict?: (local: SyncChange, remote: SyncChange) => SyncChange;
}

export interface ChangeRecord {
  id: string;
  tableName: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  rowId: string;
  data: Record<string, unknown>;
  timestamp: number;
  synced: boolean;
  acknowledged: boolean;
}

export class SyncEngine {
  private config: SyncEngineConfig;
  private vectorClock: VectorClock = {};
  private pendingChanges: Map<string, ChangeRecord> = new Map();
  private lastSyncTimestamp: number = 0;
  private changeListeners: Set<(change: SyncChange) => void> = new Set();

  constructor(config: SyncEngineConfig) {
    this.config = config;
    this.vectorClock[config.deviceId] = 0;
  }

  // Track a local change
  trackChange(
    tableName: string,
    operation: 'INSERT' | 'UPDATE' | 'DELETE',
    rowId: string,
    data: Record<string, unknown>
  ): SyncChange {
    const timestamp = nowMs();
    
    // Increment vector clock
    this.vectorClock[this.config.deviceId] = timestamp;
    
    const change: SyncChange = {
      id: generateUUID(),
      user_id: this.config.userId,
      device_id: this.config.deviceId,
      table_name: tableName,
      operation,
      row_id: rowId,
      data,
      timestamp,
      synced: false,
      acknowledged: false,
    };

    this.pendingChanges.set(change.id, {
      id: change.id,
      tableName: change.table_name,
      operation: change.operation,
      rowId: change.row_id,
      data: change.data,
      timestamp: change.timestamp,
      synced: false,
      acknowledged: false,
    });

    // Notify listeners
    this.config.onLocalChange?.(change);
    this.changeListeners.forEach(listener => listener(change));

    return change;
  }

  // Apply remote changes
  applyRemoteChanges(changes: SyncChange[]): { applied: SyncChange[]; conflicts: SyncChange[] } {
    const applied: SyncChange[] = [];
    const conflicts: SyncChange[] = [];

    for (const remote of changes) {
      // Check for conflicts with pending local changes
      const localConflict = Array.from(this.pendingChanges.values()).find(
        local => local.rowId === remote.row_id && 
                 local.tableName === remote.table_name &&
                 !local.acknowledged
      );

      if (localConflict) {
        const resolved = this.resolveConflict(
          this.recordToChange(localConflict),
          remote
        );
        
        if (resolved.id === remote.id) {
          // Remote wins
          applied.push(remote);
          this.pendingChanges.delete(localConflict.id);
        } else {
          // Local wins
          conflicts.push(remote);
        }
      } else {
        // No conflict, apply directly
        applied.push(remote);
      }

      // Update vector clock
      if (remote.timestamp > (this.vectorClock[remote.device_id] || 0)) {
        this.vectorClock[remote.device_id] = remote.timestamp;
      }
    }

    // Update last sync timestamp
    const maxTimestamp = Math.max(...changes.map(c => c.server_timestamp || c.timestamp));
    if (maxTimestamp > this.lastSyncTimestamp) {
      this.lastSyncTimestamp = maxTimestamp;
    }

    return { applied, conflicts };
  }

  // Acknowledge synced changes
  acknowledgeChanges(changeIds: string[]): void {
    for (const id of changeIds) {
      const record = this.pendingChanges.get(id);
      if (record) {
        record.synced = true;
        record.acknowledged = true;
      }
    }
    
    // Clean up acknowledged changes older than 1 hour
    const oneHourAgo = nowMs() - 3600000;
    for (const [id, record] of this.pendingChanges) {
      if (record.acknowledged && record.timestamp < oneHourAgo) {
        this.pendingChanges.delete(id);
      }
    }
  }

  // Get pending changes to sync
  getPendingChanges(): SyncChange[] {
    return Array.from(this.pendingChanges.values())
      .filter(record => !record.synced)
      .map(record => this.recordToChange(record));
  }

  // Get changes since timestamp for a specific table
  getChangesSince(tableName: string, sinceTimestamp: number): SyncChange[] {
    return Array.from(this.pendingChanges.values())
      .filter(record => 
        record.tableName === tableName && 
        record.timestamp > sinceTimestamp
      )
      .map(record => this.recordToChange(record))
      .sort((a, b) => a.timestamp - b.timestamp);
  }

  // Get current vector clock
  getVectorClock(): VectorClock {
    return { ...this.vectorClock };
  }

  // Get last sync timestamp
  getLastSyncTimestamp(): number {
    return this.lastSyncTimestamp;
  }

  // Set last sync timestamp (e.g., from server)
  setLastSyncTimestamp(timestamp: number): void {
    this.lastSyncTimestamp = timestamp;
  }

  // Subscribe to changes
  onChangeTracked(listener: (change: SyncChange) => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  // Clear all pending changes (use with caution)
  clearPendingChanges(): void {
    this.pendingChanges.clear();
  }

  // Private methods

  private resolveConflict(local: SyncChange, remote: SyncChange): SyncChange {
    if (this.config.conflictStrategy === 'custom' && this.config.onConflict) {
      return this.config.onConflict(local, remote);
    }

    if (this.config.conflictStrategy === 'first_write_wins') {
      return local.timestamp <= remote.timestamp ? local : remote;
    }

    // Default: last_write_wins
    return local.timestamp >= remote.timestamp ? local : remote;
  }

  private recordToChange(record: ChangeRecord): SyncChange {
    return {
      id: record.id,
      user_id: this.config.userId,
      device_id: this.config.deviceId,
      table_name: record.tableName,
      operation: record.operation,
      row_id: record.rowId,
      data: record.data,
      timestamp: record.timestamp,
      synced: record.synced,
      acknowledged: record.acknowledged,
    };
  }
}

// Export additional utilities
export { generateUUID, nowMs };
export type { SyncChange, VectorClock };
