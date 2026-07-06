/**
 * Browser Data Aggregator
 * 
 * Collects and aggregates data from all browser components:
 * - Tab Manager: Open tabs, recently closed tabs
 * - Session Manager: Tab sessions, saved states
 * - History: Browsing history (from Electron)
 * - Bookmarks: User bookmarks
 * - Downloads: Download history
 * - Focus Lock: Focus session data
 * - Research: Past research queries and results
 * 
 * This data is used to give Sid 2.0 comprehensive context
 * about the user's browsing patterns and current state.
 * 
 * @module browser-data-aggregator
 */

import { BrowserWindow, session } from 'electron';
import { getMemoryService, BrowserMemory } from './memory-service';
import { EventEmitter } from 'events';

// ============= Types =============

export interface TabInfo {
  id: number;
  url: string;
  title: string;
  isActive: boolean;
  isPinned: boolean;
  lastAccessed: number;
  favicon?: string;
  groupId?: string;
  groupName?: string;
}

export interface SessionInfo {
  id: string;
  name: string;
  tabCount: number;
  createdAt: number;
  lastAccessed: number;
  tags?: string[];
}

export interface BookmarkInfo {
  id: string;
  url: string;
  title: string;
  folder?: string;
  createdAt: number;
  tags?: string[];
}

export interface DownloadInfo {
  id: string;
  filename: string;
  url: string;
  path: string;
  size: number;
  status: 'completed' | 'in_progress' | 'cancelled' | 'failed';
  startedAt: number;
  completedAt?: number;
}

export interface BrowsingPattern {
  /** Most visited domains */
  topDomains: Array<{ domain: string; visits: number; avgDuration: number }>;
  /** Peak browsing hours (0-23) */
  peakHours: number[];
  /** Common search queries */
  commonSearches: string[];
  /** Frequently used tab groups */
  frequentGroups: string[];
  /** Average tabs open */
  avgTabCount: number;
  /** Session patterns */
  sessionPatterns: {
    avgDuration: number;
    avgTabsPerSession: number;
    preferredTimes: string[];
  };
}

export interface BrowserState {
  tabs: TabInfo[];
  activeTab: TabInfo | null;
  sessions: SessionInfo[];
  recentHistory: BrowserMemory[];
  bookmarks: BookmarkInfo[];
  recentDownloads: DownloadInfo[];
  patterns: BrowsingPattern;
  focusLockActive: boolean;
  timestamp: number;
}

export interface AggregatorConfig {
  /** How often to sync browser data (ms) */
  syncInterval: number;
  /** Max history entries to keep */
  maxHistoryEntries: number;
  /** Track tab durations */
  trackTabDuration: boolean;
  /** Auto-extract topics from pages */
  extractTopics: boolean;
}

// ============= Browser Data Aggregator =============

export class BrowserDataAggregator extends EventEmitter {
  private config: AggregatorConfig;
  private syncInterval: NodeJS.Timeout | null = null;
  private tabDurations: Map<number, { url: string; startTime: number }> = new Map();
  private lastState: BrowserState | null = null;

  // References to browser services (set via dependency injection)
  private tabManager: any = null;
  private sessionManager: any = null;
  private focusLockService: any = null;
  private researchService: any = null;

  constructor(config: Partial<AggregatorConfig> = {}) {
    super();
    this.config = {
      syncInterval: 30000, // 30 seconds
      maxHistoryEntries: 1000,
      trackTabDuration: true,
      extractTopics: true,
      ...config,
    };
  }

  // ============= Initialization =============

  /**
   * Initialize with browser service references
   */
  initialize(services: {
    tabManager?: any;
    sessionManager?: any;
    focusLockService?: any;
    researchService?: any;
  }): void {
    this.tabManager = services.tabManager;
    this.sessionManager = services.sessionManager;
    this.focusLockService = services.focusLockService;
    this.researchService = services.researchService;

    // Start periodic sync
    this.startSync();

    // Set up event listeners
    this.setupEventListeners();

    console.log('[BrowserDataAggregator] Initialized');
  }

