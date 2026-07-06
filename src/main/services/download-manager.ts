import { BrowserWindow, session, DownloadItem, app, BrowserView } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseService } from './database';

export interface Download {
  id: string;
  filename: string;
  url: string;
  savePath: string;
  totalBytes: number;
  receivedBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted' | 'paused';
  startTime: Date;
  endTime?: Date;
  speed: number;
  mimeType: string;
}

// CSS for the download popup injected into browser views
const DOWNLOAD_POPUP_CSS = `
  #lockin-download-popup {
    position: fixed !important;
    bottom: 20px !important;
    right: 20px !important;
    width: 320px !important;
    background: linear-gradient(135deg, rgba(30, 30, 35, 0.98) 0%, rgba(20, 20, 25, 0.98) 100%) !important;
    backdrop-filter: blur(20px) !important;
    -webkit-backdrop-filter: blur(20px) !important;
    border: 1px solid rgba(255, 255, 255, 0.1) !important;
    border-radius: 12px !important;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255,255,255,0.05) inset !important;
    z-index: 2147483647 !important;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important;
    overflow: hidden !important;
    animation: lockin-slide-up 0.3s cubic-bezier(0.4, 0, 0.2, 1) !important;
  }
  
  @keyframes lockin-slide-up {
    from { opacity: 0; transform: translateY(20px); }
    to { opacity: 1; transform: translateY(0); }
  }
  
  @keyframes lockin-pulse {
    0%, 100% { opacity: 0.6; }
    50% { opacity: 1; }
  }
  
  #lockin-download-popup.saving #lockin-download-popup-progress-bar {
    background: linear-gradient(90deg, #6366f1 0%, #8b5cf6 100%) !important;
    animation: lockin-pulse 1.5s ease-in-out infinite !important;
  }
  
  #lockin-download-popup-header {
    display: flex !important;
    align-items: center !important;
    justify-content: space-between !important;
    padding: 12px 14px !important;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
    background: rgba(255, 255, 255, 0.03) !important;
  }
  
  #lockin-download-popup-title {
    font-size: 11px !important;
    font-weight: 600 !important;
    color: rgba(255, 255, 255, 0.5) !important;
    text-transform: uppercase !important;
    letter-spacing: 0.5px !important;
  }
  
  #lockin-download-popup-close {
    width: 20px !important;
    height: 20px !important;
    border-radius: 6px !important;
    background: rgba(255, 255, 255, 0.1) !important;
    border: none !important;
    cursor: pointer !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    color: rgba(255, 255, 255, 0.6) !important;
    font-size: 14px !important;
    line-height: 1 !important;
    transition: all 0.15s ease !important;
  }
  
  #lockin-download-popup-close:hover {
    background: rgba(255, 255, 255, 0.15) !important;
    color: white !important;
  }
  
  #lockin-download-popup-content {
    padding: 14px !important;
  }
  
  #lockin-download-popup-filename {
    font-size: 13px !important;
    font-weight: 500 !important;
    color: white !important;
    margin-bottom: 10px !important;
    white-space: nowrap !important;
    overflow: hidden !important;
    text-overflow: ellipsis !important;
  }
  
  #lockin-download-popup-progress-container {
    height: 6px !important;
    background: rgba(255, 255, 255, 0.1) !important;
    border-radius: 3px !important;
    overflow: hidden !important;
    margin-bottom: 10px !important;
  }
  
  #lockin-download-popup-progress-bar {
    height: 100% !important;
    background: linear-gradient(90deg, #10b981 0%, #34d399 100%) !important;
    border-radius: 3px !important;
    transition: width 0.3s ease !important;
    box-shadow: 0 0 10px rgba(16, 185, 129, 0.5) !important;
  }
  
  #lockin-download-popup-status {
    display: flex !important;
    justify-content: space-between !important;
    align-items: center !important;
    font-size: 11px !important;
    color: rgba(255, 255, 255, 0.6) !important;
  }
  
  #lockin-download-popup-percent {
    color: #10b981 !important;
    font-weight: 600 !important;
  }
  
  #lockin-download-popup-speed {
    color: rgba(255, 255, 255, 0.5) !important;
  }
  
  #lockin-download-popup.completed #lockin-download-popup-progress-bar {
    background: linear-gradient(90deg, #10b981 0%, #34d399 100%) !important;
  }
  
  #lockin-download-popup.completed #lockin-download-popup-percent {
    color: #10b981 !important;
  }
  
  #lockin-download-popup-complete-icon {
    display: none !important;
  }
  
  #lockin-download-popup.completed #lockin-download-popup-complete-icon {
    display: inline !important;
    color: #10b981 !important;
    margin-right: 6px !important;
  }
`;

