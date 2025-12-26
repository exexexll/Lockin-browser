/**
 * Desktop Sync Service
 * Connects the desktop browser to the Lockin backend for real-time sync
 */

import { EventEmitter } from 'events';
import { v4 as uuidv4 } from 'uuid';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';
import { app, safeStorage } from 'electron';

const API_URL = process.env.LOCKIN_API_URL || 'http://localhost:3001';
const WS_URL = (process.env.LOCKIN_WS_URL || 'ws://localhost:3001');

// Auth persistence file path
const AUTH_FILE_NAME = 'sync-auth.enc';

export interface SyncDevice {
  id: string;
  name: string;
  type: 'desktop' | 'mobile' | 'web';
  platform: string;
  is_online: boolean;
  last_seen: string;
  app_version: string;
}

export interface SyncTab {
  id: string;
  url: string;
  title: string;
  favicon?: string;
  is_active: boolean;
  is_pinned: boolean;
  position: number;
  device_id: string;
  user_id: string;
  created_at: string;
  updated_at: string;
  version?: number; // For conflict resolution (incremented on each change)
}

export interface SyncSession {
  id: string;
  goal: string;
  status: 'active' | 'paused' | 'completed' | 'abandoned';
  start_time: string;
  end_time?: string;
  duration_seconds: number;
}

export interface SyncGroup {
  id: string;
  name: string;
  color: string;
  device_id: string;
  user_id: string;
  collapsed?: boolean;
  position?: number;
  created_at: string;
  updated_at: string;
}

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  visited_at: string;
  device_id?: string;
  favicon?: string;
}

// Auth response type
interface AuthResponse {
  success: boolean;
  error?: string;
  data?: {
    tokens: { access_token: string; refresh_token: string };
    user: User;
  };
}

interface AuthTokens {
  access_token: string;
  refresh_token: string;
}

interface User {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
}

// Persisted auth data structure
interface PersistedAuth {
  accessToken: string;
  refreshToken: string;
  user: User;
  deviceId: string;
  savedAt: string;
}

// Offline change queue
interface PendingChange {
  id: string;
  type: string;
  data: any;
  timestamp: string;
  retries: number;
}

const PENDING_CHANGES_FILE = 'pending-sync-changes.json';

class DesktopSyncService extends EventEmitter {
  private deviceId: string;
  private deviceName: string;
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private user: User | null = null;
  private ws: WebSocket | null = null;
  private isConnected = false;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private reconnectTimeout: NodeJS.Timeout | null = null;
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private authFilePath: string;

  // Unified cache - ALL tabs/history/groups from ALL devices
  private allTabs: Map<string, SyncTab> = new Map();
  private allGroups: Map<string, SyncGroup> = new Map();
  private allDevices: Map<string, SyncDevice> = new Map();
  private activeSession: SyncSession | null = null;
  private history: HistoryEntry[] = [];
  
  // Mobile apps detected on connected devices
  private mobileInstalledApps: Array<{
    name: string;
    scheme: string;
    bundleId: string;
    category: string;
    deviceId?: string;
  }> = [];
  
  // Offline change queue
  private pendingChanges: PendingChange[] = [];
  private pendingChangesFilePath: string = '';

  constructor() {
    super();
    // Generate or load persistent device ID
    this.deviceId = this.getOrCreateDeviceId();
    this.deviceName = `${os.hostname()} - Desktop`;
    
    // Initialize auth file path (will be set properly when app is ready)
    this.authFilePath = '';
  }

  /**
   * Initialize auth persistence - call this after app is ready
   */
  initializeAuthPersistence(): void {
    try {
      const userDataPath = app.getPath('userData');
      this.authFilePath = path.join(userDataPath, AUTH_FILE_NAME);
      this.pendingChangesFilePath = path.join(userDataPath, PENDING_CHANGES_FILE);
      console.log('[SyncService] Auth persistence initialized:', this.authFilePath);
      
      // Load any pending changes from previous session
      this.loadPendingChanges();
    } catch (error) {
      console.error('[SyncService] Failed to initialize auth persistence:', error);
    }
  }

