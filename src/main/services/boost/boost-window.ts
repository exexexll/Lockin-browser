/**
 * Boost Window Service - Floating window for website customization
 * Similar architecture to mini-player but doesn't need to be always on top
 */

import { BrowserWindow, ipcMain, screen } from 'electron';
import * as path from 'path';
import { getBoostService, Boost, BoostColors, BoostFonts } from './boost-service';

interface BoostWindowState {
  isVisible: boolean;
  position: { x: number; y: number };
  size: { width: number; height: number };
  currentUrl: string;
  currentTabId: string;
}

class BoostWindowService {
  private window: BrowserWindow | null = null;
  private mainWindow: BrowserWindow | null = null;
  private applyBoostCallback: ((tabId: string, url: string) => Promise<void>) | null = null;
  private state: BoostWindowState = {
    isVisible: false,
    position: { x: 100, y: 100 },
    size: { width: 340, height: 520 },
    currentUrl: '',
    currentTabId: '',
  };

  constructor() {
    this.setupIPC();
  }

  init(mainWindow: BrowserWindow): void {
    this.mainWindow = mainWindow;
  }

  /**
   * Set the callback that applies a boost to a tab
   * This is called from main.ts with access to the tab manager
   */
  setApplyBoostCallback(callback: (tabId: string, url: string) => Promise<void>): void {
    this.applyBoostCallback = callback;
  }

  private setupIPC(): void {
    // Open boost window
    ipcMain.handle('boost-window:open', async (_, data: { url: string; tabId: string }) => {
      return this.open(data.url, data.tabId);
    });

    // Close boost window
    ipcMain.handle('boost-window:close', () => {
      this.close();
    });

    // Toggle boost window
    ipcMain.handle('boost-window:toggle', async (_, data: { url: string; tabId: string }) => {
      if (this.isVisible()) {
        this.close();
        return false;
      } else {
        await this.open(data.url, data.tabId);
        return true;
      }
    });

    // Get boost window visibility
    ipcMain.handle('boost-window:is-visible', () => {
      return this.isVisible();
    });
  }

  async open(url: string, tabId: string): Promise<void> {
    // Validate URL - only work on real web pages
    const isValidUrl = url && (url.startsWith('http://') || url.startsWith('https://'));
    
    if (!isValidUrl) {
      console.log(`[BoostWindow] Invalid URL for boost: ${url}`);
      // Try to get URL from the tab manager's active tab
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        try {
          const result = await this.mainWindow.webContents.executeJavaScript(`
            (function() {
              const tabs = window.__tabsForBoost || [];
              const activeTab = tabs.find(t => t.isActive);
              return activeTab?.url || '';
            })()
          `);
          if (result && (result.startsWith('http://') || result.startsWith('https://'))) {
            url = result;
            console.log(`[BoostWindow] Got URL from renderer: ${url}`);
          }
        } catch (e) {
          console.log('[BoostWindow] Could not get URL from renderer');
        }
      }
    }
    
    this.state.currentUrl = url || '';
    this.state.currentTabId = tabId;
    
    console.log(`[BoostWindow] Opening for URL: ${this.state.currentUrl}, tabId: ${tabId}`);

    if (this.window && !this.window.isDestroyed()) {
      // Window exists, just show and update content
      this.window.show();
      this.window.focus();
      this.updateContent();
      return;
    }

