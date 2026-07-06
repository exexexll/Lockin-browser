import { BrowserWindow, app } from 'electron';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';

const execAsync = promisify(exec);

export interface RunningApp {
  name: string;
  bundleId: string;
  icon?: string;
  isAllowed: boolean;
}

export interface FocusLockState {
  isLocked: boolean;
  sessionId: string | null;
  allowedApps: string[]; // Bundle IDs
  hiddenWindows: string[]; // Window IDs or app names that were hidden
  lockedAt: Date | null;
}

interface PersistedState {
  isLocked: boolean;
  sessionId: string | null;
  allowedApps: string[];
  lockedAt: string | null;
}

/**
 * FocusLockService manages the desktop lockdown feature.
 * When enabled:
 * - Hides all windows except Lockin Browser and allowed apps
 * - Prevents switching to other apps
 * - Can only be disabled when the session ends
 * 
 * Edge cases handled:
 * - Multi-window support
 * - Crash recovery (state persistence)
 * - Window close prevention when locked
 * - Graceful deactivation on session end
 */
export class FocusLockService {
  private windows: Map<number, BrowserWindow> = new Map();
  private mainWindowId: number | null = null;
  private state: FocusLockState = {
    isLocked: false,
    sessionId: null,
    allowedApps: [],
    hiddenWindows: [],
    lockedAt: null,
  };
  
  private focusCheckInterval: NodeJS.Timeout | null = null;
  private readonly FOCUS_CHECK_INTERVAL = 1000; // Check every 1000ms (reduced CPU usage)
  private isDestroyed = false;
  private statePath: string;
  private violationCount: number = 0;
  private readonly MAX_VIOLATIONS_BEFORE_ALERT = 5;

  constructor() {
    // Initialize state persistence path
    this.statePath = path.join(app.getPath('userData'), 'focus-lock-state.json');
    
    // Attempt crash recovery
    this.recoverFromCrash();
  }

  /**
   * Attempt to recover state from a crash
   */
  private async recoverFromCrash(): Promise<void> {
    try {
      if (fs.existsSync(this.statePath)) {
        const data = fs.readFileSync(this.statePath, 'utf-8');
        const persisted: PersistedState = JSON.parse(data);
        
        if (persisted.isLocked && persisted.sessionId) {
          console.log('[FocusLock] Recovering from previous state');
          
          // Check if the session is still active (within 24 hours)
          const lockedAt = persisted.lockedAt ? new Date(persisted.lockedAt) : null;
          const hoursSinceLock = lockedAt 
            ? (Date.now() - lockedAt.getTime()) / (1000 * 60 * 60) 
            : 24;
          
          if (hoursSinceLock < 24) {
            // Restore state
            this.state = {
              isLocked: true,
              sessionId: persisted.sessionId,
              allowedApps: persisted.allowedApps || [],
              hiddenWindows: [],
              lockedAt: lockedAt,
            };
            
            // Restart focus monitoring
            this.startFocusMonitoring();
            console.log('[FocusLock] State recovered, monitoring resumed');
          } else {
            // Session too old, clean up
            this.clearPersistedState();
            console.log('[FocusLock] Previous session expired, cleared state');
          }
        } else {
          // No active lock, clean up
          this.clearPersistedState();
        }
      }
    } catch (error) {
      console.error('[FocusLock] Failed to recover state:', error);
      this.clearPersistedState();
    }
  }

  /**
   * Persist current state for crash recovery
   */
  private persistState(): void {
    try {
      const persisted: PersistedState = {
        isLocked: this.state.isLocked,
        sessionId: this.state.sessionId,
        allowedApps: this.state.allowedApps,
        lockedAt: this.state.lockedAt?.toISOString() || null,
      };
      fs.writeFileSync(this.statePath, JSON.stringify(persisted));
    } catch (error) {
      console.error('[FocusLock] Failed to persist state:', error);
    }
  }

  /**
   * Clear persisted state
   */
  private clearPersistedState(): void {
    try {
      if (fs.existsSync(this.statePath)) {
        fs.unlinkSync(this.statePath);
      }
    } catch (error) {
      console.error('[FocusLock] Failed to clear persisted state:', error);
    }
  }