  // ============= Offline Change Queue =============

  /**
   * Load pending changes from disk
   */
  private loadPendingChanges(): void {
    try {
      if (fs.existsSync(this.pendingChangesFilePath)) {
        const data = fs.readFileSync(this.pendingChangesFilePath, 'utf-8');
        this.pendingChanges = JSON.parse(data);
        console.log(`[SyncService] Loaded ${this.pendingChanges.length} pending changes`);
      }
    } catch (error) {
      console.error('[SyncService] Failed to load pending changes:', error);
      this.pendingChanges = [];
    }
  }

  /**
   * Save pending changes to disk
   */
  private savePendingChanges(): void {
    try {
      if (!this.pendingChangesFilePath) return;
      fs.writeFileSync(this.pendingChangesFilePath, JSON.stringify(this.pendingChanges));
    } catch (error) {
      console.error('[SyncService] Failed to save pending changes:', error);
    }
  }

  /**
   * Queue a change for later sync when offline
   */
  private queueChange(type: string, data: any): void {
    const change: PendingChange = {
      id: uuidv4(),
      type,
      data,
      timestamp: new Date().toISOString(),
      retries: 0,
    };
    this.pendingChanges.push(change);
    this.savePendingChanges();
    console.log(`[SyncService] Queued offline change: ${type}`);
  }

