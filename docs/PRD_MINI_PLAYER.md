# PRD: Mini Player with Tab Management

**Version:** 2.0  
**Date:** January 2026  
**Priority:** P0 - Complete First  

---

## Executive Summary

A floating mini-window system that allows users to view any web content (video, articles, references) in a persistent, always-on-top window while browsing other tabs. Integrates with the existing vibrancy color system and includes its own mini-tab management.

---

## 1. Core Concept

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ MAIN BROWSER WINDOW                                                          │
│ ┌─────────┬──────────────────────────────────────────────────────────────┐  │
│ │ SIDEBAR │  MAIN CONTENT AREA                                           │  │
│ │         │                                                              │  │
│ │  Tabs   │   Any webpage being browsed                                 │  │
│ │   │     │                                                              │  │
│ │   │     │                                                              │  │
│ │   ▼     │                                         ┌──────────────────┐ │  │
│ │         │                                         │ MINI PLAYER      │ │  │
│ │         │                                         │ ┌──────────────┐ │ │  │
│ │         │                                         │ │ [Tab1][Tab2] │ │ │  │
│ │         │                                         │ ├──────────────┤ │ │  │
│ │         │                                         │ │              │ │ │  │
│ │         │                                         │ │  Web Content │ │ │  │
│ │         │                                         │ │   (Video/    │ │ │  │
│ │         │                                         │ │    Page)     │ │ │  │
│ │         │                                         │ │              │ │ │  │
│ │         │                                         │ └──────────────┘ │ │  │
│ │         │                                         │ ▔▔▔▔▔▔▔▔▔▔▔▔▔▔ │ │  │
│ │         │                                         │ Vibrancy Border  │ │  │
│ └─────────┴─────────────────────────────────────────┴──────────────────┴─┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. User Stories

```
US-1: As a user, I want to right-click any tab and select "Open in Mini Player" 
      so I can watch/reference it while browsing other tabs.

US-2: As a user, I want the Mini Player to have its own tab bar 
      so I can switch between multiple mini-tabs without closing them.

US-3: As a user, I want the Mini Player border to match the vibrancy color 
      of the currently playing music for a cohesive aesthetic.

US-4: As a user, I want to resize the Mini Player by dragging corners/edges 
      to fit my workflow.

US-5: As a user, I want to drag the Mini Player anywhere on my screen 
      including outside the main browser window.

US-6: As a user, I want the Mini Player to ALWAYS stay on top 
      so it's never covered by browser content or other windows.

US-7: As a user, I want to quickly expand the Mini Player to a larger size 
      or collapse it to a minimal view.

US-8: As a user, I want to double-click the Mini Player to return 
      its content to a regular tab.
```

---

## 3. Technical Architecture

