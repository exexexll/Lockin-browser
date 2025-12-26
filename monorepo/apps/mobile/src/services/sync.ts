/**
 * Mobile Sync Service
 * Real-time sync with Lockin backend for tabs, albums, sessions, and research
 */

import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';

// Local storage keys
const LOCAL_TABS_KEY = '@lockin/local_tabs';

// Get API URL from environment or Expo config
const getApiUrl = (): string => {
  const envUrl = Constants.expoConfig?.extra?.apiUrl;
  if (envUrl) return envUrl;
  
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    return `http://${host}:3001`;
  }
  
  return 'http://localhost:3001';
};

const API_URL = getApiUrl();
const WS_URL = API_URL.replace('http', 'ws');

// Simple event emitter for React Native
type EventCallback = (...args: any[]) => void;

class SimpleEventEmitter {
  private listeners: Map<string, Set<EventCallback>> = new Map();

  on(event: string, callback: EventCallback): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
    
    // Return unsubscribe function
    return () => {
      this.listeners.get(event)?.delete(callback);
    };
  }

  off(event: string, callback: EventCallback): void {
    this.listeners.get(event)?.delete(callback);
  }

  emit(event: string, ...args: any[]): void {
    this.listeners.get(event)?.forEach(callback => {
      try {
        callback(...args);
      } catch (error) {
        console.error(`[SyncService] Event handler error for ${event}:`, error);
      }
    });
  }

  removeAllListeners(event?: string): void {
    if (event) {
      this.listeners.delete(event);
    } else {
      this.listeners.clear();
    }
  }
}

// ============= Types =============

export interface Tab {
  id: string;
  user_id: string;
  device_id: string;
  url: string;
  title: string;
  favicon?: string;
  position: number;
  group_id?: string;
  is_pinned: boolean;
  is_active: boolean;
  is_muted: boolean;
  scroll_position_x: number;
  scroll_position_y: number;
  zoom_level: number;
  og_image?: string;
  og_description?: string;
  last_accessed_at: string;
  opened_at: string;
  created_at: string;
  updated_at: string;
}

export interface TabGroup {
  id: string;
  user_id: string;
  device_id: string;
  name: string;
  color: string;
  collapsed: boolean;
  position: number;
  tab_ids?: string[];
  tabs?: Tab[];
  created_at: string;
  updated_at: string;
}

export interface Device {
  id: string;
  user_id: string;
  name: string;
  type: 'desktop' | 'mobile' | 'web';
  platform: string;
  app_version?: string;
  last_seen_at: string;
  is_online: boolean;
  created_at: string;
}

export interface FocusSession {
  id: string;
  user_id: string;
  device_id: string;
  goal: string;
  context?: string | null;
  tags?: string[];
  started_at: string;
  ended_at?: string | null;
  paused_at?: string | null;
  status: 'active' | 'paused' | 'completed' | 'abandoned';
  focus_score?: number | null;
  concentration_score?: number | null;
  total_pages_visited: number;
  focused_pages: number;
  distraction_count: number;
  total_paused_duration_seconds: number;
  summary?: string | null;
  key_insights?: string[] | null;
  improvements?: string[] | null;
  created_at: string;
}

export interface HistoryEntry {
  id: string;
  url: string;
  title: string;
  visited_at: string;
  device_id: string;
  favicon?: string;
  keywords?: string[];  // Extracted keywords from page content
  search_query?: string; // If this was a search, store the query
}

export interface ResearchResult {
  id: string;
  url: string;
  title: string;
  snippet: string;
  category: string;
  categoryColor: string;
  relevanceScore: number;
  readingTime: number;
  isSelected?: boolean;
}

export interface ResearchWorkspace {
  id: string;
  query: string;
  refined_query?: string;
  status: string;
  progress: number;
  ai_summary?: string;
  categories?: Array<{ name: string; color: string; result_count: number }>;
  results?: ResearchResult[];
  created_at: string;
  error_message?: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  avatar_url?: string | null;
  subscription_tier: string;
  created_at: string;
  updated_at: string;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export interface PendingAction {
  id: string;
  action_type: string;
  payload: any;
  source_device_id: string;
  created_at: string;
}

// ============= Storage Keys =============

const STORAGE_KEYS = {
  AUTH_TOKENS: 'lockin_auth_tokens',
  USER: 'lockin_user',
  DEVICE_ID: 'lockin_device_id',
};

// ============= Sync Service =============

class SyncService extends SimpleEventEmitter {
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private user: User | null = null;
  private deviceId: string | null = null;
  private ws: WebSocket | null = null;
  private isConnected = false;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 10;
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;

  // Local state cache
  private tabs: Map<string, Tab> = new Map();
  private localTabs: Map<string, Tab> = new Map(); // Local-only tabs (not synced to PC)
  private groups: Map<string, TabGroup> = new Map();
  private devices: Map<string, Device> = new Map();
  private activeSession: FocusSession | null = null;
  private history: HistoryEntry[] = [];
  
  // Focus Lock state (controlled by desktop or mobile)
  private focusLock: {
    enabled: boolean;
    allowedUrls: string[];
    allowedDomains: string[];
    allowedApps: string[]; // App bundle IDs/schemes that are allowed
    sessionId: string | null;
    strictMode: boolean;
    activatedAt: string | null;
    sessionGoal: string | null; // For AI-based relevance checking
  } = {
    enabled: false,
    allowedUrls: [],
    allowedDomains: [],
    allowedApps: [],
    sessionId: null,
    strictMode: true, // Always strict
    activatedAt: null,
    sessionGoal: null,
  };
  
  // Detected installed apps on this device
  private installedApps: Array<{
    name: string;
    scheme: string;
    bundleId: string;
    category: string;
    icon?: string;
  }> = [];

  constructor() {
    super();
    this.initDeviceId();
    this.loadLocalTabs();
    this.loadFocusLockState();
    // Delay app detection slightly to ensure everything is initialized
    setTimeout(() => this.detectInstalledApps(), 500);
  }

  // ============= Installed Apps Detection =============
  
