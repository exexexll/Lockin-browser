/**
 * Cloud Sync Service for Desktop
 * 
 * This service integrates with the Lockin backend to sync:
 * - Tabs across devices
 * - Focus sessions
 * - Research workspaces
 * 
 * Usage in your existing desktop app:
 * 1. Import this service in your main process
 * 2. Initialize with user credentials
 * 3. Call methods to sync data
 */

import { EventEmitter } from 'events';
import type {
  Tab,
  TabGroup,
  FocusSession,
  DeviceInfo,
  SyncChange,
  ResearchWorkspace,
  ResearchDelivery,
} from '@lockin/shared';
import { SyncEngine } from '@lockin/sync-engine';

const API_URL = process.env.LOCKIN_API_URL || 'http://localhost:3001';
const WS_URL = process.env.LOCKIN_WS_URL || 'ws://localhost:3001';

interface CloudSyncConfig {
  deviceId: string;
  deviceName: string;
  platform: string;
  onAuthRequired?: () => void;
  onSyncError?: (error: Error) => void;
}

interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

interface User {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
}

type CloudSyncEvents = {
  'connected': () => void;
  'disconnected': () => void;
  'authenticated': (user: User) => void;
  'auth-error': () => void;
  'tabs-updated': (tabs: Tab[]) => void;
  'tab-created': (tab: Tab, deviceId: string) => void;
  'tab-updated': (tabId: string, updates: Partial<Tab>, deviceId: string) => void;
  'tab-closed': (tabId: string, deviceId: string) => void;
  'session-started': (session: FocusSession, deviceId: string) => void;
  'session-ended': (sessionId: string, deviceId: string) => void;
  'device-online': (device: DeviceInfo) => void;
  'device-offline': (deviceId: string) => void;
  'research-ready': (delivery: ResearchDelivery) => void;
  'sync-error': (error: Error) => void;
};

export class CloudSyncService extends EventEmitter {
  private config: CloudSyncConfig;
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private user: User | null = null;
  private userId: string | null = null;
  private ws: WebSocket | null = null;
  private isConnected = false;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private reconnectTimeout: NodeJS.Timeout | null = null;
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private syncEngine: SyncEngine | null = null;

  // Local state cache
  private remoteTabs: Map<string, Tab> = new Map();
  private remoteGroups: Map<string, TabGroup> = new Map();
  private remoteDevices: Map<string, DeviceInfo> = new Map();
  private activeSession: FocusSession | null = null;

  constructor(config: CloudSyncConfig) {
    super();
    this.config = config;
  }

  // ============= Authentication =============