    await this.createWindow();
  }

  private async createWindow(): Promise<void> {
    // Position near the main window's top-right
    const mainBounds = this.mainWindow?.getBounds();
    const display = screen.getPrimaryDisplay();
    
    let x = this.state.position.x;
    let y = this.state.position.y;
    
    if (mainBounds) {
      x = mainBounds.x + mainBounds.width - this.state.size.width - 20;
      y = mainBounds.y + 80;
    }

    this.window = new BrowserWindow({
      width: this.state.size.width,
      height: this.state.size.height,
      x,
      y,
      frame: false,
      transparent: false,
      backgroundColor: '#16161e',
      resizable: true,
      minimizable: false,
      maximizable: false,
      alwaysOnTop: false, // Not always on top like mini player
      skipTaskbar: true,
      show: false,
      vibrancy: 'under-window',
      visualEffectState: 'active',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: false,
      },
    });

    // Load inline HTML
    const html = this.getHTML();
    await this.window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

    // Inject IPC bridge after load
    await this.injectBridge();

    // Show window
    this.window.show();
    this.state.isVisible = true;

    // Handle window events
    this.window.on('closed', () => {
      this.window = null;
      this.state.isVisible = false;
    });

    this.window.on('moved', () => {
      if (this.window) {
        const pos = this.window.getPosition();
        this.state.position = { x: pos[0], y: pos[1] };
      }
    });

    this.window.on('resized', () => {
      if (this.window) {
        const size = this.window.getSize();
        this.state.size = { width: size[0], height: size[1] };
      }
    });

    // Listen for console messages (IPC bridge)
    // Note: console-message event signature varies between Electron versions
    this.window.webContents.on('console-message', (...args: any[]) => {
      // Handle both old (event, level, message) and new (event, { level, message }) signatures
      let msg = '';
      if (typeof args[2] === 'string') {
        msg = args[2]; // Old: event, level, message
      } else if (typeof args[1] === 'string') {
        msg = args[1]; // Alternate: event, message
      } else if (args[0] && typeof args[0].message === 'string') {
        msg = args[0].message; // New object-style
      }
      
      // Log ALL console messages for debugging
      if (msg) {
        console.log('[BoostWindow] Console:', msg.substring(0, 150));
      }
      
      if (msg && msg.includes('__BOOST_IPC__:')) {
        console.log('[BoostWindow] >>> IPC MESSAGE DETECTED <<<');
        const ipcStart = msg.indexOf('__BOOST_IPC__:') + 14;
        this.handleIPC(msg.substring(ipcStart));
      }
    });

    // Initial content update
    this.updateContent();
  }

  private async injectBridge(): Promise<void> {
    if (!this.window || this.window.isDestroyed()) return;

    const bridgeCode = `
      console.log('[Bridge] Starting bridge injection...');
      window.boostAPI = {
        close: function() { 
          console.log('[Bridge] close called');
          console.log('__BOOST_IPC__:close'); 
        },
        updateColor: function(key, value) { 
          console.log('[Bridge] updateColor called: ' + key + ' = ' + value);
          console.log('__BOOST_IPC__:updateColor:' + key + ':' + (value || '')); 
        },
        updateFont: function(key, value) { 
          console.log('[Bridge] updateFont called: ' + key + ' = ' + value);
          console.log('__BOOST_IPC__:updateFont:' + key + ':' + (value || '')); 
        },
        applyPreset: function(presetId) { 
          console.log('[Bridge] applyPreset called: ' + presetId);
          console.log('__BOOST_IPC__:applyPreset:' + presetId); 
        },
        toggleEnabled: function() { 
          console.log('[Bridge] toggleEnabled called');
          console.log('__BOOST_IPC__:toggleEnabled'); 
        },
        reset: function() { 
          console.log('[Bridge] reset called');
          console.log('__BOOST_IPC__:reset'); 
        },
        deleteBoost: function() { 
          console.log('[Bridge] deleteBoost called');
          console.log('__BOOST_IPC__:delete'); 
        },
        createBoost: function() { 
          console.log('[Bridge] createBoost called');
          console.log('__BOOST_IPC__:create'); 
        },
      };
      window.__boostData = null;
      window.__updateBoostData = function(data) {
        window.__boostData = data;
        if (window.__onBoostDataUpdate) window.__onBoostDataUpdate(data);
      };
      console.log('[Bridge] Bridge injection complete, boostAPI:', Object.keys(window.boostAPI));
    `;
    
    await this.window.webContents.executeJavaScript(bridgeCode);
  }

  private handleIPC(message: string): void {
    // Split but handle case where value might contain colons
    const colonIdx = message.indexOf(':');
    if (colonIdx === -1) {
      console.log('[BoostWindow] IPC (no args):', message);
      // Single command with no args
      switch (message) {
        case 'close': this.close(); break;
        case 'toggleEnabled': this.toggleEnabled(); break;
        case 'reset': this.resetBoost(); break;
        case 'delete': this.deleteBoost(); break;
        case 'create': this.createBoost(); break;
      }
      return;
    }
    
    const action = message.substring(0, colonIdx);
    const rest = message.substring(colonIdx + 1);
    
    // For two-arg commands, find the second colon
    const secondColonIdx = rest.indexOf(':');
    
    console.log('[BoostWindow] IPC:', action, 'rest:', rest);

    switch (action) {
      case 'close':
        this.close();
        break;
        
      case 'updateColor': {
        if (secondColonIdx === -1) {
          console.log('[BoostWindow] updateColor missing value');
          return;
        }
        const colorKey = rest.substring(0, secondColonIdx) as keyof BoostColors;
        const colorValue = rest.substring(secondColonIdx + 1) || undefined;
        console.log(`[BoostWindow] updateColor: key=${colorKey}, value=${colorValue}`);
        this.updateBoostColor(colorKey, colorValue);
        break;
      }
      
      case 'updateFont': {
        if (secondColonIdx === -1) {
          console.log('[BoostWindow] updateFont missing value');
          return;
        }
        const fontKey = rest.substring(0, secondColonIdx) as keyof BoostFonts;
        let fontValue: string | number | undefined = rest.substring(secondColonIdx + 1) || undefined;
        if (fontKey === 'size' && fontValue) {
          fontValue = parseInt(fontValue as string, 10);
        }
        console.log(`[BoostWindow] updateFont: key=${fontKey}, value=${fontValue}`);
        this.updateBoostFont(fontKey, fontValue);
        break;
      }
      
      case 'applyPreset': {
        const presetId = rest;
        this.applyPreset(presetId);
        break;
      }
      
      case 'toggleEnabled':
        this.toggleEnabled();
        break;
        
      case 'reset':
        this.resetBoost();
        break;
        
      case 'delete':
        this.deleteBoost();
        break;
        
      case 'create':
        this.createBoost();
        break;
        
      default:
        console.log('[BoostWindow] Unknown IPC action:', action);
    }
  }

  private async updateBoostColor(key: keyof BoostColors, value: string | undefined): Promise<void> {
    const hostname = this.getHostname();
    if (!hostname) {
      console.log('[BoostWindow] Cannot update color - no valid URL');
      return;
    }
    
    const boostService = getBoostService();
    let boost = boostService.findBoostForUrl(this.state.currentUrl);
    
    if (!boost) {
      // Create boost first
      boost = boostService.createBoost(`*://${hostname}/*`);
      console.log(`[BoostWindow] Created new boost: ${boost.id} for ${hostname}`);
    }
    
    const newColors = { ...boost.colors, [key]: value };
    if (!value) delete newColors[key];
    
    const updated = boostService.updateBoost(boost.id, { colors: newColors });
    console.log(`[BoostWindow] Updated color ${key} = ${value}, boost: ${updated?.id}`);
    await this.applyToCurrentTab();
    this.updateContent();
  }

  private async updateBoostFont(key: keyof BoostFonts, value: string | number | undefined): Promise<void> {
    const hostname = this.getHostname();
    if (!hostname) {
      console.log('[BoostWindow] Cannot update font - no valid URL');
      return;
    }
    
    const boostService = getBoostService();
    let boost = boostService.findBoostForUrl(this.state.currentUrl);
    
    if (!boost) {
      boost = boostService.createBoost(`*://${hostname}/*`);
      console.log(`[BoostWindow] Created new boost for font: ${boost.id}`);
    }
    
    const newFonts = { ...(boost.fonts || {}), [key]: value };
    if (value === undefined || value === '') delete newFonts[key];
    
    const updated = boostService.updateBoost(boost.id, { fonts: newFonts });
    console.log(`[BoostWindow] Updated font ${key} = ${value}, boost fonts:`, JSON.stringify(updated?.fonts));
    await this.applyToCurrentTab();
    this.updateContent();
  }

  private async applyPreset(presetId: string): Promise<void> {
    const boostService = getBoostService();
    let boost = boostService.findBoostForUrl(this.state.currentUrl);
    
    if (!boost) {
      const hostname = this.getHostname();
      boost = boostService.createBoost(`*://${hostname}/*`);
    }
    
    const presets = boostService.getPresets();
    const preset = presets.find(p => p.id === presetId);
    if (!preset) return;
    
    const updated = boostService.updateBoost(boost.id, {
      colors: { ...preset.colors },
      fonts: { ...preset.fonts },
    });
    console.log(`[BoostWindow] Applied preset ${presetId}, boost: ${updated?.id}`);
    
    await this.applyToCurrentTab();
    this.updateContent();
  }

  private async toggleEnabled(): Promise<void> {
    const boostService = getBoostService();
    const boost = boostService.findBoostForUrl(this.state.currentUrl);
    if (!boost) return;
    
    boostService.updateBoost(boost.id, { enabled: !boost.enabled });
    await this.applyToCurrentTab();
    this.updateContent();
  }

  private async resetBoost(): Promise<void> {
    const boostService = getBoostService();
    const boost = boostService.findBoostForUrl(this.state.currentUrl);
    if (!boost) return;
    
    boostService.updateBoost(boost.id, { colors: {}, fonts: {} });
    await this.applyToCurrentTab();
    this.updateContent();
  }

  private async deleteBoost(): Promise<void> {
    const boostService = getBoostService();
    const boost = boostService.findBoostForUrl(this.state.currentUrl);
    if (!boost) return;
    
    boostService.deleteBoost(boost.id);
    await this.applyToCurrentTab();
    this.updateContent();
  }

  private async createBoost(): Promise<void> {
    const hostname = this.getHostname();
    if (!hostname) {
      console.log('[BoostWindow] Cannot create boost - no valid URL. Navigate to a website first.');
      return;
    }
    
    const boostService = getBoostService();
    const boost = boostService.createBoost(`*://${hostname}/*`);
    // Enable it by default
    boostService.updateBoost(boost.id, { enabled: true });
    console.log(`[BoostWindow] Created boost: ${boost.id} for ${hostname}`);
    await this.applyToCurrentTab();
    this.updateContent();
  }

  private async applyToCurrentTab(): Promise<void> {
    console.log(`[BoostWindow] ===== APPLY TO CURRENT TAB =====`);
    console.log(`[BoostWindow] tabId: ${this.state.currentTabId}`);
    console.log(`[BoostWindow] url: ${this.state.currentUrl}`);
    console.log(`[BoostWindow] hasCallback: ${!!this.applyBoostCallback}`);
    
    if (!this.state.currentUrl) {
      console.log('[BoostWindow] ERROR: No current URL set!');
      return;
    }
    
    if (this.applyBoostCallback) {
      try {
        // Pass both tabId and URL so callback can find the right tab
        await this.applyBoostCallback(this.state.currentTabId, this.state.currentUrl);
        console.log('[BoostWindow] Callback executed successfully');
      } catch (err) {
        console.error('[BoostWindow] Callback error:', err);
      }
    } else {
      console.log('[BoostWindow] ERROR: Missing callback! Did you call setApplyBoostCallback?');
    }
    console.log(`[BoostWindow] ===== END APPLY =====`);
  }
  
  /**
   * Update the boost window's current URL and tab (called when navigation happens)
   */
  updateCurrentTab(url: string, tabId: string): void {
    if (!this.window || this.window.isDestroyed()) return;
    if (!url.startsWith('http://') && !url.startsWith('https://')) return;
    
    this.state.currentUrl = url;
    this.state.currentTabId = tabId;
    console.log(`[BoostWindow] Updated current tab: ${tabId}, URL: ${url}`);
    this.updateContent();
  }

  private getHostname(): string {
    if (!this.state.currentUrl) {
      console.log('[BoostWindow] No URL set, cannot get hostname');
      return '';
    }
    try {
      const hostname = new URL(this.state.currentUrl).hostname;
      console.log(`[BoostWindow] Hostname: ${hostname} from URL: ${this.state.currentUrl}`);
      return hostname;
    } catch (e) {
      console.log(`[BoostWindow] Invalid URL: ${this.state.currentUrl}`);
      return '';
    }
  }

  private updateContent(): void {
    if (!this.window || this.window.isDestroyed()) return;

    const boostService = getBoostService();
    const boost = boostService.findBoostForUrl(this.state.currentUrl);
    const presets = boostService.getPresets();
    const fonts = boostService.getFontOptions();

    const data = {
      boost,
      presets,
      fonts,
      hostname: this.getHostname(),
      url: this.state.currentUrl,
    };

    this.window.webContents.executeJavaScript(`
      if (window.__onBoostDataUpdate) window.__onBoostDataUpdate(${JSON.stringify(data)});
    `).catch(() => {});
  }

  close(): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.close();
    }
    this.window = null;
    this.state.isVisible = false;
  }

  isVisible(): boolean {
    return this.window !== null && !this.window.isDestroyed() && this.window.isVisible();
  }

  private getHTML(): string {
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Boost</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    :root { --accent: #5B7CF9; --bg: #F5F5F5; --card: #FFFFFF; --border: #E5E5E5; --text: #1C1C1E; --text2: #8E8E93; }
    html, body { 
      width: 100%; height: 100%; 
      font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif;
      background: var(--bg); color: var(--text); overflow-x: hidden; overflow-y: auto;
    }
    #app { display: flex; flex-direction: column; min-height: 100%; padding-bottom: 12px; }
    
    /* Header */
    .header { 
      padding: 12px 14px; display: flex; align-items: center; gap: 8px;
      background: var(--card); -webkit-app-region: drag; position: sticky; top: 0; z-index: 10;
    }
    .close-btn { 
      -webkit-app-region: no-drag; width: 22px; height: 22px; border: none; 
      background: rgba(0,0,0,0.06); color: var(--text2); cursor: pointer; border-radius: 50%;
      font-size: 12px; display: flex; align-items: center; justify-content: center;
    }
    .close-btn:hover { background: rgba(0,0,0,0.12); }
    .boost-dropdown { 
      flex: 1; display: flex; align-items: center; gap: 6px; 
      padding: 6px 10px; background: rgba(0,0,0,0.04); border-radius: 6px;
      cursor: pointer; -webkit-app-region: no-drag;
    }
    .boost-dropdown:hover { background: rgba(0,0,0,0.08); }
    .dropdown-dot { width: 8px; height: 8px; border-radius: 50%; background: #34C759; }
    .dropdown-dot.off { background: #FF3B30; }
    .dropdown-text { font-size: 13px; font-weight: 500; }
    .refresh-btn { 
      -webkit-app-region: no-drag; width: 28px; height: 28px; border: none; 
      background: transparent; color: var(--text2); cursor: pointer; border-radius: 6px; font-size: 14px;
    }
    .refresh-btn:hover { background: rgba(0,0,0,0.06); }
    
    /* Color Palette */
    .section { margin: 12px; }
    .section-title { font-size: 11px; color: var(--text2); font-weight: 600; margin-bottom: 8px; text-transform: uppercase; }
    .color-grid {
      display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px;
      background: var(--card); border-radius: 12px; border: 1px solid var(--border); padding: 12px;
    }
    .color-btn {
      aspect-ratio: 1; border-radius: 8px; border: 2px solid transparent; cursor: pointer;
      transition: transform 0.1s, border-color 0.1s;
    }
    .color-btn:hover { transform: scale(1.1); }
    .color-btn.active { border-color: var(--accent); box-shadow: 0 0 0 2px rgba(91,124,249,0.3); }
    
    /* Font Grid */
    .font-grid {
      display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px;
      background: var(--card); border-radius: 12px; border: 1px solid var(--border); padding: 8px;
    }
    .font-btn {
      padding: 10px 4px; border: none; background: transparent; border-radius: 6px;
      cursor: pointer; font-size: 15px; color: var(--text); text-align: center;
    }
    .font-btn:hover { background: rgba(0,0,0,0.05); }
    .font-btn.active { background: var(--text); color: white; }
    
    /* Size Buttons */
    .size-grid {
      display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;
      background: var(--card); border-radius: 12px; border: 1px solid var(--border); padding: 8px;
    }
    .size-btn {
      padding: 12px; border: none; background: transparent; border-radius: 8px;
      cursor: pointer; font-size: 13px; font-weight: 600; color: var(--text);
    }
    .size-btn:hover { background: rgba(0,0,0,0.05); }
    .size-btn.active { background: var(--text); color: white; }
    
    /* Action Rows */
    .action-row {
      display: flex; align-items: center; justify-content: space-between;
      padding: 14px 16px; background: var(--card); border: 1px solid var(--border); border-radius: 10px;
      margin-bottom: 8px;
    }
    .action-label { font-size: 14px; font-weight: 500; }
    .toggle { 
      width: 44px; height: 26px; background: #E5E5E5; border-radius: 13px; 
      cursor: pointer; position: relative; transition: background 0.2s;
    }
    .toggle.on { background: var(--accent); }
    .toggle::after {
      content: ''; position: absolute; top: 2px; left: 2px;
      width: 22px; height: 22px; background: white; border-radius: 11px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.2); transition: left 0.2s;
    }
    .toggle.on::after { left: 20px; }
    
    /* Apply Button */
    .apply-btn {
      margin: 12px; padding: 14px; background: var(--accent); color: white;
      border: none; border-radius: 10px; font-size: 14px; font-weight: 600; cursor: pointer;
    }
    .apply-btn:hover { background: #4A6BE8; }
    .apply-btn.success { background: #34C759; }
    
    /* Status */
    .status { margin: 0 12px 8px; padding: 8px 12px; background: #FFF3CD; border-radius: 8px; font-size: 12px; color: #856404; display: none; }
    .status.error { background: #F8D7DA; color: #721C24; }
    .status.visible { display: block; }
  </style>
</head>
<body>
  <div id="app">
    <div class="header">
      <button class="close-btn" onclick="doClose()">x</button>
      <div class="boost-dropdown" onclick="doToggle()">
        <div class="dropdown-dot" id="status-dot"></div>
        <span class="dropdown-text" id="boost-name">My Boost</span>
        <span style="margin-left:auto;font-size:10px;color:var(--text2)">v</span>
      </div>
      <button class="refresh-btn" onclick="location.reload()">&#x21bb;</button>
    </div>
    
    <div id="status-msg" class="status"></div>
    
    <div class="section">
      <div class="section-title">Background Color</div>
      <div class="color-grid" id="color-grid"></div>
    </div>
    
    <div class="section">
      <div class="section-title">Font Family</div>
      <div class="font-grid" id="font-grid"></div>
    </div>
    
    <div class="section">
      <div class="section-title">Text Size</div>
      <div class="size-grid" id="size-grid"></div>
    </div>
    
    <div class="section">
      <div class="action-row">
        <span class="action-label">Enable Boost</span>
        <div class="toggle" id="enable-toggle" onclick="doToggle()"></div>
      </div>
    </div>
    
    <button class="apply-btn" id="apply-btn" onclick="doApply()">Create Boost</button>
  </div>
  
  <script>
    var data = null;
    var selectedColor = null;
    var selectedFont = null;
    var selectedSize = null;
    
    // Preset colors
    var colors = [
      '#1a1a1a', '#2d2d2d', '#3d3d3d', '#525252', '#737373', '#a3a3a3',
      '#f5f5f5', '#fafafa', '#ffffff', '#fef3c7', '#fde68a', '#fcd34d',
      '#bbf7d0', '#86efac', '#4ade80', '#bfdbfe', '#93c5fd', '#60a5fa',
      '#ddd6fe', '#c4b5fd', '#a78bfa', '#fbcfe8', '#f9a8d4', '#f472b6'
    ];
    
    // Font options
    var fonts = [
      { name: 'Sans', family: '-apple-system, BlinkMacSystemFont, sans-serif' },
      { name: 'Serif', family: 'Georgia, Times, serif' },
      { name: 'Mono', family: 'SF Mono, Menlo, Consolas, monospace' },
      { name: 'System', family: 'inherit' }
    ];
    
    // Size options
    var sizes = [
      { name: 'S', value: 85 },
      { name: 'M', value: 100 },
      { name: 'L', value: 120 },
      { name: 'XL', value: 140 }
    ];
    
    function log(msg) {
      console.log('[BoostUI] ' + msg);
    }
    
    function showStatus(msg, isError) {
      var el = document.getElementById('status-msg');
      el.textContent = msg;
      el.className = 'status visible' + (isError ? ' error' : '');
      setTimeout(function() { el.className = 'status'; }, 3000);
    }
    
    function initUI() {
      log('Initializing UI...');
      
      // Color grid
      var colorHTML = '';
      colors.forEach(function(c, i) {
        colorHTML += '<div class="color-btn" data-color="' + c + '" style="background:' + c + '" onclick="pickColor(\\'' + c + '\\')"></div>';
      });
      document.getElementById('color-grid').innerHTML = colorHTML;
      
      // Font grid
      var fontHTML = '';
      fonts.forEach(function(f, i) {
        fontHTML += '<button class="font-btn" data-idx="' + i + '" style="font-family:' + f.family + '" onclick="pickFont(' + i + ')">' + f.name + '</button>';
      });
      document.getElementById('font-grid').innerHTML = fontHTML;
      
      // Size grid
      var sizeHTML = '';
      sizes.forEach(function(s, i) {
        sizeHTML += '<button class="size-btn" data-idx="' + i + '" onclick="pickSize(' + i + ')">' + s.name + '</button>';
      });
      document.getElementById('size-grid').innerHTML = sizeHTML;
      
      log('UI initialized');
    }
    
    function pickColor(color) {
      log('Color picked: ' + color);
      selectedColor = color;
      document.querySelectorAll('.color-btn').forEach(function(btn) {
        btn.classList.toggle('active', btn.dataset.color === color);
      });
      // Apply immediately
      if (window.boostAPI) {
        window.boostAPI.updateColor('background', color);
        log('Sent color to backend');
      } else {
        log('ERROR: boostAPI not available');
        showStatus('Error: API not ready', true);
      }
    }
    
    function pickFont(idx) {
      log('Font picked: ' + idx + ' = ' + fonts[idx].name);
      selectedFont = idx;
      document.querySelectorAll('.font-btn').forEach(function(btn, i) {
        btn.classList.toggle('active', parseInt(btn.dataset.idx) === idx);
      });
      if (window.boostAPI) {
        window.boostAPI.updateFont('family', fonts[idx].family);
        log('Sent font to backend');
      } else {
        log('ERROR: boostAPI not available');
      }
    }
    
    function pickSize(idx) {
      log('Size picked: ' + idx + ' = ' + sizes[idx].name);
      selectedSize = idx;
      document.querySelectorAll('.size-btn').forEach(function(btn, i) {
        btn.classList.toggle('active', parseInt(btn.dataset.idx) === idx);
      });
      if (window.boostAPI) {
        window.boostAPI.updateFont('size', String(sizes[idx].value));
        log('Sent size to backend');
      } else {
        log('ERROR: boostAPI not available');
      }
    }
    
    function doClose() {
      log('Close clicked');
      if (window.boostAPI) window.boostAPI.close();
    }
    
    function doToggle() {
      log('Toggle clicked');
      if (window.boostAPI) window.boostAPI.toggleEnabled();
    }
    
    function doApply() {
      log('Apply clicked');
      if (!data?.boost) {
        if (window.boostAPI) {
          window.boostAPI.createBoost();
          showStatus('Boost created!');
        }
      } else {
        if (window.boostAPI) {
          window.boostAPI.toggleEnabled();
        }
      }
    }
    
    function render() {
      if (!data) {
        log('No data yet');
        return;
      }
      log('Rendering with data: ' + JSON.stringify(data.boost ? { id: data.boost.id, enabled: data.boost.enabled } : null));
      
      var hasBoost = !!data.boost;
      var isEnabled = data.boost?.enabled ?? false;
      
      // Status dot
      var dot = document.getElementById('status-dot');
      dot.className = 'dropdown-dot' + (isEnabled ? '' : ' off');
      
      // Name
      document.getElementById('boost-name').textContent = hasBoost ? 'My Boost' : 'New Boost';
      
      // Toggle
      var toggle = document.getElementById('enable-toggle');
      toggle.className = 'toggle' + (isEnabled ? ' on' : '');
      
      // Apply button
      var btn = document.getElementById('apply-btn');
      if (hasBoost) {
        btn.textContent = isEnabled ? 'Boost Active' : 'Enable Boost';
        btn.className = 'apply-btn' + (isEnabled ? ' success' : '');
      } else {
        btn.textContent = 'Create Boost';
        btn.className = 'apply-btn';
      }
      
      // Highlight current color
      if (data.boost?.colors?.background) {
        selectedColor = data.boost.colors.background;
        document.querySelectorAll('.color-btn').forEach(function(btn) {
          btn.classList.toggle('active', btn.dataset.color === selectedColor);
        });
      }
      
      // Highlight current font
      if (data.boost?.fonts?.family) {
        fonts.forEach(function(f, i) {
          if (data.boost.fonts.family.includes(f.family.split(',')[0])) {
            selectedFont = i;
            document.querySelectorAll('.font-btn').forEach(function(btn) {
              btn.classList.toggle('active', parseInt(btn.dataset.idx) === i);
            });
          }
        });
      }
      
      // Highlight current size
      if (data.boost?.fonts?.size) {
        var sz = data.boost.fonts.size;
        sizes.forEach(function(s, i) {
          if (s.value === sz || Math.abs(s.value - sz) < 10) {
            selectedSize = i;
            document.querySelectorAll('.size-btn').forEach(function(btn) {
              btn.classList.toggle('active', parseInt(btn.dataset.idx) === i);
            });
          }
        });
      }
    }
    
    // Called by the main process when data updates
    window.__onBoostDataUpdate = function(d) {
      log('Data received: ' + (d ? 'yes' : 'no'));
      data = d;
      render();
    };
    
    // Check if API is ready
    function checkAPI() {
      if (window.boostAPI) {
        log('boostAPI is ready');
        showStatus('Ready');
      } else {
        log('Waiting for boostAPI...');
        setTimeout(checkAPI, 100);
      }
    }
    
    initUI();
    checkAPI();
    render();
    log('Boost UI loaded');
  </script>
</body>
</html>`;
  }
}

// Singleton
let boostWindowService: BoostWindowService | null = null;

export function initBoostWindowService(mainWindow: BrowserWindow): BoostWindowService {
  if (!boostWindowService) {
    boostWindowService = new BoostWindowService();
  }
  boostWindowService.init(mainWindow);
  return boostWindowService;
}

export function getBoostWindowService(): BoostWindowService | null {
  return boostWindowService;
}