  // Common apps that can be detected via URL schemes
  private readonly DETECTABLE_APPS = [
    { name: 'Instagram', scheme: 'instagram://', bundleId: 'com.instagram.app', category: 'Social' },
    { name: 'TikTok', scheme: 'tiktok://', bundleId: 'com.zhiliaoapp.musically', category: 'Social' },
    { name: 'Twitter/X', scheme: 'twitter://', bundleId: 'com.twitter.app', category: 'Social' },
    { name: 'Facebook', scheme: 'fb://', bundleId: 'com.facebook.katana', category: 'Social' },
    { name: 'Snapchat', scheme: 'snapchat://', bundleId: 'com.snapchat.app', category: 'Social' },
    { name: 'WhatsApp', scheme: 'whatsapp://', bundleId: 'com.whatsapp', category: 'Messaging' },
    { name: 'Telegram', scheme: 'tg://', bundleId: 'org.telegram.messenger', category: 'Messaging' },
    { name: 'Discord', scheme: 'discord://', bundleId: 'com.discord', category: 'Messaging' },
    { name: 'Slack', scheme: 'slack://', bundleId: 'com.slack', category: 'Productivity' },
    { name: 'YouTube', scheme: 'youtube://', bundleId: 'com.google.android.youtube', category: 'Entertainment' },
    { name: 'Netflix', scheme: 'netflix://', bundleId: 'com.netflix.app', category: 'Entertainment' },
    { name: 'Spotify', scheme: 'spotify://', bundleId: 'com.spotify.music', category: 'Entertainment' },
    { name: 'Reddit', scheme: 'reddit://', bundleId: 'com.reddit.app', category: 'Social' },
    { name: 'LinkedIn', scheme: 'linkedin://', bundleId: 'com.linkedin.app', category: 'Professional' },
    { name: 'Pinterest', scheme: 'pinterest://', bundleId: 'com.pinterest', category: 'Social' },
    { name: 'Messenger', scheme: 'fb-messenger://', bundleId: 'com.facebook.orca', category: 'Messaging' },
    { name: 'Gmail', scheme: 'googlegmail://', bundleId: 'com.google.android.gm', category: 'Productivity' },
    { name: 'Google Maps', scheme: 'comgooglemaps://', bundleId: 'com.google.maps', category: 'Utility' },
    { name: 'Uber', scheme: 'uber://', bundleId: 'com.ubercab', category: 'Utility' },
    { name: 'Amazon', scheme: 'amazon://', bundleId: 'com.amazon.mShop', category: 'Shopping' },
    { name: 'eBay', scheme: 'ebay://', bundleId: 'com.ebay.app', category: 'Shopping' },
    { name: 'Notion', scheme: 'notion://', bundleId: 'notion.id', category: 'Productivity' },
    { name: 'Zoom', scheme: 'zoomus://', bundleId: 'us.zoom.videomeetings', category: 'Productivity' },
    { name: 'Microsoft Teams', scheme: 'msteams://', bundleId: 'com.microsoft.teams', category: 'Productivity' },
    { name: 'Twitch', scheme: 'twitch://', bundleId: 'tv.twitch.app', category: 'Entertainment' },
    { name: 'BeReal', scheme: 'bereal://', bundleId: 'com.bereal.app', category: 'Social' },
    { name: 'Threads', scheme: 'barcelona://', bundleId: 'com.instagram.barcelona', category: 'Social' },
  ];

  private async detectInstalledApps(): Promise<void> {
    try {
      const detected: typeof this.installedApps = [];

      for (const app of this.DETECTABLE_APPS) {
        try {
          const canOpen = await Linking.canOpenURL(app.scheme);
          if (canOpen) {
            detected.push({
              name: app.name,
              scheme: app.scheme,
              bundleId: app.bundleId,
              category: app.category,
            });
          }
        } catch {
          // App not installed or scheme not registered
        }
      }

      this.installedApps = detected;
      console.log(`[SyncService] Detected ${detected.length} installed apps`);
      
      // Emit event for UI updates
      this.emit('installed_apps:updated', this.installedApps);
    } catch (error) {
      console.error('[SyncService] Failed to detect installed apps:', error);
    }
  }

  getInstalledApps(): typeof this.installedApps {
    return [...this.installedApps];
  }

  // Persist focus lock state for crash recovery
  private async saveFocusLockState(): Promise<void> {
    try {
      await AsyncStorage.setItem('@lockin/focus_lock', JSON.stringify(this.focusLock));
    } catch (e) {
      console.error('[SyncService] Failed to save focus lock state:', e);
    }
  }

  private async loadFocusLockState(): Promise<void> {
    try {
      const stored = await AsyncStorage.getItem('@lockin/focus_lock');
      if (stored) {
        const state = JSON.parse(stored);
        if (state.enabled) {
          this.focusLock = {
            enabled: state.enabled,
            allowedUrls: state.allowedUrls || [],
            allowedDomains: state.allowedDomains || [],
            allowedApps: state.allowedApps || [],
            sessionId: state.sessionId || null,
            strictMode: true,
            activatedAt: state.activatedAt || null,
            sessionGoal: state.sessionGoal || null,
          };
          console.log('[SyncService] Restored focus lock state from storage');
          this.emit('focus_lock:changed', this.focusLock);
        }
      }
    } catch (e) {
      console.error('[SyncService] Failed to load focus lock state:', e);
    }
  }

  private async clearFocusLockState(): Promise<void> {
    try {
      await AsyncStorage.removeItem('@lockin/focus_lock');
    } catch (e) {
      console.error('[SyncService] Failed to clear focus lock state:', e);
    }
  }

  private deactivateFocusLock(): void {
    this.focusLock = {
      enabled: false,
      allowedUrls: [],
      allowedDomains: [],
      allowedApps: [],
      sessionId: null,
      strictMode: true,
      activatedAt: null,
      sessionGoal: null,
    };
    
    this.clearFocusLockState();
    this.emit('focus_lock:changed', this.focusLock);
    
    // Notify desktop that mobile turned off focus lock
    this.send({
      type: 'focus_lock:deactivated',
      data: { device_id: this.deviceId },
    });
  }

  /**
   * Turn off focus lock from mobile (syncs with desktop)
   */
  turnOffFocusLock(): void {
    if (!this.focusLock.enabled) return;
    
    console.log('[SyncService] Mobile turning off focus lock');
    this.deactivateFocusLock();
  }

  // ============= Local Tabs Storage (not synced to PC) =============
  
  private async loadLocalTabs(): Promise<void> {
    try {
      const stored = await AsyncStorage.getItem(LOCAL_TABS_KEY);
      if (stored) {
        const tabsArray: Tab[] = JSON.parse(stored);
        this.localTabs.clear();
        tabsArray.forEach(tab => this.localTabs.set(tab.id, tab));
        this.emit('tabs:updated', this.getLocalTabs());
      }
    } catch (e) {
      console.error('[SyncService] Failed to load local tabs:', e);
    }
  }

  private async saveLocalTabs(): Promise<void> {
    try {
      const tabsArray = Array.from(this.localTabs.values());
      await AsyncStorage.setItem(LOCAL_TABS_KEY, JSON.stringify(tabsArray));
    } catch (e) {
      console.error('[SyncService] Failed to save local tabs:', e);
    }
  }

  getLocalTabs(): Tab[] {
    return Array.from(this.localTabs.values()).sort((a, b) => a.position - b.position);
  }

