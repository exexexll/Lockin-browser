/**
 * MiniPlayerService
 * Manages a floating mini-window with its own tab system
 * Integrates with vibrancy color system
 */

import { BrowserWindow, BrowserView, screen, ipcMain, app, nativeImage } from 'electron';
import { EventEmitter } from 'events';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import {
  MiniTab,
  MiniTabData,
  MiniPlayerState,
  MiniPlayerConfig,
  DEFAULT_MINI_PLAYER_CONFIG,
  DEFAULT_MINI_PLAYER_STATE
} from '../../types/mini-player';

export class MiniPlayerService extends EventEmitter {
  private window: BrowserWindow | null = null;
  private tabs: Map<string, MiniTab> = new Map();
  private activeTabId: string | null = null;
  private config: MiniPlayerConfig = DEFAULT_MINI_PLAYER_CONFIG;
  private state: MiniPlayerState = { ...DEFAULT_MINI_PLAYER_STATE };
  private mainWindow: BrowserWindow;
  private vibrancyColor: string = '#6366f1';
  private vibrancyColorRgb: string = '99, 102, 241';
  private suppressAutoShow: boolean = false; // Flag to prevent auto-showing when explicitly hidden

  constructor(mainWindow: BrowserWindow) {
    super();
    this.mainWindow = mainWindow;
    this.loadState();
    this.setupIPC();
    this.setupVibrancyListener();
  }

  private setupIPC(): void {
    // Open URL in mini player
    ipcMain.handle('mini-player:open', async (_, data: { url: string; title?: string; sourceTabId?: string }) => {
      return await this.openInMiniPlayer(data);
    });

    // Close mini player
    ipcMain.handle('mini-player:close', () => this.close());

    // Mini tab operations
    ipcMain.handle('mini-player:add-tab', async (_, url: string) => await this.addTab(url));
    ipcMain.handle('mini-player:close-tab', (_, tabId: string) => this.closeTab(tabId));
    ipcMain.handle('mini-player:switch-tab', (_, tabId: string) => this.switchTab(tabId));
    ipcMain.handle('mini-player:get-tabs', () => this.getTabsForRenderer());

    // Window controls
    ipcMain.handle('mini-player:toggle-size', () => this.toggleSize());
    ipcMain.handle('mini-player:minimize', () => this.minimizeWindow());
    ipcMain.handle('mini-player:expand', () => this.expand());
    ipcMain.handle('mini-player:restore', () => this.restoreNormal());
    ipcMain.handle('mini-player:restore-to-tab', (_, tabId?: string) => this.restoreToMainTab(tabId));

    // Position/size
    ipcMain.handle('mini-player:set-position', (_, pos: { x: number; y: number }) => this.setPosition(pos));
    ipcMain.handle('mini-player:set-size', (_, size: { width: number; height: number }) => this.setSize(size));
    ipcMain.handle('mini-player:get-state', () => this.getState());

    // Visibility
    ipcMain.handle('mini-player:show', () => this.show());
    ipcMain.handle('mini-player:hide', () => this.hide());
    ipcMain.handle('mini-player:toggle', () => this.toggle());
    ipcMain.handle('mini-player:is-visible', () => this.isVisible());
    
    // Cross-window tab transfer
    ipcMain.handle('mini-player:get-bounds', () => this.getWindowBounds());
    ipcMain.handle('mini-player:is-point-inside', (_, point: { x: number; y: number }) => this.isPointInsideWindow(point));
    ipcMain.handle('mini-player:transfer-tab-from-main', async (_, data: { url: string; title?: string }) => {
      return await this.openInMiniPlayer(data);
    });
  }

  // Check if a screen point is inside the mini player window
  isPointInsideWindow(point: { x: number; y: number }): boolean {
    if (!this.window || this.window.isDestroyed() || !this.window.isVisible()) {
      return false;
    }
    const bounds = this.window.getBounds();
    return point.x >= bounds.x && point.x <= bounds.x + bounds.width &&
           point.y >= bounds.y && point.y <= bounds.y + bounds.height;
  }

  // Get window bounds for drag detection
  getWindowBounds(): { x: number; y: number; width: number; height: number } | null {
    if (!this.window || this.window.isDestroyed() || !this.window.isVisible()) {
      return null;
    }
    return this.window.getBounds();
  }

  private setupVibrancyListener(): void {
    // Vibrancy is now synced via main.ts using onVibrancyChange callback
    // and calling setVibrancyColor() directly - no additional listeners needed
    console.log('[MiniPlayer] Vibrancy sync ready (via main.ts callback)');
  }

  // ==================== WINDOW MANAGEMENT ====================

