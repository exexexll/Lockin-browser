/**
 * Boost Service - Arc-style website customization
 * Allows users to customize colors and fonts for any website
 */

import { BrowserView, ipcMain } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { app } from 'electron';

// ==================== COLOR UTILITIES ====================

/**
 * Parse hex color to RGB values
 */
function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : null;
}

/**
 * Calculate relative luminance of a color (0-1 scale)
 * Using WCAG formula: https://www.w3.org/TR/WCAG20/#relativeluminancedef
 */
function getLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0.5;
  
  const [rs, gs, bs] = [rgb.r / 255, rgb.g / 255, rgb.b / 255];
  const [r, g, b] = [rs, gs, bs].map(c => 
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Check if background is dark (needs light text)
 */
function isDarkBackground(hex: string): boolean {
  return getLuminance(hex) < 0.5;
}

/**
 * Convert RGB to HSL
 */
function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}

/**
 * Convert HSL to Hex
 */
function hslToHex(h: number, s: number, l: number): string {
  s /= 100; l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/**
 * Create a mild/muted version of a color for backgrounds
 * Creates VERY DARK, barely-tinted colors for subtle vibrancy
 * The goal is a dark background with just a hint of the album color
 */
function createMildColor(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#1a1a1f'; // Default to very dark gray
  
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
  
  // Very low saturation - just a hint of color (8-15%)
  const mildSaturation = Math.min(15, Math.max(8, hsl.s * 0.15));
  
  // Very dark lightness (10-18%) - almost black with subtle tint
  // This creates backgrounds that are dark but not pure black
  const mildLightness = Math.min(18, Math.max(10, hsl.l * 0.2 + 8));
  
  return hslToHex(hsl.h, mildSaturation, mildLightness);
}

/**
 * Get optimal text color based on background and user preference
 * @param bgColor - Background color hex
 * @param userPref - User's preference: 'dark', 'gray', 'light', or specific hex
 * @returns Optimal text color hex
 */
function getOptimalTextColor(bgColor: string | undefined, userPref: string | undefined): string {
  console.log(`[getOptimalTextColor] bgColor=${bgColor}, userPref=${userPref}`);
  
  // If no background, use user's preference directly or default
  if (!bgColor) {
    if (!userPref) return '#333333';
    if (userPref.startsWith('#')) return userPref;
    // Map names to colors for light background default
    const lightBgMap: Record<string, string> = {
      'dark': '#1a1a1a',
      'gray': '#505050', 
      'light': '#808080'
    };
    const result = lightBgMap[userPref] || '#333333';
    console.log(`[getOptimalTextColor] No bg, using: ${result}`);
    return result;
  }
  
  const bgLum = getLuminance(bgColor);
  const dark = bgLum < 0.5;
  console.log(`[getOptimalTextColor] bgLuminance=${bgLum.toFixed(3)}, isDark=${dark}`);
  
  // If user provided a specific hex, check if it has enough contrast
  if (userPref?.startsWith('#')) {
    const textLum = getLuminance(userPref);
    const contrast = (Math.max(textLum, bgLum) + 0.05) / (Math.min(textLum, bgLum) + 0.05);
    console.log(`[getOptimalTextColor] User hex contrast: ${contrast.toFixed(2)}`);
    // If contrast is good enough (>3:1), use user's color
    if (contrast > 3) {
      console.log(`[getOptimalTextColor] Using user hex: ${userPref}`);
      return userPref;
    }
  }
  
  // Map user preference to appropriate color based on background
  let result: string;
  if (dark) {
    // Dark background - need light text
    const darkBgMap: Record<string, string> = {
      'dark': '#a0a0a0',   // "Dark" on dark bg = medium gray (still readable)
      'gray': '#c0c0c0',   // "Gray" on dark bg = light gray
      'light': '#ffffff',  // "Light" on dark bg = white
    };
    result = darkBgMap[userPref || 'light'] || '#e0e0e0';
  } else {
    // Light background - need dark text
    const lightBgMap: Record<string, string> = {
      'dark': '#1a1a1a',   // "Dark" on light bg = near black
      'gray': '#505050',   // "Gray" on light bg = dark gray
      'light': '#707070',  // "Light" on light bg = medium gray (still readable)
    };
    result = lightBgMap[userPref || 'dark'] || '#333333';
  }
  
  console.log(`[getOptimalTextColor] Final: ${result}`);
  return result;
}

// ==================== TYPES ====================

export interface BoostColors {
  background?: string;
  text?: string;
  links?: string;
  accent?: string;
}

export interface BoostFonts {
  family?: string;
  size?: number; // percentage, 100 = normal
}

export interface Boost {
  id: string;
  name: string;
  urlPattern: string; // glob pattern like "*.google.com/*" or exact URL
  enabled: boolean;
  colors: BoostColors;
  fonts: BoostFonts;
  customCSS?: string;
  createdAt: number;
  updatedAt: number;
}

export interface BoostPreset {
  id: string;
  name: string;
  colors: BoostColors;
  fonts: BoostFonts;
}

// ==================== PRESETS ====================

const DEFAULT_PRESETS: BoostPreset[] = [
  {
    id: 'dark-mode',
    name: 'Dark Mode',
    colors: {
      background: '#1a1a1a',
      text: '#e0e0e0',
      links: '#6ea8fe',
      accent: '#6366f1',
    },
    fonts: {},
  },
  {
    id: 'sepia',
    name: 'Sepia (Reading)',
    colors: {
      background: '#f4ecd8',
      text: '#5c4b37',
      links: '#8b4513',
      accent: '#d2691e',
    },
    fonts: {
      family: 'Georgia, serif',
      size: 110,
    },
  },
  {
    id: 'high-contrast',
    name: 'High Contrast',
    colors: {
      background: '#000000',
      text: '#ffffff',
      links: '#ffff00',
      accent: '#00ffff',
    },
    fonts: {},
  },
  {
    id: 'nord',
    name: 'Nord',
    colors: {
      background: '#2e3440',
      text: '#eceff4',
      links: '#88c0d0',
      accent: '#81a1c1',
    },
    fonts: {},
  },
  {
    id: 'solarized-dark',
    name: 'Solarized Dark',
    colors: {
      background: '#002b36',
      text: '#839496',
      links: '#268bd2',
      accent: '#2aa198',
    },
    fonts: {},
  },
  {
    id: 'dracula',
    name: 'Dracula',
    colors: {
      background: '#282a36',
      text: '#f8f8f2',
      links: '#8be9fd',
      accent: '#bd93f9',
    },
    fonts: {},
  },
];

// Popular fonts that are web-safe or commonly available
const FONT_OPTIONS = [
  { label: 'System Default', value: '' },
  { label: 'Inter', value: 'Inter, sans-serif' },
  { label: 'SF Pro', value: '-apple-system, BlinkMacSystemFont, sans-serif' },
  { label: 'Roboto', value: 'Roboto, sans-serif' },
  { label: 'Open Sans', value: '"Open Sans", sans-serif' },
  { label: 'Lato', value: 'Lato, sans-serif' },
  { label: 'Montserrat', value: 'Montserrat, sans-serif' },
  { label: 'Poppins', value: 'Poppins, sans-serif' },
  { label: 'Georgia', value: 'Georgia, serif' },
  { label: 'Merriweather', value: 'Merriweather, serif' },
  { label: 'Playfair Display', value: '"Playfair Display", serif' },
  { label: 'Source Code Pro', value: '"Source Code Pro", monospace' },
  { label: 'JetBrains Mono', value: '"JetBrains Mono", monospace' },
  { label: 'Comic Sans', value: '"Comic Sans MS", cursive' },
];

// ==================== SERVICE ====================

class BoostService {
  private boosts: Map<string, Boost> = new Map();
  private storagePath: string;
  private activeBoosts: Map<string, string> = new Map(); // tabId -> boostId
  private injectedCSS: Map<number, string> = new Map(); // webContents.id -> CSS key
  private vibrancyCSSKeys: Map<number, string> = new Map(); // webContents.id -> CSS key
  private cssOperationLocks: Map<number, Promise<any>> = new Map(); // Prevent concurrent CSS ops
  
  // CSS CACHING - Prevent redundant CSS generation (major performance fix)
  // Cache key format: "boostId:searchEngine:bgColor" or "vibrancy:searchEngine:color"
  private cssCache: Map<string, string> = new Map();
  private CSS_CACHE_TTL = 300000; // OPTIMIZED: 5 minutes cache TTL (was 60s)
  private cssCacheTimestamps: Map<string, number> = new Map();
  
  // Vibrancy mode - sync with music visualizer
  private vibrancyModeEnabled: boolean = false;
  private vibrancyColor: string | null = null;
  private vibrancyViews: Set<BrowserView> = new Set(); // Views to update with vibrancy

  /**
   * Centralized safe executor for WebContents operations
   * Prevents SIGSEGV by ensuring operations are sequential and WebContents is alive
   */
  private async safeExecute<T>(view: BrowserView, operation: (wc: any) => Promise<T>): Promise<T | null> {
    if (!view || !view.webContents || view.webContents.isDestroyed()) {
      return null;
    }

    const wcId = view.webContents.id;
    
    // Queue operation
    const lastOp = this.cssOperationLocks.get(wcId) || Promise.resolve();
    const currentOp = lastOp.then(async () => {
      if (view.webContents.isDestroyed()) return null;
      try {
        return await operation(view.webContents);
      } catch (e) {
        console.error(`[BoostService] safeExecute failed for wcId ${wcId}:`, e);
        return null;
      }
    });

    this.cssOperationLocks.set(wcId, currentOp);
    
    // Clean up map after a while if no new operations
    currentOp.finally(() => {
      if (this.cssOperationLocks.get(wcId) === currentOp) {
        // Keep it for a bit to ensure sequential batching but don't leak
        setTimeout(() => {
          if (this.cssOperationLocks.get(wcId) === currentOp) {
            this.cssOperationLocks.delete(wcId);
          }
        }, 1000);
      }
    });

    return currentOp;
  }

  constructor() {
    this.storagePath = path.join(app.getPath('userData'), 'boosts.json');
    this.loadBoosts();
    this.setupIPC();
  }
  
  // ==================== VIBRANCY MODE ====================
  
  /**
   * Enable vibrancy mode - background syncs with music
   * Immediately fetches current vibrancy color if available
   */
  enableVibrancyMode(): void {
    this.vibrancyModeEnabled = true;
    console.log('[BoostService] Vibrancy mode ENABLED');
    
    // NOTE: View registration is handled by main.ts which has access to tab-manager
    // This ensures the correct tab's view is registered
    
    // Try to get colors immediately, with retry for async extraction
    this.fetchAndApplyVibrancyColor(0);
  }
  
  /**
   * Register all existing BrowserViews for vibrancy updates
   * This is called when vibrancy mode is enabled to ensure current tabs get styled
   */
  private registerAllExistingViews(): void {
    try {
      const { BrowserWindow } = require('electron');
      const windows = BrowserWindow.getAllWindows();
      let viewCount = 0;
      
      for (const win of windows) {
        if (win.isDestroyed()) continue;
        
        // Get all BrowserViews attached to this window
        const views = win.getBrowserViews?.() || [];
        for (const view of views) {
          if (view && !view.webContents.isDestroyed()) {
            this.registerVibrancyView(view);
            viewCount++;
          }
        }
      }
      
      console.log(`[BoostService] Registered ${viewCount} existing views for vibrancy`);
    } catch (err) {
      console.error('[BoostService] Failed to register existing views:', err);
    }
  }
  
  /**
   * Fetch vibrancy color from music service and apply it
   * Retries if no valid color found (colors might still be extracting)
   */
  private fetchAndApplyVibrancyColor(retryCount: number): void {
    if (!this.vibrancyModeEnabled) {
      console.log('[BoostService] fetchAndApplyVibrancyColor: vibrancy not enabled, skipping');
      return;
    }
    
    console.log(`[BoostService] fetchAndApplyVibrancyColor attempt ${retryCount + 1}`);
    
    try {
      // Path: from /services/boost/ to /services/music-visualizer/
      console.log('[BoostService] Attempting to require music-visualizer...');
      const musicVisualizerModule = require('../music-visualizer');
      console.log('[BoostService] Music visualizer module:', Object.keys(musicVisualizerModule));
      
      const getMusicVisualizerService = musicVisualizerModule.getMusicVisualizerService;
      if (!getMusicVisualizerService) {
        console.error('[BoostService] getMusicVisualizerService not found in module!');
        return;
      }
      
      const musicService = getMusicVisualizerService();
      console.log('[BoostService] Music service instance:', musicService ? 'EXISTS' : 'NULL');
      
      if (!musicService) {
        console.error('[BoostService] Music service is null!');
        if (retryCount < 5) {
          setTimeout(() => this.fetchAndApplyVibrancyColor(retryCount + 1), 500);
        }
        return;
      }
      
      // PRIORITY 1: Get colors from currently active (playing) tab's artwork
      const activeTab = musicService.getActiveTab?.();
      console.log('[BoostService] Active tab:', activeTab ? {
        tabId: activeTab.tabId?.slice(0, 8),
        isPlaying: activeTab.playback?.isPlaying,
        artworkUrl: activeTab.artwork?.url?.slice(0, 50),
        vibrantColor: activeTab.artwork?.colors?.vibrant
      } : 'NULL');
      
      if (activeTab?.artwork?.colors?.vibrant && activeTab.artwork.colors.vibrant !== '#6366f1') {
        console.log(`[BoostService] ✓ Found active tab artwork color: ${activeTab.artwork.colors.vibrant}`);
        this.setVibrancyColor(activeTab.artwork.colors.vibrant);
        return;
      }
      
      // PRIORITY 2: Check music vibrancy state (if user has it enabled)
      const vibrancyState = musicService.getVibrancyState?.();
      console.log('[BoostService] Vibrancy state:', vibrancyState ? {
        isActive: vibrancyState.isActive,
        sourceTabId: vibrancyState.sourceTabId?.slice(0, 8),
        vibrantColor: vibrancyState.colors?.vibrant
      } : 'NULL');
      
      if (vibrancyState?.colors?.vibrant && vibrancyState.colors.vibrant !== '#6366f1') {
        console.log(`[BoostService] ✓ Found vibrancy state color: ${vibrancyState.colors.vibrant}`);
        this.setVibrancyColor(vibrancyState.colors.vibrant);
        return;
      }
      
      // PRIORITY 3: Check all music tabs for any with valid artwork colors
      const allTabs = musicService.getAllMusicTabStates?.() || [];
      console.log(`[BoostService] All music tabs: ${allTabs.length}`);
      
      for (const tab of allTabs) {
        console.log(`[BoostService] Tab ${tab.tabId?.slice(0,8)}: playing=${tab.playback?.isPlaying}, color=${tab.artwork?.colors?.vibrant}`);
        if (tab?.artwork?.colors?.vibrant && tab.artwork.colors.vibrant !== '#6366f1') {
          console.log(`[BoostService] ✓ Found tab ${tab.tabId?.slice(0,8)} artwork color: ${tab.artwork.colors.vibrant}`);
          this.setVibrancyColor(tab.artwork.colors.vibrant);
          return;
        }
      }
      
      // No valid colors found - retry if we haven't exceeded attempts
      if (retryCount < 5) {
        const delay = (retryCount + 1) * 500;
        console.log(`[BoostService] ✗ No valid colors found, retrying in ${delay}ms (attempt ${retryCount + 1}/5)`);
        setTimeout(() => this.fetchAndApplyVibrancyColor(retryCount + 1), delay);
      } else {
        console.log('[BoostService] ✗ No valid artwork colors found after 5 attempts');
      }
    } catch (err) {
      console.error('[BoostService] Failed to get vibrancy color:', err);
      if (retryCount < 5) {
        setTimeout(() => this.fetchAndApplyVibrancyColor(retryCount + 1), 1000);
      }
    }
  }
  
  /**
   * Disable vibrancy mode
   */
  async disableVibrancyMode(): Promise<void> {
    this.vibrancyModeEnabled = false;
    this.vibrancyColor = null;
    console.log('[BoostService] Vibrancy mode DISABLED');
    
    // Notify renderer to reset background (tells BoostSidebar vibrancy is off)
    this.notifyRendererVibrancyChange('');
    
    // Remove vibrancy CSS from all views
    const removePromises: Promise<void>[] = [];
    for (const view of this.vibrancyViews) {
      removePromises.push(this.removeVibrancyFromView(view));
    }
    await Promise.all(removePromises);
    
    // Clear the vibrancy views set
    this.vibrancyViews.clear();
    
    console.log('[BoostService] Vibrancy cleanup complete');
  }
  
  /**
   * Check if vibrancy mode is enabled
   */
  isVibrancyModeEnabled(): boolean {
    return this.vibrancyModeEnabled;
  }
  
  /**
   * Update vibrancy color from music visualizer
   * Creates a mild version of the album art color
   */
  setVibrancyColor(hex: string): void {
    if (!this.vibrancyModeEnabled) {
      console.log(`[BoostService] setVibrancyColor: vibrancy not enabled, ignoring ${hex}`);
      return;
    }
    
    const mildColor = createMildColor(hex);
    
    // Only invalidate cache and update if color actually changed
    if (this.vibrancyColor !== mildColor) {
      this.invalidateVibrancyCache(); // Clear cached CSS since color changed
      this.vibrancyColor = mildColor;
      console.log(`[BoostService] setVibrancyColor: ${hex} -> mild: ${mildColor}, registered views: ${this.vibrancyViews.size}`);
    } else {
      // Color unchanged, skip update
      return;
    }
    
    // CRITICAL: Also update the global boost's background color
    // This unifies vibrancy and boost systems - the boost CSS will use this color
    this.updateGlobalBoostWithVibrancyColor(mildColor);
    
    // Update all registered views with new vibrancy color
    this.updateVibrancyViews();
    
    // Notify renderer about vibrancy color change (for default page + BoostSidebar)
    this.notifyRendererVibrancyChange(mildColor);
  }
  
  /**
   * Update the global boost's background color with vibrancy color
   * This unifies the vibrancy and boost systems
   */
  private updateGlobalBoostWithVibrancyColor(color: string): void {
    // Find global boost (*://*)
    for (const boost of this.boosts.values()) {
      if (boost.urlPattern === '*://*') {
        console.log(`[BoostService] Updating global boost ${boost.id} with vibrancy color ${color}`);
        boost.colors.background = color;
        boost.enabled = true;
        boost.updatedAt = Date.now();
        this.saveBoosts();
        return;
      }
    }
    
    // No global boost exists - create one
    console.log(`[BoostService] Creating global boost with vibrancy color ${color}`);
    const newBoost = this.createBoost('*://*', 'Vibrancy Boost');
    newBoost.colors.background = color;
    newBoost.enabled = true;
    this.saveBoosts();
  }
  
  /**
   * Notify renderer process about vibrancy color change
   */
  private notifyRendererVibrancyChange(color: string): void {
    const { BrowserWindow } = require('electron');
    const windows = BrowserWindow.getAllWindows();
    for (const win of windows) {
      if (!win.isDestroyed()) {
        win.webContents.send('boost:vibrancy-color-changed', color);
      }
    }
  }
  
  /**
   * Get current vibrancy/boost color for overlay styling
   * Returns: vibrancy color (from music) OR global boost's background color
   */
  getVibrancyColor(): string | null {
    // 1. Vibrancy color from music visualizer takes priority
    if (this.vibrancyColor) {
      return this.vibrancyColor;
    }
    
    // 2. Fall back to global boost's background color (from sidebar)
    // NOTE: Don't check boost.enabled - that controls website injection
    // The global boost (*://*) is ONLY for overlay colors now, so we always return
    // the color if vibrancy mode is enabled and a color is set
    for (const boost of this.boosts.values()) {
      if (boost.urlPattern === '*://*' && boost.colors.background) {
        return boost.colors.background;
      }
    }
    
    return null;
  }
  
  /**
   * Register a view to receive vibrancy updates
   */
  registerVibrancyView(view: BrowserView): void {
    if (!view || !view.webContents) return;
    try {
      if (view.webContents.isDestroyed()) return;
      this.vibrancyViews.add(view);
      // Immediately apply current vibrancy if available
      if (this.vibrancyColor && this.vibrancyModeEnabled) {
        this.applyVibrancyToView(view);
      }
    } catch (err) {
      // View destroyed
    }
  }
  
  /**
   * Unregister a view from vibrancy updates
   */
  unregisterVibrancyView(view: BrowserView): void {
    if (!view) return;
    this.vibrancyViews.delete(view);
    // Remove CSS key tracking
    try {
      if (view.webContents && !view.webContents.isDestroyed()) {
        this.vibrancyCSSKeys.delete(view.webContents.id);
      }
    } catch (err) {
      // View already destroyed
    }
  }
  
  /**
   * Clear stale vibrancy CSS key for a view (call after page navigation)
   * This forces CSS re-injection on next applyVibrancyToView call
   */
  invalidateVibrancyCSS(view: BrowserView): void {
    if (!view || !view.webContents) return;
    try {
      if (view.webContents.isDestroyed()) return;
      const wcId = view.webContents.id;
      if (this.vibrancyCSSKeys.has(wcId)) {
        console.log(`[BoostService] Invalidating vibrancy CSS for view ${wcId} (page navigated)`);
        this.vibrancyCSSKeys.delete(wcId);
      }
    } catch (err) {
      // View destroyed during check
    }
  }
  
  /**
   * Apply vibrancy color to a single view
   * ONLY applies to search engine pages - regular websites are NOT styled
   */
  async applyVibrancyToView(view: BrowserView): Promise<void> {
    if (!this.vibrancyModeEnabled || !this.vibrancyColor) return;
    
    await this.safeExecute(view, async (webContents) => {
      const color = this.vibrancyColor!;
      const wcId = webContents.id;
      
      // CRITICAL: Only apply vibrancy to search engine pages
      let currentUrl = '';
      try {
        currentUrl = webContents.getURL();
      } catch (e) {
        return;
      }
      
      const searchEngine = this.getSearchEngine(currentUrl);
      if (!searchEngine) {
        console.log(`[BoostService] Skipping vibrancy for non-search page: ${currentUrl.slice(0, 50)}`);
        // Remove any existing vibrancy CSS if this page is not a search engine
        const existingKey = this.vibrancyCSSKeys.get(wcId);
        if (existingKey) {
          try {
            await webContents.removeInsertedCSS(existingKey);
          } catch (e) { /* ignore */ }
          this.vibrancyCSSKeys.delete(wcId);
        }
        return;
      }
      
      try {
        // Check if we already have CSS injected for this view
        const existingKey = this.vibrancyCSSKeys.get(wcId);
        
        if (existingKey) {
          // CSS already injected - just update BOTH color variables for smooth transition
          console.log(`[BoostService] Updating vibrancy color in view ${wcId} to ${color} (smooth transition)`);
          try {
            const result = await webContents.executeJavaScript(`
              (function() {
                document.documentElement.style.setProperty('--vibrancy-bg', '${color}');
                document.documentElement.style.setProperty('--boost-bg', '${color}');
                // Also force update all elements that might have cached the old color
                const styleEl = document.createElement('style');
                styleEl.textContent = ':root { --boost-bg: ${color} !important; --vibrancy-bg: ${color} !important; }';
                styleEl.id = 'vibrancy-override';
                const old = document.getElementById('vibrancy-override');
                if (old) old.remove();
                document.head.appendChild(styleEl);
                return 'Updated to ${color}';
              })();
            `);
            console.log(`[BoostService] JS color update result for view ${wcId}:`, result);
          } catch (err) {
            console.error(`[BoostService] JS color update FAILED for view ${wcId}:`, err);
            // Fallback: invalidate key and re-inject
            this.vibrancyCSSKeys.delete(wcId);
          }
          return;
        }
        
        // First time - inject full CSS with transitions
        console.log(`[BoostService] First-time vibrancy CSS injection for view ${wcId} (${searchEngine}) with color ${color}`);
        
        // Generate ENGINE-SPECIFIC vibrancy CSS based on detected search engine
        const vibrancyCSS = this.generateVibrancyCSS(searchEngine, color);
        
        const key = await webContents.insertCSS(vibrancyCSS);
        this.vibrancyCSSKeys.set(wcId, key);
        console.log(`[BoostService] Applied vibrancy to view ${wcId}: ${color}`);
      } catch (err) {
        console.error('[BoostService] Failed to apply vibrancy to view:', err);
      }
    });
  }
  
  /**
   * Generate engine-specific vibrancy CSS
   * Only targets the specific search engine's elements, not generic selectors
   */
  private generateVibrancyCSS(engine: string, color: string): string {
    // CHECK CACHE FIRST - major performance optimization
    const cacheKey = `vibrancy:${engine}:${color}`;
    const cached = this.getCachedCSS(cacheKey);
    if (cached) {
      return cached;
    }
    
    // Helper to cache and return CSS
    const cacheAndReturn = (css: string): string => {
      this.setCachedCSS(cacheKey, css);
      return css;
    };
    
    const bgIsDark = isDarkBackground(color);
    const textColor = getOptimalTextColor(color, bgIsDark ? 'light' : 'dark');
    const secondaryTextColor = bgIsDark ? 'rgba(255,255,255,0.7)' : 'rgba(0,0,0,0.6)';
    const linkColor = bgIsDark ? '#8ab4f8' : '#1a73e8';
    
    // NEW: Semantic Shield Colors - Opaque backgrounds for interactive elements
    const opaqueBg = bgIsDark ? 'rgba(30, 30, 35, 1)' : 'rgba(255, 255, 255, 1)';
    const glassBg = bgIsDark ? 'rgba(20, 20, 25, 0.7)' : 'rgba(255, 255, 255, 0.7)';
    
    const baseCSS = `
      /* VIBRANCY MODE - ${engine.toUpperCase()} - SEMANTIC SHIELD ENGINE */
      :root { 
        --vibrancy-bg: ${color}; 
        --boost-bg: ${color}; 
        --vibrancy-text: ${textColor};
        --vibrancy-text-secondary: ${secondaryTextColor};
        --vibrancy-link: ${linkColor};
        --vibrancy-opaque: ${opaqueBg};
        --vibrancy-glass: ${glassBg};
        --vibrancy-ready: 1;
      }
      
      /* structural backgrounds remain vibrant/transparent */
      html, body {
        background: var(--vibrancy-bg) !important;
        background-color: var(--vibrancy-bg) !important;
      }
      
      /* SEMANTIC SHIELD: Protect interactive elements from transparency */
      button:not([id^="lockin-"]), 
      input:not([id^="lockin-"]), 
      select, textarea,
      [role="button"], [role="combobox"], [role="listbox"] {
        background-color: var(--vibrancy-opaque) !important;
        background: var(--vibrancy-opaque) !important;
        color: var(--vibrancy-text) !important;
        border: 1px solid rgba(128, 128, 128, 0.2) !important;
        opacity: 1 !important;
        backdrop-filter: none !important;
      }

      /* Protect dropdowns and popovers */
      [role="menu"], [role="dialog"], .dropdown-menu, .popover {
        background-color: var(--vibrancy-opaque) !important;
        background: var(--vibrancy-opaque) !important;
        box-shadow: 0 10px 25px rgba(0,0,0,0.3) !important;
      }
      
      /* PROTECT: Media elements */
      img, video, picture, svg, iframe, canvas {
        background: transparent !important;
      }
      
      /* Smooth transitions (exclude Lockin elements) */
      *:not([id^="lockin-"]):not(#lockin-create-album-modal *):not(#lockin-context-menu *),
      *:not([id^="lockin-"])::before,
      *:not([id^="lockin-"])::after {
        transition: background-color 0.3s ease-out, color 0.3s ease-out !important;
      }

      /* Force text readability - EXHAUSTIVE OVERRIDE */
      h1, h2, h3, h4, h5, h6, p, span, li, td, th, 
      cite, b, em, i, strong {
        color: var(--vibrancy-text) !important;
      }
      
      a, a:visited {
        color: var(--vibrancy-link) !important;
      }
    `;
    
    switch (engine) {
      case 'google':
        return cacheAndReturn(baseCSS + `
          /* GOOGLE - Root + Layout - FORCE BACKGROUND */
          html, body, #center_col, #rcnt, #main, #cnt,
          #top_nav, #gb, .gb_Fd, .o3j99, .LX3sZb,
          #appbar, #footcnt {
            background: var(--vibrancy-bg) !important;
          }
          
          /* Sticky header - Glass effect */
          #hdtb, #hdtbSum, .sfbg, .minidiv,
          .Fh5muf, .yTik0, #searchform, .tsf, .FPdoLc, .iblpc {
            background: var(--vibrancy-glass) !important;
            backdrop-filter: blur(10px) !important;
          }
          
          /* Result cards - Opaque shield */
          .g, .MjjYud, .hlcw0c, .kvH3mc, .N54PNb,
          .tF2Cxc, .yuRUbf, .IsZvec, .fP1Qef,
          .mnr-c, .vk_c, .vk_bk, .xpdopen, .ifM9O,
          .kp-blk, .knowledge-panel, .g-blk,
          .card-section, .UDZeY, .Wt5Tfe, .cLjAic {
            background: var(--vibrancy-opaque) !important;
            background-color: var(--vibrancy-opaque) !important;
            border-radius: 12px !important;
            padding: 16px !important;
            margin-bottom: 12px !important;
            box-shadow: 0 4px 12px rgba(0,0,0,0.1) !important;
            border: 1px solid rgba(128, 128, 128, 0.1) !important;
          }
          
          /* Search box - Opaque */
          .RNNXgb, .gLFyf, .a4bIc, .SDkEP, .aajZCb {
            background: var(--vibrancy-opaque) !important;
            border-color: rgba(128, 128, 128, 0.2) !important;
          }
          
          /* Titles and text - Force readability */
          .LC20lb, .DKV0Md, .yuRUbf a h3, .VwiC3b, .st {
            color: var(--vibrancy-text) !important;
          }
          
          /* Secondary info */
          cite, .VuuXrf, .TbwUpd, #result-stats {
            color: var(--vibrancy-text-secondary) !important;
          }
        `);
      
      case 'bing':
        return cacheAndReturn(baseCSS + `
          /* BING VIBRANCY - Force theme on all elements */
          html, body {
            background: var(--vibrancy-bg) !important;
            color: var(--vibrancy-text) !important;
          }
          
          /* Header */
          .b_header, #b_header, #b_notificationContainer {
            background: var(--vibrancy-bg) !important;
          }
          
          /* Result containers - transparent */
          #b_content, #b_results, .b_algo, .b_ans, .b_top, .b_caption,
          .b_rich, .b_vPanel, .b_entityTP, .lite-entcard-main {
            background: transparent !important;
            background-color: transparent !important;
            box-shadow: none !important;
          }
          
          /* Force text colors for readability */
          .b_algo h2, .b_algo h2 a, .b_title, .b_title a,
          .b_caption p, .b_snippet, .b_paractl, .b_attribution,
          h1, h2, h3, h4, p, span, a, li, td, th {
            color: var(--vibrancy-text) !important;
          }
          
          /* Secondary text */
          cite, .b_adurl, .b_secondaryText {
            color: var(--vibrancy-text-secondary) !important;
          }
          
          /* Search box container */
          #sb_form, .b_searchboxForm {
            background: rgba(255,255,255,0.05) !important;
            border-color: rgba(255,255,255,0.1) !important;
          }
          #sb_form_q, .b_searchbox { 
            background: transparent !important;
            color: var(--vibrancy-text) !important;
          }
        `);
        
      case 'duckduckgo':
        return cacheAndReturn(baseCSS + `
          /* DUCKDUCKGO - Root elements */
          html, body, #__next, [data-testid="mainline"], .serp__results {
            background: var(--vibrancy-bg) !important;
            color: var(--vibrancy-text) !important;
          }
          
          /* Results - transparent */
          [data-testid="result"], .result, .result__body, .module, .module--about {
            background: transparent !important;
            background-color: transparent !important;
          }
          
          /* Text overrides */
          [data-testid="result-title-a"], h2, .result__title {
            color: var(--vibrancy-text) !important;
          }
          
          [data-testid="result-snippet"], .result__snippet {
            color: var(--vibrancy-text) !important;
          }
          
          .result__url, cite {
            color: var(--vibrancy-text-secondary) !important;
          }
        `);
        
      case 'brave':
        return cacheAndReturn(baseCSS + `
          /* BRAVE - Root + Layout */
          html, body, #results, .main-column {
            background: var(--vibrancy-bg) !important;
          }
          
          /* Header (Brave-specific) */
          .search-header, [class*="search-header"] {
            background: var(--vibrancy-bg) !important;
          }
          
          /* Results */
          [data-type="web"], [data-type="news"], [data-type="video"],
          .snippet, .fdb, .card {
            background: var(--vibrancy-bg) !important;
            box-shadow: none !important;
          }
          
          /* Sidebar */
          .infobox, [class*="sidebar"] {
            background: var(--vibrancy-bg) !important;
          }
        `);
        
      case 'yahoo':
        return cacheAndReturn(baseCSS + `
          /* YAHOO - Root + Layout */
          html, body, #main, #results, .searchCenterMiddle {
            background: var(--vibrancy-bg) !important;
          }
          
          /* Header */
          #hd { background: var(--vibrancy-bg) !important; }
          
          /* Results */
          .algo, .dd, li.algo, .compTitle, .compText {
            background: var(--vibrancy-bg) !important;
            box-shadow: none !important;
          }
          
          /* Right rail */
          #right { background: var(--vibrancy-bg) !important; }
        `);
        
      case 'ecosia':
        return cacheAndReturn(baseCSS + `
          /* ECOSIA - Root + Layout */
          html, body, .mainline, .mainline-results {
            background: var(--vibrancy-bg) !important;
          }
          
          /* Header */
          .search-form { background: var(--vibrancy-bg) !important; }
          
          /* Results */
          .result, .web-result, [data-test-id*="result"], .result__body {
            background: var(--vibrancy-bg) !important;
            box-shadow: none !important;
          }
          
          /* Sidebar */
          .news-cluster, .infobox {
            background: var(--vibrancy-bg) !important;
          }
          
          /* Exclude tree counter */
          .tree-counter, .trees-planted, .counter { background: unset !important; }
        `);
        
      case 'startpage':
        return cacheAndReturn(baseCSS + `
          /* STARTPAGE - Root + Layout */
          html, body, .mainline, #results {
            background: var(--vibrancy-bg) !important;
          }
          
          /* Results */
          .w-gl, .w-gl__result, section.w-gl {
            background: var(--vibrancy-bg) !important;
            box-shadow: none !important;
          }
        `);
        
      case 'you':
        return cacheAndReturn(baseCSS + `
          /* YOU.COM - Root + Layout */
          html, body {
            background: var(--vibrancy-bg) !important;
          }
          
          /* Results (class-based) */
          [class*="SearchResult"], [class*="searchResult"],
          [class*="WebResult"], [class*="webResult"] {
            background: var(--vibrancy-bg) !important;
            box-shadow: none !important;
          }
          
          /* AI/Chat elements - protect */
          [class*="chat"], [class*="ai"], [class*="youchat"] { background: unset !important; }
        `);
        
      case 'perplexity':
        // Minimal styling for Perplexity - user said skip it
        return cacheAndReturn('');
        
      default:
        return cacheAndReturn('');
    }
  }
  
  /**
   * Remove vibrancy CSS from a view
   */
  async removeVibrancyFromView(view: BrowserView): Promise<void> {
    await this.safeExecute(view, async (webContents) => {
      const wcId = webContents.id;
      // Remove insertCSS-injected CSS
      const key = this.vibrancyCSSKeys.get(wcId);
      if (key) {
        try {
          await webContents.removeInsertedCSS(key);
          console.log(`[BoostService] Removed vibrancy CSS key from view ${wcId}`);
        } catch (e) { /* ignore */ }
      }
      this.vibrancyCSSKeys.delete(wcId);
      
      // CRITICAL: Also remove the JS-injected style element
      try {
        await webContents.executeJavaScript(`
          (function() {
            // Remove vibrancy override style element
            const el = document.getElementById('vibrancy-override');
            if (el) el.remove();
            // Clear inline CSS variables
            document.documentElement.style.removeProperty('--vibrancy-bg');
            document.documentElement.style.removeProperty('--boost-bg');
            return 'Cleaned vibrancy styles';
          })();
        `);
        console.log(`[BoostService] Removed vibrancy JS styles from view ${wcId}`);
      } catch (e) {
        // View may be destroyed or navigating
      }
    });
  }

  /**
   * Update all vibrancy views with current color
   */
  private async updateVibrancyViews(): Promise<void> {
    if (!this.vibrancyColor) {
      console.log('[BoostService] updateVibrancyViews: no vibrancy color set');
      return;
    }
    
    console.log(`[BoostService] updateVibrancyViews: updating ${this.vibrancyViews.size} views with color ${this.vibrancyColor}`);
    
    const updates: Promise<void>[] = [];
    const viewsToRemove: BrowserView[] = [];
    
    for (const view of this.vibrancyViews) {
      // Check if view exists and has valid webContents
      if (!view || !view.webContents) {
        viewsToRemove.push(view);
        continue;
      }
      
      try {
        if (view.webContents.isDestroyed()) {
          viewsToRemove.push(view);
          continue;
        }
        updates.push(this.applyVibrancyToView(view));
      } catch (err) {
        // View might have been destroyed between check and use
        console.log(`[BoostService] View access error, removing from vibrancy views`);
        viewsToRemove.push(view);
      }
    }
    
    // Clean up invalid views
    for (const view of viewsToRemove) {
      this.vibrancyViews.delete(view);
    }
    
    await Promise.all(updates);
    console.log(`[BoostService] updateVibrancyViews: completed updating ${updates.length} views`);
  }

  // ==================== STORAGE ====================

  private loadBoosts(): void {
    try {
      if (fs.existsSync(this.storagePath)) {
        const data = JSON.parse(fs.readFileSync(this.storagePath, 'utf-8'));
        if (Array.isArray(data)) {
          let removedCount = 0;
          const seenPatterns = new Set<string>();
          
          // Sort by updatedAt descending to keep most recent
          const sortedData = [...data].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
          
          sortedData.forEach((boost: Boost) => {
            // Skip invalid patterns like *://unknown/*
            if (boost.urlPattern.includes('unknown')) {
              console.log(`[BoostService] Skipping invalid boost: ${boost.id} (${boost.urlPattern})`);
              removedCount++;
              return;
            }
            
            // Skip duplicate patterns (keep most recent)
            if (seenPatterns.has(boost.urlPattern)) {
              console.log(`[BoostService] Skipping duplicate pattern: ${boost.id} (${boost.urlPattern})`);
              removedCount++;
              return;
            }
            seenPatterns.add(boost.urlPattern);
            
            this.boosts.set(boost.id, boost);
          });
          
          if (removedCount > 0) {
            console.log(`[BoostService] Cleaned up ${removedCount} invalid/duplicate boosts`);
            this.saveBoosts(); // Save cleaned up data
          }
        }
        console.log(`[BoostService] Loaded ${this.boosts.size} valid boosts`);
      }
    } catch (e) {
      console.error('[BoostService] Failed to load boosts:', e);
    }
  }

  private saveBoosts(): void {
    try {
      const data = Array.from(this.boosts.values());
      fs.writeFileSync(this.storagePath, JSON.stringify(data, null, 2));
    } catch (e) {
      console.error('[BoostService] Failed to save boosts:', e);
    }
  }

  // ==================== BOOST MANAGEMENT ====================

  createBoost(urlPattern: string, name?: string): Boost {
    // Check if a boost already exists for this exact pattern
    for (const existingBoost of this.boosts.values()) {
      if (existingBoost.urlPattern === urlPattern) {
        console.log(`[BoostService] Boost already exists for pattern: ${urlPattern}`);
        console.log(`[BoostService] Returning existing boost: ${existingBoost.id}`);
        return existingBoost;
      }
    }
    
    const id = `boost-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    const boost: Boost = {
      id,
      name: name || this.getNameFromPattern(urlPattern),
      urlPattern,
      enabled: true,
      colors: {},
      fonts: {},
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    this.boosts.set(id, boost);
    this.saveBoosts();
    console.log(`[BoostService] ===== CREATED BOOST =====`);
    console.log(`[BoostService] ID: ${id}`);
    console.log(`[BoostService] Pattern: ${urlPattern}`);
    console.log(`[BoostService] Total boosts now: ${this.boosts.size}`);
    return boost;
  }

  private getNameFromPattern(pattern: string): string {
    try {
      // Extract domain from pattern
      const match = pattern.match(/([a-zA-Z0-9-]+\.[a-zA-Z]{2,})/);
      if (match) {
        return `Boost for ${match[1]}`;
      }
    } catch {}
    return 'Custom Boost';
  }

  updateBoost(id: string, updates: Partial<Boost>): Boost | null {
    console.log(`[BoostService] ===== UPDATE BOOST =====`);
    console.log(`[BoostService] ID: ${id}`);
    console.log(`[BoostService] Updates:`, JSON.stringify(updates));
    
    const boost = this.boosts.get(id);
    if (!boost) {
      console.log(`[BoostService] ERROR: Boost ${id} not found!`);
      console.log(`[BoostService] Available boosts: ${Array.from(this.boosts.keys()).join(', ')}`);
      return null;
    }

    const updated = {
      ...boost,
      ...updates,
      updatedAt: Date.now(),
    };
    this.boosts.set(id, updated);
    this.saveBoosts();
    console.log(`[BoostService] Updated boost. New state:`, JSON.stringify({
      id: updated.id,
      pattern: updated.urlPattern,
      enabled: updated.enabled,
      colors: updated.colors,
      fonts: updated.fonts
    }));
    
    // Notify renderer if global boost background changed (for CleanseOverlay)
    if (updated.urlPattern === '*://*' && updated.colors.background) {
      this.notifyRendererVibrancyChange(updated.colors.background);
    }
    
    return updated;
  }

  deleteBoost(id: string): boolean {
    const deleted = this.boosts.delete(id);
    if (deleted) {
      this.saveBoosts();
      console.log(`[BoostService] Deleted boost ${id}`);
    }
    return deleted;
  }

  getBoost(id: string): Boost | undefined {
    return this.boosts.get(id);
  }

  getAllBoosts(): Boost[] {
    return Array.from(this.boosts.values());
  }

  getPresets(): BoostPreset[] {
    return DEFAULT_PRESETS;
  }

  getFontOptions(): { label: string; value: string }[] {
    return FONT_OPTIONS;
  }

  // ==================== URL MATCHING ====================

  getBoostForUrl(url: string): Boost | null {
    // First try to find an enabled boost
    for (const boost of this.boosts.values()) {
      if (!boost.enabled) continue;
      if (this.matchesPattern(url, boost.urlPattern)) {
        return boost;
      }
    }
    // Then try to find any boost (including disabled)
    for (const boost of this.boosts.values()) {
      if (this.matchesPattern(url, boost.urlPattern)) {
        return boost;
      }
    }
    return null;
  }

  /**
   * Find any boost for URL, regardless of enabled state
   */
  findBoostForUrl(url: string): Boost | null {
    for (const boost of this.boosts.values()) {
      if (this.matchesPattern(url, boost.urlPattern)) {
        return boost;
      }
    }
    return null;
  }

  private matchesPattern(url: string, pattern: string): boolean {
    try {
      // Handle exact match
      if (pattern === url) return true;

      // Convert glob pattern to regex
      // *://example.com/* -> matches http or https and any path
      // First replace * with placeholder, then escape special chars, then convert placeholder to .*
      const regexPattern = pattern
        .replace(/\*/g, '<<<GLOB>>>') // Placeholder for glob *
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&') // Escape special chars
        .replace(/<<<GLOB>>>/g, '.*'); // Convert placeholder to regex .*

      const regex = new RegExp(`^${regexPattern}$`, 'i');
      const matches = regex.test(url);
      console.log(`[BoostService] Pattern match: ${pattern} vs ${url} = ${matches}`);
      return matches;
    } catch (e) {
      console.error('[BoostService] Pattern match error:', e);
      return false;
    }
  }

  // ==================== SEARCH ENGINE DETECTION ====================
  
  private getSearchEngine(url: string): 'google' | 'bing' | 'duckduckgo' | 'brave' | 'ecosia' | 'yahoo' | 'startpage' | 'perplexity' | 'you' | null {
    const lowerUrl = url.toLowerCase();
    
    if (lowerUrl.includes('google.com/search')) return 'google';
    if (lowerUrl.includes('bing.com/search')) return 'bing';
    if (lowerUrl.includes('duckduckgo.com')) return 'duckduckgo';
    if (lowerUrl.includes('search.brave.com')) return 'brave';
    if (lowerUrl.includes('ecosia.org')) return 'ecosia';
    if (lowerUrl.includes('search.yahoo.com')) return 'yahoo';
    if (lowerUrl.includes('startpage.com')) return 'startpage';
    if (lowerUrl.includes('perplexity.ai')) return 'perplexity';
    if (lowerUrl.includes('you.com')) return 'you';
    
    return null; // Not a search engine - don't style
  }

  // ==================== ENGINE-SPECIFIC BACKGROUND CSS ====================
  // OPTIMIZED: Consolidated rules, reduced specificity, better performance
  
  private generateEngineBackgroundCSS(engine: string, bg: string): string {
    // Performance: Use CSS custom property for easier updates
    const cssVar = `--boost-bg: ${bg};`;
    
    // CRITICAL: Lockin modal protection - empty, handled by modal's own styles
    const lockinProtection = ``;
    
    // Shared: Media protection (comprehensive but performant)
    const mediaProtection = `
      /* Core media elements */
      img, video, picture, svg, iframe, canvas { background: transparent !important; }
      
      /* Background images */
      [style*="background-image"], [style*="url("] { background-color: transparent !important; }
      
      /* Thumbnail containers (common patterns) */
      [data-thumbnail], [data-src], [data-thumb],
      [class*="thumb"], [class*="Thumb"], [class*="thumbnail"],
      [class*="poster"], [class*="preview"], [class*="cover"],
      [class*="video"], [class*="Video"], [class*="player"],
      [class*="media"], [class*="Media"] {
        background: transparent !important;
        background-color: transparent !important;
        border-radius: 8px !important;
      }
      
      /* Parents of media (preserve thumbnail visibility) */
      *:has(> img), *:has(> video), *:has(> picture), *:has(> iframe) {
        background-color: transparent !important;
      }
    `;
    
    // Shared: Interactive element protection - EXCLUDE Lockin modal elements completely
    const interactiveProtection = `
      button:not([data-lockin-color-btn]):not([data-lockin-btn]):not(#lockin-create-album-modal button):not(#lockin-color-picker button),
      [role="button"]:not([data-lockin-color-btn]):not([data-lockin-btn]),
      [role="menu"]:not(#lockin-create-album-modal *), 
      [role="dialog"]:not(#lockin-create-album-modal),
      input:not(#lockin-album-name-input), select, textarea { 
        background-color: unset !important; 
      }
    `;
    
    switch (engine) {
      case 'google':
        return `
          /* GOOGLE - Optimized */
          :root { ${cssVar} }
          
          ${lockinProtection}
          
          /* UNIFIED TRANSITION - Apply to ALL elements for smooth color changes */
          *:not([id^="lockin-"]):not(#lockin-create-album-modal *), 
          *:not([id^="lockin-"])::before, 
          *:not([id^="lockin-"])::after {
            transition: background-color 0.5s ease-out !important;
          }
          
          /* Layer 1: Root */
          html, body { background: var(--boost-bg) !important; }
          
          /* Layer 2: Layout containers */
          #center_col, #rso, #rcnt, #main, #cnt,
          #top_nav, #gb, .gb_Fd, .o3j99, .LX3sZb,
          #appbar, #botstuff, #footcnt {
            background: var(--boost-bg) !important;
          }
          
          /* Layer 2b: STICKY HEADER - comprehensive */
          #hdtb, #hdtbSum, .sfbg, #appbar, .minidiv,
          .minidiv .sfbg, #hdtb-msb, #hdtb-tls, .hdtb-mitem,
          .eKjLze, .MUFPAc, .zGVn2e, .T47uwc,
          /* Scrolled state header */
          [data-sticky="true"], .Fh5muf, .yTik0,
          .o3j99, .n1xJcf, .aajZCb, .lJ9FBc, .ndYZfc,
          /* Google logo area when scrolled */
          #searchform, .tsf, .RNNXgb, .SDkEP,
          .FPdoLc, .iblpc, .qdOxv-fmcmS, .PwKmOb {
            background: var(--boost-bg) !important;
          }
          
          /* NUCLEAR OPTION: Force transparent on ALL children of result containers */
          #rso *, #center_col *, .g *, .MjjYud *,
          [data-hveid] *, [data-ved] *,
          .hlcw0c *, .kvH3mc *, .N54PNb * {
            background: transparent !important;
            background-color: transparent !important;
            box-shadow: none !important;
          }
          
          /* Re-apply main background to root containers */
          #rso, #center_col, .g, .MjjYud, .hlcw0c {
            background: var(--boost-bg) !important;
          }
          
          /* Layer 3: Result items - flat */
          .g, .MjjYud, .hlcw0c, .kvH3mc, .N54PNb,
          .tF2Cxc, .yuRUbf, .IsZvec, .fP1Qef,
          .g > div, .MjjYud > div, #rso > div,
          .eKjLze, .GyAeWb, .liYKde, .g-blk, .kno-fb-ctx {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
            border-color: transparent !important;
          }
          
          /* Layer 4: Video result TEXT areas (not thumbnails) */
          .mnr-c, .dXiKIc, .ct3b9e, .iHxmLe, .RzdJxc, .X5OiLe {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
            border-color: transparent !important;
          }
          
          /* Layer 5: Knowledge panel */
          .kp-wholepage, [data-attrid], .kp-blk, .xpdopen,
          .related-question-pair, .JolIg, .wWOJcd {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
          }
          
          /* TABS ROW - Overview, Usage examples, etc. (dictionary pages) */
          .IUOThf, .T47uwc, .hdtb-mitem, .MJBdS,
          .NZmxZe, .YmvwI, .cF4V5c, .CO8bNe,
          [role="tab"], [role="tablist"] {
            background: transparent !important;
            background-color: transparent !important;
          }
          
          /* CHIPS/FILTERS below search results */
          .MUFPAc, .OPPzxe, .qB4dPb, .e2M6id,
          [data-attrid], .AIYI7c {
            background: rgba(128,128,128,0.15) !important;
            border-color: rgba(128,128,128,0.3) !important;
          }
          
          /* DICTIONARY / Special elements fixes */
          .hp-xpdbox, .lr_dct_ent, .Vj9ZBe, .X79vCc, .BNeawe,
          .kCrYT, .BNeawe, .AP7Wnd, .lr_dct_sf_h,
          .vmod, .vk_c, .brs_col {
            background: transparent !important;
          }
          
          /* BADGES - "INFORMAL", "TIP", etc. - subtle styling */
          .ZY5Y9b, .r7Sbhc, .Z0LcW, .XcVN5d, .YrbPuc,
          .lr_dct_sf_sen, .lH1Oqd {
            background: rgba(128,128,128,0.2) !important;
            border-radius: 4px;
            padding: 2px 6px;
          }
          
          /* "Show more" button - use accent background */
          .aXBZVd, .uo4vr, .z4P7Tc {
            background: rgba(128,128,128,0.15) !important;
            border-color: rgba(128,128,128,0.3) !important;
          }
          
          /* AI Overview / Snippet containers - keep clean */
          [data-sgrd], [data-async-context*="query"], .M8OgIe,
          .HSryR, .LrPjRb, .wDYxhc, .UDZeY, .Wt5Tfe,
          .kno-rdesc, .kno-ecr-pt {
            background: var(--boost-bg) !important;
          }
          
          /* AI Overview "Show more" button container - transparent */
          .cLjAic, .iRPzcb, .SA1Wpf, [jsname="Cpkphb"],
          [data-hveid] > div:has(button[aria-expanded]) {
            background: transparent !important;
          }
          
          /* AI Overview "Show more" button itself - keep Google's styling */
          button[aria-expanded], .XEKjOc, .Wt5Tfe button,
          [aria-label*="Show more"], [aria-label*="show more"] {
            background: unset !important;
            border: unset !important;
          }
          
          /* Sponsored results - transparent */
          [data-text-ad], .uEierd, .commercial-unit-desktop-top,
          .pla-unit-container, .cu-container {
            background: transparent !important;
          }
          
          /* Sponsored label - transparent */
          .U3A9Ac, [data-dtld], .yDYNvb, .e8vHsc {
            background: transparent !important;
          }
          
          /* Preserve: Search bar radius */
          .RNNXgb, .SDkEP, input[type="search"] { border-radius: 24px !important; }
          
          /* SEARCH SUGGESTIONS DROPDOWN - Outer container only gets shadow */
          .aajZCb, .RNNXgb .aajZCb, .minidiv .aajZCb,
          .gssb_c, .gstl_50, [role="listbox"] {
            background: var(--boost-bg) !important;
            box-shadow: 0 4px 12px rgba(0,0,0,0.25) !important;
          }
          /* Inner suggestion items - solid bg, NO shadow */
          .lJ9FBc, .G43f7e, .erkvQe, .UUbT9, .sbct, .sbtc, .sbl1,
          .pcTkSc, .sbic, .OBMEnb, .CvsfUc, .sbfl,
          ul.G43f7e, .aajZCb ul, .aajZCb li, .sbql, .sbai,
          .gsfs, .gsfi, .gssb_e, .gssb_m, [role="option"],
          .G43f7e li, .sbl1 li, .erkvQe li {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
            border: none !important;
          }
          /* Suggestion items hover state */
          .sbct:hover, .sbtc:hover, .sbic:hover, .pcTkSc:hover,
          .G43f7e li:hover, [role="option"]:hover, [role="option"]:focus,
          .aajZCb li:hover, .erkvQe:hover,
          .gssb_e:hover, .gsq_a:hover {
            background: rgba(128,128,128,0.15) !important;
          }
          /* Search box container */
          .RNNXgb, .o3j99, .minidiv, .sfbg {
            background: var(--boost-bg) !important;
          }
          
          /* Exclude: Shopping, sitelinks - keep original */
          .sh-dgr__content, .pla-unit,
          .HiHjCd, .usJj9c, .mslg, .fl { background: unset !important; }
          
          /* PROTECT: Video/image thumbnails ONLY - keep transparent */
          .mCBkyc, .GmE3X, .tHmfQe, .eDivzb, .FAkayc,
          .csDOgf, .arSMqc, .LZ8hH, .qjXyTd, .sI5x9c,
          g-img, [data-ved][role="button"] > div:first-child,
          img, video, svg, canvas, [style*="background-image"],
          .XNo5Ab, .eA0Zlc, .ivg-i, .rISBZc, .mVDMnf, .RAyV4b {
            background: transparent !important;
          }
          ${interactiveProtection}
          ${mediaProtection}
        `;
        
      case 'bing':
        return `
          /* BING BOOST - Force background on all elements */
          :root { ${cssVar} }
          
          ${lockinProtection}
          
          /* UNIFIED TRANSITION (exclude Lockin) */
          *:not([id^="lockin-"]):not(#lockin-create-album-modal *), 
          *:not([id^="lockin-"])::before, 
          *:not([id^="lockin-"])::after {
            transition: background-color 0.5s ease-out !important;
          }
          
          /* Root + Header */
          html, body, .b_header, #b_header {
            background: var(--boost-bg) !important;
          }
          
          /* NUCLEAR: Force ALL containers transparent */
          #b_content, #b_content > *, #b_results, #b_results > *, 
          #b_context, #b_context > *, #b_pole, #b_pole > *,
          main, main > *, section, article, aside {
            background: transparent !important;
            background-color: transparent !important;
          }
          
          /* All result containers + children */
          .b_algo, .b_algo *, .b_ans, .b_ans *, .b_ad, .b_ad *,
          .b_top, .b_top *, .b_caption, .b_caption *,
          .b_rich, .b_rich *, .b_vPanel, .b_vPanel *,
          .b_scopebar, .b_scopebar *, .b_scopeitems, .b_scopeitems * {
            background: transparent !important;
            box-shadow: none !important;
          }
          
          /* SPONSORED RESULTS - Force transparent */
          .b_adSlug, .b_adSlug *, .b_adProvider, .b_adProvider *,
          .b_adLastChild, .b_adLastChild *, .ad_sc, .ad_sc *,
          [data-ad], [data-ad] *, [class*="sponsored"], [class*="sponsored"] *,
          [class*="Sponsored"], [class*="Sponsored"] *,
          .b_ad .b_adlabel, .b_ad .sb_add, .b_ad .b_attribution,
          .b_ad .b_vlist2col, .b_ad .b_vlist2col *,
          .b_ad .b_deep, .b_ad .b_deep *,
          .b_ad .b_factrow, .b_ad .b_factrow *,
          .sb_add, .sb_add *, .sb_adTA, .sb_adTA *,
          .pa_tl, .pa_tl *, .pa_item, .pa_item * {
            background: transparent !important;
            box-shadow: none !important;
          }
          
          /* Knowledge panel */
          .b_entityTP, .b_entityTP *, .lite-entcard-main, .lite-entcard-main *,
          .l_ecrd_hero, .l_ecrd_hero *, .b_sideBleed, .b_sideBleed *,
          .b_scard, .b_scard *, .lite-entcard-exp, .lite-entcard-exp *,
          [class*="entcard"], [class*="entcard"] *,
          [class*="entity"], [class*="entity"] * {
            background: transparent !important;
            box-shadow: none !important;
          }
          
          /* Copilot/AI cards */
          [class*="copilot"], [class*="copilot"] *,
          [class*="Copilot"], [class*="Copilot"] *,
          .df_alsoAsk, .df_alsoAsk *, .qna-content, .qna-content *,
          .b_module, .b_module *, .b_overflow, .b_overflow *,
          .b_poleContent, .b_poleContent *, [data-tag], [data-tag] * {
            background: transparent !important;
            box-shadow: none !important;
          }
          
          /* Exclude interactives */
          .b_slideexp, .b_expander, .dropdown, .popover,
          button, input, select { 
            background: unset !important; 
          }
          
          /* AUTOCOMPLETE DROPDOWN - Must be solid/opaque, not transparent */
          .b_searchboxForm, #sb_form {
            background: var(--boost-bg) !important;
          }
          .sa_as, .sa_drw, .sa_sg, .sa_hd, .sa_tm,
          #sw_as, .as_light, .as_dark,
          [class*="autosuggest"], [id*="autosuggest"],
          .b_searchboxForm ul, .b_searchboxForm li {
            background: var(--boost-bg) !important;
            background-color: var(--boost-bg) !important;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3) !important;
          }
          .sa_sg:hover, .sa_tm:hover, .sa_s:hover,
          .sa_as li:hover, .sa_drw li:hover {
            background: rgba(128,128,128,0.2) !important;
          }
          ${interactiveProtection}
          ${mediaProtection}
        `;
        
      case 'duckduckgo':
        return `
          /* DUCKDUCKGO - Fixed & Optimized */
          :root { ${cssVar} }
          
          ${lockinProtection}
          
          /* UNIFIED TRANSITION (exclude Lockin) */
          *:not([id^="lockin-"]):not(#lockin-create-album-modal *), 
          *:not([id^="lockin-"]):::before, 
          *:not([id^="lockin-"]):::after {
            transition: background-color 0.5s ease-out !important;
          }
          
          /* Root */
          html, body { background: var(--boost-bg) !important; }
          
          /* Main layout - React-based structure */
          #__next, [data-testid="mainline"], [data-testid="web"],
          .react-results--main, .results--main, #links,
          .serp__results, .is-mobile, .has-zcm {
            background: var(--boost-bg) !important;
          }
          
          /* Header area */
          header, .header, .header--aside, .search-filters-wrap,
          [data-testid="header"], .zcm, .zcm__wrap {
            background: var(--boost-bg) !important;
          }
          
          /* Search results - key selectors */
          article, article > div, [data-testid="result"],
          [data-result="web"], .nrn-react-div,
          .result, .result--more, .result__body, .results_links {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
            border-color: transparent !important;
          }
          
          /* Infobox / Module */
          .module, .module--about, .module__body,
          [data-testid="module"], .sidebar-modules,
          .c-info, .c-detail {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
          }
          
          /* Related searches */
          .related-searches, [data-testid="related-searches"] {
            background: var(--boost-bg) !important;
          }
          
          /* Exclude */
          .feedback-btn, .badge, .dropdown, .modal { background: unset !important; }
          ${interactiveProtection}
          ${mediaProtection}
        `;
        
      case 'brave':
        return `
          /* BRAVE - Optimized */
          :root { ${cssVar} }
          
          ${lockinProtection}
          
          /* UNIFIED TRANSITION (exclude Lockin) */
          *:not([id^="lockin-"]):not(#lockin-create-album-modal *), 
          *:not([id^="lockin-"]):::before, 
          *:not([id^="lockin-"]):::after {
            transition: background-color 0.5s ease-out !important;
          }
          
          /* Root + Layout */
          html, body, main, #results, .main-column {
            background: var(--boost-bg) !important;
          }
          
          /* Header */
          header, .header, nav, [class*="search-header"] {
            background: var(--boost-bg) !important;
          }
          
          /* Results - using data attributes (Brave's pattern) */
          [data-type="web"], [data-type="news"], [data-type="video"],
          .snippet, .fdb, .card, article {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
            border-color: transparent !important;
          }
          
          /* Sidebar */
          .infobox, .sidebar, aside, [class*="sidebar"] {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
          }
          
          /* Exclude */
          .dropdown, .modal, .filter-button { background: unset !important; }
          ${interactiveProtection}
          ${mediaProtection}
        `;
        
      case 'ecosia':
        return `
          /* ECOSIA - Optimized */
          :root { ${cssVar} }
          
          ${lockinProtection}
          
          /* UNIFIED TRANSITION (exclude Lockin) */
          *:not([id^="lockin-"]):not(#lockin-create-album-modal *), 
          *:not([id^="lockin-"]):::before, 
          *:not([id^="lockin-"]):::after {
            transition: background-color 0.5s ease-out !important;
          }
          
          /* Root + Layout */
          html, body, main, .mainline, .mainline-results {
            background: var(--boost-bg) !important;
          }
          
          /* Header */
          header, .header, nav, .search-form {
            background: var(--boost-bg) !important;
          }
          
          /* Results */
          .result, .web-result, article,
          [data-test-id*="result"], .result__body {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
            border-color: transparent !important;
          }
          
          /* Sidebar */
          .sidebar, aside, .news-cluster, .infobox {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
          }
          
          /* Exclude: Tree counter (brand element) */
          .tree-counter, .trees-planted, .counter { background: unset !important; }
          ${interactiveProtection}
          ${mediaProtection}
        `;
        
      case 'yahoo':
        return `
          /* YAHOO - Optimized */
          :root { ${cssVar} }
          
          ${lockinProtection}
          
          /* UNIFIED TRANSITION (exclude Lockin) */
          *:not([id^="lockin-"]):not(#lockin-create-album-modal *), 
          *:not([id^="lockin-"]):::before, 
          *:not([id^="lockin-"]):::after {
            transition: background-color 0.5s ease-out !important;
          }
          
          /* Root + Layout */
          html, body, #main, #results, .searchCenterMiddle {
            background: var(--boost-bg) !important;
          }
          
          /* Header */
          #hd, header, nav { background: var(--boost-bg) !important; }
          
          /* Results */
          .algo, .dd, li.algo, .compTitle, .compText {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
            border-color: transparent !important;
          }
          
          /* Right rail */
          #right, aside { background: var(--boost-bg) !important; }
          
          ${interactiveProtection}
          ${mediaProtection}
        `;
        
      case 'startpage':
        return `
          /* STARTPAGE - Optimized */
          :root { ${cssVar} }
          
          ${lockinProtection}
          
          /* UNIFIED TRANSITION (exclude Lockin) */
          *:not([id^="lockin-"]):not(#lockin-create-album-modal *), 
          *:not([id^="lockin-"]):::before, 
          *:not([id^="lockin-"]):::after {
            transition: background-color 0.5s ease-out !important;
          }
          
          /* Root + Layout */
          html, body, main, .mainline, #results {
            background: var(--boost-bg) !important;
          }
          
          /* Header */
          header, nav { background: var(--boost-bg) !important; }
          
          /* Results (w-gl = web general layout) */
          .w-gl, .w-gl__result, .result, section.w-gl {
            background: var(--boost-bg) !important;
            box-shadow: none !important;
            border-color: transparent !important;
          }
          
          ${interactiveProtection}
          ${mediaProtection}
        `;
        
      case 'perplexity':
        return `
          /* PERPLEXITY - Minimal (AI-focused) */
          :root { ${cssVar} }
          
          /* UNIFIED TRANSITION */
          *, *::before, *::after {
            transition: background-color 0.5s ease-out !important;
          }
          
          /* Root only - preserve AI UI */
          html, body { background: var(--boost-bg) !important; }
          
          /* Protect everything else */
          [class*="chat"], [class*="answer"], [class*="source"],
          [class*="citation"], main > div { background: unset !important; }
          ${interactiveProtection}
          ${mediaProtection}
        `;
        
      case 'you':
        return `
          /* YOU.COM - Minimal (AI-focused) */
          :root { ${cssVar} }
          
          ${lockinProtection}
          
          /* UNIFIED TRANSITION (exclude Lockin) */
          *:not([id^="lockin-"]):not(#lockin-create-album-modal *), 
          *:not([id^="lockin-"]):::before, 
          *:not([id^="lockin-"]):::after {
            transition: background-color 0.5s ease-out !important;
          }
          
          /* Root + basic layout */
          html, body, main { background: var(--boost-bg) !important; }
          
          /* Protect AI components */
          [class*="chat"], [class*="ai"], [class*="youchat"] { background: unset !important; }
          ${interactiveProtection}
          ${mediaProtection}
        `;
        
      default:
        return '';
    }
  }

  // ==================== ENGINE-SPECIFIC TEXT CSS ====================
  // OPTIMIZED: Fewer rules, better inheritance, consolidated selectors
  
  private generateEngineTextCSS(engine: string, textColor: string, secondaryColor: string): string {
    // CSS variable for text colors
    const cssVars = `--boost-text: ${textColor}; --boost-text-secondary: ${secondaryColor};`;
    
    // Common protection for interactive elements
    const protectInteractive = `button *, [role="button"] * { color: unset !important; }`;
    
    switch (engine) {
      case 'google':
        return `
          /* GOOGLE TEXT - Optimized (v2 - preserve interactive elements) */
          :root { ${cssVars} }
          
          /* Search result titles ONLY */
          .LC20lb, .DKV0Md, .yuRUbf a h3 { color: var(--boost-text) !important; }
          
          /* URLs - secondary */
          .VuuXrf, .NJjxre, .qLRx3b, cite, .TbwUpd { color: var(--boost-text-secondary) !important; }
          
          /* Descriptions ONLY */
          .VwiC3b, .IsZvec, .aCOpRe, .st, .lEBKkf { color: var(--boost-text) !important; }
          
          /* Search stats and info text */
          #result-stats, .LHJvCe, .card-section span { color: var(--boost-text-secondary) !important; }
          
          /* People also ask */
          .related-question-pair span, .wWOJcd { color: var(--boost-text) !important; }
          
          /* DO NOT apply text color to: */
          /* - Chips/buttons (pronunciation, usage, etc.) - they have their own backgrounds */
          /* - Navigation tabs - they have hover states */
          /* - Interactive elements - they need their default colors */
          /* - Dictionary/knowledge panel cards */
          
          /* Protect ALL interactive elements from color override */
          button, button *, [role="button"], [role="button"] *,
          [data-ved] span, .MUFPAc, .hdtb-mitem,
          .chip, .chip *, [class*="chip"], [class*="chip"] *,
          .card, .card *, [class*="card"], [class*="card"] *,
          .kp-blk *, .knowledge-panel *, .g-blk *,
          .vk_c *, .osrp-blk *, .lr_dct_sf *,
          .sh-dgr__content *, .pla-unit *, .HiHjCd *, .usJj9c * {
            color: unset !important;
          }
          ${protectInteractive}
        `;
        
      case 'bing':
        return `
          /* BING TEXT - Comprehensive auto-contrast */
          :root { ${cssVars} }
          
          /* Base text color */
          html, body { color: var(--boost-text) !important; }
          
          /* ALL text elements - force contrast */
          h1, h2, h3, h4, h5, h6, p, span, div, li, td, th, label,
          article, section, main, aside, header, footer, nav {
            color: var(--boost-text) !important;
          }
          
          /* Result titles */
          .b_algo h2, .b_algo h2 a, .b_title, .b_title a,
          .b_entityTitle, .b_prominentText, .b_focusLabel,
          [class*="title"], [class*="Title"] {
            color: var(--boost-text) !important;
          }
          
          /* Result descriptions */
          .b_caption, .b_caption p, .b_caption span,
          .b_snippet, .b_paractl, .b_lineclamp, .b_mText,
          .b_dList, .b_vList li, .b_factrow {
            color: var(--boost-text) !important;
          }
          
          /* URLs and secondary text */
          .b_attribution, .b_attribution cite, cite, .b_adurl,
          .b_demotxt, .b_secondaryText, .b_hList span {
            color: var(--boost-text-secondary) !important;
          }
          
          /* Sponsored/Ad result text */
          .b_ad, .b_ad *, .b_adSlug, .b_adSlug *,
          .b_adProvider, .b_adProvider *, .sb_add, .sb_add *,
          [class*="sponsored"], [class*="sponsored"] *,
          [class*="Sponsored"], [class*="Sponsored"] *,
          .pa_tl, .pa_tl *, .pa_item, .pa_item * {
            color: var(--boost-text) !important;
          }
          .b_ad .b_adlabel, .b_ad cite, .b_adurl {
            color: var(--boost-text-secondary) !important;
          }
          
          /* Knowledge panel text */
          .l_ecrd_txt_sml, .l_ecrd_txt_lrg, .b_xlText, .b_smText,
          .lite-entcard-attrib, .b_factrow span, .b_vList span,
          [class*="entcard"] span, [class*="entity"] span,
          .ent-srch-entity-info, .l_ecrd_hero_attr {
            color: var(--boost-text) !important;
          }
          
          /* Copilot/AI text */
          [class*="copilot"] span, [class*="copilot"] p, [class*="copilot"] div,
          [class*="Copilot"] span, [class*="Copilot"] p, [class*="Copilot"] div,
          .qna-content, .qna-content span, .qna-content p,
          .df_qnMnT, .df_qnaTxtCo, .df_qnMIcon {
            color: var(--boost-text) !important;
          }
          
          /* Tabs + navigation */
          .b_scopebar, .b_scopebar a, .b_scopeitems a,
          #b_tween span, .sb_count {
            color: var(--boost-text) !important;
          }
          
          /* Links - use link color */
          a, a:visited { color: var(--boost-text) !important; }
          a:hover { opacity: 0.8; }
          
          /* Special link styling for result titles */
          .b_algo h2 a, .b_title a { 
            color: var(--boost-text) !important;
            text-decoration: underline;
          }
          
          /* Exclude interactive elements */
          button, button *, input, select, textarea,
          .b_slideexp *, .b_expander *, .dropdown * { 
            color: unset !important; 
          }
          ${protectInteractive}
        `;
        
      case 'duckduckgo':
        return `
          /* DUCKDUCKGO TEXT - Fixed & Optimized */
          :root { ${cssVars} }
          
          html, body { color: var(--boost-text) !important; }
          
          /* Titles (React-based) */
          [data-testid="result-title-a"], h2, h2 a,
          .result__title, .result__a, a[data-testid] {
            color: var(--boost-text) !important;
          }
          
          /* URLs */
          [data-testid="result-extras-url-link"], .result__url,
          [class*="SourceUrl"], span[class*="domain"] {
            color: var(--boost-text-secondary) !important;
          }
          
          /* Descriptions */
          [data-testid="result-snippet"], .result__snippet,
          [class*="snippet"], article p {
            color: var(--boost-text) !important;
          }
          
          /* Module content */
          .module__title, .c-info__title, .c-detail p {
            color: var(--boost-text) !important;
          }
          
          /* Tabs */
          .zcm__link, [data-testid*="tab"], nav a {
            color: var(--boost-text) !important;
          }
          
          /* Links in results */
          article a, .results a { color: var(--boost-text) !important; }
          
          /* Exclude badges */
          .badge *, .feedback-btn * { color: unset !important; }
          ${protectInteractive}
        `;
        
      case 'brave':
        return `
          /* BRAVE TEXT - Optimized */
          :root { ${cssVars} }
          
          html, body { color: var(--boost-text) !important; }
          
          /* Titles */
          [data-type] h2, .snippet-title, a[class*="title"] { color: var(--boost-text) !important; }
          
          /* URLs */
          [class*="url"], cite { color: var(--boost-text-secondary) !important; }
          
          /* Descriptions */
          [class*="description"], [class*="snippet"] p { color: var(--boost-text) !important; }
          
          /* Tabs + Links */
          nav a, main a { color: var(--boost-text) !important; }
          
          ${protectInteractive}
        `;
        
      case 'ecosia':
        return `
          /* ECOSIA TEXT - Optimized */
          :root { ${cssVars} }
          
          html, body { color: var(--boost-text) !important; }
          
          /* Titles */
          .result__title, h2, [class*="title"] a { color: var(--boost-text) !important; }
          
          /* URLs */
          .result__url, cite { color: var(--boost-text-secondary) !important; }
          
          /* Descriptions */
          .result__snippet, [class*="snippet"] { color: var(--boost-text) !important; }
          
          /* Links */
          main a { color: var(--boost-text) !important; }
          
          /* Exclude tree counter */
          .tree-counter *, .counter * { color: unset !important; }
          ${protectInteractive}
        `;
        
      case 'yahoo':
        return `
          /* YAHOO TEXT - Optimized */
          :root { ${cssVars} }
          
          html, body { color: var(--boost-text) !important; }
          
          /* Titles */
          .compTitle, h3 { color: var(--boost-text) !important; }
          
          /* URLs */
          cite, .url { color: var(--boost-text-secondary) !important; }
          
          /* Descriptions */
          .compText { color: var(--boost-text) !important; }
          
          /* Links */
          #results a { color: var(--boost-text) !important; }
          
          ${protectInteractive}
        `;
        
      case 'startpage':
        return `
          /* STARTPAGE TEXT - Optimized */
          :root { ${cssVars} }
          
          html, body { color: var(--boost-text) !important; }
          
          /* Titles */
          .w-gl__result-title, h3 { color: var(--boost-text) !important; }
          
          /* URLs */
          .w-gl__result-url, cite { color: var(--boost-text-secondary) !important; }
          
          /* Descriptions */
          .w-gl__description { color: var(--boost-text) !important; }
          
          /* Links */
          main a { color: var(--boost-text) !important; }
          
          ${protectInteractive}
        `;
        
      case 'perplexity':
        return `
          /* PERPLEXITY TEXT - Minimal */
          :root { ${cssVars} }
          html, body { color: var(--boost-text) !important; }
          
          /* Protect AI components entirely */
          [class*="chat"] *, [class*="answer"] *, [class*="source"] * { color: unset !important; }
          ${protectInteractive}
        `;
        
      case 'you':
        return `
          /* YOU.COM TEXT - Minimal */
          :root { ${cssVars} }
          html, body { color: var(--boost-text) !important; }
          
          /* Protect AI */
          [class*="chat"] *, [class*="youchat"] * { color: unset !important; }
          ${protectInteractive}
        `;
        
      default:
        return '';
    }
  }

  // ==================== CSS GENERATION ====================
  
  // Check if cached CSS is still valid
  private getCachedCSS(cacheKey: string): string | null {
    const timestamp = this.cssCacheTimestamps.get(cacheKey);
    if (!timestamp || Date.now() - timestamp > this.CSS_CACHE_TTL) {
      this.cssCache.delete(cacheKey);
      this.cssCacheTimestamps.delete(cacheKey);
      return null;
    }
    return this.cssCache.get(cacheKey) || null;
  }
  
  // Store CSS in cache
  private setCachedCSS(cacheKey: string, css: string): void {
    this.cssCache.set(cacheKey, css);
    this.cssCacheTimestamps.set(cacheKey, Date.now());
    
    // Cleanup old entries (max 50 cached items)
    if (this.cssCache.size > 50) {
      const oldestKey = this.cssCacheTimestamps.entries().next().value?.[0];
      if (oldestKey) {
        this.cssCache.delete(oldestKey);
        this.cssCacheTimestamps.delete(oldestKey);
      }
    }
  }
  
  // Invalidate cache for a specific boost (e.g., when settings change)
  invalidateBoostCache(boostId: string): void {
    for (const key of this.cssCache.keys()) {
      if (key.startsWith(`boost:${boostId}:`)) {
        this.cssCache.delete(key);
        this.cssCacheTimestamps.delete(key);
      }
    }
  }
  
  // Invalidate vibrancy cache (e.g., when color changes)
  invalidateVibrancyCache(): void {
    for (const key of this.cssCache.keys()) {
      if (key.startsWith('vibrancy:')) {
        this.cssCache.delete(key);
        this.cssCacheTimestamps.delete(key);
      }
    }
  }

  generateCSS(boost: Boost, url?: string): string {
    const { colors, fonts, customCSS } = boost;
    const searchEngine = url ? this.getSearchEngine(url) : null;

    // ONLY style search engines
    if (!searchEngine) {
      return '';
    }

    // Only generate if there's something to apply
    if (!colors.background && !colors.text && !colors.links && !colors.accent && 
        !fonts.family && (!fonts.size || fonts.size === 100) && !customCSS) {
      return '';
    }
    
    // CHECK CACHE FIRST - major performance optimization
    const cacheKey = `boost:${boost.id}:${searchEngine}:${colors.background || 'none'}:${colors.text || 'auto'}:${fonts.family || 'none'}:${fonts.size || 100}`;
    const cached = this.getCachedCSS(cacheKey);
    if (cached) {
      return cached;
    }
    
    console.log(`[BoostService] ===== GENERATE CSS (cache miss) =====`);
    console.log(`[BoostService] Boost: ${boost.id}, Engine: ${searchEngine}`);
    
    const rules: string[] = [];

    // ============================================
    // ENGINE-SPECIFIC CSS INJECTION
    // Each search engine has unique HTML structure
    // ============================================
    
    if (colors.background) {
      // Generate engine-specific background CSS
      rules.push(this.generateEngineBackgroundCSS(searchEngine, colors.background));
    }

    // Smart text color - auto-inverts based on background luminance
    const textColor = getOptimalTextColor(colors.background, colors.text);
    const bgIsDark = colors.background ? isDarkBackground(colors.background) : false;
    const secondaryTextColor = bgIsDark 
      ? 'rgba(255,255,255,0.7)' 
      : 'rgba(0,0,0,0.6)';
    
    console.log(`[BoostService] TEXT COLOR CALCULATION:`);
    console.log(`  Background: ${colors.background || 'none'}`);
    console.log(`  Background is dark: ${bgIsDark}`);
    console.log(`  User preference: ${colors.text || 'auto'}`);
    console.log(`  Computed text color: ${textColor}`);
    console.log(`  Secondary text color: ${secondaryTextColor}`);
    
    // Engine-specific text coloring
    if (colors.text || colors.background) {
      rules.push(this.generateEngineTextCSS(searchEngine, textColor, secondaryTextColor));
    }

    if (colors.links) {
      rules.push(`
        a, a:link, a:visited, a:hover, a:active, a:focus {
          color: ${colors.links} !important;
        }
      `);
    }

    if (colors.accent) {
      rules.push(`
        button, 
        input[type="submit"], 
        input[type="button"],
        [role="button"],
        .btn, .button, 
        [class*="btn"], [class*="button"] {
          background-color: ${colors.accent} !important;
          border-color: ${colors.accent} !important;
        }
        input:focus, textarea:focus, select:focus,
        [contenteditable]:focus {
          border-color: ${colors.accent} !important;
          outline-color: ${colors.accent} !important;
          box-shadow: 0 0 0 2px ${colors.accent}40 !important;
        }
        ::selection {
          background-color: ${colors.accent} !important;
          color: white !important;
        }
        ::-moz-selection {
          background-color: ${colors.accent} !important;
          color: white !important;
        }
      `);
    }

    // Font overrides
    if (fonts.family) {
      rules.push(`
        html, body, 
        p, span, div, li, td, th, label, 
        h1, h2, h3, h4, h5, h6, 
        a, button, input, textarea, select,
        [class], [id] {
          font-family: ${fonts.family} !important;
        }
      `);
    }

    if (fonts.size && fonts.size !== 100) {
      const sizePercent = fonts.size;
      rules.push(`
        /* Font size scaling - apply to all text elements */
        html {
          font-size: ${sizePercent}% !important;
        }
        body, p, span, div, li, td, th, label,
        h1, h2, h3, h4, h5, h6, a, button,
        input, textarea, select, blockquote,
        article, section, main, aside,
        .g, .b_algo, .result {
          font-size: inherit !important;
        }
        /* Preserve relative sizing for headings */
        h1 { font-size: 2em !important; }
        h2 { font-size: 1.5em !important; }
        h3 { font-size: 1.25em !important; }
        h4 { font-size: 1.1em !important; }
        h5 { font-size: 1em !important; }
        h6 { font-size: 0.9em !important; }
      `);
    }

    // Custom CSS
    if (customCSS) {
      rules.push(customCSS);
    }

    const finalCSS = rules.join('\n');
    console.log(`[BoostService] Generated ${rules.length} CSS rules, total ${finalCSS.length} chars`);
    
    // Store in cache for future requests
    this.setCachedCSS(cacheKey, finalCSS);
    
    return finalCSS;
  }

  // ==================== INJECTION ====================

  async injectBoost(view: BrowserView, boost: Boost): Promise<boolean> {
    const result = await this.safeExecute(view, async (webContents) => {
      const webContentsId = webContents.id;
      // Get current URL for site-aware CSS
      const currentUrl = webContents.getURL();
      
      // CRITICAL: Only inject CSS for search engine pages
      const searchEngine = this.getSearchEngine(currentUrl);
      if (!searchEngine) return false;

      // Generate CSS with URL for site detection
      const css = this.generateCSS(boost, currentUrl);
      if (!css) return false;

      // Remove previously injected CSS for this view
      const existingKey = this.injectedCSS.get(webContentsId);
      if (existingKey) {
        try {
          await webContents.removeInsertedCSS(existingKey);
        } catch (e) { /* ignore */ }
        this.injectedCSS.delete(webContentsId);
      }

      // Inject new CSS
      const key = await webContents.insertCSS(css, { cssOrigin: 'user' });
      this.injectedCSS.set(webContentsId, key);
      return true;
    });
    return result || false;
  }

  async removeBoostFromView(view: BrowserView): Promise<void> {
    await this.safeExecute(view, async (webContents) => {
      const webContentsId = webContents.id;
      const key = this.injectedCSS.get(webContentsId);
      if (key) {
        try {
          await webContents.removeInsertedCSS(key);
        } catch (e) { /* ignore */ }
        this.injectedCSS.delete(webContentsId);
      }
    });
  }

  /**
   * Get pre-generated CSS for fast injection (no locks, synchronous)
   * Used for early injection to prevent flash of unstyled content
   */
  getPreGeneratedCSS(url: string): string | null {
    // Only generate for search engines
    const searchEngine = this.getSearchEngine(url);
    if (!searchEngine) return null;
    
    const boost = this.getBoostForUrl(url);
    if (!boost || !boost.enabled) return null;
    
    // Generate CSS synchronously
    return this.generateCSS(boost, url);
  }
  
  /**
   * Get pre-generated VIBRANCY CSS for fast early injection (no locks, synchronous)
   * Returns CSS immediately if vibrancy is enabled, null otherwise
   * CRITICAL: Call this on did-start-navigation to beat page render
   */
  getPreGeneratedVibrancyCSS(url: string): string | null {
    if (!this.vibrancyModeEnabled || !this.vibrancyColor) return null;
    
    // Only generate for search engines
    const searchEngine = this.getSearchEngine(url);
    if (!searchEngine) return null;
    
    // Generate CSS synchronously - no async operations
    return this.generateVibrancyCSS(searchEngine, this.vibrancyColor);
  }
  
  /**
   * Get current vibrancy mode status
   */
  hasActiveVibrancy(): boolean {
    return this.vibrancyModeEnabled && this.vibrancyColor !== null;
  }

  async applyBoostToUrl(view: BrowserView, url: string): Promise<Boost | null> {
    const boost = this.getBoostForUrl(url);
    if (boost && boost.enabled) {
      const success = await this.injectBoost(view, boost);
      if (success) {
        return boost;
      }
    }
    return null;
  }

  /**
   * Direct injection for a specific boost (used when user updates settings)
   */
  async injectBoostById(view: BrowserView, boostId: string): Promise<boolean> {
    const boost = this.boosts.get(boostId);
    if (!boost) {
      console.log(`[BoostService] Boost ${boostId} not found`);
      return false;
    }
    
    if (!boost.enabled) {
      // If disabled, remove any existing CSS
      await this.removeBoostFromView(view);
      return true;
    }
    
    return await this.injectBoost(view, boost);
  }

  // ==================== IPC ====================

  private setupIPC(): void {
    // Get all boosts
    ipcMain.handle('boost:get-all', () => {
      return this.getAllBoosts();
    });

    // Get boost for current URL
    ipcMain.handle('boost:get-for-url', (_, url: string) => {
      return this.getBoostForUrl(url);
    });

    // Create boost
    ipcMain.handle('boost:create', (_, urlPattern: string, name?: string) => {
      return this.createBoost(urlPattern, name);
    });

    // Update boost
    ipcMain.handle('boost:update', (_, id: string, updates: Partial<Boost>) => {
      return this.updateBoost(id, updates);
    });

    // Delete boost
    ipcMain.handle('boost:delete', (_, id: string) => {
      return this.deleteBoost(id);
    });

    // Get presets
    ipcMain.handle('boost:get-presets', () => {
      return this.getPresets();
    });

    // Get font options
    ipcMain.handle('boost:get-fonts', () => {
      return this.getFontOptions();
    });

    // Apply preset to boost
    ipcMain.handle('boost:apply-preset', (_, boostId: string, presetId: string) => {
      const boost = this.boosts.get(boostId);
      const preset = DEFAULT_PRESETS.find(p => p.id === presetId);
      if (!boost || !preset) return null;

      return this.updateBoost(boostId, {
        colors: { ...preset.colors },
        fonts: { ...preset.fonts },
      });
    });
    
    // ==================== VIBRANCY MODE IPC ====================
    
    // NOTE: boost:vibrancy-enable is handled in main.ts which has access to tab-manager
    // This is a fallback for when called without tabId
    ipcMain.handle('boost:vibrancy-enable-internal', () => {
      this.enableVibrancyMode();
      return true;
    });
    
    ipcMain.handle('boost:vibrancy-disable', async () => {
      await this.disableVibrancyMode();
      return true;
    });
    
    ipcMain.handle('boost:vibrancy-status', () => {
      return this.isVibrancyModeEnabled();
    });
    
    ipcMain.handle('boost:vibrancy-color', () => {
      return this.getVibrancyColor();
    });
  }

  // ==================== TAB INTEGRATION ====================

  /**
   * Called by TabManager when a tab navigates to a new URL
   */
  async onTabNavigate(view: BrowserView, url: string, tabId: string): Promise<void> {
    const boost = await this.applyBoostToUrl(view, url);
    if (boost) {
      this.activeBoosts.set(tabId, boost.id);
    } else {
      this.activeBoosts.delete(tabId);
    }
  }

  /**
   * Get the active boost for a tab
   */
  getActiveBoostForTab(tabId: string): Boost | null {
    const boostId = this.activeBoosts.get(tabId);
    if (boostId) {
      return this.getBoost(boostId) || null;
    }
    return null;
  }
}

// Singleton
let boostService: BoostService | null = null;

export function getBoostService(): BoostService {
  if (!boostService) {
    boostService = new BoostService();
  }
  return boostService;
}

export { BoostService };