export class DownloadManager {
  private downloads: Map<string, Download> = new Map();
  private downloadItems: Map<string, DownloadItem> = new Map();
  private mainWindow: BrowserWindow;
  private db: DatabaseService;
  private downloadPath: string;
  private getAllWindows: () => BrowserWindow[] = () => [this.mainWindow];
  private getActiveBrowserView: () => BrowserView | null = () => null;
  private activeDownloadId: string | null = null; // Track which download is shown in popup
  private popupInjectedViews: Set<number> = new Set(); // Track views with popup injected

  constructor(mainWindow: BrowserWindow, db: DatabaseService) {
    console.log('[DownloadManager] Initializing DownloadManager...');
    this.mainWindow = mainWindow;
    this.db = db;
    this.downloadPath = path.join(app.getPath('downloads'), 'Lockin Browser');
    console.log('[DownloadManager] Download path:', this.downloadPath);

    // Ensure download directory exists
    if (!fs.existsSync(this.downloadPath)) {
      fs.mkdirSync(this.downloadPath, { recursive: true });
      console.log('[DownloadManager] Created download directory');
    }

    this.setupDownloadHandler();
    this.loadDownloads();
    console.log('[DownloadManager] Initialization complete');
  }

  // Set callback to get the active BrowserView for popup injection
  setActiveBrowserViewGetter(getter: () => BrowserView | null): void {
    this.getActiveBrowserView = getter;
  }