  private setupEventListeners(): void {
    // Listen for tab changes
    if (this.tabManager) {
      this.tabManager.on?.('tab-created', (tab: any) => this.onTabCreated(tab));
      this.tabManager.on?.('tab-closed', (tabId: number) => this.onTabClosed(tabId));
      this.tabManager.on?.('tab-activated', (tabId: number) => this.onTabActivated(tabId));
      this.tabManager.on?.('tab-updated', (tab: any) => this.onTabUpdated(tab));
    }

    // Listen for navigation events in session
    session.defaultSession.webRequest.onCompleted((details) => {
      if (details.resourceType === 'mainFrame') {
        this.recordPageVisit(details.url, details.statusCode);
      }
    });
  }

  private startSync(): void {
    if (this.syncInterval) return;

    this.syncInterval = setInterval(() => {
      this.syncBrowserState();
    }, this.config.syncInterval);

    // Initial sync
    this.syncBrowserState();
  }

  // ============= Data Collection =============

  /**
   * Get current browser state snapshot
   */
  async getCurrentState(): Promise<BrowserState> {
    const tabs = await this.getTabs();
    const activeTab = tabs.find(t => t.isActive) || null;
    const sessions = await this.getSessions();
    const recentHistory = await this.getRecentHistory();
    const bookmarks = await this.getBookmarks();
    const recentDownloads = await this.getRecentDownloads();
    const patterns = await this.analyzeBrowsingPatterns();
    const focusLockActive = this.focusLockService?.isLocked?.() || false;

    const state: BrowserState = {
      tabs,
      activeTab,
      sessions,
      recentHistory,
      bookmarks,
      recentDownloads,
      patterns,
      focusLockActive,
      timestamp: Date.now(),
    };

    this.lastState = state;
    return state;
  }

  /**
   * Get all open tabs
   */
  async getTabs(): Promise<TabInfo[]> {
    if (!this.tabManager) return [];

    try {
      const tabs = this.tabManager.getAllTabs?.() || [];
      return tabs.map((tab: any) => ({
        id: tab.id,
        url: tab.url || 'about:blank',
        title: tab.title || 'New Tab',
        isActive: tab.isActive || false,
        isPinned: tab.isPinned || false,
        lastAccessed: tab.lastAccessed || Date.now(),
        favicon: tab.favicon,
        groupId: tab.groupId,
        groupName: tab.groupName,
      }));
    } catch (error) {
      console.error('[BrowserDataAggregator] Failed to get tabs:', error);
      return [];
    }
  }

  /**
   * Get saved sessions
   */
  async getSessions(): Promise<SessionInfo[]> {
    if (!this.sessionManager) return [];

    try {
      const sessions = this.sessionManager.getAllSessions?.() || [];
      return sessions.map((s: any) => ({
        id: s.id,
        name: s.name || 'Unnamed Session',
        tabCount: s.tabs?.length || 0,
        createdAt: s.createdAt || Date.now(),
        lastAccessed: s.lastAccessed || Date.now(),
        tags: s.tags,
      }));
    } catch (error) {
      console.error('[BrowserDataAggregator] Failed to get sessions:', error);
      return [];
    }
  }

  /**
   * Get recent browser history
   */
  async getRecentHistory(): Promise<BrowserMemory[]> {
    const memoryService = getMemoryService();
    return memoryService.getRecentBrowserHistory(50);
  }

  /**
   * Get bookmarks
   */
  async getBookmarks(): Promise<BookmarkInfo[]> {
    // Note: This would need to integrate with a bookmark storage system
    // For now, returning empty array - implement based on your bookmark system
    return [];
  }

  /**
   * Get recent downloads
   */
  async getRecentDownloads(): Promise<DownloadInfo[]> {
    // Note: This would integrate with Electron's download manager
    // For now, returning empty array - implement based on your download system
    return [];
  }