  private async createWindow(): Promise<void> {
    if (this.window && !this.window.isDestroyed()) {
      // Only show if not suppressed
      // Use showInactive to avoid stealing focus from main window
      if (!this.suppressAutoShow) {
        this.window.showInactive();
      }
      return;
    }

    const { position, size } = this.state;
    const display = screen.getPrimaryDisplay();
    const workArea = display.workAreaSize;

    // Calculate initial position (bottom-right by default)
    const x = position.x >= 0 ? position.x : workArea.width - size.width - 20;
    const y = position.y >= 0 ? position.y : workArea.height - size.height - 20;

    // Get preload path
    const preloadPath = app.isPackaged
      ? path.join(__dirname, '../preload.js')
      : path.join(__dirname, '../../preload.js');

    this.window = new BrowserWindow({
      x,
      y,
      width: size.width,
      height: size.height,
      minWidth: this.config.minSize.width,
      minHeight: this.config.minSize.height,
      maxWidth: this.config.maxSize.width,
      maxHeight: this.config.maxSize.height,
      frame: false,
      transparent: false, // Solid background - more stable on macOS
      backgroundColor: '#121216',
      alwaysOnTop: false, // Set to false initially, we'll use setAlwaysOnTop with specific level
      skipTaskbar: false,
      resizable: true,
      movable: true,
      minimizable: true,
      maximizable: false,
      fullscreenable: false,
      hasShadow: true,
      roundedCorners: true,
      vibrancy: 'under-window', // macOS vibrancy
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: -100, y: -100 },
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: preloadPath,
        webviewTag: true,
        sandbox: false // Required for webview
      }
    });

    // Don't set alwaysOnTop - let it behave as a normal window
    // This prevents blocking context menus and space switching on macOS
    // The mini player will stay visible when the main window is focused due to OS window stacking
    this.window.setAlwaysOnTop(false);
    this.window.setVisibleOnAllWorkspaces(false);

    // Sync vibrancy color FIRST (before generating HTML)
    await this.syncInitialVibrancy();
    
    // Load inline HTML - preload scripts don't work with data: URLs
    console.log('[MiniPlayer] Loading inline HTML with vibrancy:', this.vibrancyColor);
    await this.window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(this.getInlineHTML())}`);

    // Inject IPC bridge since preload doesn't work with data: URLs
    await this.injectIPCBridge();

    // Window events
    this.window.on('moved', () => this.savePosition());
    this.window.on('resized', () => this.saveSize());
    this.window.on('closed', () => {
      this.window = null;
      // Destroy all tab views
      for (const tab of this.tabs.values()) {
        if (tab.view && !tab.view.webContents.isDestroyed()) {
          (tab.view.webContents as any).destroy?.();
        }
      }
      this.tabs.clear();
      this.activeTabId = null;
      this.state.isVisible = false;
    });

    // Listen for IPC messages from inline HTML (via console.log bridge)
    // Handle both old and new Electron console-message signatures
    this.window.webContents.on('console-message', (event: any, level?: number, message?: string) => {
      // New signature: event has message property
      // Old signature: (event, level, message)
      const msg = typeof message === 'string' ? message : (event.message || String(event));
      if (msg && msg.includes('__MINI_IPC__:')) {
        console.log('[MiniPlayer] IPC received:', msg);
        const ipcStart = msg.indexOf('__MINI_IPC__:') + 13;
        this.handleMiniIPC(msg.substring(ipcStart));
      }
    });

    this.state.isVisible = true;

    // Send initial tabs to UI
    this.notifyTabsChanged();
  }

  /**
   * Inject IPC bridge into the mini player window
   * Since preload doesn't work with data: URLs, we inject the bridge manually
   */
  private async injectIPCBridge(): Promise<void> {
    if (!this.window || this.window.isDestroyed()) return;

    const bridgeCode = `
      // IPC Bridge for Mini Player - injected because preload doesn't work with data: URLs
      window.electronAPI = {
        getMiniPlayerTabs: function() { return Promise.resolve(window.__miniTabs || []); },
        miniPlayerAddTab: function(url) { console.log('__MINI_IPC__:addTab:' + url); },
        miniPlayerSwitchTab: function(id) { console.log('__MINI_IPC__:switchTab:' + id); },
        miniPlayerCloseTab: function(id) { console.log('__MINI_IPC__:closeTab:' + id); },
        miniPlayerToggleSize: function() { console.log('__MINI_IPC__:toggleSize'); },
        miniPlayerClose: function() { console.log('__MINI_IPC__:close'); },
        miniPlayerRestoreToTab: function(id) { console.log('__MINI_IPC__:restoreToTab:' + (id || '')); },
        miniPlayerUpdateTabTitle: function(id, title) { console.log('__MINI_IPC__:updateTitle:' + id + ':' + encodeURIComponent(title)); },
        miniPlayerUpdateTabFavicon: function(id, favicon) { console.log('__MINI_IPC__:updateFavicon:' + id + ':' + encodeURIComponent(favicon)); },
        onMiniPlayerTabsUpdated: function(cb) { window.__onTabsUpdated = cb; return function(){}; },
        onMiniPlayerVibrancyUpdate: function(cb) { window.__onVibrancyUpdate = cb; return function(){}; }
      };
      console.log('[MiniPlayer] IPC bridge injected');
    `;
    
    await this.window.webContents.executeJavaScript(bridgeCode);
    console.log('[MiniPlayer] IPC bridge injection complete');
  }

  /**
   * Handle IPC messages from mini player's console.log bridge
   */
  private handleMiniIPC(message: string): void {
    const parts = message.split(':');
    const action = parts[0];
    
    switch (action) {
      case 'addTab':
        const url = parts.slice(1).join(':');
        console.log('[MiniPlayer] IPC: addTab', url);
        this.addTab(url);
        break;
      case 'switchTab':
        console.log('[MiniPlayer] IPC: switchTab', parts[1]);
        this.switchTab(parts[1]);
        break;
      case 'closeTab':
        console.log('[MiniPlayer] IPC: closeTab', parts[1]);
        this.closeTab(parts[1]);
        break;
      case 'toggleSize':
        this.toggleSize();
        break;
      case 'close':
        this.close();
        break;
      case 'restoreToTab':
        this.restoreToMainTab(parts[1] || undefined);
        break;
      case 'updateTitle':
        const titleTabId = parts[1];
        const title = decodeURIComponent(parts.slice(2).join(':'));
        this.updateTabTitle(titleTabId, title);
        break;
      case 'updateFavicon':
        const faviconTabId = parts[1];
        const favicon = decodeURIComponent(parts.slice(2).join(':'));
        this.updateTabFavicon(faviconTabId, favicon);
        break;
      case 'checkTransferToMain':
        // Check if drag ended on main window and transfer tab if so
        const transferTabId = parts[1];
        const screenX = parseInt(parts[2], 10);
        const screenY = parseInt(parts[3], 10);
        const transferUrl = decodeURIComponent(parts[4] || '');
        const transferTitle = decodeURIComponent(parts[5] || '');
        this.checkAndTransferToMain(transferTabId, { x: screenX, y: screenY }, transferUrl, transferTitle);
        break;
        
      case 'getSearchUrl':
        // Get the user's selected search engine URL from main window
        this.getSelectedSearchEngineUrl();
        break;
        
      case 'openNewSearchTab':
        // Open a new tab with the user's selected search engine
        this.openNewSearchTab();
        break;
    }
  }
  
  /**
   * Get the selected search engine URL from the main window and send it to mini player
   */
  private async getSelectedSearchEngineUrl(): Promise<void> {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      // Fallback to Google
      this.sendSearchUrlToWindow('https://www.google.com/search?q=');
      return;
    }
    
    try {
      // Execute in main window to get the localStorage value
      const searchEngine = await this.mainWindow.webContents.executeJavaScript(`
        localStorage.getItem('lockin-search-engine') || 'google'
      `);
      
      // Map search engine to URL
      const searchUrls: Record<string, string> = {
        google: 'https://www.google.com/search?q=',
        bing: 'https://www.bing.com/search?q=',
        duckduckgo: 'https://duckduckgo.com/?q=',
        brave: 'https://search.brave.com/search?q=',
        ecosia: 'https://www.ecosia.org/search?q=',
        youtube: 'https://www.youtube.com/results?search_query=',
        perplexity: 'https://www.perplexity.ai/search?q=',
      };
      
      const url = searchUrls[searchEngine] || searchUrls.google;
      console.log(`[MiniPlayer] User's search engine: ${searchEngine}, URL: ${url}`);
      this.sendSearchUrlToWindow(url);
    } catch (e) {
      console.error('[MiniPlayer] Failed to get search engine:', e);
      this.sendSearchUrlToWindow('https://www.google.com/search?q=');
    }
  }
  
  private sendSearchUrlToWindow(url: string): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.executeJavaScript(`
        window.__searchEngineUrl = '${url}';
        if (window.__onSearchUrlReceived) window.__onSearchUrlReceived('${url}');
      `).catch(() => {});
    }
  }
  
  /**
   * Open a new tab with the user's selected search engine homepage
   */
  private async openNewSearchTab(): Promise<void> {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      this.addTab('https://www.google.com');
      return;
    }
    
    try {
      const searchEngine = await this.mainWindow.webContents.executeJavaScript(`
        localStorage.getItem('lockin-search-engine') || 'google'
      `);
      
      // Map search engine to homepage URL
      const homepageUrls: Record<string, string> = {
        google: 'https://www.google.com',
        bing: 'https://www.bing.com',
        duckduckgo: 'https://duckduckgo.com',
        brave: 'https://search.brave.com',
        ecosia: 'https://www.ecosia.org',
        youtube: 'https://www.youtube.com',
        perplexity: 'https://www.perplexity.ai',
      };
      
      const url = homepageUrls[searchEngine] || homepageUrls.google;
      console.log(`[MiniPlayer] Opening new tab with: ${url}`);
      this.addTab(url);
    } catch (e) {
      console.error('[MiniPlayer] Failed to get search engine for new tab:', e);
      this.addTab('https://www.google.com');
    }
  }

  /**
   * Check if a drag ended on the main window and transfer the tab if so
   */
  private async checkAndTransferToMain(tabId: string, point: { x: number; y: number }, url: string, title: string): Promise<void> {
    console.log('[MiniPlayer] checkAndTransferToMain called:', { tabId, point, url });
    
    // Check if point is outside mini player window
    const isInsideMini = this.isPointInsideWindow(point);
    console.log('[MiniPlayer] Is inside mini player:', isInsideMini);
    
    if (isInsideMini) {
      console.log('[MiniPlayer] Drag ended inside mini player, not transferring');
      return;
    }

    // Check if point is inside main window
    const mainBounds = this.mainWindow?.getBounds();
    console.log('[MiniPlayer] Main window bounds:', mainBounds);
    
    if (!mainBounds) return;

    const isOnMain = point.x >= mainBounds.x && point.x <= mainBounds.x + mainBounds.width &&
                     point.y >= mainBounds.y && point.y <= mainBounds.y + mainBounds.height;
    
    console.log('[MiniPlayer] Is on main window:', isOnMain);

    if (isOnMain && url) {
      console.log('[MiniPlayer] Transferring tab to main window:', url);
      // Emit event to create tab in main browser
      this.emit('restore-to-tab', { url, title });
      // Close tab in mini player
      this.closeTab(tabId);
    } else {
      console.log('[MiniPlayer] Not transferring - outside both windows');
    }
  }

  private getInlineHTML(): string {
    const tbh = this.config.tabBarHeight;
    const br = this.config.cornerRadius;
    const vc = this.vibrancyColor;
    const vr = this.vibrancyColorRgb;
    // Border: 2px * 2 (top+bottom) = 4px
    const contentTop = tbh + 2; // bar height + top border
    
    console.log('[MiniPlayer] HTML with vibrancy:', vc);
    
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Mini Player</title>
  <style>
    *{margin:0;padding:0;box-sizing:border-box}
    :root{--vc:${vc};--vr:${vr}}
    html,body{width:100%;height:100%;overflow:hidden;background:#0d0d10;font-family:-apple-system,BlinkMacSystemFont,sans-serif}
    
    /* ABSOLUTE POSITIONING FOR EVERYTHING - NO FLEX */
    
    /* Vibrancy border frame */
    #frame{position:absolute;top:0;left:0;right:0;bottom:0;border:2px solid var(--vc);border-radius:${br}px;pointer-events:none;z-index:100}
    
    /* Tab bar - absolute at top */
    #bar{position:absolute;top:2px;left:2px;right:2px;height:${tbh}px;display:flex;align-items:center;padding:0 10px;background:#0a0a0d;-webkit-app-region:drag;gap:8px;border-radius:${br - 2}px ${br - 2}px 0 0;z-index:10}
    
    /* Traffic lights */
    .tl{display:flex;gap:8px;-webkit-app-region:no-drag}
    .tl button{width:12px;height:12px;border:none;border-radius:50%;cursor:pointer}
    .tl .c{background:#ff5f57}
    .tl .m{background:#febc2e}
    .tl .x{background:#28c840}
    
    /* Tabs */
    #tabs{display:flex;gap:4px;flex:1;overflow-x:auto;-webkit-app-region:no-drag;align-items:center}
    #tabs::-webkit-scrollbar{display:none}
    .tab{display:flex;align-items:center;gap:5px;padding:4px 8px;background:rgba(255,255,255,0.05);border-radius:5px;cursor:pointer;max-width:120px}
    .tab:hover{background:rgba(255,255,255,0.08)}
    .tab.on{background:rgba(var(--vr),0.2);outline:1px solid rgba(var(--vr),0.4)}
    .tab img{width:14px;height:14px;border-radius:2px}
    .tab span{flex:1;font-size:11px;color:#ddd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .tab i{font-size:10px;font-style:normal;color:#666;cursor:pointer;opacity:0}
    .tab:hover i{opacity:1}
    .tab i:hover{color:#fff}
    
    /* Add button */
    #add{width:22px;height:22px;border:none;background:rgba(var(--vr),0.2);color:var(--vc);border-radius:5px;font-size:14px;cursor:pointer;-webkit-app-region:no-drag}
    #add:hover{background:rgba(var(--vr),0.35)}
    
    /* Content - absolute below bar, fills to bottom */
    #content{position:absolute;top:${contentTop}px;left:2px;right:2px;bottom:2px;background:#0e0e11;overflow:hidden;border-radius:0 0 ${br - 2}px ${br - 2}px}
    
    /* Webview - use inset:0 (all edges = 0) for reliable sizing */
    /* Electron webview doesn't respect percentage dimensions properly */
    #content webview{position:absolute!important;inset:0!important;border:none!important}
    
    /* Empty state */
    .empty{position:absolute;top:0;left:0;right:0;bottom:0;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#555;gap:8px}
    .empty b{font-size:24px;font-weight:normal}
    
    /* Drag-over state */
    body.drag-over #frame{border-color:#22c55e!important;box-shadow:0 0 20px rgba(34,197,94,0.3)}
    body.drag-over #content{background:rgba(34,197,94,0.1)}
    
    /* Draggable tabs */
    .tab{cursor:grab;transition:opacity 150ms}
    .tab:active{cursor:grabbing}
    .tab.dragging{opacity:0.5}
  </style>
</head>
<body>
  <div id="frame"></div>
  <div id="bar">
    <div class="tl">
      <button class="c" onclick="doClose()"></button>
      <button class="m" onclick="doResize()"></button>
      <button class="x" onclick="doOpen()"></button>
    </div>
    <div id="tabs"></div>
    <button id="add" onclick="doAdd()">+</button>
  </div>
  <div id="content">
    <div class="empty"><b>🔍</b><span>Click + to search</span></div>
  </div>
<script>
var tabs=[],aid=null,wvs={};
var searchEngineUrl='https://www.google.com/search?q=';
var searchEngineHome='https://www.google.com';

// Register callbacks that the injected bridge will call
window.__onTabsUpdated = function(t) { tabs = t || []; draw(); };
window.__onVibrancyUpdate = function(c) { setC(c); };
window.__onSearchUrlReceived = function(url) { 
  searchEngineUrl = url;
  // Extract homepage from search URL
  try { searchEngineHome = new URL(url).origin; } catch(e) {}
  console.log('[MiniPlayer] Search engine set:', url);
};
window.__miniTabs = [];

// Request the user's selected search engine on load
setTimeout(function() { console.log('__MINI_IPC__:getSearchUrl'); }, 100);

// Drop zone handlers - visual feedback for tabs from main browser
// NOTE: We only show visual feedback here. The actual tab creation is handled by
// main browser's dragend handler via miniPlayerTransferTabFromMain IPC.
document.addEventListener('dragover',function(e){
  if(e.dataTransfer.types.includes('application/x-lockin-tab')){
    e.preventDefault();
    e.dataTransfer.dropEffect='copy';
    document.body.classList.add('drag-over');
  }
});
document.addEventListener('dragleave',function(e){
  if(e.target===document.body||!document.body.contains(e.relatedTarget)){
    document.body.classList.remove('drag-over');
  }
});
document.addEventListener('drop',function(e){
  document.body.classList.remove('drag-over');
  // NOTE: Don't create tab here! The main browser's dragend handles it via IPC.
  // This is just to clear the visual feedback.
  e.preventDefault();
});

function draw(){
  var el=document.getElementById('tabs'),ct=document.getElementById('content');
  if(!tabs.length){
    el.innerHTML='';
    ct.innerHTML='<div class="empty"><b>🔍</b><span>Click + to search or drag tabs here</span></div>';
    aid=null;wvs={};return;
  }
  el.innerHTML=tabs.map(function(t){
    return '<div class="tab'+(t.isActive?' on':'')+'" draggable="true" data-id="'+t.id+'" data-url="'+encodeURIComponent(t.url)+'" data-title="'+encodeURIComponent(t.title||'')+'" onclick="pick(\\''+t.id+'\\')"><img src="'+(t.favicon||'')+'" onerror="this.style.display=\\'none\\'"><span>'+(t.title||'...')+'</span><i onclick="event.stopPropagation();del(\\''+t.id+'\\')">×</i></div>';
  }).join('');
  // Add drag handlers to tabs
  el.querySelectorAll('.tab').forEach(function(tab){
    tab.addEventListener('dragstart',function(e){
      var dragTabId=tab.getAttribute('data-id');
      var dragUrl=decodeURIComponent(tab.getAttribute('data-url')||'');
      var dragTitle=decodeURIComponent(tab.getAttribute('data-title')||'');
      e.dataTransfer.effectAllowed='all';
      e.dataTransfer.setData('text/plain',dragTabId);
      e.dataTransfer.setData('application/x-lockin-tab',JSON.stringify({id:dragTabId,url:dragUrl,title:dragTitle,source:'mini-player'}));
      tab.classList.add('dragging');
    });
    tab.addEventListener('dragend',function(e){
      tab.classList.remove('dragging');
      // Cross-window drag-and-drop data is cleared for security, so we MUST use IPC
      // to transfer the tab to the main browser when dropped there
      var dragTabId=tab.getAttribute('data-id');
      var dragUrl=decodeURIComponent(tab.getAttribute('data-url')||'');
      var dragTitle=decodeURIComponent(tab.getAttribute('data-title')||'');
      var screenX=e.screenX||(e.clientX+window.screenX);
      var screenY=e.screenY||(e.clientY+window.screenY);
      console.log('__MINI_IPC__:checkTransferToMain:'+dragTabId+':'+screenX+':'+screenY+':'+encodeURIComponent(dragUrl)+':'+encodeURIComponent(dragTitle));
    });
  });
  var a=tabs.find(function(t){return t.isActive});
  if(a&&aid!==a.id){aid=a.id;show(a)}
}

function show(t){
  var ct=document.getElementById('content');
  var em=ct.querySelector('.empty');if(em)em.remove();
  if(!wvs[t.id]){
    var w=document.createElement('webview');
    w.src=t.url;
    w.setAttribute('allowpopups','true');
    // Use visibility instead of display to preserve layout
    w.style.visibility='hidden';
    w.addEventListener('page-title-updated',function(e){window.electronAPI?.miniPlayerUpdateTabTitle(t.id,e.title)});
    w.addEventListener('page-favicon-updated',function(e){if(e.favicons?.length)window.electronAPI?.miniPlayerUpdateTabFavicon(t.id,e.favicons[0])});
    ct.appendChild(w);wvs[t.id]=w;
  }
  // Show/hide using visibility to keep absolute positioning intact
  Object.keys(wvs).forEach(function(id){wvs[id].style.visibility=id===t.id?'visible':'hidden'});
}

function pick(id){console.log('pick:'+id);window.electronAPI?.miniPlayerSwitchTab(id)}
function del(id){console.log('del:'+id);if(wvs[id]){wvs[id].remove();delete wvs[id]}window.electronAPI?.miniPlayerCloseTab(id)}
function doResize(){console.log('doResize');window.electronAPI?.miniPlayerToggleSize()}
function doClose(){console.log('doClose');window.electronAPI?.miniPlayerClose()}
function doOpen(){console.log('doOpen:'+aid);if(aid)window.electronAPI?.miniPlayerRestoreToTab(aid)}
function doAdd(){
  // Use the user's selected search engine homepage
  var url = searchEngineHome || 'https://www.google.com';
  console.log('doAdd called, url:'+url);
  console.log('__MINI_IPC__:openNewSearchTab');
}
function setC(c){
  var h=c?.hex||c||'#6366f1',r=c?.rgb;
  if(!r){var m=/^#?([a-f\\d]{2})([a-f\\d]{2})([a-f\\d]{2})$/i.exec(h);r=m?parseInt(m[1],16)+','+parseInt(m[2],16)+','+parseInt(m[3],16):'99,102,241';}
  document.documentElement.style.setProperty('--vc',h);
  document.documentElement.style.setProperty('--vr',r);
  document.getElementById('frame').style.borderColor=h;
}
</script>
</body>
</html>`;
  }

  private updateVibrancyBorder(): void {
    if (!this.window || this.window.isDestroyed()) return;

    // Use executeJavaScript since preload doesn't work with data: URLs
    const color = { hex: this.vibrancyColor, rgb: this.vibrancyColorRgb };
    this.window.webContents.executeJavaScript(`
      if (window.__onVibrancyUpdate) window.__onVibrancyUpdate(${JSON.stringify(color)});
    `).catch(() => {});
  }

  /**
   * Sync initial vibrancy color from main browser's music visualizer
   * Gets color from active vibrancy OR from any music tab's artwork colors
   */
  private async syncInitialVibrancy(): Promise<void> {
    try {
      const { getMusicVisualizerService } = await import('../music-visualizer');
      const musicService = getMusicVisualizerService();
      const vibrancyState = musicService.getVibrancyState();
      
      let hex: string | null = null;
      
      // Try active vibrancy first
      if (vibrancyState?.isActive && vibrancyState.colors?.vibrant) {
        hex = vibrancyState.colors.vibrant;
        console.log('[MiniPlayer] Got vibrancy from active state:', hex);
      } else {
        // Fallback: get colors from any music tab that has artwork colors
        const allTabs = musicService.getAllMusicTabStates();
        for (const tab of allTabs) {
          if (tab.artwork?.colors?.vibrant && tab.artwork.colors.vibrant !== '#6366f1') {
            hex = tab.artwork.colors.vibrant;
            console.log('[MiniPlayer] Got vibrancy from music tab:', hex);
            break;
          }
        }
      }
      
      if (hex) {
        const result = /^#?([a-fA-F\d]{2})([a-fA-F\d]{2})([a-fA-F\d]{2})$/i.exec(hex);
        const rgb = result 
          ? `${parseInt(result[1], 16)}, ${parseInt(result[2], 16)}, ${parseInt(result[3], 16)}`
          : '99, 102, 241';
        
        this.vibrancyColor = hex;
        this.vibrancyColorRgb = rgb;
        console.log('[MiniPlayer] Synced vibrancy:', hex);
      } else {
        console.log('[MiniPlayer] No vibrancy color available, using default');
      }
    } catch (e) {
      console.log('[MiniPlayer] Could not sync initial vibrancy:', e);
    }
  }

  // ==================== TAB MANAGEMENT ====================

  async openInMiniPlayer(data: { url: string; title?: string; sourceTabId?: string }): Promise<string> {
    // Create window if not exists
    await this.createWindow();

    // Check if URL already open
    for (const [id, tab] of this.tabs) {
      if (tab.url === data.url) {
        this.switchTab(id);
        return id;
      }
    }

    // Create new mini tab
    const tabId = uuidv4();

    const tab: MiniTab = {
      id: tabId,
      url: data.url,
      title: data.title || 'Loading...',
      favicon: '',
      isActive: true,
      sourceTabId: data.sourceTabId || null,
      view: null as any // We use webview in renderer instead
    };

    // Deactivate other tabs
    for (const t of this.tabs.values()) {
      t.isActive = false;
    }

    // Store tab
    this.tabs.set(tabId, tab);
    this.activeTabId = tabId;

    // Notify UI
    this.notifyTabsChanged();

    // Show window only if not suppressed (e.g., when modal is open)
    // Don't focus to avoid stealing focus from main window (breaks context menus, etc.)
    if (!this.suppressAutoShow) {
      this.window?.showInactive(); // Show without focusing
    } else {
      console.log('[MiniPlayer] Auto-show suppressed, window not shown');
    }

    return tabId;
  }

  private async addTab(url: string): Promise<string> {
    return this.openInMiniPlayer({ url });
  }

  private switchTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;

    // Deactivate all tabs
    for (const t of this.tabs.values()) {
      t.isActive = false;
    }
    tab.isActive = true;
    this.activeTabId = tabId;

    this.notifyTabsChanged();
  }

  private closeTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;

    this.tabs.delete(tabId);

    // If no tabs left, close window
    if (this.tabs.size === 0) {
      this.close();
      return;
    }

    // Switch to another tab if this was active
    if (this.activeTabId === tabId) {
      const nextTab = this.tabs.values().next().value;
      if (nextTab) {
        this.switchTab(nextTab.id);
      }
    }

    this.notifyTabsChanged();
  }

  updateTabTitle(tabId: string, title: string): void {
    const tab = this.tabs.get(tabId);
    if (tab) {
      tab.title = title;
      this.notifyTabsChanged();
    }
  }

  updateTabFavicon(tabId: string, favicon: string): void {
    const tab = this.tabs.get(tabId);
    if (tab) {
      tab.favicon = favicon;
      this.notifyTabsChanged();
    }
  }

  private getTabsForRenderer(): MiniTabData[] {
    return Array.from(this.tabs.values()).map(tab => ({
      id: tab.id,
      url: tab.url,
      title: tab.title,
      favicon: tab.favicon,
      isActive: tab.isActive
    }));
  }

  private notifyTabsChanged(): void {
    if (this.window && !this.window.isDestroyed()) {
      // Use executeJavaScript since preload doesn't work with data: URLs
      const tabs = this.getTabsForRenderer();
      const tabsJson = JSON.stringify(tabs);
      this.window.webContents.executeJavaScript(`
        window.__miniTabs = ${tabsJson};
        if (window.__onTabsUpdated) window.__onTabsUpdated(${tabsJson});
      `).catch(() => {});
    }
    this.emit('tabs-changed', this.getTabsForRenderer());
  }

  // ==================== SIZE MODES ====================

  private toggleSize(): void {
    switch (this.state.sizeMode) {
      case 'normal':
        this.expand();
        break;
      case 'expanded':
        this.minimizeWindow();
        break;
      case 'minimized':
        this.restoreNormal();
        break;
    }
  }

  private expand(): void {
    if (!this.window) return;
    const { expandedSize } = this.config;
    this.window.setSize(expandedSize.width, expandedSize.height);
    this.state.sizeMode = 'expanded';
    this.state.size = expandedSize;
    this.saveState();
  }

  private minimizeWindow(): void {
    if (!this.window) return;
    const { minimizedSize } = this.config;
    this.window.setSize(minimizedSize.width, minimizedSize.height);
    this.state.sizeMode = 'minimized';
    this.saveState();
  }

  private restoreNormal(): void {
    if (!this.window) return;
    const { defaultSize } = this.config;
    this.window.setSize(defaultSize.width, defaultSize.height);
    this.state.sizeMode = 'normal';
    this.state.size = defaultSize;
    this.saveState();
  }

  // ==================== RESTORE TO MAIN TAB ====================

  async restoreToMainTab(tabId?: string): Promise<void> {
    const targetTabId = tabId || this.activeTabId;
    if (!targetTabId) return;

    const tab = this.tabs.get(targetTabId);
    if (!tab) return;

    // Emit event for TabManager to create a new tab with this URL
    this.emit('restore-to-tab', {
      url: tab.url,
      title: tab.title,
      sourceTabId: tab.sourceTabId
    });

    // Close the mini tab
    this.closeTab(targetTabId);
  }

  // ==================== WINDOW CONTROLS ====================

  private close(): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.close();
      this.state.isVisible = false;
      
      // Focus main window after closing mini player
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.focus();
      }
    }
  }

  show(shouldFocus = false): void {
    console.log('[MiniPlayer] show() called, focus:', shouldFocus);
    this.suppressAutoShow = false; // Explicit show clears the suppress flag
    if (this.window && !this.window.isDestroyed()) {
      // Use showInactive by default to avoid stealing focus from main window
      // This prevents issues with context menus and desktop switching
      if (shouldFocus) {
        this.window.show();
        this.window.focus();
      } else {
        this.window.showInactive();
      }
      this.state.isVisible = true;
      console.log('[MiniPlayer] Window shown');
    }
  }

  hide(): void {
    console.log('[MiniPlayer] hide() called');
    this.suppressAutoShow = true; // Prevent auto-showing until explicit show() is called
    if (this.window && !this.window.isDestroyed()) {
      this.window.hide();
      this.state.isVisible = false;
      console.log('[MiniPlayer] Window hidden, auto-show suppressed');
    }
  }

  private toggle(): void {
    if (this.isVisible()) {
      this.hide();
    } else if (this.tabs.size > 0) {
      this.show();
    }
  }

  isVisible(): boolean {
    return this.window !== null && !this.window.isDestroyed() && this.window.isVisible();
  }

  private setPosition(pos: { x: number; y: number }): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.setPosition(pos.x, pos.y);
      this.state.position = pos;
      this.saveState();
    }
  }

  private setSize(size: { width: number; height: number }): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.setSize(size.width, size.height);
      this.state.size = size;
      this.state.sizeMode = 'normal';
      this.saveState();
    }
  }

  private savePosition(): void {
    if (!this.window || this.window.isDestroyed()) return;
    let [x, y] = this.window.getPosition();
    const [width, height] = this.window.getSize();
    
    // Get all displays and find the one the window is on
    const displays = screen.getAllDisplays();
    let bounds = screen.getPrimaryDisplay().workArea;
    
    // Find which display the window center is on
    const centerX = x + width / 2;
    const centerY = y + height / 2;
    for (const display of displays) {
      const b = display.workArea;
      if (centerX >= b.x && centerX < b.x + b.width && 
          centerY >= b.y && centerY < b.y + b.height) {
        bounds = b;
        break;
      }
    }
    
    // Snap back if dragged mostly off-screen (keep at least 100px visible)
    const minVisible = 100;
    let needsSnap = false;
    
    if (x + width < bounds.x + minVisible) {
      x = bounds.x;
      needsSnap = true;
    } else if (x > bounds.x + bounds.width - minVisible) {
      x = bounds.x + bounds.width - width;
      needsSnap = true;
    }
    
    if (y < bounds.y) {
      y = bounds.y;
      needsSnap = true;
    } else if (y > bounds.y + bounds.height - minVisible) {
      y = bounds.y + bounds.height - height;
      needsSnap = true;
    }
    
    if (needsSnap) {
      this.window.setPosition(x, y);
    }
    
    this.state.position = { x, y };
    this.saveState();
  }

  private saveSize(): void {
    if (!this.window || this.window.isDestroyed()) return;
    const [width, height] = this.window.getSize();
    this.state.size = { width, height };
    // Determine size mode based on dimensions
    if (height <= this.config.minimizedSize.height + 10) {
      this.state.sizeMode = 'minimized';
    } else if (width >= this.config.expandedSize.width - 10 && height >= this.config.expandedSize.height - 10) {
      this.state.sizeMode = 'expanded';
    } else {
      this.state.sizeMode = 'normal';
    }
    this.saveState();
  }

  // ==================== PERSISTENCE ====================

  private loadState(): void {
    // For now, use defaults. Can integrate with DatabaseService later
    this.state = { ...DEFAULT_MINI_PLAYER_STATE };
  }

  private saveState(): void {
    // For now, state is in memory. Can persist to database later
    // Store to localStorage via renderer or save to DB directly
  }

  private getState(): MiniPlayerState & { tabs: MiniTabData[] } {
    return {
      ...this.state,
      vibrancyColor: this.vibrancyColor,
      tabs: this.getTabsForRenderer()
    };
  }

  // ==================== PUBLIC API ====================

  setVibrancyColor(color: string, rgb?: string): void {
    this.vibrancyColor = color;
    if (rgb) {
      this.vibrancyColorRgb = rgb;
    }
    this.updateVibrancyBorder();
  }

  getTabCount(): number {
    return this.tabs.size;
  }

  // Clean up
  destroy(): void {
    this.close();
  }
}

// Singleton
let miniPlayerService: MiniPlayerService | null = null;

export function getMiniPlayerService(mainWindow?: BrowserWindow): MiniPlayerService | null {
  if (!miniPlayerService && mainWindow) {
    miniPlayerService = new MiniPlayerService(mainWindow);
  }
  return miniPlayerService;
}

export function initMiniPlayerService(mainWindow: BrowserWindow): MiniPlayerService {
  if (!miniPlayerService) {
    miniPlayerService = new MiniPlayerService(mainWindow);
  }
  return miniPlayerService;
}