  private setupDownloadHandler(): void {
    // Listen to both the default session and the persist:lockin session used by BrowserViews
    const defaultSess = session.defaultSession;
    const lockinSess = session.fromPartition('persist:lockin');
    const sessions: Array<{ session: Electron.Session; name: string }> = [
      { session: defaultSess, name: 'default' },
      { session: lockinSess, name: 'persist:lockin' },
    ];
    const { dialog, BrowserWindow } = require('electron');
    
    console.log('[DownloadManager] ====================================');
    console.log('[DownloadManager] Setting up download handlers');
    console.log('[DownloadManager] Default session ID:', defaultSess.storagePath);
    console.log('[DownloadManager] Lockin session ID:', lockinSess.storagePath);
    console.log('[DownloadManager] ====================================');
    
    for (const { session: sess, name: sessionName } of sessions) {
      console.log(`[DownloadManager] Attaching will-download handler to session: ${sessionName}`);
      
      // Remove any existing will-download handlers to avoid duplicates
      sess.removeAllListeners('will-download');
      
      // CRITICAL: Use session.on('will-download') - this is the ONLY way to handle downloads
      sess.on('will-download', (event, item, webContents) => {
        console.log('[DownloadManager] ========== DOWNLOAD TRIGGERED ==========');
        console.log('[DownloadManager] File:', item.getFilename());
        console.log('[DownloadManager] URL:', item.getURL()?.substring(0, 100));
        console.log('[DownloadManager] MIME:', item.getMimeType());
        console.log('[DownloadManager] Total bytes:', item.getTotalBytes());
        console.log('[DownloadManager] Session:', sessionName);
        
        const id = uuidv4();
        const filename = item.getFilename() || 'download';
        const totalBytes = item.getTotalBytes();
        const mimeType = item.getMimeType();
        const url = item.getURL();
        
        // IMMEDIATELY notify UI that a download is starting (BEFORE save dialog)
        // This opens the downloads panel right away
        console.log('[DownloadManager] Sending download-started event BEFORE dialog...');
        for (const window of this.getAllWindows()) {
          if (!window.isDestroyed()) {
            window.webContents.send('download-started', {
              id,
              filename,
              url,
              state: 'pending', // Special state to indicate save dialog is showing
              totalBytes,
            });
            console.log(`[DownloadManager] Sent download-started to window ${window.id}`);
          }
        }
        
        // Also inject a "save dialog" popup into the active view to give feedback
        this.injectSaveDialogPopup(filename);
        
        // Find the window that triggered the download
        let win: BrowserWindow | null = null;
        try {
          win = BrowserWindow.fromWebContents(webContents);
        } catch (e) {
          console.log('[DownloadManager] Could not get window from webContents');
        }
        
        if (!win || win.isDestroyed()) {
          win = this.mainWindow;
        }
        
        // Default path for the save dialog
        const defaultSavePath = path.join(app.getPath('downloads'), filename);
        console.log('[DownloadManager] Default save path:', defaultSavePath);

        // CRITICAL: Hide BrowserViews temporarily so dialog can receive focus
        const views = win.getBrowserViews?.() || [];
        console.log('[DownloadManager] Hiding', views.length, 'BrowserViews for dialog');
        for (const view of views) {
          try {
            win.removeBrowserView(view);
          } catch (e) { /* ignore */ }
        }
        
        // Bring window to front
        if (!win.isDestroyed()) {
          win.focus();
        }
        
        let result: string | undefined;
        try {
          // Use synchronous dialog
          result = dialog.showSaveDialogSync(win, {
          defaultPath: defaultSavePath,
          title: 'Save Download As',
          buttonLabel: 'Save',
          properties: ['createDirectory', 'showOverwriteConfirmation'],
        });
          console.log('[DownloadManager] Dialog result:', result ? 'Selected: ' + result : 'Cancelled');
        } catch (e) {
          console.error('[DownloadManager] Dialog error:', e);
        } finally {
          // Restore BrowserViews
          for (const view of views) {
            try {
              win.addBrowserView(view);
            } catch (e) { /* ignore */ }
          }
        }

        if (!result) {
          console.log('[DownloadManager] Download cancelled by user');
          item.cancel();
          // Remove the popup since download was cancelled
          this.removeDownloadPopup();
          return;
        }

        // Set the save path to the user's chosen location
        const finalSavePath = result;
        item.setSavePath(finalSavePath);

        const download: Download = {
          id,
          filename: path.basename(finalSavePath),
          url,
          savePath: finalSavePath,
          totalBytes,
          receivedBytes: 0,
          state: 'progressing',
          startTime: new Date(),
          speed: 0,
          mimeType,
        };

        this.downloads.set(id, download);
        this.downloadItems.set(id, item);
        console.log(`[DownloadManager] Download added to map. Total downloads: ${this.downloads.size}`);
        
        // CRITICAL: Notify that a download has STARTED (opens panel + injects popup)
        this.notifyDownloadStarted(download);

        let lastReceivedBytes = 0;
        let lastTime = Date.now();
        let lastPopupUpdate = 0;

        item.on('updated', (event, state) => {
          if (state === 'interrupted') {
            download.state = 'interrupted';
          } else if (item.isPaused()) {
            download.state = 'paused';
          } else {
            download.state = 'progressing';
          }

          const now = Date.now();
          const timeDiff = (now - lastTime) / 1000;
          const bytesDiff = item.getReceivedBytes() - lastReceivedBytes;

          download.receivedBytes = item.getReceivedBytes();
          download.totalBytes = item.getTotalBytes() || totalBytes;
          download.speed = timeDiff > 0 ? bytesDiff / timeDiff : 0;

          lastReceivedBytes = item.getReceivedBytes();
          lastTime = now;

          this.notifyDownloadUpdate(download);
          
          // Update popup (throttle to every 200ms to avoid performance issues)
          if (now - lastPopupUpdate > 200) {
            this.updateDownloadPopup(download);
            lastPopupUpdate = now;
          }
        });

        item.once('done', (event, state) => {
          download.endTime = new Date();
          download.receivedBytes = item.getReceivedBytes();
          download.speed = 0;

          if (state === 'completed') {
            download.state = 'completed';
          } else if (state === 'cancelled') {
            download.state = 'cancelled';
          } else {
            download.state = 'interrupted';
          }

          this.saveDownload(download);
          this.notifyDownloadUpdate(download);
          this.downloadItems.delete(id);
          
          // Final popup update to show completion
          this.updateDownloadPopup(download);
        });
      });
    }
  }

  private loadDownloads(): void {
    try {
      const saved = this.db.getSetting('downloads') || [];
      console.log(`[DownloadManager] Loading ${saved.length} downloads from database`);
      for (const download of saved) {
        this.downloads.set(download.id, {
          ...download,
          startTime: new Date(download.startTime),
          endTime: download.endTime ? new Date(download.endTime) : undefined,
        });
      }
    } catch (error) {
      console.error('[DownloadManager] Error loading downloads:', error);
    }
  }