  /**
   * Analyze browsing patterns
   */
  async analyzeBrowsingPatterns(): Promise<BrowsingPattern> {
    const memoryService = getMemoryService();
    const frequentSites = memoryService.getFrequentSites(20);
    const recentSearches = memoryService.getRecentSearches(50);
    const tabs = await this.getTabs();

    // Calculate top domains
    const domainCounts = new Map<string, { visits: number; totalDuration: number }>();
    for (const site of frequentSites) {
      try {
        const url = new URL(site.url || '');
        const domain = url.hostname;
        const existing = domainCounts.get(domain) || { visits: 0, totalDuration: 0 };
        existing.visits += site.visitCount || 1;
        existing.totalDuration += site.duration || 0;
        domainCounts.set(domain, existing);
      } catch {}
    }

    const topDomains = Array.from(domainCounts.entries())
      .map(([domain, data]) => ({
        domain,
        visits: data.visits,
        avgDuration: data.visits > 0 ? data.totalDuration / data.visits : 0,
      }))
      .sort((a, b) => b.visits - a.visits)
      .slice(0, 10);

    // Calculate peak hours (simplified - would need more data)
    const peakHours = [9, 10, 11, 14, 15, 16, 20, 21]; // Default work/evening hours

    // Get common searches
    const searchCounts = new Map<string, number>();
    for (const search of recentSearches) {
      const normalized = search.toLowerCase().trim();
      searchCounts.set(normalized, (searchCounts.get(normalized) || 0) + 1);
    }
    const commonSearches = Array.from(searchCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([search]) => search);

    // Calculate average tabs
    const avgTabCount = tabs.length;

    // Frequent groups
    const groupCounts = new Map<string, number>();
    for (const tab of tabs) {
      if (tab.groupName) {
        groupCounts.set(tab.groupName, (groupCounts.get(tab.groupName) || 0) + 1);
      }
    }
    const frequentGroups = Array.from(groupCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([group]) => group);

    return {
      topDomains,
      peakHours,
      commonSearches,
      frequentGroups,
      avgTabCount,
      sessionPatterns: {
        avgDuration: 3600000, // 1 hour default
        avgTabsPerSession: avgTabCount,
        preferredTimes: ['morning', 'afternoon', 'evening'],
      },
    };
  }

  // ============= Event Handlers =============

  private async onTabCreated(tab: any): Promise<void> {
    if (this.config.trackTabDuration) {
      this.tabDurations.set(tab.id, {
        url: tab.url || 'about:blank',
        startTime: Date.now(),
      });
    }
    this.emit('tab-created', tab);
  }

  private async onTabClosed(tabId: number): Promise<void> {
    if (this.config.trackTabDuration) {
      const duration = this.tabDurations.get(tabId);
      if (duration) {
        const elapsed = Date.now() - duration.startTime;
        // Store duration in memory if significant (> 10 seconds)
        if (elapsed > 10000) {
          const memoryService = getMemoryService();
          await memoryService.storeBrowserActivity({
            type: 'history',
            url: duration.url,
            timestamp: Date.now(),
            duration: elapsed,
          });
        }
        this.tabDurations.delete(tabId);
      }
    }
    this.emit('tab-closed', tabId);
  }

  private async onTabActivated(tabId: number): Promise<void> {
    // Update duration tracking for deactivated tab
    for (const [id, duration] of this.tabDurations) {
      if (id !== tabId && duration.startTime > 0) {
        // Tab was active, now deactivated
        const elapsed = Date.now() - duration.startTime;
        if (elapsed > 10000) {
          const memoryService = getMemoryService();
          await memoryService.storeBrowserActivity({
            type: 'history',
            url: duration.url,
            timestamp: Date.now(),
            duration: elapsed,
          });
        }
      }
    }

    // Start tracking new active tab
    const tab = this.tabManager?.getTab?.(tabId);
    if (tab) {
      this.tabDurations.set(tabId, {
        url: tab.url || 'about:blank',
        startTime: Date.now(),
      });
    }

    this.emit('tab-activated', tabId);
  }