  /**
   * Set the main window for the service
   */
  setMainWindow(window: BrowserWindow): void {
    this.mainWindowId = window.id;
    this.addWindow(window);
  }

  /**
   * Add a window to track
   */
  addWindow(window: BrowserWindow): void {
    // Only add listener if window isn't already tracked
    if (!this.windows.has(window.id)) {
      this.windows.set(window.id, window);
      
      // Clean up when window is closed
      window.once('closed', () => {
        this.windows.delete(window.id);
      });
    }
  }

  /**
   * Remove a window from tracking
   */
  removeWindow(windowId: number): void {
    this.windows.delete(windowId);
  }

  /**
   * Get a live window reference (avoids destroyed window errors)
   */
  private getMainWindow(): BrowserWindow | null {
    if (this.mainWindowId === null) return null;
    const win = this.windows.get(this.mainWindowId);
    if (win && !win.isDestroyed()) {
      return win;
    }
    return null;
  }

  getState(): FocusLockState {
    return { ...this.state };
  }

  isLocked(): boolean {
    return this.state.isLocked;
  }

  /**
   * Cleanup resources when service is destroyed
   */
  destroy(): void {
    this.isDestroyed = true;
    this.stopFocusMonitoring();
    this.windows.clear();
  }

  /**
   * Get list of currently running applications (macOS)
   */
  async getRunningApps(): Promise<RunningApp[]> {
    if (process.platform !== 'darwin') {
      console.log('[FocusLock] Only macOS is supported');
      return [];
    }

    try {
      // Use AppleScript to get running apps
      const script = `
        tell application "System Events"
          set appList to {}
          repeat with proc in (every process whose background only is false)
            set appName to name of proc
            set bundleId to bundle identifier of proc
            if bundleId is not missing value then
              set end of appList to appName & "|" & bundleId
            end if
          end repeat
          return appList
        end tell
      `;
      
      const { stdout } = await execAsync(`osascript -e '${script.replace(/'/g, "'\\''")}'`);
      
      const apps: RunningApp[] = [];
      const appStrings = stdout.trim().split(', ');
      
      for (const appStr of appStrings) {
        const [name, bundleId] = appStr.split('|');
        if (name && bundleId) {
          // Skip Lockin Browser itself and Finder (always needed)
          if (bundleId === 'com.lockin.browser' || bundleId === 'com.apple.finder') {
            continue;
          }
          apps.push({
            name: name.trim(),
            bundleId: bundleId.trim(),
            isAllowed: false,
          });
        }
      }
      
      // Sort alphabetically
      apps.sort((a, b) => a.name.localeCompare(b.name));
      
      return apps;
    } catch (error) {
      console.error('[FocusLock] Failed to get running apps:', error);
      return [];
    }
  }

  /**
   * Activate Focus Lock
   * @param sessionId - The current session ID (required)
   * @param allowedApps - Bundle IDs of apps that should remain visible
   */
  async activate(sessionId: string, allowedApps: string[] = []): Promise<boolean> {
    if (this.state.isLocked) {
      console.log('[FocusLock] Already locked');
      return false;
    }

    if (!sessionId) {
      console.error('[FocusLock] Cannot activate without an active session');
      return false;
    }

    console.log('[FocusLock] Activating with allowed apps:', allowedApps);

    this.state = {
      isLocked: true,
      sessionId,
      allowedApps: [...allowedApps, 'com.apple.finder'], // Always allow Finder
      hiddenWindows: [],
      lockedAt: new Date(),
    };
    
    // Reset violation counter
    this.violationCount = 0;

    // Persist state for crash recovery
    this.persistState();

    // Hide other applications
    await this.hideOtherApps();

    // Start focus monitoring
    this.startFocusMonitoring();

    // Setup window close prevention for all tracked windows
    this.setupWindowCloseHandlers();

    // Bring our window to front
    const mainWin = this.getMainWindow();
    if (mainWin) {
      mainWin.focus();
      mainWin.setAlwaysOnTop(true, 'floating');
      
      // Reset always on top after a moment (to allow interaction)
      setTimeout(() => {
        const win = this.getMainWindow();
        if (win) {
          win.setAlwaysOnTop(false);
        }
      }, 1000);
    }

    // Notify renderer
    this.notifyStateChange();

    return true;
  }

