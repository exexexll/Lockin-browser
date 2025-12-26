import { BrowserWindow, screen, ipcMain } from 'electron';
import path from 'path';

interface WindowInfo {
  id: number;
  window: BrowserWindow;
  isMinimized: boolean;
  bounds: { x: number; y: number; width: number; height: number };
}

export class WindowManager {
  private windows: Map<number, WindowInfo> = new Map();
  private mainWindowId: number | null = null;
  private preloadPath: string;
  private isDev: boolean;

  constructor(preloadPath: string, isDev: boolean) {
    this.preloadPath = preloadPath;
    this.isDev = isDev;
    this.setupIPC();
  }

  private setupIPC(): void {
    ipcMain.handle('create-new-window', async (_, options?: { url?: string }) => {
      const window = this.createWindow(options?.url);
      return window.id;
    });

    ipcMain.handle('get-windows', async () => {
      return Array.from(this.windows.values()).map(w => ({
        id: w.id,
        isMinimized: w.isMinimized,
        bounds: w.bounds,
        isFocused: w.window.isFocused(),
        title: w.window.getTitle(),
      }));
    });

    ipcMain.on('minimize-window', (_, windowId: number) => {
      const windowInfo = this.windows.get(windowId);
      if (windowInfo) {
        windowInfo.window.minimize();
        windowInfo.isMinimized = true;
      }
    });

    ipcMain.on('restore-window', (_, windowId: number) => {
      const windowInfo = this.windows.get(windowId);
      if (windowInfo) {
        windowInfo.window.restore();
        windowInfo.window.focus();
        windowInfo.isMinimized = false;
      }
    });

    ipcMain.on('focus-window', (_, windowId: number) => {
      const windowInfo = this.windows.get(windowId);
      if (windowInfo) {
        if (windowInfo.isMinimized) {
          windowInfo.window.restore();
        }
        windowInfo.window.focus();
      }
    });

    ipcMain.on('close-window', (_, windowId: number) => {
      const windowInfo = this.windows.get(windowId);
      if (windowInfo && windowInfo.id !== this.mainWindowId) {
        windowInfo.window.close();
      }
    });
  }

  createWindow(url?: string): BrowserWindow {
    const { width, height } = screen.getPrimaryDisplay().workAreaSize;
    
    // Offset new windows slightly
    const existingCount = this.windows.size;
    const offset = existingCount * 30;

    const window = new BrowserWindow({
      width: Math.min(1400, width - 100),
      height: Math.min(900, height - 100),
      x: 50 + offset,
      y: 50 + offset,
      minWidth: 800,
      minHeight: 600,
      frame: false,
      transparent: false,
      titleBarStyle: 'hidden',
      trafficLightPosition: { x: 16, y: 16 },
      backgroundColor: '#0a0a0f',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: this.preloadPath,
        webviewTag: true,
      },
    });

    const windowId = window.id;
    
    const windowInfo: WindowInfo = {
      id: windowId,
      window,
      isMinimized: false,
      bounds: window.getBounds(),
    };

    this.windows.set(windowId, windowInfo);

    // Track if this is the main window
    if (this.mainWindowId === null) {
      this.mainWindowId = windowId;
    }

    // Update bounds on move/resize
    window.on('move', () => {
      windowInfo.bounds = window.getBounds();
      this.notifyWindowsChanged();
    });

    window.on('resize', () => {
      windowInfo.bounds = window.getBounds();
      this.notifyWindowsChanged();
    });

    window.on('minimize', () => {
      windowInfo.isMinimized = true;
      this.notifyWindowsChanged();
    });

    window.on('restore', () => {
      windowInfo.isMinimized = false;
      this.notifyWindowsChanged();
    });

    window.on('closed', () => {
      this.windows.delete(windowId);
      this.notifyWindowsChanged();
      
      // If main window closed, close all windows
      if (windowId === this.mainWindowId) {
        this.windows.forEach(w => w.window.close());
      }
    });

    // Load the app
    if (this.isDev) {
      window.loadURL('http://localhost:5173');
    } else {
      window.loadFile(path.join(__dirname, '../renderer/index.html'));
    }

    // If URL provided, send it to the renderer
    if (url) {
      window.webContents.once('did-finish-load', () => {
        window.webContents.send('open-url', url);
      });
    }

    this.notifyWindowsChanged();
    return window;
  }

  // Create a new window from a detached tab
  createWindowFromTab(tabData: { url: string; title: string }): BrowserWindow {
    const window = this.createWindow();
    
    window.webContents.once('did-finish-load', () => {
      window.webContents.send('open-url', tabData.url);
    });

    return window;
  }

  private notifyWindowsChanged(): void {
    const windowsList = Array.from(this.windows.values()).map(w => ({
      id: w.id,
      isMinimized: w.isMinimized,
      bounds: w.bounds,
      isFocused: w.window.isFocused(),
      title: w.window.getTitle(),
    }));

    // Notify all windows
    this.windows.forEach(w => {
      if (!w.window.isDestroyed()) {
        w.window.webContents.send('windows-changed', windowsList);
      }
    });
  }

  getMainWindow(): BrowserWindow | null {
    if (this.mainWindowId === null) return null;
    return this.windows.get(this.mainWindowId)?.window || null;
  }

  getAllWindows(): BrowserWindow[] {
    return Array.from(this.windows.values()).map(w => w.window);
  }

  getWindowCount(): number {
    return this.windows.size;
  }
}