  addLocalTab(url: string, title: string, favicon?: string, afterTabId?: string): Tab {
    const id = `local_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const now = new Date().toISOString();
    
    // Get all current tabs sorted by position for proper insertion
    const sortedTabs = this.getLocalTabs();
    let position: number;
    let insertAfterIndex = -1;
    
    console.log('[SyncService] addLocalTab called:', { 
      url: url.substring(0, 30), 
      afterTabId, 
      existingTabs: sortedTabs.map(t => ({ id: t.id.substring(0, 15), pos: t.position }))
    });
    
    // Find where to insert the new tab
    if (afterTabId) {
      insertAfterIndex = sortedTabs.findIndex(t => t.id === afterTabId);
      console.log('[SyncService] Looking for afterTabId:', afterTabId, 'found at index:', insertAfterIndex);
    }
    
    if (insertAfterIndex >= 0) {
      // Found the tab to insert after - place right after it
      const afterTab = sortedTabs[insertAfterIndex];
      position = afterTab.position + 1;
      console.log('[SyncService] Inserting after tab at position:', afterTab.position, 'new position:', position);
      
      // Shift all tabs after this position down to make room
      for (let i = insertAfterIndex + 1; i < sortedTabs.length; i++) {
        const tab = sortedTabs[i];
        const oldPos = tab.position;
        tab.position = tab.position + 1;
        this.localTabs.set(tab.id, tab);
        console.log('[SyncService] Shifted tab', tab.id.substring(0, 15), 'from', oldPos, 'to', tab.position);
      }
    } else {
      // No valid afterTabId or tab not found - add at the end
      if (sortedTabs.length > 0) {
        position = sortedTabs[sortedTabs.length - 1].position + 1;
      } else {
        position = 0;
      }
      console.log('[SyncService] Adding at end, position:', position);
    }
    
    const tab: Tab = {
      id,
      user_id: this.user?.id || 'local',
      device_id: this.deviceId || 'local',
      url,
      title,
      favicon,
      position,
      is_pinned: false,
      is_active: true,
      is_muted: false,
      scroll_position_x: 0,
      scroll_position_y: 0,
      zoom_level: 1,
      last_accessed_at: now,
      opened_at: now,
      created_at: now,
      updated_at: now,
    };
    this.localTabs.set(id, tab);
    this.saveLocalTabs();
    
    const finalTabs = this.getLocalTabs();
    console.log('[SyncService] Final tab order:', finalTabs.map(t => ({ id: t.id.substring(0, 15), pos: t.position })));
    
    this.emit('tabs:updated', finalTabs);
    return tab;
  }

  updateLocalTab(id: string, updates: Partial<Tab>): Tab | null {
    const tab = this.localTabs.get(id);
    if (!tab) return null;
    
    Object.assign(tab, updates, { updated_at: new Date().toISOString() });
    this.localTabs.set(id, tab);
    this.saveLocalTabs();
    this.emit('tabs:updated', this.getLocalTabs());
    return tab;
  }

  removeLocalTab(id: string): void {
    this.localTabs.delete(id);
    this.saveLocalTabs();
    this.emit('tabs:updated', this.getLocalTabs());
  }

  clearLocalTabs(): void {
    this.localTabs.clear();
    this.saveLocalTabs();
    this.emit('tabs:updated', []);
  }

  // ============= Focus Lock (controlled by desktop) =============

  getFocusLockState(): typeof this.focusLock {
    return { ...this.focusLock };
  }

  isFocusLocked(): boolean {
    return this.focusLock.enabled;
  }

  /**
   * Check if a URL is allowed under current focus lock
   * Uses AI-based checking when session goal is set
   * @param url The URL to check
   * @returns true if allowed, false if blocked
   */
  isUrlAllowed(url: string): boolean {
    // If focus lock is not enabled, allow everything
    if (!this.focusLock.enabled) {
      return true;
    }

    try {
      const urlObj = new URL(url);
      const hostname = urlObj.hostname.toLowerCase();

      // Always allow certain essential domains
      const essentialDomains = [
        'google.com', // Search
        'accounts.google.com', // Auth
        'apple.com',
        'icloud.com',
      ];
      for (const essential of essentialDomains) {
        if (hostname === essential || hostname.endsWith('.' + essential)) {
          return true;
        }
      }

      // Check manually allowed domains (exceptions)
      for (const allowedDomain of this.focusLock.allowedDomains) {
        const domain = allowedDomain.toLowerCase();
        // Match exact domain or subdomain
        if (hostname === domain || hostname.endsWith('.' + domain)) {
          return true;
        }
      }

      // Check if exact URL is allowed
      for (const allowedUrl of this.focusLock.allowedUrls) {
        if (url.toLowerCase().startsWith(allowedUrl.toLowerCase())) {
          return true;
        }
      }

      // AI-based checking: if we have a session goal, check relevance
      if (this.focusLock.sessionGoal) {
        return this.isUrlRelevantToGoal(url, this.focusLock.sessionGoal);
      }

      // No session goal set, block by default
      return false;
    } catch {
      // Invalid URL, block
      return false;
    }
  }

  /**
   * Simple local heuristic check if URL is relevant to session goal
   * This is a lightweight check - actual AI checking should be done on desktop
   */
  private isUrlRelevantToGoal(url: string, goal: string): boolean {
    try {
      const urlObj = new URL(url);
      const hostname = urlObj.hostname.toLowerCase();
      const pathname = urlObj.pathname.toLowerCase();
      const goalLower = goal.toLowerCase();

      // Extract keywords from goal
      const goalKeywords = goalLower
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length > 2);

      // Work/productivity domains - generally allowed during focus
      const productivityDomains = [
        'github.com', 'gitlab.com', 'bitbucket.org',
        'stackoverflow.com', 'stackexchange.com',
        'notion.so', 'notion.com',
        'figma.com',
        'linear.app',
        'trello.com', 'asana.com', 'monday.com',
        'slack.com', 'discord.com',
        'zoom.us', 'meet.google.com',
        'docs.google.com', 'drive.google.com', 'sheets.google.com',
        'dropbox.com', 'box.com',
        'vercel.com', 'netlify.com', 'heroku.com',
        'aws.amazon.com', 'console.cloud.google.com', 'portal.azure.com',
        'npmjs.com', 'pypi.org',
        'medium.com', 'dev.to',
        'wikipedia.org',
        'developer.mozilla.org', 'developer.apple.com', 'developers.google.com',
      ];

      for (const domain of productivityDomains) {
        if (hostname === domain || hostname.endsWith('.' + domain)) {
          return true;
        }
      }

      // Check if URL contains goal keywords
      const urlText = `${hostname} ${pathname}`.toLowerCase();
      let keywordMatches = 0;
      for (const keyword of goalKeywords) {
        if (urlText.includes(keyword)) {
          keywordMatches++;
        }
      }

      // If at least 1 keyword matches and goal has keywords, consider relevant
      if (keywordMatches > 0 && goalKeywords.length > 0) {
        return true;
      }

      // Entertainment/social domains - block during focus
      const distractionDomains = [
        'facebook.com', 'instagram.com', 'twitter.com', 'x.com',
        'tiktok.com', 'snapchat.com',
        'youtube.com', 'netflix.com', 'hulu.com', 'disneyplus.com',
        'twitch.tv', 'reddit.com',
        'pinterest.com', 'tumblr.com',
        'buzzfeed.com', '9gag.com',
        'espn.com', 'sports.yahoo.com',
      ];

      for (const domain of distractionDomains) {
        if (hostname === domain || hostname.endsWith('.' + domain)) {
          return false;
        }
      }

      // For unknown domains, default to allowing (benefit of doubt)
      // Desktop AI will do more sophisticated checking
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Get focus lock violation message if URL is blocked
   */
  getFocusLockViolationMessage(url: string): string | null {
    if (this.isUrlAllowed(url)) {
      return null;
    }

    return 'This site is blocked during Focus Lock. Complete your session on desktop to access other sites.';
  }

  findLocalTabByUrl(url: string): Tab | undefined {
    for (const tab of this.localTabs.values()) {
      if (tab.url === url) return tab;
    }
    return undefined;
  }

  private async initDeviceId(): Promise<void> {
    let deviceId = await SecureStore.getItemAsync(STORAGE_KEYS.DEVICE_ID);
    if (!deviceId) {
      deviceId = `mobile_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      await SecureStore.setItemAsync(STORAGE_KEYS.DEVICE_ID, deviceId);
    }
    this.deviceId = deviceId;
  }