  private async onTabUpdated(tab: any): Promise<void> {
    // Update URL in duration tracking
    const duration = this.tabDurations.get(tab.id);
    if (duration && duration.url !== tab.url) {
      // URL changed - record previous duration
      const elapsed = Date.now() - duration.startTime;
      if (elapsed > 5000) {
        const memoryService = getMemoryService();
        await memoryService.storeBrowserActivity({
          type: 'history',
          url: duration.url,
          title: tab.previousTitle,
          timestamp: Date.now(),
          duration: elapsed,
        });
      }

      // Start tracking new URL
      duration.url = tab.url;
      duration.startTime = Date.now();
    }

    this.emit('tab-updated', tab);
  }

  private async recordPageVisit(url: string, statusCode: number): Promise<void> {
    if (statusCode !== 200) return;
    
    // Skip internal/extension URLs
    if (url.startsWith('chrome://') || 
        url.startsWith('chrome-extension://') ||
        url.startsWith('about:') ||
        url.startsWith('file://')) {
      return;
    }

    try {
      const memoryService = getMemoryService();
      await memoryService.storeBrowserActivity({
        type: 'history',
        url,
        timestamp: Date.now(),
      });
    } catch (error) {
      console.error('[BrowserDataAggregator] Failed to record page visit:', error);
    }
  }

  // ============= Sync Operations =============

  private async syncBrowserState(): Promise<void> {
    try {
      const state = await this.getCurrentState();
      this.emit('state-synced', state);
    } catch (error) {
      console.error('[BrowserDataAggregator] Sync failed:', error);
    }
  }

  /**
   * Get formatted context for AI prompt
   */
  async getContextForAI(): Promise<string> {
    const state = await this.getCurrentState();
    const parts: string[] = [];

    // Current tabs
    if (state.tabs.length > 0) {
      parts.push('## Currently Open Tabs');
      for (const tab of state.tabs.slice(0, 10)) {
        const marker = tab.isActive ? '→ ' : '  ';
        const pinned = tab.isPinned ? '📌 ' : '';
        parts.push(`${marker}${pinned}${tab.title} (${tab.url})`);
      }
      if (state.tabs.length > 10) {
        parts.push(`  ... and ${state.tabs.length - 10} more tabs`);
      }
      parts.push('');
    }

    // Active tab details
    if (state.activeTab) {
      parts.push('## Active Tab');
      parts.push(`Title: ${state.activeTab.title}`);
      parts.push(`URL: ${state.activeTab.url}`);
      parts.push('');
    }

    // Saved sessions
    if (state.sessions.length > 0) {
      parts.push('## Saved Sessions');
      for (const session of state.sessions.slice(0, 5)) {
        parts.push(`- ${session.name} (${session.tabCount} tabs)`);
      }
      parts.push('');
    }

    // Browsing patterns
    if (state.patterns.topDomains.length > 0) {
      parts.push('## Your Top Sites');
      for (const domain of state.patterns.topDomains.slice(0, 5)) {
        parts.push(`- ${domain.domain} (${domain.visits} visits)`);
      }
      parts.push('');
    }

    // Focus mode
    if (state.focusLockActive) {
      parts.push('⚡ FOCUS MODE ACTIVE');
      parts.push('');
    }

    return parts.join('\n');
  }

  // ============= Cleanup =============

  shutdown(): void {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    this.tabDurations.clear();
    console.log('[BrowserDataAggregator] Shutdown complete');
  }
}

// ============= Singleton Export =============

let aggregatorInstance: BrowserDataAggregator | null = null;

export function getBrowserDataAggregator(): BrowserDataAggregator {
  if (!aggregatorInstance) {
    aggregatorInstance = new BrowserDataAggregator();
  }
  return aggregatorInstance;
}

export function shutdownBrowserDataAggregator(): void {
  if (aggregatorInstance) {
    aggregatorInstance.shutdown();
    aggregatorInstance = null;
  }
}
