import { BrowserWindow, BrowserView } from 'electron';
import { DatabaseService } from './database';

interface TabConcentration {
  tabId: string;
  url: string;
  metricId: number;
  startTime: number;
  lastActivityTime: number;
  mouseClicks: number;
  keyPresses: number;
  scrollEvents: number;
  focusSwitches: number;
  activeSeconds: number;
  idleSeconds: number;
}

/**
 * ConcentrationTracker monitors user activity and calculates concentration scores.
 * It tracks:
 * - Mouse clicks
 * - Keyboard activity
 * - Scroll events
 * - Tab focus/blur events
 * - Active vs idle time
 */
export class ConcentrationTracker {
  private db: DatabaseService;
  private currentSessionId: string | null = null;
  private activeTracking: Map<string, TabConcentration> = new Map();
  private checkInterval: NodeJS.Timeout | null = null;
  private readonly IDLE_THRESHOLD = 30000; // 30 seconds of no activity = idle
  private readonly CHECK_INTERVAL = 5000; // Check every 5 seconds

  constructor(db: DatabaseService) {
    this.db = db;
  }

  /**
   * Start tracking concentration for a session
   */
  startSession(sessionId: string): void {
    this.currentSessionId = sessionId;
    this.startCheckInterval();
    console.log('[ConcentrationTracker] Started tracking for session:', sessionId);
  }

  /**
   * Stop tracking for the current session
   */
  endSession(): void {
    // End all active tab tracking
    this.activeTracking.forEach((tracking, tabId) => {
      this.endTabTracking(tabId);
    });
    
    this.stopCheckInterval();
    this.currentSessionId = null;
    console.log('[ConcentrationTracker] Ended session tracking');
  }

  /**
   * Start tracking a specific tab
   */
  startTabTracking(tabId: string, url: string): void {
    if (!this.currentSessionId) return;
    
    // End previous tracking for this tab if exists
    if (this.activeTracking.has(tabId)) {
      this.endTabTracking(tabId);
    }

    const metricId = this.db.startConcentrationTracking(
      this.currentSessionId,
      tabId,
      url
    );

    this.activeTracking.set(tabId, {
      tabId,
      url,
      metricId,
      startTime: Date.now(),
      lastActivityTime: Date.now(),
      mouseClicks: 0,
      keyPresses: 0,
      scrollEvents: 0,
      focusSwitches: 0,
      activeSeconds: 0,
      idleSeconds: 0,
    });

    console.log('[ConcentrationTracker] Started tracking tab:', tabId);
  }

  /**
   * End tracking for a specific tab
   */
  endTabTracking(tabId: string): void {
    const tracking = this.activeTracking.get(tabId);
    if (!tracking) return;

    // Final activity update
    this.flushTabMetrics(tabId);
    
    // Mark as ended in database
    this.db.endConcentrationTracking(tracking.metricId);
    
    this.activeTracking.delete(tabId);
    console.log('[ConcentrationTracker] Ended tracking tab:', tabId);
  }

  /**
   * Record mouse click activity
   */
  recordMouseClick(tabId: string): void {
    const tracking = this.activeTracking.get(tabId);
    if (!tracking) return;

    tracking.mouseClicks++;
    tracking.lastActivityTime = Date.now();
  }

  /**
   * Record keyboard activity
   */
  recordKeyPress(tabId: string): void {
    const tracking = this.activeTracking.get(tabId);
    if (!tracking) return;

    tracking.keyPresses++;
    tracking.lastActivityTime = Date.now();
  }

  /**
   * Record scroll activity
   */
  recordScroll(tabId: string): void {
    const tracking = this.activeTracking.get(tabId);
    if (!tracking) return;

    tracking.scrollEvents++;
    tracking.lastActivityTime = Date.now();
  }

  /**
   * Record when user switches focus away from a tab
   */
  recordFocusSwitch(tabId: string): void {
    const tracking = this.activeTracking.get(tabId);
    if (!tracking) return;

    tracking.focusSwitches++;
  }

  /**
   * Inject activity tracking script into a BrowserView
   */
  injectTrackingScript(view: BrowserView, tabId: string): void {
    const script = `
      (function() {
        if (window.__lockinConcentrationTracker) return;
        window.__lockinConcentrationTracker = true;
        
        const tabId = '${tabId}';
        
        // Throttle function to prevent excessive events
        function throttle(func, limit) {
          let inThrottle;
          return function() {
            if (!inThrottle) {
              func.apply(this, arguments);
              inThrottle = true;
              setTimeout(() => inThrottle = false, limit);
            }
          }
        }
        
        // Track mouse clicks
        document.addEventListener('click', function() {
          console.log('__LOCKIN_ACTIVITY__:click:' + tabId);
        }, true);
        
        // Track keyboard activity (throttled)
        document.addEventListener('keydown', throttle(function() {
          console.log('__LOCKIN_ACTIVITY__:keypress:' + tabId);
        }, 500), true);
        
        // Track scroll (heavily throttled)
        window.addEventListener('scroll', throttle(function() {
          console.log('__LOCKIN_ACTIVITY__:scroll:' + tabId);
        }, 2000), true);
        
        // Track focus/blur
        window.addEventListener('blur', function() {
          console.log('__LOCKIN_ACTIVITY__:blur:' + tabId);
        });
        
        window.addEventListener('focus', function() {
          console.log('__LOCKIN_ACTIVITY__:focus:' + tabId);
        });
        
        console.log('[Lockin] Concentration tracking active for tab:', tabId);
      })();
    `;

    try {
      view.webContents.executeJavaScript(script).catch(() => {});
    } catch (e) {
      // Ignore injection errors
    }
  }