  // ============= Initialization =============

  async initialize(): Promise<boolean> {
    try {
      const [tokensJson, userJson] = await Promise.all([
        SecureStore.getItemAsync(STORAGE_KEYS.AUTH_TOKENS),
        SecureStore.getItemAsync(STORAGE_KEYS.USER),
      ]);

      if (tokensJson && userJson) {
        const tokens = JSON.parse(tokensJson) as AuthTokens;
        const user = JSON.parse(userJson) as User;
        
        this.accessToken = tokens.access_token;
        this.refreshToken = tokens.refresh_token;
        this.user = user;
        
        // Try to connect
        await this.connect();
        return true;
      }
      
      return false;
    } catch (error) {
      console.error('[SyncService] Initialize error:', error);
      return false;
    }
  }

  // ============= Authentication =============

  async login(email: string, password: string): Promise<User> {
    await this.initDeviceId();

    const response = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        device_info: {
          device_id: this.deviceId,
          device_name: 'Mobile Device',
          device_type: 'mobile',
          platform: 'ios', // TODO: Detect platform
        },
      }),
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Login failed');
    }

    await this.setAuth(data.data.tokens, data.data.user);
    this.emit('authenticated', data.data.user);
    
    // Connect after successful login
    await this.connect();

    return data.data.user;
  }

  async register(email: string, password: string, name: string): Promise<User> {
    await this.initDeviceId();

    const response = await fetch(`${API_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        name,
        device_info: {
          device_id: this.deviceId,
          device_name: 'Mobile Device',
          device_type: 'mobile',
          platform: 'ios',
        },
      }),
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Registration failed');
    }

    await this.setAuth(data.data.tokens, data.data.user);
    this.emit('authenticated', data.data.user);
    
    await this.connect();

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
    await this.clearAuth();
  }

  private async setAuth(tokens: AuthTokens, user: User): Promise<void> {
    this.accessToken = tokens.access_token;
    this.refreshToken = tokens.refresh_token;
    this.user = user;

    await Promise.all([
      SecureStore.setItemAsync(STORAGE_KEYS.AUTH_TOKENS, JSON.stringify(tokens)),
      SecureStore.setItemAsync(STORAGE_KEYS.USER, JSON.stringify(user)),
    ]);
  }

  private async clearAuth(): Promise<void> {
    this.accessToken = null;
    this.refreshToken = null;
    this.user = null;

    await Promise.all([
      SecureStore.deleteItemAsync(STORAGE_KEYS.AUTH_TOKENS),
      SecureStore.deleteItemAsync(STORAGE_KEYS.USER),
    ]);
  }

  isAuthenticated(): boolean {
    return !!this.accessToken && !!this.user;
  }

  getUser(): User | null {
    return this.user;
  }

  getDeviceId(): string | null {
    return this.deviceId;
  }

  // ============= External Token Injection =============
  
  /**
   * Set tokens from external auth service (e.g., authService)
   * This allows syncService to use tokens managed by authService
   */
  async setTokensFromAuth(accessToken: string, refreshToken: string, user: User): Promise<void> {
    console.log('[SyncService] Setting tokens from auth service');
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
    this.user = user;
    
    // Also save to secure storage for persistence
    await SecureStore.setItemAsync(STORAGE_KEYS.AUTH_TOKENS, JSON.stringify({
      access_token: accessToken,
      refresh_token: refreshToken,
    }));
    await SecureStore.setItemAsync(STORAGE_KEYS.USER, JSON.stringify(user));
  }

  // ============= WebSocket Connection =============

  private connectPromise: Promise<void> | null = null;

  async connect(): Promise<void> {
    console.log('[SyncService] Attempting to connect, hasToken:', !!this.accessToken);
    
    if (!this.accessToken) {
      throw new Error('Not authenticated - no access token');
    }

    // If already connected, skip
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      console.log('[SyncService] Already connected');
      return;
    }

    // If connection is in progress, wait for it
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      console.log('[SyncService] Connection already in progress, waiting...');
      if (this.connectPromise) {
        return this.connectPromise;
      }
      // Wait a bit and check again
      await new Promise(resolve => setTimeout(resolve, 100));
      return this.connect();
    }

    // If there's an existing connection promise, return it
    if (this.connectPromise) {
      console.log('[SyncService] Reusing existing connection promise');
      return this.connectPromise;
    }

    this.disconnect();

    this.connectPromise = new Promise<void>((resolve, reject) => {
      try {
        const wsUrl = `${WS_URL}/ws?token=${encodeURIComponent(this.accessToken!)}`;
        console.log('[SyncService] Connecting to WebSocket:', WS_URL);

        this.ws = new WebSocket(wsUrl);

        const timeout = setTimeout(() => {
          if (this.ws && this.ws.readyState !== WebSocket.OPEN) {
            console.log('[SyncService] Connection timeout');
            this.connectPromise = null;
            this.ws.close();
            reject(new Error('Connection timeout'));
          }
        }, 15000);

        this.ws.onopen = () => {
          clearTimeout(timeout);
          console.log('[SyncService] WebSocket onopen fired - connection established');
          this.isConnected = true;
          this.reconnectAttempts = 0;
          this.connectPromise = null;
          this.startHeartbeat();
          this.emit('connected');
          
          // Send installed apps to desktop
          setTimeout(() => this.sendInstalledAppsToDesktop(), 1000);
          
          resolve();
        };

        this.ws.onclose = (event) => {
          clearTimeout(timeout);
          console.log('[SyncService] Disconnected:', event.code, event.reason);
          this.isConnected = false;
          this.connectPromise = null;
          this.stopHeartbeat();
          this.emit('disconnected');

          // Only reconnect on unexpected closure (not 1000=normal, 1001=going away, 4002=invalid token)
          if (event.code !== 1000 && event.code !== 1001 && event.code !== 4002 && this.accessToken) {
            if (this.reconnectAttempts < this.maxReconnectAttempts) {
              this.scheduleReconnect();
            } else {
              console.log('[SyncService] Max reconnect attempts reached');
              this.emit('max-reconnect-reached');
            }
          }
        };

        this.ws.onerror = (error) => {
          clearTimeout(timeout);
          console.error('[SyncService] WebSocket error:', error);
          this.connectPromise = null;
          this.emit('error', error);
          // Don't reject here, let onclose handle it
        };

        this.ws.onmessage = (event) => {
          try {
            const message = JSON.parse(event.data);
            console.log('[SyncService] Received message:', message.type);
            this.handleMessage(message);
          } catch (error) {
            console.error('[SyncService] Message parse error:', error);
          }
        };
      } catch (error) {
        console.error('[SyncService] Connection setup error:', error);
        this.connectPromise = null;
        reject(error);
      }
    });

    return this.connectPromise;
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

  isOnline(): boolean {
    return this.isConnected;
  }

  // ============= Tabs API =============

  async getTabs(deviceId?: string): Promise<Tab[]> {
    const url = deviceId 
      ? `${API_URL}/api/tabs?device_id=${deviceId}`
      : `${API_URL}/api/tabs`;
      
    const response = await this.authenticatedFetch(url);
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to get tabs');
    }

    // Update local cache
    for (const tab of data.data) {
      this.tabs.set(tab.id, tab);
    }

    return data.data;
  }

  async createTab(url: string, options?: {
    title?: string;
    favicon?: string;
    group_id?: string;
    position?: number;
  }): Promise<Tab> {
    const response = await this.authenticatedFetch(`${API_URL}/api/tabs`, {
      method: 'POST',
      body: JSON.stringify({ url, ...options }),
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to create tab');
    }

    this.tabs.set(data.data.id, data.data);
    // Don't emit tabs:updated here - WebSocket will echo back tab:created which emits
    return data.data;
  }

  async updateTab(tabId: string, updates: {
    url?: string;
    title?: string;
    favicon?: string;
    is_active?: boolean;
    is_pinned?: boolean;
    group_id?: string | null;
  }): Promise<Tab> {
    const response = await this.authenticatedFetch(`${API_URL}/api/tabs/${tabId}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to update tab');
    }

    // Update local cache
    const existingTab = this.tabs.get(tabId);
    if (existingTab) {
      Object.assign(existingTab, data.data);
    } else {
      this.tabs.set(tabId, data.data);
    }

    // Don't emit tabs:updated here - WebSocket will echo back tab:updated which emits
    return data.data;
  }

  async closeTab(tabId: string): Promise<void> {
    // Delete from local cache immediately for responsive UI
    this.tabs.delete(tabId);
    this.emit('tabs:updated', this.getCachedTabs());

    const response = await this.authenticatedFetch(`${API_URL}/api/tabs/${tabId}`, {
      method: 'DELETE',
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to close tab');
    }
    // WebSocket will also send tab:closed which is fine - Map.delete is idempotent
  }

  async closeTabsBatch(tabIds: string[]): Promise<void> {
    // Delete from local cache immediately for responsive UI
    for (const id of tabIds) {
      this.tabs.delete(id);
    }
    this.emit('tabs:updated', this.getCachedTabs());

    const response = await this.authenticatedFetch(`${API_URL}/api/tabs/batch`, {
      method: 'DELETE',
      body: JSON.stringify({ tab_ids: tabIds }),
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to close tabs');
    }
    // WebSocket will also send tab:closed events which is fine
  }

  getCachedTabs(): Tab[] {
    return Array.from(this.tabs.values());
  }

  getTabsByDevice(deviceId: string): Tab[] {
    return Array.from(this.tabs.values()).filter(t => t.device_id === deviceId);
  }

  // ============= Groups (Albums) API =============

  async getGroups(deviceId?: string): Promise<TabGroup[]> {
    const url = deviceId
      ? `${API_URL}/api/tabs/groups?device_id=${deviceId}`
      : `${API_URL}/api/tabs/groups`;

    const response = await this.authenticatedFetch(url);
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to get groups');
    }

    for (const group of data.data) {
      this.groups.set(group.id, group);
    }

    return data.data;
  }

  async createGroup(name: string, color?: string): Promise<TabGroup> {
    const response = await this.authenticatedFetch(`${API_URL}/api/tabs/groups`, {
      method: 'POST',
      body: JSON.stringify({ name, color }),
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to create group');
    }

    this.groups.set(data.data.id, data.data);
    return data.data;
  }

  async updateGroup(groupId: string, updates: Partial<TabGroup>): Promise<TabGroup> {
    const response = await this.authenticatedFetch(`${API_URL}/api/tabs/groups/${groupId}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to update group');
    }

    this.groups.set(data.data.id, data.data);
    return data.data;
  }

  async deleteGroup(groupId: string): Promise<void> {
    const response = await this.authenticatedFetch(`${API_URL}/api/tabs/groups/${groupId}`, {
      method: 'DELETE',
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to delete group');
    }

    this.groups.delete(groupId);
  }

  async addTabsToGroup(groupId: string, tabIds: string[]): Promise<void> {
    const response = await this.authenticatedFetch(`${API_URL}/api/tabs/groups/${groupId}/tabs`, {
      method: 'POST',
      body: JSON.stringify({ tab_ids: tabIds }),
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to add tabs to group');
    }
  }

  getCachedGroups(): TabGroup[] {
    return Array.from(this.groups.values());
  }

  // ============= History API =============

  async getHistory(limit: number = 100): Promise<HistoryEntry[]> {
    try {
      const response = await this.authenticatedFetch(`${API_URL}/api/sync/history?limit=${limit}`);
      const data = await response.json();

      if (data.success && data.data) {
        this.history = data.data;
        return this.history;
      }
    } catch (error) {
      console.log('[SyncService] History API not available, using cached');
    }
    return this.history;
  }

  getCachedHistory(): HistoryEntry[] {
    return this.history;
  }

  async addHistoryEntry(entry: { url: string; title: string; favicon?: string; keywords?: string[] }): Promise<void> {
    // Extract keywords from title and URL
    const extractedKeywords = this.extractKeywords(entry.url, entry.title);
    
    // Detect if this is a search query
    const searchQuery = this.extractSearchQuery(entry.url);
    
    const historyEntry: HistoryEntry = {
      id: `history-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      url: entry.url,
      title: entry.title,
      visited_at: new Date().toISOString(),
      device_id: this.deviceId || 'unknown',
      favicon: entry.favicon,
      keywords: [...new Set([...(entry.keywords || []), ...extractedKeywords])],
      search_query: searchQuery,
    };

    // Add to local cache immediately
    this.history.unshift(historyEntry);
    if (this.history.length > 1000) {
      this.history = this.history.slice(0, 1000);
    }

    // Send to backend
    this.send({
      type: 'history:add',
      data: historyEntry,
    });

    this.emit('history:updated', this.history);
  }

  // Extract keywords from URL and title for better search
  private extractKeywords(url: string, title: string): string[] {
    const keywords: string[] = [];
    
    try {
      const urlObj = new URL(url);
      
      // Extract from pathname (e.g., /docs/react/hooks -> react, hooks)
      const pathParts = urlObj.pathname.split('/').filter(p => p.length > 2);
      keywords.push(...pathParts);
      
      // Extract from query params
      urlObj.searchParams.forEach((value, key) => {
        if (['q', 'query', 'search', 's', 'keyword', 'k'].includes(key.toLowerCase())) {
          keywords.push(...value.split(/\s+/));
        }
      });
      
      // Extract from hostname (e.g., stackoverflow.com -> stackoverflow)
      const hostParts = urlObj.hostname.replace('www.', '').split('.');
      if (hostParts[0] !== 'com' && hostParts[0] !== 'org') {
        keywords.push(hostParts[0]);
      }
    } catch (e) {
      // Invalid URL, skip
    }
    
    // Extract from title
    if (title) {
      const titleWords = title
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length > 3 && !['the', 'and', 'for', 'with', 'this', 'that', 'from'].includes(w));
      keywords.push(...titleWords);
    }
    
    // Return unique, cleaned keywords
    return [...new Set(keywords)]
      .map(k => k.toLowerCase().trim())
      .filter(k => k.length > 2)
      .slice(0, 20);
  }

  // Extract search query from Google/Bing/etc URLs
  private extractSearchQuery(url: string): string | undefined {
    try {
      const urlObj = new URL(url);
      const hostname = urlObj.hostname.toLowerCase();
      
      // Google search
      if (hostname.includes('google.com') && urlObj.pathname.includes('/search')) {
        return urlObj.searchParams.get('q') || undefined;
      }
      
      // Bing search
      if (hostname.includes('bing.com') && urlObj.pathname.includes('/search')) {
        return urlObj.searchParams.get('q') || undefined;
      }
      
      // DuckDuckGo
      if (hostname.includes('duckduckgo.com')) {
        return urlObj.searchParams.get('q') || undefined;
      }
      
      // YouTube search
      if (hostname.includes('youtube.com') && urlObj.pathname.includes('/results')) {
        return urlObj.searchParams.get('search_query') || undefined;
      }
      
      // GitHub search
      if (hostname.includes('github.com') && urlObj.pathname.includes('/search')) {
        return urlObj.searchParams.get('q') || undefined;
      }
    } catch (e) {
      // Invalid URL
    }
    return undefined;
  }

  // ============= Devices API =============

  async getDevices(): Promise<Device[]> {
    const response = await this.authenticatedFetch(`${API_URL}/api/sync/devices`);
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to get devices');
    }

    for (const device of data.data) {
      this.devices.set(device.id, device);
    }

    return data.data;
  }

  getCachedDevices(): Device[] {
    return Array.from(this.devices.values());
  }

  getOnlineDevices(): Device[] {
    return Array.from(this.devices.values()).filter(d => d.is_online);
  }

  getDesktopDevices(): Device[] {
    return Array.from(this.devices.values()).filter(d => d.type === 'desktop');
  }

  getDeviceName(deviceId: string): string {
    const device = this.devices.get(deviceId);
    if (device) {
      return device.name;
    }
    // Fallback for unknown devices
    if (deviceId.startsWith('desktop')) {
      return 'Desktop';
    }
    if (deviceId.startsWith('mobile')) {
      return 'Mobile';
    }
    return 'Unknown';
  }

  // Alias for backward compatibility
  getDevicesSync(): Device[] {
    return this.getCachedDevices();
  }

  // ============= Remote Commands =============

  async sendCommand(
    targetDeviceId: string,
    actionType: string,
    payload: any
  ): Promise<{ queued: boolean; delivered: boolean }> {
    const response = await this.authenticatedFetch(`${API_URL}/api/tabs/command`, {
      method: 'POST',
      body: JSON.stringify({
        target_device_id: targetDeviceId,
        action_type: actionType,
        payload,
      }),
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to send command');
    }

    return data.data;
  }

  async openTabsOnDevice(
    targetDeviceId: string,
    tabs: Array<{ url: string; title?: string; group_id?: string }>
  ): Promise<{ queued: boolean; delivered: boolean }> {
    return this.sendCommand(targetDeviceId, 'open_tabs', { tabs });
  }

  async closeTabsOnDevice(
    targetDeviceId: string,
    tabIds: string[],
    urls?: string[]
  ): Promise<{ queued: boolean; delivered: boolean }> {
    return this.sendCommand(targetDeviceId, 'close_tabs', { tab_ids: tabIds, urls });
  }

  async clearAllOnDevice(
    targetDeviceId: string,
    closeTabs: boolean = true
  ): Promise<{ queued: boolean; delivered: boolean }> {
    return this.sendCommand(targetDeviceId, 'clear_all', { close_tabs: closeTabs });
  }

  // Purge all tabs from server database (clears stale data)
  async purgeServerTabs(deviceId?: string): Promise<{ purged: number }> {
    const url = deviceId 
      ? `${API_URL}/api/tabs/purge?device_id=${deviceId}`
      : `${API_URL}/api/tabs/purge`;
    
    const response = await this.authenticatedFetch(url, { method: 'DELETE' });
    
    if (!response.ok) {
      throw new Error('Failed to purge tabs');
    }
    
    const result = await response.json();
    return result.data;
  }

  // Get tab count from server for debugging
  async getServerTabCount(): Promise<{ total: number; byDevice: Record<string, number> }> {
    const response = await this.authenticatedFetch(`${API_URL}/api/tabs/count`);
    
    if (!response.ok) {
      throw new Error('Failed to get tab count');
    }
    
    const result = await response.json();
    return result.data;
  }

  async createAlbumOnDevice(
    targetDeviceId: string,
    name: string,
    color: string,
    tabUrls: Array<{ url: string; title?: string }>
  ): Promise<{ queued: boolean; delivered: boolean }> {
    return this.sendCommand(targetDeviceId, 'create_album', { name, color, tabs: tabUrls });
  }

  async deleteAlbumOnDevice(
    targetDeviceId: string,
    albumId: string
  ): Promise<{ queued: boolean; delivered: boolean }> {
    return this.sendCommand(targetDeviceId, 'delete_album', { album_id: albumId });
  }

  async moveTabToAlbumOnDevice(
    targetDeviceId: string,
    tabId: string,
    albumId: string | null // null = remove from album
  ): Promise<{ queued: boolean; delivered: boolean }> {
    return this.sendCommand(targetDeviceId, 'move_tab_to_album', { tab_id: tabId, album_id: albumId });
  }

  // ============= Research API =============

  async createResearch(
    query: string, 
    options?: {
      targetDeviceId?: string;
      attachments?: Array<{
        type: 'image' | 'document';
        name: string;
        mimeType?: string;
        data?: string;
      }>;
      conversationContext?: string;
    }
  ): Promise<ResearchWorkspace> {
    const response = await this.authenticatedFetch(`${API_URL}/api/research`, {
      method: 'POST',
      body: JSON.stringify({
        query,
        target_device_ids: options?.targetDeviceId ? [options.targetDeviceId] : undefined,
        attachments: options?.attachments,
        conversation_context: options?.conversationContext,
      }),
    });

    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to create research');
    }

    return data.data;
  }

  async getResearchStatus(workspaceId: string): Promise<ResearchWorkspace> {
    const response = await this.authenticatedFetch(`${API_URL}/api/research/${workspaceId}`);
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to get research status');
    }

    const workspace = data.data as ResearchWorkspace;
    
    // If workspace is ready, also fetch the results
    if (workspace.status === 'ready' || workspace.status === 'delivered') {
      try {
        const resultsResponse = await this.authenticatedFetch(`${API_URL}/api/research/${workspaceId}/results`);
        const resultsData = await resultsResponse.json();
        
        if (resultsData.success && resultsData.data) {
          // Map results to the expected format
          workspace.results = resultsData.data.map((r: any) => ({
            id: r.id,
            url: r.url,
            title: r.title,
            snippet: r.snippet || '',
            category: r.category || 'Article',
            categoryColor: this.getCategoryColor(r.category),
            relevanceScore: Math.round((r.final_score || r.relevance_score || 0.5) * 100),
            readingTime: r.reading_time_minutes || 3,
          }));
        }
      } catch (e) {
        console.log('[SyncService] Failed to fetch results:', e);
      }
    }

    return workspace;
  }

  private getCategoryColor(category: string): string {
    const colors: Record<string, string> = {
      'Documentation': '#3b82f6',
      'Tutorial': '#22c55e',
      'Code': '#8b5cf6',
      'Q&A': '#f59e0b',
      'Reference': '#6366f1',
      'Article': '#ec4899',
      'Discussion': '#f97316',
      'Video': '#ef4444',
      'News': '#14b8a6',
      'Search': '#64748b',
    };
    return colors[category] || '#6366f1';
  }

  async getResearchHistory(limit = 10): Promise<ResearchWorkspace[]> {
    const response = await this.authenticatedFetch(`${API_URL}/api/research?limit=${limit}`);
    const data = await response.json();

    if (!data.success) {
      throw new Error(data.error || 'Failed to get research history');
    }

    return data.data;
  }

  // Streaming research with SSE - returns an event source-like interface
  async streamResearch(
    query: string,
    options?: {
      attachments?: Array<{
        type: 'image' | 'document';
        name: string;
        mimeType?: string;
        data?: string;
      }>;
      conversationContext?: string;
    },
    callbacks?: {
      onWorkspace?: (workspaceId: string) => void;
      onStatus?: (message: string) => void;
      onProgress?: (progress: number, status: string) => void;
      onSourcesFound?: (count: number) => void;
      onChunk?: (chunk: string) => void;
      onDone?: (fullText: string) => void;
      onError?: (error: string) => void;
    }
  ): Promise<void> {
    if (!this.accessToken) {
      callbacks?.onError?.('Not authenticated');
      return;
    }

    try {
      const response = await fetch(`${API_URL}/api/research/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.accessToken}`,
          'Accept': 'text/event-stream',
        },
        body: JSON.stringify({
          query,
          attachments: options?.attachments,
          conversation_context: options?.conversationContext,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Request failed' }));
        callbacks?.onError?.(errorData.error || 'Request failed');
        return;
      }

      // React Native's fetch doesn't support streaming properly
      // Try to get the full response as text and parse SSE events
      if (!response.body || typeof response.body.getReader !== 'function') {
        // Fall back to reading full text
        const text = await response.text();
        const lines = text.split('\n');
        
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const dataStr = line.slice(6).trim();
            if (!dataStr) continue;
            
            try {
              const data = JSON.parse(dataStr);
              
              switch (data.type) {
                case 'workspace':
                  callbacks?.onWorkspace?.(data.id);
                  break;
                case 'status':
                  callbacks?.onStatus?.(data.message);
                  break;
                case 'progress':
                  callbacks?.onProgress?.(data.progress, data.status);
                  break;
                case 'sources_found':
                  callbacks?.onSourcesFound?.(data.count);
                  break;
                case 'chunk':
                  callbacks?.onChunk?.(data.content);
                  break;
                case 'done':
                  callbacks?.onDone?.(data.fullText);
                  return;
                case 'error':
                  callbacks?.onError?.(data.message);
                  return;
              }
            } catch {
              // Skip invalid JSON
            }
          }
        }
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const dataStr = line.slice(6).trim();
            if (!dataStr) continue;

            try {
              const data = JSON.parse(dataStr);
              
              switch (data.type) {
                case 'workspace':
                  callbacks?.onWorkspace?.(data.id);
                  break;
                case 'status':
                  callbacks?.onStatus?.(data.message);
                  break;
                case 'progress':
                  callbacks?.onProgress?.(data.progress, data.status);
                  break;
                case 'sources_found':
                  callbacks?.onSourcesFound?.(data.count);
                  break;
                case 'chunk':
                  callbacks?.onChunk?.(data.content);
                  break;
                case 'done':
                  callbacks?.onDone?.(data.fullText);
                  return;
                case 'error':
                  callbacks?.onError?.(data.message);
                  return;
              }
            } catch {
              // Skip invalid JSON
            }
          }
        }
      }
    } catch (error: any) {
      callbacks?.onError?.(error.message || 'Streaming failed');
    }
  }

  async openResearchResultsOnDevice(
    targetDeviceId: string,
    results: ResearchResult[]
  ): Promise<{ queued: boolean; delivered: boolean }> {
    // Group results by category to create albums
    const byCategory = new Map<string, ResearchResult[]>();
    for (const result of results) {
      const existing = byCategory.get(result.category) || [];
      existing.push(result);
      byCategory.set(result.category, existing);
    }

    // If multiple categories, create albums for each
    if (byCategory.size > 1) {
      const albums = Array.from(byCategory.entries()).map(([category, items]) => ({
        name: `AI: ${category}`,
        color: items[0]?.categoryColor || '#6366f1',
        tabs: items.map(r => ({ url: r.url, title: r.title })),
      }));

      // Create each album using unified command
      let lastResult = { queued: false, delivered: false };
      for (const album of albums) {
        lastResult = await this.createAlbumOnDevice(targetDeviceId, album.name, album.color, album.tabs);
      }
      return lastResult;
    } else {
      // Single category or no grouping - just open tabs
      const tabData = results.map(r => ({ url: r.url, title: r.title }));
      return this.openTabsOnDevice(targetDeviceId, tabData);
    }
  }

  // ============= Sessions =============

  getActiveSession(): FocusSession | null {
    return this.activeSession;
  }

  getCachedActiveSession(): FocusSession | null {
    return this.activeSession;
  }

  getCachedSessions(): FocusSession[] {
    // Sessions are not cached locally in this version
    // Return empty array - sessions are fetched from API
    return [];
  }

  // ============= Private Methods =============

  private async authenticatedFetch(url: string, options: RequestInit = {}): Promise<Response> {
    if (!this.accessToken) {
      throw new Error('Not authenticated');
    }

    // Helper to build headers with current token
    const buildHeaders = (): Record<string, string> => {
      const headers: Record<string, string> = {
        'Authorization': `Bearer ${this.accessToken}`,
        'X-Device-Id': this.deviceId || '',
      };
      
      // Only add Content-Type if there's a body
      if (options.body) {
        headers['Content-Type'] = 'application/json';
      }
      
      return headers;
    };

    let response = await fetch(url, {
      ...options,
      headers: {
        ...buildHeaders(),
        ...(options.headers || {}),
      },
    });

    if (response.status === 401 && this.refreshToken) {
      try {
        console.log('[SyncService] Token expired, refreshing...');
        await this.refreshTokens();
        console.log('[SyncService] Token refreshed, retrying request...');
        
        // Rebuild headers with the NEW token
        response = await fetch(url, {
          ...options,
          headers: {
            ...buildHeaders(), // This now uses the refreshed token
            ...(options.headers || {}),
          },
        });
      } catch (refreshError) {
        console.error('[SyncService] Token refresh failed:', refreshError);
        this.emit('auth-error');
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
        device_id: this.deviceId,
      }),
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
      await this.clearAuth();
      throw new Error('Token refresh failed');
    }

    this.accessToken = data.data.access_token;
    this.refreshToken = data.data.refresh_token;

    await SecureStore.setItemAsync(STORAGE_KEYS.AUTH_TOKENS, JSON.stringify({
      access_token: this.accessToken,
      refresh_token: this.refreshToken,
      expires_in: data.data.expires_in,
    }));
  }

  private handleMessage(message: { type: string; data: any }): void {
    const { type, data } = message;

    switch (type) {
      case 'sync:initial':
        this.handleInitialSync(data);
        break;

      case 'tab:created':
        if (data.tab) {
          this.tabs.set(data.tab.id, data.tab);
          this.emit('tab:created', data.tab, data.device_id);
          this.emit('tabs:updated', this.getCachedTabs());
        }
        break;

      case 'tab:updated':
        const tab = this.tabs.get(data.id);
        if (tab) {
          Object.assign(tab, data.updates);
          this.emit('tab:updated', data.id, data.updates, data.device_id);
          this.emit('tabs:updated', this.getCachedTabs());
        }
        break;

      case 'tab:closed':
        this.tabs.delete(data.id);
        this.emit('tab:closed', data.id, data.device_id);
        this.emit('tabs:updated', this.getCachedTabs());
        break;

      case 'tabs:purged':
        // All tabs were purged - clear local cache
        console.log('[SyncService] Tabs purged:', data);
        if (data.device_id) {
          // Only purge tabs from specific device
          for (const [tabId, tab] of this.tabs) {
            if (tab.device_id === data.device_id) {
              this.tabs.delete(tabId);
            }
          }
        } else {
          // Clear all tabs
          this.tabs.clear();
          this.groups.clear();
        }
        this.emit('tabs:purged', data);
        this.emit('tabs:updated', this.getCachedTabs());
        this.emit('groups:updated', this.getCachedGroups());
        break;

      case 'group:created':
        if (data.group) {
          this.groups.set(data.group.id, data.group);
          this.emit('group:created', data.group, data.device_id);
          this.emit('groups:updated', this.getCachedGroups());
        }
        break;

      case 'group:updated':
        const group = this.groups.get(data.id);
        if (group) {
          Object.assign(group, data.updates);
          this.emit('group:updated', data.id, data.updates, data.device_id);
          this.emit('groups:updated', this.getCachedGroups());
        }
        break;

      case 'group:deleted':
        this.groups.delete(data.id);
        this.emit('group:deleted', data.id, data.device_id);
        this.emit('groups:updated', this.getCachedGroups());
        break;

      case 'session:started':
        this.activeSession = data.session;
        this.emit('session:started', data.session, data.device_id);
        break;

      case 'session:ended':
        if (this.activeSession?.id === data.session_id) {
          this.activeSession = null;
        }
        this.emit('session:ended', data.session_id, data.device_id);
        break;

      case 'history:added':
        if (data.entry) {
          this.history.unshift(data.entry);
          if (this.history.length > 1000) {
            this.history = this.history.slice(0, 1000);
          }
          this.emit('history:updated', this.history);
        }
        break;

      case 'presence:device_online':
        if (data.device) {
          this.devices.set(data.device.id, data.device);
          this.emit('device:online', data.device);
        }
        break;

      case 'presence:device_offline':
        const device = this.devices.get(data.device_id);
        if (device) {
          device.is_online = false;
          this.emit('device:offline', data.device_id);
        }
        break;

      case 'command:research_complete':
        this.emit('research:complete', data);
        break;

      case 'pending_actions:summary':
        this.emit('pending:summary', data);
        break;

      case 'command:focus_lock':
        console.log('[SyncService] Focus Lock command received:', data);
        this.handleFocusLockCommand(data);
        break;
      
      case 'request:mobile_apps':
        // Desktop is requesting updated mobile apps list
        console.log('[SyncService] Desktop requesting mobile apps refresh');
        this.detectInstalledApps().then(() => {
          this.sendInstalledAppsToDesktop();
        });
        break;

      default:
        // Handle command:* events
        if (type.startsWith('command:')) {
          this.emit('command', { type: type.replace('command:', ''), ...data });
        }
    }
  }

  private handleFocusLockCommand(data: any): void {
    const payload = data.payload;
    if (!payload) return;

    this.focusLock = {
      enabled: payload.enabled ?? false,
      allowedUrls: payload.allowed_urls ?? [],
      allowedDomains: payload.allowed_domains ?? [],
      allowedApps: payload.allowed_apps ?? [],
      sessionId: payload.session_id ?? null,
      strictMode: true, // Always strict
      activatedAt: payload.activated_at ?? null,
      sessionGoal: payload.session_goal ?? null,
    };

    console.log('[SyncService] Focus Lock state updated:', this.focusLock);
    
    // Persist state for crash recovery
    this.saveFocusLockState();
    
    // Emit focus lock change event
    this.emit('focus_lock:changed', this.focusLock);

    // Send acknowledgment with device info
    if (data.action_id) {
      this.send({
        type: 'command:ack',
        data: { 
          action_id: data.action_id, 
          success: true,
          device_id: this.deviceId,
          installed_apps: this.installedApps,
        },
      });
    }
  }

  /**
   * Send installed apps info to desktop
   * Called on connection and when apps change
   */
  sendInstalledAppsToDesktop(): void {
    if (!this.isConnected) return;
    
    this.send({
      type: 'device:apps',
      data: {
        device_id: this.deviceId,
        installed_apps: this.installedApps,
        categories: this.getAppCategories(),
      },
    });
  }

  /**
   * Get unique app categories
   */
  private getAppCategories(): string[] {
    const categories = new Set(this.installedApps.map(a => a.category));
    return Array.from(categories).sort();
  }

  /**
   * Request emergency unlock (requires desktop approval)
   */
  requestEmergencyUnlock(reason: string): void {
    if (!this.focusLock.enabled) return;
    
    this.send({
      type: 'focus_lock:emergency_request',
      data: {
        device_id: this.deviceId,
        session_id: this.focusLock.sessionId,
        reason,
        timestamp: new Date().toISOString(),
      },
    });
    
    this.emit('focus_lock:emergency_requested', { reason });
  }

  private handleInitialSync(data: any): void {
    this.tabs.clear();
    for (const tab of data.tabs || []) {
      this.tabs.set(tab.id, tab);
    }

    this.groups.clear();
    for (const group of data.tab_groups || []) {
      this.groups.set(group.id, group);
    }

    this.devices.clear();
    for (const device of data.devices || []) {
      this.devices.set(device.id, device);
    }

    this.activeSession = data.active_session || null;

    this.emit('sync:initial', {
      tabs: this.getCachedTabs(),
      groups: this.getCachedGroups(),
      devices: this.getCachedDevices(),
      activeSession: this.activeSession,
    });

    console.log('[SyncService] Initial sync complete');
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
}

// Singleton instance
export const syncService = new SyncService();

