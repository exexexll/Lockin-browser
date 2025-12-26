// Base entity with common fields
export interface BaseEntity {
  id: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  version: number;
}

// Sync status for entities
export type SyncStatus = 'pending' | 'syncing' | 'synced' | 'error';

// Generic change record for sync
export interface SyncChange {
  id: string;
  user_id: string;
  device_id: string;
  table_name: string;
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  row_id: string;
  data: Record<string, unknown>;
  timestamp: number;
  server_timestamp?: number;
  synced?: boolean;
  acknowledged?: boolean;
}

// Vector clock for conflict resolution
export interface VectorClock {
  [deviceId: string]: number;
}

// API response types
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
  details?: unknown;
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
}