  async login(email: string, password: string): Promise<User> {
    const response = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        device_info: {
          device_id: this.config.deviceId,
          device_name: this.config.deviceName,
          device_type: 'desktop',
          platform: this.config.platform,
        },
      }),
    });

    const data = await response.json();
    
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Login failed');
    }

    this.setAuth(data.data.tokens, data.data.user);
    this.emit('authenticated', data.data.user);
    
    return data.data.user;
  }

  async register(email: string, password: string, name: string): Promise<User> {
    const response = await fetch(`${API_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        name,
        device_info: {
          device_id: this.config.deviceId,
          device_name: this.config.deviceName,
          device_type: 'desktop',
          platform: this.config.platform,
        },
      }),
    });

    const data = await response.json();
    
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Registration failed');
    }

    this.setAuth(data.data.tokens, data.data.user);
    this.emit('authenticated', data.data.user);
    
    return data.data.user;
  }

  async logout(): Promise<void> {
    if (this.accessToken) {
      try {
        await this.authenticatedFetch(`${API_URL}/api/auth/logout`, { method: 'POST' });
      } catch {
        // Ignore errors
      }
    }
    
    this.disconnect();
    this.clearAuth();
  }

  setAuth(tokens: AuthTokens, user: User): void {
    this.accessToken = tokens.access_token;
    this.refreshToken = tokens.refresh_token;
    this.user = user;
    this.userId = user.id;
    
    // Initialize sync engine
    this.syncEngine = new SyncEngine({
      userId: user.id,
      deviceId: this.config.deviceId,
      conflictStrategy: 'last_write_wins',
      onLocalChange: (change) => this.handleLocalChange(change),
    });
  }

  loadAuth(tokens: AuthTokens, user: User): void {
    this.setAuth(tokens, user);
  }

  clearAuth(): void {
    this.accessToken = null;
    this.refreshToken = null;
    this.user = null;
    this.userId = null;
    this.syncEngine = null;
  }

  isAuthenticated(): boolean {
    return !!this.accessToken && !!this.user;
  }

  getUser(): User | null {
    return this.user;
  }

  getTokens(): { accessToken: string; refreshToken: string } | null {
    if (!this.accessToken || !this.refreshToken) return null;
    return { accessToken: this.accessToken, refreshToken: this.refreshToken };
  }

  // ============= WebSocket Connection =============

  async connect(): Promise<void> {
    if (!this.accessToken) {
      throw new Error('Not authenticated');
    }

    this.disconnect();

    return new Promise((resolve, reject) => {
      const wsUrl = `${WS_URL}/ws?token=${encodeURIComponent(this.accessToken!)}`;
      
      this.ws = new WebSocket(wsUrl);

      const timeout = setTimeout(() => {
        if (this.ws && this.ws.readyState !== WebSocket.OPEN) {
          this.ws.close();
          reject(new Error('Connection timeout'));
        }
      }, 10000);

      this.ws.onopen = () => {
        clearTimeout(timeout);
        console.log('[CloudSync] Connected');
        this.isConnected = true;
        this.reconnectAttempts = 0;
        this.startHeartbeat();
        this.emit('connected');
        resolve();
      };

      this.ws.onclose = (event) => {
        clearTimeout(timeout);
        console.log('[CloudSync] Disconnected:', event.code);
        this.isConnected = false;
        this.stopHeartbeat();
        this.emit('disconnected');
        
        if (event.code !== 1000 && this.reconnectAttempts < this.maxReconnectAttempts) {
          this.scheduleReconnect();
        }
      };

      this.ws.onerror = (error) => {
        clearTimeout(timeout);
        console.error('[CloudSync] Error:', error);
        this.emit('sync-error', new Error('WebSocket error'));
      };

      this.ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          this.handleMessage(message);
        } catch (error) {
          console.error('[CloudSync] Parse error:', error);
        }
      };
    });
  }

  disconnect(): void {
    this.clearReconnect();
    this.stopHeartbeat();
    
    if (this.ws) {
      this.ws.close(1000);
      this.ws = null;
    }
    this.isConnected = false;
  }

  // ============= Tab Sync =============

  // Call this when local tab is created
  trackTabCreated(tab: Tab): void {
    if (!this.syncEngine || !this.isConnected) return;
    
    this.send({
      type: 'tab:create',
      data: { tab },
    });
  }

  // Call this when local tab is updated
  trackTabUpdated(tabId: string, updates: Partial<Tab>): void {
    if (!this.syncEngine || !this.isConnected) return;
    
    this.send({
      type: 'tab:update',
      data: { id: tabId, updates },
    });
  }

  // Call this when local tab is closed
  trackTabClosed(tabId: string): void {
    if (!this.syncEngine || !this.isConnected) return;
    
    this.send({
      type: 'tab:close',
      data: { id: tabId },
    });
  }

  // Call this when tab is activated
  trackTabActivated(tabId: string): void {
    if (!this.syncEngine || !this.isConnected) return;
    
    this.send({
      type: 'tab:activate',
      data: { id: tabId },
    });
  }

  // Call this when tabs are reordered
  trackTabsReordered(tabIds: string[]): void {
    if (!this.syncEngine || !this.isConnected) return;
    
    this.send({
      type: 'tabs:reorder',
      data: { tab_ids: tabIds },
    });
  }

  // Get tabs from other devices
  getRemoteTabs(): Tab[] {
    return Array.from(this.remoteTabs.values())
      .filter(t => t.device_id !== this.config.deviceId);
  }

  getRemoteTabsByDevice(deviceId: string): Tab[] {
    return Array.from(this.remoteTabs.values())
      .filter(t => t.device_id === deviceId);
  }

  // ============= Session Sync =============

  trackSessionStarted(goal: string, context?: string): void {
    if (!this.isConnected) return;
    
    this.send({
      type: 'session:start',
      data: { goal, context },
    });
  }

  trackSessionEnded(sessionId: string, reason?: string): void {
    if (!this.isConnected) return;
    
    this.send({
      type: 'session:end',
      data: { session_id: sessionId, reason },
    });
  }

  getActiveSession(): FocusSession | null {
    return this.activeSession;
  }

  // ============= Devices =============

  getConnectedDevices(): DeviceInfo[] {
    return Array.from(this.remoteDevices.values());
  }

  getOnlineDevices(): DeviceInfo[] {
    return this.getConnectedDevices().filter(d => d.is_online);
  }

  // ============= Research =============

  async createResearch(query: string, options?: {
    max_results?: number;
    target_device_ids?: string[];
  }): Promise<ResearchWorkspace> {
    const response = await this.authenticatedFetch(`${API_URL}/api/research`, {
      method: 'POST',
      body: JSON.stringify({ query, ...options }),
    });

    const data = await response.json();
    
    if (!data.success) {
      throw new Error(data.error || 'Failed to create research');
    }

    return data.data;
  }

  async getResearchDelivery(workspaceId: string): Promise<ResearchDelivery> {
    const response = await this.authenticatedFetch(`${API_URL}/api/research/${workspaceId}/delivery`);
    const data = await response.json();
    
    if (!data.success) {
      throw new Error(data.error || 'Failed to get research delivery');
    }

    return data.data;
  }

  // ============= Full Sync =============

  async performFullSync(): Promise<{
    tabs: Tab[];
    groups: TabGroup[];
    devices: DeviceInfo[];
    activeSession: FocusSession | null;
  }> {
    const response = await this.authenticatedFetch(`${API_URL}/api/sync/full`);
    const data = await response.json();
    
    if (!data.success) {
      throw new Error(data.error || 'Failed to perform full sync');
    }

    // Update local cache
    this.remoteTabs.clear();
    for (const tab of data.data.tabs) {
      this.remoteTabs.set(tab.id, tab);
    }

    this.remoteGroups.clear();
    for (const group of data.data.tab_groups) {
      this.remoteGroups.set(group.id, group);
    }

    this.remoteDevices.clear();
    for (const device of data.data.devices) {
      this.remoteDevices.set(device.id, device);
    }

    this.activeSession = data.data.active_session;

    return {
      tabs: data.data.tabs,
      groups: data.data.tab_groups,
      devices: data.data.devices,
      activeSession: data.data.active_session,
    };
  }

  // ============= Private Methods =============

  private async authenticatedFetch(url: string, options: RequestInit = {}): Promise<Response> {
    if (!this.accessToken) {
      throw new Error('Not authenticated');
    }

    let response = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.accessToken}`,
        'X-Device-Id': this.config.deviceId,
        ...(options.headers || {}),
      },
    });

    if (response.status === 401 && this.refreshToken) {
      try {
        await this.refreshTokens();
        response = await fetch(url, {
          ...options,
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.accessToken}`,
            'X-Device-Id': this.config.deviceId,
            ...(options.headers || {}),
          },
        });
      } catch {
        this.emit('auth-error');
        this.config.onAuthRequired?.();
        throw new Error('Authentication required');
      }
    }

    return response;
  }

  private async refreshTokens(): Promise<void> {
    if (!this.refreshToken) {
      throw new Error('No refresh token');
    }

    const response = await fetch(`${API_URL}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refresh_token: this.refreshToken,
        device_id: this.config.deviceId,
      }),
    });

    const data = await response.json();
    
    if (!response.ok || !data.success) {
      this.clearAuth();
      throw new Error('Token refresh failed');
    }

    this.accessToken = data.data.access_token;
    this.refreshToken = data.data.refresh_token;
  }

  private handleMessage(message: { type: string; data: any }): void {
    const { type, data } = message;

    switch (type) {
      case 'sync:initial':
        this.handleInitialSync(data);
        break;

      case 'tab:created':
        if (data.tab && data.device_id !== this.config.deviceId) {
          this.remoteTabs.set(data.tab.id, data.tab);
          this.emit('tab-created', data.tab, data.device_id);
          this.emit('tabs-updated', Array.from(this.remoteTabs.values()));
        }
        break;

      case 'tab:updated':
        if (data.device_id !== this.config.deviceId) {
          const tab = this.remoteTabs.get(data.id);
          if (tab) {
            Object.assign(tab, data.updates);
            this.emit('tab-updated', data.id, data.updates, data.device_id);
            this.emit('tabs-updated', Array.from(this.remoteTabs.values()));
          }
        }
        break;

      case 'tab:closed':
        if (data.device_id !== this.config.deviceId) {
          this.remoteTabs.delete(data.id);
          this.emit('tab-closed', data.id, data.device_id);
          this.emit('tabs-updated', Array.from(this.remoteTabs.values()));
        }
        break;

      case 'session:started':
        this.activeSession = data.session;
        this.emit('session-started', data.session, data.device_id);
        break;

      case 'session:ended':
        if (this.activeSession?.id === data.session_id) {
          this.activeSession = null;
        }
        this.emit('session-ended', data.session_id, data.device_id);
        break;

      case 'presence:device_online':
        if (data.device) {
          this.remoteDevices.set(data.device.id, data.device);
          this.emit('device-online', data.device);
        }
        break;

      case 'presence:device_offline':
        const device = this.remoteDevices.get(data.device_id);
        if (device) {
          device.is_online = false;
          this.emit('device-offline', data.device_id);
        }
        break;

      case 'research:ready':
        this.emit('research-ready', data.delivery);
        break;
    }
  }

  private handleInitialSync(data: any): void {
    this.remoteTabs.clear();
    for (const tab of data.tabs || []) {
      this.remoteTabs.set(tab.id, tab);
    }

    this.remoteGroups.clear();
    for (const group of data.tab_groups || []) {
      this.remoteGroups.set(group.id, group);
    }

    this.remoteDevices.clear();
    for (const device of data.devices || []) {
      this.remoteDevices.set(device.id, device);
    }

    this.activeSession = data.active_session || null;

    this.emit('tabs-updated', Array.from(this.remoteTabs.values()));
    
    console.log('[CloudSync] Initial sync complete');
  }

  private handleLocalChange(change: SyncChange): void {
    // Queue change for sync
    if (this.isConnected) {
      this.send({
        type: 'sync:push',
        data: { changes: [change] },
      });
    }
  }

  private send(message: any): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnect();
    
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
    
    this.reconnectTimeout = setTimeout(async () => {
      this.reconnectAttempts++;
      try {
        await this.connect();
      } catch (error) {
        console.error('[CloudSync] Reconnect failed:', error);
      }
    }, delay);
  }

  private clearReconnect(): void {
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
      this.reconnectTimeout = null;
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatInterval = setInterval(() => {
      this.send({ type: 'presence:ping' });
    }, 25000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }
}

// Factory function
export function createCloudSync(config: CloudSyncConfig): CloudSyncService {
  return new CloudSyncService(config);
}

// Export types
export type { CloudSyncConfig, AuthTokens, User, CloudSyncEvents };