  /**
   * Setup handlers to prevent window close while locked
   */
  private setupWindowCloseHandlers(): void {
    this.windows.forEach((win) => {
      if (win.isDestroyed()) return;
      
      // Store original handler to restore later
      const closeHandler = (e: Electron.Event) => {
        if (this.state.isLocked) {
          e.preventDefault();
          // Notify user they can't close
          this.notifyAllWindows('focus-lock-violation', {
            app: 'Lockin Browser',
            message: 'Cannot close browser while Focus Lock is active. End your session first.',
          });
        }
      };
      
      // Remove any existing handler
      win.removeAllListeners('close');
      win.on('close', closeHandler);
    });
  }

  /**
   * Remove window close prevention handlers
   */
  private removeWindowCloseHandlers(): void {
    this.windows.forEach((win) => {
      if (win.isDestroyed()) return;
      win.removeAllListeners('close');
    });
  }

  /**
   * Deactivate Focus Lock
   * @param force - If true, bypass session check (use for session end)
   */
  async deactivate(force: boolean = false): Promise<boolean> {
    if (!this.state.isLocked) {
      return true;
    }

    if (!force && this.state.sessionId) {
      console.log('[FocusLock] Cannot deactivate during active session');
      return false;
    }

    console.log('[FocusLock] Deactivating');

    // Stop focus monitoring
    this.stopFocusMonitoring();

    // Remove window close prevention
    this.removeWindowCloseHandlers();

    // Restore hidden applications
    await this.restoreHiddenApps();

    this.state = {
      isLocked: false,
      sessionId: null,
      allowedApps: [],
      hiddenWindows: [],
      lockedAt: null,
    };

    // Clear persisted state
    this.clearPersistedState();
    
    // Reset violation counter
    this.violationCount = 0;

    // Notify renderer
    this.notifyStateChange();

    return true;
  }

  /**
   * Called when a session ends - force deactivate
   */
  async onSessionEnd(): Promise<void> {
    console.log('[FocusLock] Session ended, deactivating focus lock...');
    
    // Always try to deactivate, even if state says not locked
    // This handles edge cases where state is inconsistent
      await this.deactivate(true);
    
    // Double-check: clear any persisted state
    this.clearPersistedState();
    
    // Double-check: stop monitoring
    this.stopFocusMonitoring();
    
    // Reset state explicitly
    this.state = {
      isLocked: false,
      sessionId: null,
      allowedApps: [],
      hiddenWindows: [],
      lockedAt: null,
    };
    
    // Notify all windows
    this.notifyStateChange();
    
    console.log('[FocusLock] Focus lock fully deactivated after session end');
  }
  
  /**
   * Force unlock - emergency function to reset everything
   */
  async forceUnlock(): Promise<boolean> {
    console.log('[FocusLock] Force unlock requested');
    
    // Stop all monitoring
    this.stopFocusMonitoring();
    
    // Remove window handlers
    this.removeWindowCloseHandlers();
    
    // Restore hidden apps
    await this.restoreHiddenApps();
    
    // Clear all state
    this.state = {
      isLocked: false,
      sessionId: null,
      allowedApps: [],
      hiddenWindows: [],
      lockedAt: null,
    };
    
    // Clear persisted state
    this.clearPersistedState();
    
    // Reset violation counter
    this.violationCount = 0;
    
    // Notify renderer
    this.notifyStateChange();
    
    console.log('[FocusLock] Force unlock complete');
    return true;
  }

  /**
   * Hide all applications except Lockin Browser and allowed apps
   */
  private async hideOtherApps(): Promise<void> {
    if (process.platform !== 'darwin') return;

    try {
      const allowedBundleIds = ['com.lockin.browser', ...this.state.allowedApps];
      
      // Get all running apps and hide those not in allowed list
      const script = `
        tell application "System Events"
          set hiddenApps to {}
          repeat with proc in (every process whose background only is false)
            set bundleId to bundle identifier of proc
            if bundleId is not missing value then
              set shouldHide to true
              repeat with allowedId in {${allowedBundleIds.map(id => `"${id}"`).join(', ')}}
                if bundleId is equal to allowedId then
                  set shouldHide to false
                  exit repeat
                end if
              end repeat
              if shouldHide then
                set visible of proc to false
                set end of hiddenApps to name of proc
              end if
            end if
          end repeat
          return hiddenApps
        end tell
      `;
      
      const { stdout } = await execAsync(`osascript -e '${script.replace(/'/g, "'\\''")}'`);
      this.state.hiddenWindows = stdout.trim().split(', ').filter(Boolean);
      
      console.log('[FocusLock] Hidden apps:', this.state.hiddenWindows);
    } catch (error) {
      console.error('[FocusLock] Failed to hide apps:', error);
    }
  }