  /**
   * Process activity message from injected script
   */
  processActivityMessage(message: string): void {
    if (!message.startsWith('__LOCKIN_ACTIVITY__:')) return;

    const parts = message.replace('__LOCKIN_ACTIVITY__:', '').split(':');
    if (parts.length !== 2) return;

    const [activityType, tabId] = parts;

    switch (activityType) {
      case 'click':
        this.recordMouseClick(tabId);
        break;
      case 'keypress':
        this.recordKeyPress(tabId);
        break;
      case 'scroll':
        this.recordScroll(tabId);
        break;
      case 'blur':
        this.recordFocusSwitch(tabId);
        break;
    }
  }

  /**
   * Get live concentration stats for UI display
   */
  getLiveStats(tabId: string): {
    concentrationScore: number;
    activeMinutes: number;
    idleMinutes: number;
    activityLevel: 'high' | 'medium' | 'low' | 'idle';
  } | null {
    const tracking = this.activeTracking.get(tabId);
    if (!tracking) return null;

    const now = Date.now();
    const timeSinceActivity = now - tracking.lastActivityTime;
    const totalTime = (tracking.activeSeconds + tracking.idleSeconds) || 1;

    // Calculate current activity level
    let activityLevel: 'high' | 'medium' | 'low' | 'idle' = 'idle';
    if (timeSinceActivity < 5000) {
      activityLevel = 'high';
    } else if (timeSinceActivity < 15000) {
      activityLevel = 'medium';
    } else if (timeSinceActivity < this.IDLE_THRESHOLD) {
      activityLevel = 'low';
    }

    // Calculate running concentration score
    const activeRatio = tracking.activeSeconds / totalTime;
    const activityScore = Math.min(100, 
      (tracking.mouseClicks + tracking.keyPresses + tracking.scrollEvents) / (totalTime / 60) * 10
    );
    const focusPenalty = Math.min(30, tracking.focusSwitches * 5);
    
    const concentrationScore = Math.max(0, Math.min(100,
      (activeRatio * 50) + (activityScore * 0.3) + (20 - focusPenalty)
    ));

    return {
      concentrationScore: Math.round(concentrationScore),
      activeMinutes: Math.round(tracking.activeSeconds / 60),
      idleMinutes: Math.round(tracking.idleSeconds / 60),
      activityLevel,
    };
  }

  /**
   * Get concentration stats for all active tabs
   */
  getAllStats(): Map<string, ReturnType<typeof this.getLiveStats>> {
    const stats = new Map<string, ReturnType<typeof this.getLiveStats>>();
    
    this.activeTracking.forEach((_, tabId) => {
      const stat = this.getLiveStats(tabId);
      if (stat) {
        stats.set(tabId, stat);
      }
    });

    return stats;
  }

  /**
   * Start periodic check for idle time
   */
  private startCheckInterval(): void {
    if (this.checkInterval) return;

    this.checkInterval = setInterval(() => {
      const now = Date.now();

      this.activeTracking.forEach((tracking, tabId) => {
        const timeSinceActivity = now - tracking.lastActivityTime;
        
        if (timeSinceActivity >= this.IDLE_THRESHOLD) {
          // User is idle
          tracking.idleSeconds += this.CHECK_INTERVAL / 1000;
        } else {
          // User is active
          tracking.activeSeconds += this.CHECK_INTERVAL / 1000;
        }

        // Periodically flush to database
        if ((tracking.activeSeconds + tracking.idleSeconds) % 60 < this.CHECK_INTERVAL / 1000) {
          this.flushTabMetrics(tabId);
        }
      });
    }, this.CHECK_INTERVAL);
  }

  /**
   * Stop periodic check
   */
  private stopCheckInterval(): void {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
  }

  /**
   * Flush current metrics to database
   */
  private flushTabMetrics(tabId: string): void {
    const tracking = this.activeTracking.get(tabId);
    if (!tracking) return;

    this.db.updateConcentrationMetrics(tracking.metricId, {
      activeSeconds: Math.round(tracking.activeSeconds),
      idleSeconds: Math.round(tracking.idleSeconds),
      mouseClicks: tracking.mouseClicks,
      keyPresses: tracking.keyPresses,
      scrollEvents: tracking.scrollEvents,
      focusSwitches: tracking.focusSwitches,
    });

    // Reset counters after flush
    tracking.mouseClicks = 0;
    tracking.keyPresses = 0;
    tracking.scrollEvents = 0;
    tracking.focusSwitches = 0;
    tracking.activeSeconds = 0;
    tracking.idleSeconds = 0;
  }

  /**
   * Cleanup when service is destroyed
   */
  destroy(): void {
    this.endSession();
  }
}