  private saveDownloads(): void {
    try {
      // Convert Downloads to serializable format
      const allDownloads = Array.from(this.downloads.values())
        .filter(d => d.state === 'completed' || d.state === 'cancelled' || d.state === 'interrupted')
        .slice(-100) // Keep last 100 downloads
        .map(d => ({
          ...d,
          startTime: d.startTime instanceof Date ? d.startTime.toISOString() : d.startTime,
          endTime: d.endTime instanceof Date ? d.endTime.toISOString() : d.endTime,
        }));
      
      console.log(`[DownloadManager] Saving ${allDownloads.length} downloads to database`);
      this.db.setSetting('downloads', allDownloads);
      
      // Force immediate save to database
      this.db.forceSave?.();
    } catch (error) {
      console.error('[DownloadManager] Error saving downloads:', error);
    }
  }

  private saveDownload(download: Download): void {
    this.saveDownloads();
  }

  getDownloads(): Download[] {
    // Return serializable objects for IPC
    const downloads = Array.from(this.downloads.values())
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
      .map(d => ({
        ...d,
        startTime: d.startTime instanceof Date ? d.startTime : new Date(d.startTime),
        endTime: d.endTime instanceof Date ? d.endTime : (d.endTime ? new Date(d.endTime) : undefined),
      }));
    console.log(`[DownloadManager] getDownloads() returning ${downloads.length} downloads:`, downloads.map(d => `${d.filename} (${d.state})`));
    return downloads;
  }

  pauseDownload(id: string): boolean {
    const item = this.downloadItems.get(id);
    if (item && !item.isPaused()) {
      item.pause();
      const download = this.downloads.get(id);
      if (download) {
        download.state = 'paused';
        this.notifyDownloadUpdate(download);
      }
      return true;
    }
    return false;
  }

  resumeDownload(id: string): boolean {
    const item = this.downloadItems.get(id);
    if (item && item.canResume()) {
      item.resume();
      const download = this.downloads.get(id);
      if (download) {
        download.state = 'progressing';
        this.notifyDownloadUpdate(download);
      }
      return true;
    }
    return false;
  }

  cancelDownload(id: string): boolean {
    const item = this.downloadItems.get(id);
    if (item) {
      item.cancel();
      return true;
    }
    return false;
  }

  clearDownload(id: string): boolean {
    this.downloads.delete(id);
    this.downloadItems.delete(id);
    this.saveDownloads(); // Persist to database
    this.notifyDownloadsChanged();
    return true;
  }

  clearCompletedDownloads(): void {
    for (const [id, download] of this.downloads) {
      if (download.state === 'completed' || download.state === 'cancelled' || download.state === 'interrupted') {
        this.downloads.delete(id);
      }
    }
    this.saveDownloads(); // Persist to database
    this.notifyDownloadsChanged();
  }

  // Set function to get all windows for broadcasting
  setWindowsGetter(getter: () => BrowserWindow[]): void {
    this.getAllWindows = getter;
  }

  // Register a completed download (e.g., from context menu "Save Image As")
  registerCompletedDownload(downloadInfo: {
    filename: string;
    savePath: string;
    totalBytes: number;
    mimeType: string;
    url: string;
  }): void {
    const id = `ctx-${Date.now()}`;
    const download: Download = {
      id,
      filename: downloadInfo.filename,
      url: downloadInfo.url,
      savePath: downloadInfo.savePath,
      totalBytes: downloadInfo.totalBytes,
      receivedBytes: downloadInfo.totalBytes,
      state: 'completed',
      startTime: new Date(),
      endTime: new Date(),
      speed: 0,
      mimeType: downloadInfo.mimeType,
    };
    
    this.downloads.set(id, download);
    this.saveDownloads();
    this.notifyDownloadsChanged();
    console.log(`[DownloadManager] Registered context menu download: ${downloadInfo.filename}`);
  }

  // Manually trigger a download for a URL (used when will-download doesn't fire automatically)
  async downloadUrl(url: string, webContents?: Electron.WebContents): Promise<void> {
    console.log(`[DownloadManager] Manual download triggered for: ${url}`);
    
    // Use the webContents to download, or fall back to main window
    if (webContents && !webContents.isDestroyed()) {
      webContents.downloadURL(url);
    } else if (!this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.downloadURL(url);
    }
  }