  /**
   * Flush pending changes when back online
   */
  private async flushPendingChanges(): Promise<void> {
    if (this.pendingChanges.length === 0) return;
    
    console.log(`[SyncService] Flushing ${this.pendingChanges.length} pending changes...`);
    
    const changesToProcess = [...this.pendingChanges];
    this.pendingChanges = [];
    
    for (const change of changesToProcess) {
      try {
        // Send via WebSocket
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: change.type, data: change.data }));
        } else {
          // Re-queue if still not connected
          this.pendingChanges.push(change);
        }
      } catch (error) {
        console.error(`[SyncService] Failed to flush change ${change.type}:`, error);
        // Re-queue with incremented retry count
        if (change.retries < 3) {
          change.retries++;
          this.pendingChanges.push(change);
        }
      }
    }
    
    this.savePendingChanges();
    
    if (this.pendingChanges.length > 0) {
      console.log(`[SyncService] ${this.pendingChanges.length} changes still pending`);
    } else {
      console.log('[SyncService] All pending changes flushed');
    }
  }

  /**
   * Get count of pending changes
   */
  getPendingChangesCount(): number {
    return this.pendingChanges.length;
  }

  /**
   * Restore auth state from disk on startup
   * Returns true if auth was restored and connection should be attempted
   */
  async restoreAuth(): Promise<boolean> {
    if (!this.authFilePath) {
      this.initializeAuthPersistence();
    }

    try {
      if (!fs.existsSync(this.authFilePath)) {
        console.log('[SyncService] No saved auth found');
        return false;
      }

      const encryptedData = fs.readFileSync(this.authFilePath);
      
      // Check if safeStorage is available
      if (!safeStorage.isEncryptionAvailable()) {
        console.warn('[SyncService] SafeStorage not available, cannot restore auth');
        return false;
      }

      const decryptedJson = safeStorage.decryptString(encryptedData);
      const authData: PersistedAuth = JSON.parse(decryptedJson);

      // Validate auth data
      if (!authData.accessToken || !authData.refreshToken || !authData.user) {
        console.warn('[SyncService] Invalid auth data, clearing');
        this.clearPersistedAuth();
        return false;
      }

      // Check if auth was saved recently (within 30 days)
      const savedAt = new Date(authData.savedAt);
      const daysSinceSaved = (Date.now() - savedAt.getTime()) / (1000 * 60 * 60 * 24);
      if (daysSinceSaved > 30) {
        console.log('[SyncService] Auth expired (>30 days), clearing');
        this.clearPersistedAuth();
        return false;
      }

      // Restore auth state
      this.accessToken = authData.accessToken;
      this.refreshToken = authData.refreshToken;
      this.user = authData.user;
      
      // Use saved device ID for consistency
      if (authData.deviceId) {
        this.deviceId = authData.deviceId;
      }

      console.log('[SyncService] Auth restored for user:', this.user.email);
      this.emit('authenticated', this.user);
      return true;
    } catch (error) {
      console.error('[SyncService] Failed to restore auth:', error);
      this.clearPersistedAuth();
      return false;
    }
  }

  /**
   * Persist auth state to disk (encrypted)
   */
  private persistAuth(): void {
    if (!this.authFilePath) {
      this.initializeAuthPersistence();
    }

    if (!this.accessToken || !this.refreshToken || !this.user) {
      console.log('[SyncService] No auth to persist');
      return;
    }

    try {
      if (!safeStorage.isEncryptionAvailable()) {
        console.warn('[SyncService] SafeStorage not available, cannot persist auth');
        return;
      }

      const authData: PersistedAuth = {
        accessToken: this.accessToken,
        refreshToken: this.refreshToken,
        user: this.user,
        deviceId: this.deviceId,
        savedAt: new Date().toISOString(),
      };

      const jsonData = JSON.stringify(authData);
      const encryptedData = safeStorage.encryptString(jsonData);
      
      fs.writeFileSync(this.authFilePath, encryptedData);
      console.log('[SyncService] Auth persisted successfully');
    } catch (error) {
      console.error('[SyncService] Failed to persist auth:', error);
    }
  }

  /**
   * Clear persisted auth from disk
   */
  private clearPersistedAuth(): void {
    try {
      if (this.authFilePath && fs.existsSync(this.authFilePath)) {
        fs.unlinkSync(this.authFilePath);
        console.log('[SyncService] Persisted auth cleared');
      }
    } catch (error) {
      console.error('[SyncService] Failed to clear persisted auth:', error);
    }
  }

  private getOrCreateDeviceId(): string {
    // In production, this would be stored persistently
    // For now, generate a consistent ID based on machine
    const machineId = `${os.hostname()}-${os.platform()}-${os.arch()}`;
    // Simple hash to create consistent UUID-like ID
    let hash = 0;
    for (let i = 0; i < machineId.length; i++) {
      const char = machineId.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return `desktop-${Math.abs(hash).toString(16).padStart(8, '0')}`;
  }

  // ============= Authentication =============

  async login(email: string, password: string): Promise<User> {
    console.log('[SyncService] Login attempt for:', email, 'to:', API_URL);
    const response = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        device_info: {
          device_id: this.deviceId,
          device_name: this.deviceName,
          device_type: 'desktop',
          platform: `${os.platform()} ${os.release()}`,
        },
      }),
    });

    const data = await response.json() as AuthResponse;
    
    if (!response.ok || !data.success) {
      console.error('[SyncService] Login failed:', data.error);
      throw new Error(data.error || 'Login failed');
    }

    // Backend returns { success, data: { tokens, user } }
    this.accessToken = data.data!.tokens.access_token;
    this.refreshToken = data.data!.tokens.refresh_token;
    this.user = data.data!.user;

    // Persist auth for next startup
    this.persistAuth();

    console.log('[SyncService] Login successful, connecting to WebSocket...');
    
    // Connect to WebSocket after login
    await this.connect();

    this.emit('authenticated', this.user);
    return this.user!;
  }

  async register(email: string, password: string, name: string): Promise<User> {
    console.log('[SyncService] Register attempt for:', email, 'to:', API_URL);
    const response = await fetch(`${API_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        name,
        device_info: {
          device_id: this.deviceId,
          device_name: this.deviceName,
          device_type: 'desktop',
          platform: `${os.platform()} ${os.release()}`,
        },
      }),
    });

    const data = await response.json() as AuthResponse;
    
    if (!response.ok || !data.success) {
      console.error('[SyncService] Registration failed:', data.error);
      throw new Error(data.error || 'Registration failed');
    }

    // Backend returns { success, data: { tokens, user } }
    this.accessToken = data.data!.tokens.access_token;
    this.refreshToken = data.data!.tokens.refresh_token;
    this.user = data.data!.user;

    // Persist auth for next startup
    this.persistAuth();

    console.log('[SyncService] Registration successful, connecting to WebSocket...');
    await this.connect();

    this.emit('authenticated', this.user);
    return this.user!;
  }

  setAuth(accessToken: string, refreshToken: string, user: User): void {
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
    this.user = user;
  }

  logout(): void {
    this.disconnect();
    this.accessToken = null;
    this.refreshToken = null;
    this.user = null;
    this.allTabs.clear();
    this.allGroups.clear();
    this.allDevices.clear();
    
    // Clear persisted auth
    this.clearPersistedAuth();
    
    this.emit('logged-out');
  }

  isAuthenticated(): boolean {
    return !!this.accessToken && !!this.user;
  }

  getUser(): User | null {
    return this.user;
  }

  // ============= WebSocket Connection =============

  async connect(): Promise<void> {
    if (!this.accessToken) {
      throw new Error('Not authenticated');
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return; // Already connected
    }

    return new Promise((resolve, reject) => {
      try {
        const wsUrl = `${WS_URL}/ws?token=${encodeURIComponent(this.accessToken!)}`;
        console.log('[SyncService] Connecting to:', WS_URL);

        this.ws = new WebSocket(wsUrl);

        const timeout = setTimeout(() => {
          if (this.ws && this.ws.readyState !== WebSocket.OPEN) {
            this.ws.close();
            reject(new Error('Connection timeout'));
          }
        }, 15000);

        this.ws.onopen = () => {
          clearTimeout(timeout);
          console.log('[SyncService] Connected');
          this.isConnected = true;
          this.reconnectAttempts = 0;
          this.startHeartbeat();
          this.emit('connected');
          
          // Flush any pending changes from offline period
          setTimeout(() => this.flushPendingChanges(), 1000);
          
          resolve();
        };

        this.ws.onclose = (event) => {
          clearTimeout(timeout);
          console.log('[SyncService] Disconnected:', event.code);
          this.isConnected = false;
          this.stopHeartbeat();
          this.emit('disconnected');

          // Reconnect on unexpected closure
          if (event.code !== 1000 && event.code !== 4002 && this.accessToken) {
            this.scheduleReconnect();
          }
        };

        this.ws.onerror = (error) => {
          console.error('[SyncService] WebSocket error:', error);
          // Use 'ws-error' instead of 'error' to avoid Node.js EventEmitter crash
          // when no error listener is registered
          this.emit('ws-error', error);
        };

        this.ws.onmessage = (event) => {
          try {
            const message = JSON.parse(event.data);
            this.handleMessage(message);
          } catch (error) {
            console.error('[SyncService] Message parse error:', error);
          }
        };
      } catch (error) {
        reject(error);
      }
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

  private handleMessage(message: { type: string; data: any }): void {
    const { type, data } = message;
    console.log('[SyncService] Received:', type);

    switch (type) {
      case 'sync:initial':
        this.handleInitialSync(data);
        break;

      case 'tab:created':
        // Just update cache - NO sync to desktop tabs (unless from AI Research)
        if (data.tab) {
          this.allTabs.set(data.tab.id, data.tab);
          this.emit('tabs-updated', this.getAllTabs());
          console.log('[SyncService] Tab created (history only, no sync):', data.tab.url?.substring(0, 50));
        }
        break;

      case 'tab:updated':
        // Just update cache - NO sync to desktop tabs (unless from AI Research)
        const existingTab = this.allTabs.get(data.id);
        if (existingTab) {
          Object.assign(existingTab, data.updates);
        } else {
          this.allTabs.set(data.id, { id: data.id, ...data.updates });
        }
        this.emit('tabs-updated', this.getAllTabs());
        console.log('[SyncService] Tab updated (history only, no sync):', data.updates?.url?.substring(0, 50));
        break;

      case 'tab:closed':
        // Just update cache - NO sync to desktop tabs
        this.allTabs.delete(data.id);
        this.emit('tabs-updated', this.getAllTabs());
        console.log('[SyncService] Tab closed (history only, no sync):', data.id);
        break;

      case 'session:started':
        this.activeSession = data.session;
        this.emit('session-started', data.session);
        break;

      case 'session:ended':
        if (this.activeSession?.id === data.session_id) {
          this.activeSession = null;
        }
        this.emit('session-ended', data.session_id);
        break;

      case 'presence:device_online':
        if (data.device) {
          this.allDevices.set(data.device.id, data.device);
          this.emit('devices-updated', this.getAllDevices());
        }
        break;

      case 'presence:device_offline':
        const device = this.allDevices.get(data.device_id);
        if (device) {
          device.is_online = false;
          this.emit('devices-updated', this.getAllDevices());
        }
        break;

      case 'history:added':
        if (data.entry) {
          this.history.unshift(data.entry);
          this.emit('history-updated', this.history);
        }
        break;

      // Handle group/album events from other devices
      case 'group:created':
        if (data.group) {
          console.log('[SyncService] Remote group created:', data.group.name);
          this.allGroups.set(data.group.id, data.group);
          this.emit('group-created', data.group, data.device_id);
          this.emit('groups-updated', this.getAllGroups());
        }
        break;

      case 'group:updated':
        if (data.id && data.updates) {
          const existingGroup = this.allGroups.get(data.id);
          if (existingGroup) {
            Object.assign(existingGroup, data.updates);
            this.emit('group-updated', data.id, data.updates, data.device_id);
            this.emit('groups-updated', this.getAllGroups());
          }
        }
        break;

      case 'group:deleted':
        if (data.id) {
          this.allGroups.delete(data.id);
          this.emit('group-deleted', data.id, data.device_id);
          this.emit('groups-updated', this.getAllGroups());
        }
        break;

      // Handle commands from mobile (research_complete, open_tabs, etc.)
      case 'command:research_complete':
        console.log('[SyncService] Research complete command received:', data);
        this.emit('command:research_complete', data);
        // Acknowledge the command
        if (data.action_id) {
          this.send({ type: 'command:ack', data: { action_id: data.action_id, success: true } });
        }
        break;

      case 'command:open_tabs':
        console.log('[SyncService] Open tabs command received:', data);
        this.emit('command:open_tabs', data);
        if (data.action_id) {
          this.send({ type: 'command:ack', data: { action_id: data.action_id, success: true } });
        }
        break;

      case 'command:create_album':
        console.log('[SyncService] Create album command received:', data);
        this.emit('command:create_album', data);
        if (data.action_id) {
          this.send({ type: 'command:ack', data: { action_id: data.action_id, success: true } });
        }
        break;

      case 'pending_actions:summary':
        console.log('[SyncService] Pending actions summary:', data);
        this.emit('pending-actions', data);
        break;

      case 'device:apps':
        // Mobile device sent its installed apps list
        console.log('[SyncService] Received mobile apps from device:', data.device_id);
        this.handleMobileAppsUpdate(data);
        break;
      
      case 'focus_lock:deactivated':
        // Mobile device turned off focus lock - sync with desktop
        console.log('[SyncService] Focus lock turned off by mobile device:', data.device_id);
        this.emit('focus-lock-deactivated-by-mobile', data);
        break;
      
      case 'focus_lock:emergency_request':
        // Mobile device requested emergency unlock
        console.log('[SyncService] Emergency unlock request from device:', data.device_id);
        this.emit('focus-lock-emergency', data);
        break;

      default:
        // Handle any other command: prefixed messages
        if (type.startsWith('command:')) {
          const commandType = type.replace('command:', '');
          console.log('[SyncService] Generic command received:', commandType, data);
          this.emit(`command:${commandType}`, data);
          if (data.action_id) {
            this.send({ type: 'command:ack', data: { action_id: data.action_id, success: true } });
          }
        }
        break;
    }
  }

  // Callback to get local tabs for initial sync merge
  private getLocalTabsCallback: (() => Array<{ id: string; url: string; title: string; favicon?: string }>) | null = null;

  /**
   * Set a callback to retrieve local tabs for initial sync merge
   * This allows the TabManager to provide its tabs for syncing
   */
  setLocalTabsProvider(callback: () => Array<{ id: string; url: string; title: string; favicon?: string }>): void {
    this.getLocalTabsCallback = callback;
  }

  private handleInitialSync(data: any): void {
    // Load ALL tabs from all devices (from server)
    const serverTabUrls = new Set<string>();
    this.allTabs.clear();
    for (const tab of data.tabs || []) {
      this.allTabs.set(tab.id, tab);
      if (tab.url) serverTabUrls.add(tab.url);
    }

    // Load all devices
    this.allDevices.clear();
    for (const device of data.devices || []) {
      this.allDevices.set(device.id, device);
    }

    // Load all groups
    this.allGroups.clear();
    for (const group of data.tab_groups || []) {
      this.allGroups.set(group.id, group);
    }

    // Load active session
    this.activeSession = data.active_session || null;

    console.log('[SyncService] Initial sync from server:', {
      tabs: this.allTabs.size,
      groups: this.allGroups.size,
      devices: this.allDevices.size,
    });

    // **MERGE LOCAL TABS**: Push local tabs that aren't already on the server
    if (this.getLocalTabsCallback) {
      const localTabs = this.getLocalTabsCallback();
      let syncedCount = 0;
      
      for (const localTab of localTabs) {
        // Skip tabs without URLs or internal URLs
        if (!localTab.url || localTab.url.startsWith('lockin://') || !localTab.url.startsWith('http')) {
          continue;
        }
        
        // Check if URL already exists on server (avoid duplicates)
        if (!serverTabUrls.has(localTab.url)) {
          console.log('[SyncService] Syncing local tab to server:', localTab.url);
          this.trackTabCreated(localTab);
          syncedCount++;
        }
      }
      
      if (syncedCount > 0) {
        console.log(`[SyncService] Merged ${syncedCount} local tabs to server`);
      }
    }

    // Emit remote tabs that should be opened locally (from other devices)
    const remoteTabs = Array.from(this.allTabs.values()).filter(
      tab => tab.device_id && tab.device_id !== this.deviceId && tab.url?.startsWith('http')
    );
    if (remoteTabs.length > 0) {
      console.log(`[SyncService] Emitting ${remoteTabs.length} remote tabs for local opening`);
      this.emit('initial-remote-tabs', remoteTabs);
    }

    this.emit('synced');
    this.emit('tabs-updated', this.getAllTabs());
    this.emit('groups-updated', this.getAllGroups());
    this.emit('devices-updated', this.getAllDevices());
  }

  private send(message: { type: string; data?: any }): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    } else if (this.accessToken && message.data !== undefined) {
      // Queue for later if authenticated but not connected (skip heartbeats)
      this.queueChange(message.type, message.data);
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.log('[SyncService] Max reconnect attempts reached');
      return;
    }

    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
    console.log(`[SyncService] Reconnecting in ${delay}ms...`);

    this.reconnectTimeout = setTimeout(async () => {
      this.reconnectAttempts++;
      try {
        await this.connect();
      } catch (error) {
        console.error('[SyncService] Reconnect failed:', error);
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

  // ============= Tab Operations =============

  // Get ALL tabs (unified across all devices)
  getAllTabs(): SyncTab[] {
    return Array.from(this.allTabs.values()).sort((a, b) => 
      new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    );
  }

  // Get ALL groups (unified across all devices)
  getAllGroups(): SyncGroup[] {
    return Array.from(this.allGroups.values()).sort((a, b) => 
      (a.position || 0) - (b.position || 0)
    );
  }

  // Track local tab creation
  trackTabCreated(tab: { id: string; url: string; title: string; favicon?: string }): void {
    const now = new Date().toISOString();
    const syncTab: SyncTab = {
      id: tab.id,
      url: tab.url,
      title: tab.title,
      favicon: tab.favicon,
      is_active: false,
      is_pinned: false,
      position: this.allTabs.size,
      device_id: this.deviceId,
      user_id: this.user?.id || '',
      created_at: now,
      updated_at: now,
      version: 1,
    };

    this.allTabs.set(tab.id, syncTab);

    // Backend expects data.tab, not flat properties
    this.send({
      type: 'tab:create',
      data: {
        tab: {
          id: tab.id,
          url: tab.url,
          title: tab.title,
          favicon: tab.favicon,
          updated_at: now,
          version: 1,
        },
      },
    });
  }

  trackTabUpdated(tabId: string, updates: Partial<SyncTab>): void {
    const existingTab = this.allTabs.get(tabId);
    const now = new Date().toISOString();
    
    // If this tab doesn't exist in our synced cache, it was created BEFORE
    // sync connected - we need to send a CREATE instead of UPDATE
    if (!existingTab) {
      console.log('[SyncService] Tab not in sync cache, sending tab:create instead of update:', tabId);
      this.trackTabCreated({
        id: tabId,
        url: updates.url || '',
        title: updates.title || 'New Tab',
        favicon: undefined,
      });
      return;
    }
    
    const newVersion = (existingTab.version || 0) + 1;
    Object.assign(existingTab, updates, { updated_at: now, version: newVersion });

    this.send({
      type: 'tab:update',
      data: { 
        id: tabId, 
        updates: { ...updates, updated_at: now, version: newVersion } 
      },
    });
  }

  trackTabClosed(tabId: string): void {
    this.allTabs.delete(tabId);

    this.send({
      type: 'tab:close',
      data: { id: tabId },
    });
  }

  trackTabActivated(tabId: string): void {
    // Mark all tabs as inactive, then mark this one active
    for (const tab of this.allTabs.values()) {
      if (tab.device_id === this.deviceId) {
        tab.is_active = tab.id === tabId;
      }
    }

    this.send({
      type: 'tab:activate',
      data: { id: tabId },
    });
  }

  // ============= History Operations =============

  trackHistoryEntry(entry: { url: string; title: string }): void {
    const historyEntry: HistoryEntry = {
      id: uuidv4(),
      url: entry.url,
      title: entry.title,
      visited_at: new Date().toISOString(),
      device_id: this.deviceId,
    };

    this.history.unshift(historyEntry);
    
    // Keep only last 1000 entries locally
    if (this.history.length > 1000) {
      this.history = this.history.slice(0, 1000);
    }

    this.send({
      type: 'history:add',
      data: historyEntry,
    });

    this.emit('history-updated', this.history);
  }

  getHistory(): HistoryEntry[] {
    return this.history;
  }

  // ============= Device Operations =============

  getAllDevices(): SyncDevice[] {
    return Array.from(this.allDevices.values());
  }

  getDeviceId(): string {
    return this.deviceId;
  }

  isOnline(): boolean {
    return this.isConnected;
  }

  // ============= Session Operations =============

  getActiveSession(): SyncSession | null {
    return this.activeSession;
  }

  trackSessionStarted(session: SyncSession): void {
    this.activeSession = session;
    // Backend expects goal, context, tags - not the full session object
    this.send({
      type: 'session:start',
      data: {
        goal: session.goal,
        context: '',
        tags: [],
      },
    });
  }

  trackSessionEnded(sessionId: string): void {
    if (this.activeSession?.id === sessionId) {
      this.activeSession = null;
    }
    this.send({
      type: 'session:end',
      data: { session_id: sessionId },
    });
  }

  // ============= Album/Group Operations =============

  trackAlbumCreated(album: { id: string; name: string; color: string }): void {
    // Backend expects data.group, not flat properties
    this.send({
      type: 'group:create',
      data: {
        group: {
          id: album.id,
          name: album.name,
          color: album.color,
        },
      },
    });
  }

  trackAlbumUpdated(albumId: string, updates: { name?: string; color?: string }): void {
    this.send({
      type: 'group:update',
      data: { id: albumId, updates },
    });
  }

  trackAlbumDeleted(albumId: string): void {
    this.send({
      type: 'group:delete',
      data: { id: albumId },
    });
  }

  trackTabAddedToAlbum(albumId: string, tabId: string): void {
    this.send({
      type: 'group:add_tab',
      data: { group_id: albumId, tab_id: tabId },
    });
  }

  trackTabRemovedFromAlbum(tabId: string): void {
    this.send({
      type: 'group:remove_tab',
      data: { tab_id: tabId },
    });
  }

  /**
   * Send Focus Lock command to mobile devices
   * This enforces focus mode on connected mobile devices
   */
  sendFocusLockToMobile(settings: {
    enabled: boolean;
    allowedUrls?: string[];
    allowedDomains: string[];
    allowedApps?: string[]; // Mobile app bundle IDs that are allowed
    sessionId: string | null;
    durationMinutes?: number | null; // in minutes, null = until manually disabled
    strictMode?: boolean; // If true, completely blocks non-allowed URLs
    sessionGoal?: string; // For AI-based checking
  }): void {
    console.log('[SyncService] Sending Focus Lock to mobile devices:', settings);
    
    this.send({
      type: 'command:focus_lock',
      data: {
        action_id: `focus_lock_${Date.now()}`,
        payload: {
          enabled: settings.enabled,
          allowed_urls: settings.allowedUrls || [],
          allowed_domains: settings.allowedDomains,
          allowed_apps: settings.allowedApps || [],
          session_id: settings.sessionId,
          duration_minutes: null, // No duration - manual only
          strict_mode: true, // Always strict
          activated_at: settings.enabled ? new Date().toISOString() : null,
          session_goal: settings.sessionGoal || null, // For AI-based checking on mobile
        },
      },
    });
  }

  /**
   * Get installed apps from connected mobile devices
   */
  getMobileInstalledApps(): typeof this.mobileInstalledApps {
    return [...this.mobileInstalledApps];
  }

  /**
   * Request mobile devices to refresh their installed apps list
   */
  requestMobileAppsRefresh(): void {
    this.send({
      type: 'request:mobile_apps',
      data: { action_id: `mobile_apps_refresh_${Date.now()}` },
    });
  }

  /**
   * Handle incoming mobile apps update
   */
  private handleMobileAppsUpdate(data: {
    device_id: string;
    installed_apps: Array<{ name: string; scheme: string; bundleId: string; category: string }>;
  }): void {
    // Remove existing apps from this device
    this.mobileInstalledApps = this.mobileInstalledApps.filter(
      app => app.deviceId !== data.device_id
    );
    
    // Add new apps
    const newApps = data.installed_apps.map(app => ({
      ...app,
      deviceId: data.device_id,
    }));
    
    this.mobileInstalledApps.push(...newApps);
    
    console.log(`[SyncService] Updated mobile apps from device ${data.device_id}: ${newApps.length} apps`);
    
    // Emit event for renderer
    this.emit('mobile-apps-updated', this.mobileInstalledApps);
  }

  /**
   * Deactivate Focus Lock on all mobile devices
   */
  deactivateFocusLockOnMobile(): void {
    console.log('[SyncService] Deactivating Focus Lock on mobile devices');
    
    this.send({
      type: 'command:focus_lock',
      data: {
        action_id: `focus_lock_deactivate_${Date.now()}`,
        payload: {
          enabled: false,
          allowed_urls: [],
          allowed_domains: [],
          session_id: null,
          duration_minutes: null,
          strict_mode: false,
          activated_at: null,
        },
      },
    });
  }
}

// Singleton instance
export const syncService = new DesktopSyncService();

