import type { SyncChange, SyncConflict, ConflictResolution } from '@lockin/shared';
import { nowISO } from '@lockin/shared';
import { VectorClockManager } from './vector-clock';

export type ConflictStrategy = 'last_write_wins' | 'server_wins' | 'merge' | 'manual';

export interface ConflictResolverOptions {
  strategy: ConflictStrategy;
  customMerge?: (local: SyncChange, remote: SyncChange) => Record<string, unknown>;
}

/**
 * Resolves conflicts between local and remote changes
 */
export class ConflictResolver {
  private strategy: ConflictStrategy;
  private customMerge?: (local: SyncChange, remote: SyncChange) => Record<string, unknown>;

  constructor(options: ConflictResolverOptions) {
    this.strategy = options.strategy;
    this.customMerge = options.customMerge;
  }

  /**
   * Detect if two changes conflict
   */
  detectConflict(local: SyncChange, remote: SyncChange): boolean {
    // Same row, different devices
    if (local.row_id !== remote.row_id) return false;
    if (local.table_name !== remote.table_name) return false;
    if (local.device_id === remote.device_id) return false;

    // Both are modifications (not one overwriting the other's initial state)
    if (local.operation === 'INSERT' && remote.operation === 'INSERT') {
      return true;
    }

    // DELETE vs UPDATE conflict
    if (
      (local.operation === 'DELETE' && remote.operation !== 'DELETE') ||
      (remote.operation === 'DELETE' && local.operation !== 'DELETE')
    ) {
      return true;
    }

    // Both UPDATE the same entity
    if (local.operation === 'UPDATE' && remote.operation === 'UPDATE') {
      return true;
    }

    return false;
  }

  /**
   * Resolve a conflict between local and remote changes
   */
  resolve(local: SyncChange, remote: SyncChange): ConflictResolution {
    switch (this.strategy) {
      case 'last_write_wins':
        return this.resolveLastWriteWins(local, remote);
      
      case 'server_wins':
        return this.resolveServerWins(local, remote);
      
      case 'merge':
        return this.resolveMerge(local, remote);
      
      case 'manual':
        // Return unresolved for user decision
        return {
          strategy: 'manual',
          resolved_data: {},
          winning_change_id: '',
          losing_change_id: '',
          resolved_at: nowISO(),
        };
      
      default:
        return this.resolveLastWriteWins(local, remote);
    }
  }

  /**
   * Create a SyncConflict object for UI presentation
   */
  createConflictReport(local: SyncChange, remote: SyncChange): SyncConflict {
    const suggestedResolution = this.strategy === 'last_write_wins'
      ? (local.timestamp > remote.timestamp ? 'keep_local' : 'keep_remote')
      : 'keep_remote';

    let mergedData: Record<string, unknown> | undefined;
    if (this.strategy === 'merge') {
      mergedData = this.mergeData(local, remote);
    }

    return {
      id: `conflict_${local.id}_${remote.id}`,
      table_name: local.table_name,
      row_id: local.row_id,
      local_change: local,
      remote_change: remote,
      local_version: local.timestamp,
      remote_version: remote.server_timestamp || remote.timestamp,
      suggested_resolution: suggestedResolution as any,
      merged_data: mergedData,
    };
  }

  private resolveLastWriteWins(local: SyncChange, remote: SyncChange): ConflictResolution {
    const localTime = local.timestamp;
    const remoteTime = remote.server_timestamp || remote.timestamp;

    if (localTime >= remoteTime) {
      return {
        strategy: 'last_write_wins',
        resolved_data: local.data,
        winning_change_id: local.id,
        losing_change_id: remote.id,
        resolved_at: nowISO(),
      };
    } else {
      return {
        strategy: 'last_write_wins',
        resolved_data: remote.data,
        winning_change_id: remote.id,
        losing_change_id: local.id,
        resolved_at: nowISO(),
      };
    }
  }

  private resolveServerWins(local: SyncChange, remote: SyncChange): ConflictResolution {
    return {
      strategy: 'last_write_wins', // Server always wins
      resolved_data: remote.data,
      winning_change_id: remote.id,
      losing_change_id: local.id,
      resolved_at: nowISO(),
    };
  }

  private resolveMerge(local: SyncChange, remote: SyncChange): ConflictResolution {
    const mergedData = this.mergeData(local, remote);

    return {
      strategy: 'merge',
      resolved_data: mergedData,
      winning_change_id: `merged_${local.id}_${remote.id}`,
      losing_change_id: '',
      resolved_at: nowISO(),
    };
  }

  private mergeData(local: SyncChange, remote: SyncChange): Record<string, unknown> {
    if (this.customMerge) {
      return this.customMerge(local, remote);
    }

    // Default merge: prefer remote for conflicts, keep local unique fields
    const localData = local.data || {};
    const remoteData = remote.data || {};

    // Get all keys from both objects
    const allKeys = new Set([...Object.keys(localData), ...Object.keys(remoteData)]);
    const merged: Record<string, unknown> = {};

    for (const key of allKeys) {
      const localValue = localData[key];
      const remoteValue = remoteData[key];

      if (localValue === undefined) {
        merged[key] = remoteValue;
      } else if (remoteValue === undefined) {
        merged[key] = localValue;
      } else if (this.isArray(localValue) && this.isArray(remoteValue)) {
        // Merge arrays
        merged[key] = this.mergeArrays(localValue, remoteValue);
      } else if (local.timestamp > (remote.server_timestamp || remote.timestamp)) {
        // Local is newer
        merged[key] = localValue;
      } else {
        // Remote is newer
        merged[key] = remoteValue;
      }
    }

    return merged;
  }

  private isArray(value: unknown): value is unknown[] {
    return Array.isArray(value);
  }

  private mergeArrays(local: unknown[], remote: unknown[]): unknown[] {
    // Simple union merge for arrays of primitives
    const seen = new Set<string>();
    const merged: unknown[] = [];

    for (const item of [...local, ...remote]) {
      const key = JSON.stringify(item);
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }

    return merged;
  }
}