  private notifyDownloadUpdate(download: Download): void {
    // Serialize for IPC
    const serialized = {
      ...download,
      startTime: download.startTime instanceof Date ? download.startTime.toISOString() : download.startTime,
      endTime: download.endTime instanceof Date ? download.endTime.toISOString() : download.endTime,
    };
    
    console.log(`[DownloadManager] Notifying UI of download update: ${download.filename} (${download.state})`);
    
    // Broadcast to all windows
    const windows = this.getAllWindows();
    console.log(`[DownloadManager] Broadcasting to ${windows.length} windows`);
    for (const window of windows) {
      if (!window.isDestroyed()) {
        window.webContents.send('download-updated', serialized);
        console.log(`[DownloadManager] Sent download-updated to window ${window.id}`);
      }
    }
  }

  private notifyDownloadsChanged(): void {
    const downloads = this.getDownloads().map(d => ({
      ...d,
      startTime: d.startTime instanceof Date ? d.startTime.toISOString() : d.startTime,
      endTime: d.endTime instanceof Date ? d.endTime.toISOString() : d.endTime,
    }));
    
    // Broadcast to all windows
    for (const window of this.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send('downloads-changed', downloads);
      }
    }
  }

  // Notify renderer that a download has started (to auto-open downloads panel)
  private notifyDownloadStarted(download: Download): void {
    const serialized = {
      ...download,
      startTime: download.startTime instanceof Date ? download.startTime.toISOString() : download.startTime,
      endTime: download.endTime instanceof Date ? download.endTime.toISOString() : download.endTime,
    };
    
    console.log(`[DownloadManager] Notifying UI of download START: ${download.filename}`);
    
    // Broadcast to all windows
    for (const window of this.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send('download-started', serialized);
      }
    }
    
    // Set this as the active download for popup
    this.activeDownloadId = download.id;
    
    // Inject popup into active browser view
    this.injectDownloadPopup(download);
  }

  // Inject a "save dialog showing" popup to give immediate feedback
  private async injectSaveDialogPopup(filename: string): Promise<void> {
    const view = this.getActiveBrowserView();
    if (!view || view.webContents.isDestroyed()) {
      console.log('[DownloadManager] No active view for save dialog popup');
      return;
    }

    const wcId = view.webContents.id;
    
    try {
      // Inject CSS first (only once per view)
      if (!this.popupInjectedViews.has(wcId)) {
        await view.webContents.insertCSS(DOWNLOAD_POPUP_CSS);
        this.popupInjectedViews.add(wcId);
        console.log(`[DownloadManager] Injected popup CSS into view ${wcId}`);
      }

      const popupHTML = `
        <div id="lockin-download-popup-header">
          <span id="lockin-download-popup-title">Save Download</span>
          <button id="lockin-download-popup-close" onclick="document.getElementById('lockin-download-popup').remove()">×</button>
        </div>
        <div id="lockin-download-popup-content">
          <div id="lockin-download-popup-filename">${this.escapeHtml(filename)}</div>
          <div id="lockin-download-popup-progress-container">
            <div id="lockin-download-popup-progress-bar" style="width: 100%; animation: lockin-pulse 1.5s ease-in-out infinite;"></div>
          </div>
          <div id="lockin-download-popup-status">
            <span><span id="lockin-download-popup-percent">Choose save location...</span></span>
            <span id="lockin-download-popup-speed"></span>
          </div>
        </div>
      `;

      await view.webContents.executeJavaScript(`
        (function() {
          let popup = document.getElementById('lockin-download-popup');
          if (!popup) {
            popup = document.createElement('div');
            popup.id = 'lockin-download-popup';
            document.body.appendChild(popup);
          }
          popup.innerHTML = ${JSON.stringify(popupHTML)};
          popup.className = 'saving';
        })();
      `);
      
      console.log(`[DownloadManager] Save dialog popup injected for ${filename}`);
    } catch (error) {
      console.error('[DownloadManager] Failed to inject save dialog popup:', error);
    }
  }

  // Inject download progress popup into the active BrowserView
  private async injectDownloadPopup(download: Download): Promise<void> {
    console.log(`[DownloadManager] injectDownloadPopup called for: ${download.filename}`);
    const view = this.getActiveBrowserView();
    console.log(`[DownloadManager] Active view: ${view ? 'found' : 'NULL'}`);
    if (!view || view.webContents.isDestroyed()) {
      console.log('[DownloadManager] No active view for popup injection');
      return;
    }

    const wcId = view.webContents.id;
    
    try {
      // Inject CSS first (only once per view)
      if (!this.popupInjectedViews.has(wcId)) {
        await view.webContents.insertCSS(DOWNLOAD_POPUP_CSS);
        this.popupInjectedViews.add(wcId);
        console.log(`[DownloadManager] Injected popup CSS into view ${wcId}`);
      }

      // Create the popup HTML
      const progressPercent = download.totalBytes > 0 
        ? Math.round((download.receivedBytes / download.totalBytes) * 100) 
        : 0;
      const speedStr = this.formatSpeed(download.speed);
      
      const popupHTML = `
        <div id="lockin-download-popup-header">
          <span id="lockin-download-popup-title">Downloading</span>
          <button id="lockin-download-popup-close" onclick="document.getElementById('lockin-download-popup').remove()">×</button>
        </div>
        <div id="lockin-download-popup-content">
          <div id="lockin-download-popup-filename">${this.escapeHtml(download.filename)}</div>
          <div id="lockin-download-popup-progress-container">
            <div id="lockin-download-popup-progress-bar" style="width: ${progressPercent}%"></div>
          </div>
          <div id="lockin-download-popup-status">
            <span><span id="lockin-download-popup-complete-icon">✓</span><span id="lockin-download-popup-percent">${progressPercent}%</span></span>
            <span id="lockin-download-popup-speed">${speedStr}</span>
          </div>
        </div>
      `;

      // Inject or update the popup
      await view.webContents.executeJavaScript(`
        (function() {
          let popup = document.getElementById('lockin-download-popup');
          if (!popup) {
            popup = document.createElement('div');
            popup.id = 'lockin-download-popup';
            document.body.appendChild(popup);
          }
          popup.innerHTML = ${JSON.stringify(popupHTML)};
          popup.className = '';
        })();
      `);
      
      console.log(`[DownloadManager] Popup injected/updated for ${download.filename}`);
    } catch (error) {
      console.error('[DownloadManager] Failed to inject popup:', error);
    }
  }

  // Update the download popup with progress
  private async updateDownloadPopup(download: Download): Promise<void> {
    // Only update if this is the active download
    if (download.id !== this.activeDownloadId) return;
    
    const view = this.getActiveBrowserView();
    if (!view || view.webContents.isDestroyed()) return;

    try {
      const progressPercent = download.totalBytes > 0 
        ? Math.round((download.receivedBytes / download.totalBytes) * 100) 
        : 0;
      const speedStr = this.formatSpeed(download.speed);
      const isComplete = download.state === 'completed';
      
      await view.webContents.executeJavaScript(`
        (function() {
          const popup = document.getElementById('lockin-download-popup');
          if (!popup) return;
          
          const progressBar = document.getElementById('lockin-download-popup-progress-bar');
          const percentEl = document.getElementById('lockin-download-popup-percent');
          const speedEl = document.getElementById('lockin-download-popup-speed');
          const titleEl = document.getElementById('lockin-download-popup-title');
          
          if (progressBar) progressBar.style.width = '${progressPercent}%';
          if (percentEl) percentEl.textContent = '${progressPercent}%';
          if (speedEl) speedEl.textContent = '${speedStr}';
          
          if (${isComplete}) {
            popup.classList.add('completed');
            if (titleEl) titleEl.textContent = 'Download Complete';
            if (speedEl) speedEl.textContent = '${this.formatBytes(download.totalBytes)}';
            // Auto-hide after 5 seconds on completion
            setTimeout(() => {
              const p = document.getElementById('lockin-download-popup');
              if (p) {
                p.style.opacity = '0';
                p.style.transform = 'translateY(20px)';
                setTimeout(() => p.remove(), 300);
              }
            }, 5000);
          }
        })();
      `);
    } catch (error) {
      // Silently fail - popup may have been closed
    }
  }

  // Remove download popup from view
  async removeDownloadPopup(): Promise<void> {
    const view = this.getActiveBrowserView();
    if (!view || view.webContents.isDestroyed()) return;

    try {
      await view.webContents.executeJavaScript(`
        (function() {
          const popup = document.getElementById('lockin-download-popup');
          if (popup) popup.remove();
        })();
      `);
    } catch (error) {
      // Silently fail
    }
    
    this.activeDownloadId = null;
  }

  // Helper: Format bytes to human readable
  private formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  // Helper: Format speed to human readable
  private formatSpeed(bytesPerSecond: number): string {
    if (bytesPerSecond === 0) return '';
    return this.formatBytes(bytesPerSecond) + '/s';
  }

  // Helper: Escape HTML
  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }
}