### 3.1 System Overview

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ MAIN PROCESS                                                                 │
│                                                                              │
│  ┌─────────────────────┐     ┌─────────────────────────────────────────┐   │
│  │   TabManager        │     │   MiniPlayerService                      │   │
│  │   (existing)        │────▶│   - Manages mini player window          │   │
│  │                     │     │   - Maintains mini-tab list             │   │
│  │   Right-click       │     │   - Syncs vibrancy colors               │   │
│  │   context menu      │     │   - Handles resize/drag                 │   │
│  └─────────────────────┘     │   - Manages BrowserViews for content    │   │
│                              └─────────────────────────────────────────┘   │
│                                              │                              │
│                                              │ IPC                          │
│                                              ▼                              │
│  ┌───────────────────────────────────────────────────────────────────────┐ │
│  │   MiniPlayerWindow (BrowserWindow - frameless, alwaysOnTop)           │ │
│  │   ┌─────────────────────────────────────────────────────────────────┐ │ │
│  │   │ Mini Tab Bar (HTML rendered in BrowserView)                     │ │ │
│  │   │ [Tab 1] [Tab 2] [Tab 3]  [+]                          [−][□][×] │ │ │
│  │   ├─────────────────────────────────────────────────────────────────┤ │ │
│  │   │                                                                 │ │ │
│  │   │   Content BrowserView                                           │ │ │
│  │   │   (Shows active mini-tab's webpage)                            │ │ │
│  │   │                                                                 │ │ │
│  │   └─────────────────────────────────────────────────────────────────┘ │ │
│  │   ▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔ │ │
│  │   Vibrancy Glow Border (CSS gradient from MusicVisualizerService)   │ │
│  └───────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘

RENDERER PROCESS (Main Window)
┌─────────────────────────────────────────────────────────────────────────────┐
│  MusicVisualizerService ──────▶ IPC: 'vibrancy:colors-changed'             │
│                                              │                              │
│                                              ▼                              │
│                               MiniPlayerService updates border glow         │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 3.2 Data Model

```typescript
// src/main/types/mini-player.ts

interface MiniTab {
  id: string;
  url: string;
  title: string;
  favicon: string;
  isActive: boolean;
  sourceTabId: string | null; // Original tab this came from
  view: BrowserView;
}

interface MiniPlayerState {
  isVisible: boolean;
  position: { x: number; y: number };
  size: { width: number; height: number };
  sizeMode: 'normal' | 'minimized' | 'expanded';
  tabs: MiniTab[];
  activeTabId: string | null;
  vibrancyColor: string; // Current vibrancy color for border
  isPinned: boolean; // Always on top of ALL windows (not just browser)
}

interface MiniPlayerConfig {
  defaultSize: { width: number; height: number };
  minSize: { width: number; height: number };
  maxSize: { width: number; height: number };
  expandedSize: { width: number; height: number };
  minimizedSize: { width: number; height: number };
  cornerRadius: number;
  borderWidth: number;
}

const DEFAULT_CONFIG: MiniPlayerConfig = {
  defaultSize: { width: 480, height: 320 },
  minSize: { width: 320, height: 200 },
  maxSize: { width: 1200, height: 900 },
  expandedSize: { width: 800, height: 600 },
  minimizedSize: { width: 320, height: 48 }, // Just tab bar
  cornerRadius: 12,
  borderWidth: 3
};
```

---

## 4. Implementation Plan

### 4.1 File Structure

```
src/main/services/mini-player/
├── index.ts                    # Exports
├── mini-player-service.ts      # Core service (window management)
├── mini-tab-manager.ts         # Mini tab CRUD operations
├── mini-player-window.ts       # BrowserWindow creation & styling
├── vibrancy-sync.ts            # Vibrancy color integration
└── preferences.ts              # Position/size persistence

src/renderer/components/MiniPlayer/
├── MiniPlayerUI.tsx            # Tab bar UI (rendered in mini window)
├── MiniTabItem.tsx             # Individual tab component
└── MiniPlayer.css              # Styles including vibrancy glow
```

### 4.2 Core Service Implementation

```typescript
// src/main/services/mini-player/mini-player-service.ts

import { BrowserWindow, BrowserView, screen, ipcMain, app } from 'electron';
import { EventEmitter } from 'events';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { MiniTab, MiniPlayerState, MiniPlayerConfig, DEFAULT_CONFIG } from '../../types/mini-player';
import { DatabaseService } from '../database';

export class MiniPlayerService extends EventEmitter {
  private window: BrowserWindow | null = null;
  private uiView: BrowserView | null = null; // Tab bar UI
  private contentView: BrowserView | null = null; // Active tab content
  private tabs: Map<string, MiniTab> = new Map();
  private activeTabId: string | null = null;
  private config: MiniPlayerConfig = DEFAULT_CONFIG;
  private state: MiniPlayerState;
  private mainWindow: BrowserWindow;
  private db: DatabaseService;
  private vibrancyColor: string = '#6366f1'; // Default indigo

  constructor(mainWindow: BrowserWindow, db: DatabaseService) {
    super();
    this.mainWindow = mainWindow;
    this.db = db;
    this.state = this.loadState();
    this.setupIPC();
    this.setupVibrancyListener();
  }

  private setupIPC(): void {
    // Open URL in mini player
    ipcMain.handle('mini-player:open', (_, data: { url: string; title?: string; sourceTabId?: string }) => {
      return this.openInMiniPlayer(data);
    });

    // Close mini player
    ipcMain.handle('mini-player:close', () => this.close());

    // Mini tab operations
    ipcMain.handle('mini-player:add-tab', (_, url: string) => this.addTab(url));
    ipcMain.handle('mini-player:close-tab', (_, tabId: string) => this.closeTab(tabId));
    ipcMain.handle('mini-player:switch-tab', (_, tabId: string) => this.switchTab(tabId));
    ipcMain.handle('mini-player:get-tabs', () => this.getTabsForRenderer());

    // Window controls
    ipcMain.handle('mini-player:toggle-size', () => this.toggleSize());
    ipcMain.handle('mini-player:minimize', () => this.minimize());
    ipcMain.handle('mini-player:expand', () => this.expand());
    ipcMain.handle('mini-player:restore-to-tab', (_, tabId?: string) => this.restoreToTab(tabId));
    
    // Position/size
    ipcMain.handle('mini-player:set-position', (_, pos: { x: number; y: number }) => this.setPosition(pos));
    ipcMain.handle('mini-player:set-size', (_, size: { width: number; height: number }) => this.setSize(size));
    ipcMain.handle('mini-player:get-state', () => this.getState());
  }

  private setupVibrancyListener(): void {
    // Listen for vibrancy color changes from MusicVisualizerService
    ipcMain.on('vibrancy:colors-changed', (_, colors: { vibrant: string; darkVibrant: string }) => {
      this.vibrancyColor = colors.vibrant;
      this.updateVibrancyBorder();
    });
  }

  // ==================== WINDOW MANAGEMENT ====================

  private async createWindow(): Promise<void> {
    if (this.window) return;

    const { position, size } = this.state;
    const display = screen.getPrimaryDisplay();
    const workArea = display.workAreaSize;

    // Calculate initial position (bottom-right by default)
    const x = position.x >= 0 ? position.x : workArea.width - size.width - 20;
    const y = position.y >= 0 ? position.y : workArea.height - size.height - 20;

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
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: false,
      resizable: true,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      hasShadow: true,
      roundedCorners: true,
      vibrancy: 'under-window', // macOS vibrancy
      visualEffectState: 'active',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, '../../preload.js')
      }
    });

    // Keep on top of everything including full-screen apps
    this.window.setAlwaysOnTop(true, 'screen-saver');
    this.window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

    // Create UI view for tab bar
    this.uiView = new BrowserView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, '../../preload.js')
      }
    });

    this.window.addBrowserView(this.uiView);
    this.uiView.setBounds({ x: 0, y: 0, width: size.width, height: 48 });
    this.uiView.setAutoResize({ width: true, height: false });

    // Load mini player UI
    if (app.isPackaged) {
      this.uiView.webContents.loadFile(path.join(__dirname, '../renderer/mini-player.html'));
    } else {
      this.uiView.webContents.loadURL('http://localhost:5173/mini-player.html');
    }

    // Apply initial vibrancy border
    this.updateVibrancyBorder();

    // Window events
    this.window.on('moved', () => this.savePosition());
    this.window.on('resized', () => {
      this.saveSize();
      this.updateViewBounds();
    });
    this.window.on('closed', () => {
      this.window = null;
      this.uiView = null;
      this.contentView = null;
      this.tabs.clear();
      this.activeTabId = null;
    });

    this.state.isVisible = true;
  }

  private updateViewBounds(): void {
    if (!this.window) return;
    const [width, height] = this.window.getSize();
    const tabBarHeight = 48;
    const borderWidth = this.config.borderWidth;

    // UI view (tab bar)
    if (this.uiView) {
      this.uiView.setBounds({
        x: borderWidth,
        y: borderWidth,
        width: width - borderWidth * 2,
        height: tabBarHeight
      });
    }

    // Content view
    if (this.contentView) {
      this.contentView.setBounds({
        x: borderWidth,
        y: tabBarHeight + borderWidth,
        width: width - borderWidth * 2,
        height: height - tabBarHeight - borderWidth * 2
      });
    }
  }

  private updateVibrancyBorder(): void {
    if (!this.window) return;

    // Inject CSS for vibrancy glow border
    const css = `
      body {
        margin: 0;
        padding: 0;
        background: transparent;
        border-radius: ${this.config.cornerRadius}px;
        overflow: hidden;
      }
      
      body::before {
        content: '';
        position: fixed;
        inset: 0;
        border-radius: ${this.config.cornerRadius}px;
        padding: ${this.config.borderWidth}px;
        background: linear-gradient(
          135deg,
          ${this.vibrancyColor} 0%,
          ${this.vibrancyColor}88 50%,
          ${this.vibrancyColor}44 100%
        );
        -webkit-mask: 
          linear-gradient(#fff 0 0) content-box, 
          linear-gradient(#fff 0 0);
        -webkit-mask-composite: xor;
        mask-composite: exclude;
        pointer-events: none;
        z-index: 999999;
        animation: vibrancy-pulse 3s ease-in-out infinite;
      }
      
      @keyframes vibrancy-pulse {
        0%, 100% { opacity: 0.8; }
        50% { opacity: 1; }
      }
    `;

    // Apply to window's web contents (background)
    this.window.webContents.insertCSS(css);
  }

  // ==================== TAB MANAGEMENT ====================

  async openInMiniPlayer(data: { url: string; title?: string; sourceTabId?: string }): Promise<string> {
    if (!this.window) {
      await this.createWindow();
    }

    // Check if URL already open
    for (const [id, tab] of this.tabs) {
      if (tab.url === data.url) {
        this.switchTab(id);
        return id;
      }
    }

    // Create new mini tab
    const tabId = uuidv4();
    const view = new BrowserView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true
      }
    });

    const tab: MiniTab = {
      id: tabId,
      url: data.url,
      title: data.title || 'Loading...',
      favicon: '',
      isActive: true,
      sourceTabId: data.sourceTabId || null,
      view
    };

    // Setup view events
    view.webContents.on('page-title-updated', (_, title) => {
      tab.title = title;
      this.notifyTabsChanged();
    });

    view.webContents.on('page-favicon-updated', (_, favicons) => {
      if (favicons.length > 0) {
        tab.favicon = favicons[0];
        this.notifyTabsChanged();
      }
    });

    // Load URL
    view.webContents.loadURL(data.url);

    // Store and switch
    this.tabs.set(tabId, tab);
    this.switchTab(tabId);

    // Notify UI
    this.notifyTabsChanged();

    // Show window
    this.window?.show();
    this.window?.focus();

    return tabId;
  }

  private switchTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab || !this.window) return;

    // Deactivate all tabs
    for (const t of this.tabs.values()) {
      t.isActive = false;
    }
    tab.isActive = true;
    this.activeTabId = tabId;

    // Remove current content view
    if (this.contentView) {
      this.window.removeBrowserView(this.contentView);
    }

    // Add new content view
    this.contentView = tab.view;
    this.window.addBrowserView(this.contentView);
    this.updateViewBounds();

    this.notifyTabsChanged();
  }

  private closeTab(tabId: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) return;

    // Destroy view
    (tab.view.webContents as any).destroy?.();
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

  private addTab(url: string): string {
    return this.openInMiniPlayer({ url });
  }

  private getTabsForRenderer(): Array<{ id: string; title: string; favicon: string; isActive: boolean }> {
    return Array.from(this.tabs.values()).map(tab => ({
      id: tab.id,
      title: tab.title,
      favicon: tab.favicon,
      isActive: tab.isActive
    }));
  }

  private notifyTabsChanged(): void {
    if (this.uiView) {
      this.uiView.webContents.send('mini-player:tabs-updated', this.getTabsForRenderer());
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
        this.minimize();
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
    this.updateViewBounds();
    this.saveState();
  }

  private minimize(): void {
    if (!this.window) return;
    const { minimizedSize } = this.config;
    this.window.setSize(minimizedSize.width, minimizedSize.height);
    this.state.sizeMode = 'minimized';

    // Hide content view in minimized mode
    if (this.contentView) {
      this.window.removeBrowserView(this.contentView);
    }

    this.saveState();
  }

  private restoreNormal(): void {
    if (!this.window) return;
    const { defaultSize } = this.config;
    this.window.setSize(defaultSize.width, defaultSize.height);
    this.state.sizeMode = 'normal';

    // Restore content view
    if (this.contentView) {
      this.window.addBrowserView(this.contentView);
    }
    this.updateViewBounds();
    this.saveState();
  }

  // ==================== RESTORE TO MAIN TAB ====================

  async restoreToTab(tabId?: string): Promise<void> {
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
    if (this.window) {
      // Destroy all views
      for (const tab of this.tabs.values()) {
        (tab.view.webContents as any).destroy?.();
      }
      this.tabs.clear();
      this.window.close();
      this.state.isVisible = false;
    }
  }

  private setPosition(pos: { x: number; y: number }): void {
    if (this.window) {
      this.window.setPosition(pos.x, pos.y);
      this.state.position = pos;
      this.saveState();
    }
  }

  private setSize(size: { width: number; height: number }): void {
    if (this.window) {
      this.window.setSize(size.width, size.height);
      this.state.size = size;
      this.state.sizeMode = 'normal';
      this.updateViewBounds();
      this.saveState();
    }
  }

  private savePosition(): void {
    if (!this.window) return;
    const [x, y] = this.window.getPosition();
    this.state.position = { x, y };
    this.saveState();
  }

  private saveSize(): void {
    if (!this.window) return;
    const [width, height] = this.window.getSize();
    this.state.size = { width, height };
    this.saveState();
  }

  // ==================== PERSISTENCE ====================

  private loadState(): MiniPlayerState {
    try {
      const saved = this.db.get('mini_player_state');
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.error('[MiniPlayer] Failed to load state:', e);
    }

    return {
      isVisible: false,
      position: { x: -1, y: -1 },
      size: this.config.defaultSize,
      sizeMode: 'normal',
      tabs: [],
      activeTabId: null,
      vibrancyColor: '#6366f1',
      isPinned: true
    };
  }

  private saveState(): void {
    try {
      const stateToSave = {
        ...this.state,
        tabs: [], // Don't persist tabs, just window state
        activeTabId: null
      };
      this.db.set('mini_player_state', JSON.stringify(stateToSave));
    } catch (e) {
      console.error('[MiniPlayer] Failed to save state:', e);
    }
  }

  private getState(): MiniPlayerState {
    return {
      ...this.state,
      tabs: this.getTabsForRenderer() as any,
      vibrancyColor: this.vibrancyColor
    };
  }

  // ==================== PUBLIC API ====================

  isVisible(): boolean {
    return this.window !== null && this.state.isVisible;
  }

  show(): void {
    this.window?.show();
  }

  hide(): void {
    this.window?.hide();
  }

  setVibrancyColor(color: string): void {
    this.vibrancyColor = color;
    this.updateVibrancyBorder();
  }
}
```

### 4.3 Integration with TabManager (Context Menu)

```typescript
// Add to tab-manager.ts - showContextMenu method

private showContextMenu(tabId: string): void {
  const tab = this.tabs.get(tabId);
  if (!tab) return;

  const menu = Menu.buildFromTemplate([
    {
      label: 'Open in Mini Player',
      icon: nativeImage.createFromPath(path.join(__dirname, '../assets/mini-player-icon.png')),
      click: () => {
        this.mainWindow.webContents.send('mini-player:open', {
          url: tab.url,
          title: tab.title,
          sourceTabId: tabId
        });
      }
    },
    { type: 'separator' },
    // ... existing menu items ...
  ]);

  menu.popup();
}
```

### 4.4 Mini Player Tab Bar UI

```tsx
// src/renderer/components/MiniPlayer/MiniPlayerUI.tsx

import React, { useState, useEffect } from 'react';
import './MiniPlayer.css';

interface MiniTabData {
  id: string;
  title: string;
  favicon: string;
  isActive: boolean;
}

export const MiniPlayerUI: React.FC = () => {
  const [tabs, setTabs] = useState<MiniTabData[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    // Listen for tab updates
    window.electronAPI?.onMiniPlayerTabsUpdated?.((newTabs: MiniTabData[]) => {
      setTabs(newTabs);
    });

    // Initial load
    window.electronAPI?.getMiniPlayerTabs?.().then(setTabs);
  }, []);

  const handleTabClick = (tabId: string) => {
    window.electronAPI?.miniPlayerSwitchTab?.(tabId);
  };

  const handleTabClose = (e: React.MouseEvent, tabId: string) => {
    e.stopPropagation();
    window.electronAPI?.miniPlayerCloseTab?.(tabId);
  };

  const handleDoubleClick = (tabId: string) => {
    window.electronAPI?.miniPlayerRestoreToTab?.(tabId);
  };

  const handleMinimize = () => {
    window.electronAPI?.miniPlayerMinimize?.();
  };

  const handleExpand = () => {
    window.electronAPI?.miniPlayerExpand?.();
  };

  const handleClose = () => {
    window.electronAPI?.miniPlayerClose?.();
  };

  // Drag handling for window movement
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      setIsDragging(true);
      window.electronAPI?.startWindowDrag?.();
    }
  };

  return (
    <div 
      className="mini-player-ui"
      onMouseDown={handleMouseDown}
    >
      <div className="mini-tabs-container">
        {tabs.map(tab => (
          <div
            key={tab.id}
            className={`mini-tab ${tab.isActive ? 'active' : ''}`}
            onClick={() => handleTabClick(tab.id)}
            onDoubleClick={() => handleDoubleClick(tab.id)}
            title={tab.title}
          >
            {tab.favicon && (
              <img src={tab.favicon} alt="" className="mini-tab-favicon" />
            )}
            <span className="mini-tab-title">{tab.title}</span>
            <button
              className="mini-tab-close"
              onClick={(e) => handleTabClose(e, tab.id)}
            >
              ×
            </button>
          </div>
        ))}
      </div>

      <div className="mini-controls">
        <button onClick={handleMinimize} title="Minimize">−</button>
        <button onClick={handleExpand} title="Expand">□</button>
        <button onClick={handleClose} title="Close">×</button>
      </div>
    </div>
  );
};
```

### 4.5 Styles with Vibrancy

```css
/* src/renderer/components/MiniPlayer/MiniPlayer.css */

.mini-player-ui {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 48px;
  padding: 0 8px;
  background: rgba(30, 30, 30, 0.95);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  user-select: none;
  -webkit-app-region: drag;
}

.mini-tabs-container {
  display: flex;
  gap: 4px;
  flex: 1;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-app-region: no-drag;
}

.mini-tabs-container::-webkit-scrollbar {
  height: 3px;
}

.mini-tabs-container::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.2);
  border-radius: 3px;
}

.mini-tab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 6px;
  cursor: pointer;
  min-width: 80px;
  max-width: 150px;
  transition: all 0.15s ease;
}

.mini-tab:hover {
  background: rgba(255, 255, 255, 0.1);
}

.mini-tab.active {
  background: var(--vibrancy-color, rgba(99, 102, 241, 0.3));
  box-shadow: 0 0 10px var(--vibrancy-color-glow, rgba(99, 102, 241, 0.5));
}

.mini-tab-favicon {
  width: 16px;
  height: 16px;
  border-radius: 3px;
  flex-shrink: 0;
}

.mini-tab-title {
  flex: 1;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.9);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mini-tab-close {
  width: 18px;
  height: 18px;
  border: none;
  background: transparent;
  color: rgba(255, 255, 255, 0.5);
  cursor: pointer;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  opacity: 0;
  transition: all 0.15s ease;
}

.mini-tab:hover .mini-tab-close {
  opacity: 1;
}

.mini-tab-close:hover {
  background: rgba(255, 255, 255, 0.2);
  color: white;
}

.mini-controls {
  display: flex;
  gap: 4px;
  -webkit-app-region: no-drag;
}

.mini-controls button {
  width: 28px;
  height: 28px;
  border: none;
  background: rgba(255, 255, 255, 0.1);
  color: rgba(255, 255, 255, 0.8);
  cursor: pointer;
  border-radius: 6px;
  font-size: 14px;
  transition: all 0.15s ease;
}

.mini-controls button:hover {
  background: rgba(255, 255, 255, 0.2);
  color: white;
}

.mini-controls button:last-child:hover {
  background: rgba(239, 68, 68, 0.8);
}

/* Vibrancy glow animation */
@keyframes vibrancy-pulse {
  0%, 100% {
    box-shadow: 
      0 0 20px var(--vibrancy-color-glow, rgba(99, 102, 241, 0.3)),
      inset 0 0 20px rgba(255, 255, 255, 0.05);
  }
  50% {
    box-shadow: 
      0 0 30px var(--vibrancy-color-glow, rgba(99, 102, 241, 0.5)),
      inset 0 0 30px rgba(255, 255, 255, 0.1);
  }
}

/* Size mode transitions */
.mini-player-window {
  transition: width 0.3s ease, height 0.3s ease;
}

.mini-player-window.minimized .mini-tabs-container {
  justify-content: center;
}

.mini-player-window.minimized .mini-tab-title {
  display: none;
}

.mini-player-window.minimized .mini-tab {
  min-width: auto;
  padding: 6px 8px;
}
```

---

## 5. Context Menu Integration

```typescript
// Add "Open in Mini Player" to existing context menu in TabBar.tsx

const contextMenuItems = [
  {
    label: 'Open in Mini Player',
    icon: '🎬',
    action: 'open-mini-player'
  },
  { type: 'separator' },
  // ... existing items
];

// Handle action
const handleContextAction = (action: string, tabId: string) => {
  switch (action) {
    case 'open-mini-player':
      window.lockin?.openInMiniPlayer?.(tabId);
      break;
    // ... other cases
  }
};
```

---

## 6. Edge Cases & Error Handling

| Edge Case | Handling |
|-----------|----------|
| **Mini Player dragged off-screen** | Snap back to nearest visible edge |
| **Source tab closed** | Keep mini tab open (sourceTabId becomes null) |
| **DRM content** | Show in mini player (full Chromium, should work) |
| **Audio from mini player** | Integrate with MusicVisualizerService |
| **Window resize below minimum** | Enforce min size (320x200) |
| **Many mini tabs** | Horizontal scroll in tab bar |
| **Mini player already has URL** | Switch to existing tab instead of duplicating |
| **Main window closed** | Close mini player |
| **Main window minimized** | Keep mini player visible |
| **Full-screen app running** | Keep on top (setAlwaysOnTop 'screen-saver') |
| **Multiple monitors** | Remember position per monitor |
| **Double-click restore** | Create new tab in main window, close mini tab |
| **Vibrancy color not available** | Use default indigo (#6366f1) |
| **Page navigation in mini tab** | Update title/favicon dynamically |

---

## 7. Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Cmd/Ctrl + Shift + M` | Toggle mini player visibility |
| `Cmd/Ctrl + W` (in mini player) | Close active mini tab |
| `Cmd/Ctrl + Tab` (in mini player) | Switch mini tab |
| `Escape` (in mini player) | Restore to main tab |

---

## 8. Implementation Timeline

| Day | Task |
|-----|------|
| **Day 1** | Create MiniPlayerService skeleton, BrowserWindow setup |
| **Day 2** | Mini tab management (add, close, switch) |
| **Day 3** | UI view (tab bar), styling |
| **Day 4** | Vibrancy border integration, color sync |
| **Day 5** | Context menu integration, IPC handlers |
| **Day 6** | Resize/drag, position persistence |
| **Day 7** | Edge cases, testing, polish |

**Total: 7 days**

---

## 9. Success Metrics

| Metric | Target |
|--------|--------|
| Mini player opens in < 300ms | ✓ |
| Zero content overlap with main window | ✓ |
| Vibrancy color updates in < 100ms | ✓ |
| No memory leaks on tab close | ✓ |
| Position/size persists across restarts | ✓ |