  /**
   * Restore all hidden applications
   */
  private async restoreHiddenApps(): Promise<void> {
    if (process.platform !== 'darwin') return;

    try {
      // Show all previously hidden apps
      const script = `
        tell application "System Events"
          repeat with proc in (every process whose background only is false)
            set visible of proc to true
          end repeat
        end tell
      `;
      
      await execAsync(`osascript -e '${script}'`);
      console.log('[FocusLock] Restored all hidden apps');
    } catch (error) {
      console.error('[FocusLock] Failed to restore apps:', error);
    }
  }

  /**
   * Start monitoring focus to prevent switching to other apps
   */
  private startFocusMonitoring(): void {
    if (this.focusCheckInterval || this.isDestroyed) return;

    this.focusCheckInterval = setInterval(async () => {
      if (this.isDestroyed || !this.state.isLocked) {
        this.stopFocusMonitoring();
        return;
      }

      await this.enforceFocus();
    }, this.FOCUS_CHECK_INTERVAL);
  }

  /**
   * Stop focus monitoring
   */
  private stopFocusMonitoring(): void {
    if (this.focusCheckInterval) {
      clearInterval(this.focusCheckInterval);
      this.focusCheckInterval = null;
    }
  }

  /**
   * Safely escape a string for use in AppleScript
   */
  private escapeAppleScript(str: string): string {
    // Escape backslashes and quotes for AppleScript
    return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  /**
   * Enforce focus - if user switched to non-allowed app, switch back
   */
  private async enforceFocus(): Promise<void> {
    if (process.platform !== 'darwin' || this.isDestroyed) return;

    try {
      const allowedBundleIds = ['com.lockin.browser', ...this.state.allowedApps];
      
      // Check current frontmost app
      const { stdout } = await execAsync(
        `osascript -e 'tell application "System Events" to get bundle identifier of first process whose frontmost is true'`
      );
      
      const currentApp = stdout.trim();
      
      // Skip if it's an allowed app
      if (allowedBundleIds.includes(currentApp)) {
        return;
      }
      
      console.log('[FocusLock] Unauthorized app focused:', currentApp);
      
      // Hide the unauthorized app using safe escaping
      const safeAppId = this.escapeAppleScript(currentApp);
      await execAsync(
        `osascript -e 'tell application "System Events" to set visible of (first process whose bundle identifier is "${safeAppId}") to false'`
      ).catch(() => {});
      
      // Bring Lockin Browser to front
      const mainWin = this.getMainWindow();
      if (mainWin) {
        mainWin.focus();
        mainWin.show();
      }
      
      // Notify all windows about the violation
      this.notifyAllWindows('focus-lock-violation', {
        app: currentApp,
        message: 'Focus Lock is active. Complete your session to access other apps.',
      });
    } catch (error) {
      // Ignore errors - app might not respond
    }
  }

  /**
   * Notify all windows of an event
   */
  private notifyAllWindows(channel: string, data: any): void {
    this.windows.forEach((win) => {
      if (!win.isDestroyed()) {
        try {
          win.webContents.send(channel, data);
        } catch (error) {
          // Window might be destroyed between check and send
        }
      }
    });
  }

  /**
   * Notify renderer of state changes
   */
  private notifyStateChange(): void {
    this.notifyAllWindows('focus-lock-state-changed', this.getState());
  }

  /**
   * Check if a specific session is locked
   */
  isSessionLocked(sessionId: string): boolean {
    return this.state.isLocked && this.state.sessionId === sessionId;
  }

  /**
   * Get time remaining (if session has time limit)
   */
  getLockedDuration(): number {
    if (!this.state.lockedAt) return 0;
    return Date.now() - this.state.lockedAt.getTime();
  }
}

