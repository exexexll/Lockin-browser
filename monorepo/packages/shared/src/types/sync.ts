import type { SyncChange, VectorClock } from './base';
import type { Tab, TabGroup } from './tab';
import type { FocusSession } from './session';
import type { DeviceInfo } from './user';

// Sync payload sent to/from server
export interface SyncPayload {
  changes: SyncChange[];
  last_sync_timestamp: number;
  vector_clock?: VectorClock;
}

// Sync event types
export type SyncEventType = 
  | 'sync:initial'
  | 'sync:changes'
  | 'sync:ack'
  | 'tab:created'
  | 'tab:updated'
  | 'tab:closed'
  | 'tab:activated'
  | 'tabs:reordered'
  | 'group:created'
  | 'group:updated'
  | 'group:deleted'
  | 'session:started'
  | 'session:updated'
  | 'session:ended'
  | 'presence:device_online'
  | 'presence:device_offline'
  | 'presence:ping'
  | 'presence:pong'
  | 'presence:activity'
  | 'research:ready'
  | 'error';

// Sync message
export interface SyncMessage<T = unknown> {
  type: SyncEventType;
  data: T;
  timestamp?: number;
}

// Initial sync data
export interface InitialSyncData {
  tabs: Tab[];
  tab_groups: TabGroup[];
  active_session: FocusSession | null;
  devices: DeviceInfo[];
  last_sync_timestamp: number;
}

// Sync acknowledgment
export interface SyncAck {
  change_ids: string[];
  server_timestamps: Record<string, number>;
}

// Presence activity data
export interface PresenceActivity {
  device_id: string;
  current_url?: string;
  is_active: boolean;
  last_active_at: string;
}
