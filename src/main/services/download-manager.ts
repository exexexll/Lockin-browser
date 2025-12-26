import { BrowserWindow, session, DownloadItem, app } from 'electron';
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

export class DownloadManager {
  private downloads: Map<string, Download> = new Map();
  private downloadItems: Map<string, DownloadItem> = new Map();
  private mainWindow: BrowserWindow;
  private db: DatabaseService;
  private downloadPath: string;
  private getAllWindows: () => BrowserWindow[] = () => [this.mainWindow];

  constructor(mainWindow: BrowserWindow, db: DatabaseService) {
    this.mainWindow = mainWindow;
    this.db = db;
    this.downloadPath = path.join(app.getPath('downloads'), 'Lockin Browser');

    // Ensure download directory exists
    if (!fs.existsSync(this.downloadPath)) {
      fs.mkdirSync(this.downloadPath, { recursive: true });
    }

    this.setupDownloadHandler();
    this.loadDownloads();
  }

  private setupDownloadHandler(): void {
    // Also listen to the persist:lockin session used by BrowserViews
    const sessions = [session.defaultSession, session.fromPartition('persist:lockin')];
    const { dialog } = require('electron');
    
    for (const sess of sessions) {
      sess.on('will-download', (event, item, webContents) => {
        const id = uuidv4();
        const filename = item.getFilename();
        const totalBytes = item.getTotalBytes();
        const mimeType = item.getMimeType();
        const url = item.getURL();
        
        // Default path for the save dialog
        const defaultSavePath = path.join(app.getPath('downloads'), filename);

        // Use synchronous dialog to prevent focus issues with BrowserView
        // Bring window to front first
        if (!this.mainWindow.isDestroyed()) {
          this.mainWindow.focus();
        }
        
        const result = dialog.showSaveDialogSync(this.mainWindow, {
          defaultPath: defaultSavePath,
          title: 'Save Download As',
          buttonLabel: 'Save',
          properties: ['createDirectory', 'showOverwriteConfirmation'],
        });

        if (!result) {
          item.cancel();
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
        this.notifyDownloadUpdate(download);

        let lastReceivedBytes = 0;
        let lastTime = Date.now();

        item.on('updated', (event, state) => {
          const now = Date.now();
          const timeDiff = (now - lastTime) / 1000;
          const bytesDiff = item.getReceivedBytes() - lastReceivedBytes;

          download.receivedBytes = item.getReceivedBytes();
          download.totalBytes = item.getTotalBytes() || totalBytes;
          download.speed = timeDiff > 0 ? bytesDiff / timeDiff : 0;
          download.state = state === 'interrupted' ? 'interrupted' : 'progressing';

          if (item.isPaused()) {
            download.state = 'paused';
          }

          lastReceivedBytes = item.getReceivedBytes();
          lastTime = now;

          this.notifyDownloadUpdate(download);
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
    return Array.from(this.downloads.values())
      .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
      .map(d => ({
        ...d,
        startTime: d.startTime instanceof Date ? d.startTime : new Date(d.startTime),
        endTime: d.endTime instanceof Date ? d.endTime : (d.endTime ? new Date(d.endTime) : undefined),
      }));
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

  private notifyDownloadUpdate(download: Download): void {
    // Serialize for IPC
    const serialized = {
      ...download,
      startTime: download.startTime instanceof Date ? download.startTime.toISOString() : download.startTime,
      endTime: download.endTime instanceof Date ? download.endTime.toISOString() : download.endTime,
    };
    
    // Broadcast to all windows
    for (const window of this.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send('download-updated', serialized);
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
}

