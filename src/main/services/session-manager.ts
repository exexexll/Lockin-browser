import { v4 as uuidv4 } from 'uuid';
import { EventEmitter } from 'events';
import { DatabaseService } from './database';
import { app, Notification } from 'electron';
import * as path from 'path';
import * as fs from 'fs';

// Reference file with optional summary (from AI extraction)
export interface SessionFile {
  name: string;
  path: string;
  summary?: string; // AI-generated summary of the file content
}

export interface Session {
  id: string;
  profileId: string | null;
  goal: string;
  context: string;
  files: SessionFile[]; // Now includes file summaries
  startedAt: Date;
  endedAt: Date | null;
  summary: string | null;
  focusScore: number | null;
  totalPages: number;
  focusedPages: number;
  distractions: number;
  keyInsights: string[];
  improvements: string[];
  visits?: any[];
  // New fields for enhanced session management
  isPaused?: boolean;
  pausedAt?: Date | null;
  totalPausedTime?: number; // in seconds
  targetDuration?: number | null; // in minutes (for timed sessions)
  breaksTaken?: number;
}

export interface SessionDetails extends Session {
  visits: {
    id: number;
    url: string;
    title: string;
    visitedAt: Date;
    isFocused: boolean;
    duration: number;
  }[];
  distractionsList: {
    id: number;
    url: string;
    reason: string;
    detectedAt: Date;
  }[];
  topDomains: {
    domain: string;
    visits: number;
    focused: number;
  }[];
  timeline: {
    time: Date;
    type: 'visit' | 'distraction';
    url: string;
    title?: string;
    reason?: string;
  }[];
}

// Session state persistence for crash recovery
interface PersistedSessionState {
  sessionId: string | null;
  isPaused: boolean;
  pausedAt: string | null;
  totalPausedTime: number;
  lastActivityAt: string;
  breakReminders: boolean;
  nextBreakAt: string | null;
}

// Break reminder intervals (in minutes)
const BREAK_INTERVALS = {
  SHORT: 25,  // Pomodoro-style
  MEDIUM: 45, // Standard focus block
  LONG: 90,   // Deep work session
};

export class SessionManager extends EventEmitter {
  private db: DatabaseService;
  private currentSessionId: string | null = null;
  private lastVisitTime: Map<string, number> = new Map();
  
  // Enhanced state management
  private isPaused: boolean = false;
  private pausedAt: Date | null = null;
  private totalPausedTime: number = 0;
  private breakReminderTimer: NodeJS.Timeout | null = null;
  private breakRemindersEnabled: boolean = true;
  private lastActivityAt: Date = new Date();
  private statePath: string;
  private autoSaveInterval: NodeJS.Timeout | null = null;

  constructor(db: DatabaseService) {
    super();
    this.db = db;
    this.statePath = path.join(app.getPath('userData'), 'session-state.json');
    
    // Attempt crash recovery
    this.recoverFromCrash();
    
    // Resume any active sessions
    const activeSessions = this.db.getActiveSessions();
    if (activeSessions.length > 0) {
      this.currentSessionId = activeSessions[0].id;
      this.startBreakReminders();
      this.startAutoSave();
    }
  }

  /**
   * Recover session state from a crash
   */
  private recoverFromCrash(): void {
    try {
      if (fs.existsSync(this.statePath)) {
        const stateJson = fs.readFileSync(this.statePath, 'utf-8').trim();
        
        // Skip empty or invalid JSON
        if (!stateJson || stateJson.length < 2) {
          this.clearPersistedState();
          return;
        }
        
        const state: PersistedSessionState = JSON.parse(stateJson);
        
        if (state && state.sessionId) {
          const session = this.db.getSession(state.sessionId);
          if (session && !session.ended_at) {
            console.log('[SessionManager] Recovering session from crash:', state.sessionId);
            this.currentSessionId = state.sessionId;
            this.isPaused = state.isPaused;
            this.pausedAt = state.pausedAt ? new Date(state.pausedAt) : null;
            this.totalPausedTime = state.totalPausedTime || 0;
            this.breakRemindersEnabled = state.breakReminders;
            
            // Emit recovery event
            this.emit('session-recovered', this.getSession(state.sessionId));
          } else {
            // Session was ended or doesn't exist, clear state
            this.clearPersistedState();
          }
        } else {
          this.clearPersistedState();
        }
      }
    } catch (e) {
      // Silently clear corrupted state - this is normal after hard restart
      console.log('[SessionManager] Clearing corrupted state file');
      this.clearPersistedState();
    }
  }

  /**
   * Persist current state for crash recovery
   */
  private persistState(): void {
    if (!this.currentSessionId) {
      this.clearPersistedState();
      return;
    }

    try {
      const state: PersistedSessionState = {
        sessionId: this.currentSessionId,
        isPaused: this.isPaused,
        pausedAt: this.pausedAt?.toISOString() || null,
        totalPausedTime: this.totalPausedTime,
        lastActivityAt: this.lastActivityAt.toISOString(),
        breakReminders: this.breakRemindersEnabled,
        nextBreakAt: null, // Will be recalculated on recovery
      };
      
      fs.writeFileSync(this.statePath, JSON.stringify(state, null, 2));
    } catch (e) {
      console.error('[SessionManager] Failed to persist state:', e);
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
    } catch (e) {
      // Ignore errors
    }
  }

  /**
   * Start auto-save interval
   */
  private startAutoSave(): void {
    if (this.autoSaveInterval) {
      clearInterval(this.autoSaveInterval);
    }
    // Save state every 30 seconds
    this.autoSaveInterval = setInterval(() => {
      this.persistState();
    }, 30000);
  }

  /**
   * Stop auto-save interval
   */
  private stopAutoSave(): void {
    if (this.autoSaveInterval) {
      clearInterval(this.autoSaveInterval);
      this.autoSaveInterval = null;
    }
  }

  /**
   * Start break reminder timer
   */
  private startBreakReminders(): void {
    if (!this.breakRemindersEnabled || this.breakReminderTimer) return;
    
    // Default to 45-minute intervals
    const intervalMs = BREAK_INTERVALS.MEDIUM * 60 * 1000;
    
    this.breakReminderTimer = setInterval(() => {
      if (!this.isPaused && this.currentSessionId) {
        this.sendBreakReminder();
      }
    }, intervalMs);
  }

  /**
   * Stop break reminder timer
   */
  private stopBreakReminders(): void {
    if (this.breakReminderTimer) {
      clearInterval(this.breakReminderTimer);
      this.breakReminderTimer = null;
    }
  }

  /**
   * Send break reminder notification
   */
  private sendBreakReminder(): void {
    if (Notification.isSupported()) {
      const notification = new Notification({
        title: 'Time for a break! 🧘',
        body: 'You\'ve been focused for a while. Take a 5-minute break to recharge.',
        silent: false,
      });
      notification.show();
      
      this.emit('break-reminder');
    }
  }

  /**
   * Toggle break reminders
   */
  setBreakReminders(enabled: boolean): void {
    this.breakRemindersEnabled = enabled;
    if (enabled && this.currentSessionId) {
      this.startBreakReminders();
    } else {
      this.stopBreakReminders();
    }
    this.persistState();
  }

  /**
   * Check if session is paused
   */
  isSessionPaused(): boolean {
    return this.isPaused;
  }

  /**
   * Pause the current session
   */
  pauseSession(): boolean {
    if (!this.currentSessionId || this.isPaused) return false;
    
    this.isPaused = true;
    this.pausedAt = new Date();
    this.stopBreakReminders();
    this.persistState();
    
    this.emit('session-paused', this.currentSessionId);
    console.log('[SessionManager] Session paused:', this.currentSessionId);
    return true;
  }

  /**
   * Resume the current session
   */
  resumeSession(): boolean {
    if (!this.currentSessionId || !this.isPaused || !this.pausedAt) return false;
    
    // Calculate paused duration
    const pausedDuration = Math.round((Date.now() - this.pausedAt.getTime()) / 1000);
    this.totalPausedTime += pausedDuration;
    
    this.isPaused = false;
    this.pausedAt = null;
    this.startBreakReminders();
    this.persistState();
    
    this.emit('session-resumed', this.currentSessionId);
    console.log('[SessionManager] Session resumed after', pausedDuration, 'seconds pause');
    return true;
  }

  /**
   * Get total active time (excluding paused time)
   */
  getActiveSessionTime(sessionId: string): number {
    const session = this.getSession(sessionId);
    if (!session) return 0;
    
    const startTime = session.startedAt.getTime();
    const endTime = session.endedAt?.getTime() || Date.now();
    const totalTime = endTime - startTime;
    
    // Subtract paused time
    let pausedTime = this.totalPausedTime * 1000;
    if (this.isPaused && this.pausedAt) {
      pausedTime += Date.now() - this.pausedAt.getTime();
    }
    
    return Math.max(0, totalTime - pausedTime);
  }

  /**
   * Update last activity timestamp
   */
  recordActivity(): void {
    this.lastActivityAt = new Date();
  }

  createSession(goal: string, context: string, files: SessionFile[] | string[] = [], targetDuration?: number): Session {
    const id = uuidv4();
    const profileId = null; // Will be set based on current profile
    
    // End any existing session first
    if (this.currentSessionId) {
      console.log('[SessionManager] Ending existing session before starting new one');
      // Don't generate summary for auto-ended session
      this.endSession(this.currentSessionId, { 
        summary: 'Session ended automatically when new session started', 
        focusScore: 0 
      });
    }
    
    // Normalize files to SessionFile format
    const normalizedFiles: SessionFile[] = files.map(f => 
      typeof f === 'string' ? { name: f, path: f } : f
    );
    
    this.db.createSession(id, profileId, goal, context, normalizedFiles);
    this.currentSessionId = id;
    
    // Reset enhanced state
    this.isPaused = false;
    this.pausedAt = null;
    this.totalPausedTime = 0;
    this.lastActivityAt = new Date();
    
    // Start break reminders and auto-save
    this.startBreakReminders();
    this.startAutoSave();
    this.persistState();
    
    const session: Session = {
      id,
      profileId,
      goal,
      context,
      files: normalizedFiles,
      startedAt: new Date(),
      endedAt: null,
      summary: null,
      focusScore: null,
      totalPages: 0,
      focusedPages: 0,
      distractions: 0,
      keyInsights: [],
      improvements: [],
      isPaused: false,
      pausedAt: null,
      totalPausedTime: 0,
      targetDuration: targetDuration || null,
      breaksTaken: 0,
    };
    
    // Emit session started event for sync
    this.emit('session-started', session);
    
    console.log('[SessionManager] New session created:', id, 'Goal:', goal);
    return session;
  }

  /**
   * Update session context and files after background processing completes
   * This is called when file summaries are ready (async/non-blocking)
   */
  updateSessionContext(
    sessionId: string, 
    enhancedContext: string, 
    processedFiles: SessionFile[]
  ): boolean {
    if (!sessionId || sessionId !== this.currentSessionId) {
      console.log('[SessionManager] Cannot update context - session mismatch or ended');
      return false;
    }
    
    try {
      // Update in database
      this.db.updateSessionContext(sessionId, enhancedContext, processedFiles);
      
      console.log('[SessionManager] Session context updated with', processedFiles.length, 'file summaries');
      
      // Emit event so tab managers can update their cached session
      this.emit('session-context-updated', { sessionId, context: enhancedContext, files: processedFiles });
      
      return true;
    } catch (error) {
      console.error('[SessionManager] Failed to update session context:', error);
      return false;
    }
  }

  getCurrentSession(): Session | null {
    if (!this.currentSessionId) return null;
    return this.getSession(this.currentSessionId);
  }

  getSession(id: string): Session | null {
    const session = this.db.getSession(id);
    if (!session) return null;

    const visits = this.db.getSessionVisits(id);
    const distractions = this.db.getSessionDistractions(id);

    return {
      id: session.id,
      profileId: session.profile_id,
      goal: session.goal,
      context: session.context,
      files: JSON.parse(session.files || '[]'),
      startedAt: new Date(session.started_at),
      endedAt: session.ended_at ? new Date(session.ended_at) : null,
      summary: session.summary,
      focusScore: session.focus_score,
      totalPages: visits.length,
      focusedPages: visits.filter(v => v.is_focused).length,
      distractions: distractions.length,
      keyInsights: JSON.parse(session.key_insights || '[]'),
      improvements: JSON.parse(session.improvements || '[]'),
      visits,
    };
  }

  getSessionDetails(id: string): SessionDetails | null {
    const session = this.getSession(id);
    if (!session) return null;

    const visits = this.db.getSessionVisits(id);
    const distractions = this.db.getSessionDistractions(id);

    // Calculate top domains
    const domainStats: Map<string, { visits: number; focused: number }> = new Map();
    for (const visit of visits) {
      try {
        const domain = new URL(visit.url).hostname;
        const stats = domainStats.get(domain) || { visits: 0, focused: 0 };
        stats.visits++;
        if (visit.is_focused) stats.focused++;
        domainStats.set(domain, stats);
      } catch {}
    }

    const topDomains = Array.from(domainStats.entries())
      .map(([domain, stats]) => ({ domain, ...stats }))
      .sort((a, b) => b.visits - a.visits)
      .slice(0, 10);

    // Build timeline
    const timeline: SessionDetails['timeline'] = [
      ...visits.map(v => ({
        time: new Date(v.visited_at),
        type: 'visit' as const,
        url: v.url,
        title: v.title,
      })),
      ...distractions.map(d => ({
        time: new Date(d.detected_at),
        type: 'distraction' as const,
        url: d.url,
        reason: d.reason,
      })),
    ].sort((a, b) => a.time.getTime() - b.time.getTime());

    return {
      ...session,
      visits: visits.map(v => ({
        id: v.id,
        url: v.url,
        title: v.title,
        visitedAt: new Date(v.visited_at),
        isFocused: !!v.is_focused,
        duration: v.duration || 0,
      })),
      distractionsList: distractions.map(d => ({
        id: d.id,
        url: d.url,
        reason: d.reason,
        detectedAt: new Date(d.detected_at),
      })),
      topDomains,
      timeline,
    };
  }

  getAllSessions(profileId?: string): Session[] {
    const sessions = this.db.getAllSessions(profileId);
    return sessions.map(session => ({
      id: session.id,
      profileId: session.profile_id,
      goal: session.goal,
      context: session.context,
      files: JSON.parse(session.files || '[]'),
      startedAt: new Date(session.started_at),
      endedAt: session.ended_at ? new Date(session.ended_at) : null,
      summary: session.summary,
      focusScore: session.focus_score,
      totalPages: session.total_pages,
      focusedPages: session.focused_pages,
      distractions: session.distractions,
      keyInsights: JSON.parse(session.key_insights || '[]'),
      improvements: JSON.parse(session.improvements || '[]'),
    }));
  }

  endSession(id: string, summary: { summary: string; focusScore: number; keyInsights?: string[]; improvements?: string[] }): Session | null {
    const session = this.getSession(id);
    if (!session) {
      console.log('[SessionManager] Cannot end session - not found:', id);
      return null;
    }

    // If session is paused, resume it first to calculate final time
    if (this.isPaused && this.pausedAt && this.currentSessionId === id) {
      const pausedDuration = Math.round((Date.now() - this.pausedAt.getTime()) / 1000);
      this.totalPausedTime += pausedDuration;
    }

    // Update stats before ending
    const visits = this.db.getSessionVisits(id);
    const distractions = this.db.getSessionDistractions(id);

    this.db.updateSession(id, {
      total_pages: visits.length,
      focused_pages: visits.filter(v => v.is_focused).length,
      distractions: distractions.length,
    });

    // Ensure focusScore is a valid number (default to 0 if NaN or undefined)
    const validFocusScore = Number.isFinite(summary.focusScore) ? summary.focusScore : 0;
    
    this.db.endSession(id, summary.summary, validFocusScore, summary.keyInsights, summary.improvements);

    if (this.currentSessionId === id) {
      this.currentSessionId = null;
      
      // Clean up enhanced state
      this.isPaused = false;
      this.pausedAt = null;
      this.totalPausedTime = 0;
      this.stopBreakReminders();
      this.stopAutoSave();
      this.clearPersistedState();
    }

    this.lastVisitTime.clear();
    
    const endedSession = this.getSession(id);
    
    // Emit session ended event for sync
    this.emit('session-ended', id);
    
    console.log('[SessionManager] Session ended:', id, 'Score:', validFocusScore);
    return endedSession;
  }

  /**
   * Force end session on app quit (saves state properly)
   */
  forceEndCurrentSession(): Session | null {
    if (!this.currentSessionId) return null;
    
    console.log('[SessionManager] Force ending session on app quit');
    
    // Calculate quick score
    const scoreResult = this.calculateFocusScore(this.currentSessionId);
    
    return this.endSession(this.currentSessionId, {
      summary: 'Session ended when browser closed',
      focusScore: scoreResult.score,
      keyInsights: [],
      improvements: [],
    });
  }

  /**
   * Clean up on app quit
   */
  cleanup(): void {
    this.stopBreakReminders();
    this.stopAutoSave();
    
    // Persist current state so session can be recovered
    if (this.currentSessionId) {
      this.persistState();
    }
  }

  recordVisit(sessionId: string, url: string, isFocused: boolean): void {
    // Update duration of previous visit
    const lastVisitId = this.lastVisitTime.get(sessionId + '_id');
    const lastVisitStart = this.lastVisitTime.get(sessionId);
    if (lastVisitId && lastVisitStart) {
      const duration = Date.now() - lastVisitStart;
      this.db.updateVisitDuration(lastVisitId, Math.round(duration / 1000));
    }

    try {
      const title = new URL(url).hostname;
      this.db.recordVisit(sessionId, url, title, isFocused);
      
      // Get the ID of the visit we just created
      const visits = this.db.getSessionVisits(sessionId);
      const lastVisit = visits[visits.length - 1];
      if (lastVisit) {
        this.lastVisitTime.set(sessionId + '_id', lastVisit.id);
        this.lastVisitTime.set(sessionId, Date.now());
      }
    } catch {
      this.db.recordVisit(sessionId, url, url, isFocused);
    }
  }

  recordDistraction(sessionId: string, url: string, reason: string): void {
    this.db.recordDistraction(sessionId, url, reason);
  }

  getSessionStats(sessionId: string): {
    totalTime: number;
    focusPercentage: number;
    pagesVisited: number;
    distractionsCount: number;
    topDomains: { domain: string; count: number; focused: boolean }[];
    focusTimeline: { time: string; focused: boolean }[];
  } {
    const session = this.getSession(sessionId);
    if (!session) {
      return {
        totalTime: 0,
        focusPercentage: 0,
        pagesVisited: 0,
        distractionsCount: 0,
        topDomains: [],
        focusTimeline: [],
      };
    }

    const visits = this.db.getSessionVisits(sessionId);
    const distractions = this.db.getSessionDistractions(sessionId);

    const startTime = session.startedAt.getTime();
    const endTime = session.endedAt?.getTime() || Date.now();
    const totalTime = Math.round((endTime - startTime) / 60000);

    // Calculate focus percentage based on pages visited
    const focusedVisits = visits.filter(v => v.is_focused).length;
    const unfocusedVisits = visits.filter(v => !v.is_focused).length;
    
    // Base focus percentage from page visits
    const baseFocusRatio = visits.length > 0 
      ? focusedVisits / visits.length 
      : 1;
    
    // Count ACTUAL distractions (not AI blocks)
    // AI blocks (filtered content) = SUCCESS, not distraction
    let actualDistractionCount = 0;
    for (const d of distractions) {
      const reason = (d.reason || '').toLowerCase();
      // Only count as distraction if NOT an AI filter block
      if (!reason.includes('filtered:') && !reason.includes('blocked (') && !reason.includes('results blocked')) {
        actualDistractionCount++;
      }
    }
    
    // Only penalize for actual distractions (user bypassing or navigating off-topic)
    // AI blocks are a SUCCESS - user stayed focused thanks to the filter
    const actualDistractionPenalty = Math.min(0.25, actualDistractionCount * 0.05);
    
    // Also penalize for unfocused page visits (each unfocused visit = 4% penalty, max 35%)
    const unfocusedPenalty = Math.min(0.35, unfocusedVisits * 0.04);
    
    // Final focus percentage
    const focusPercentage = Math.max(0, Math.round(
      baseFocusRatio * 100 * (1 - actualDistractionPenalty - unfocusedPenalty)
    ));

    // Calculate top domains
    const domainStats: Record<string, { count: number; focused: number }> = {};
    for (const visit of visits) {
      try {
        const domain = new URL(visit.url).hostname;
        if (!domainStats[domain]) {
          domainStats[domain] = { count: 0, focused: 0 };
        }
        domainStats[domain].count++;
        if (visit.is_focused) {
          domainStats[domain].focused++;
        }
      } catch {}
    }

    const topDomains = Object.entries(domainStats)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 5)
      .map(([domain, stats]) => ({
        domain,
        count: stats.count,
        focused: stats.focused >= stats.count / 2,
      }));

    // Build focus timeline (hourly breakdown)
    const focusTimeline: { time: string; focused: boolean }[] = [];
    const hourlyData: Map<number, { focused: number; total: number }> = new Map();
    
    for (const visit of visits) {
      const hour = new Date(visit.visited_at).getHours();
      const data = hourlyData.get(hour) || { focused: 0, total: 0 };
      data.total++;
      if (visit.is_focused) data.focused++;
      hourlyData.set(hour, data);
    }

    for (let hour = 0; hour < 24; hour++) {
      const data = hourlyData.get(hour);
      if (data) {
        focusTimeline.push({
          time: `${hour.toString().padStart(2, '0')}:00`,
          focused: data.focused >= data.total / 2,
        });
      }
    }

    return {
      totalTime,
      focusPercentage,
      pagesVisited: visits.length,
      distractionsCount: distractions.length,
      topDomains,
      focusTimeline,
    };
  }

  /**
   * Calculate comprehensive focus score (0-100)
   * Factors in: time spent on task, distraction rate, recovery time, and consistency
   */
  calculateFocusScore(sessionId: string): {
    score: number;
    breakdown: {
      timeOnTask: number;         // % of time on relevant content
      distractionRate: number;    // Penalty for distractions
      recoverySpeed: number;      // How fast user returned to task
      consistency: number;        // How steady focus was maintained
    };
    grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
    summary: string;
  } {
    const session = this.getSession(sessionId);
    const visits = this.db.getSessionVisits(sessionId);
    const distractions = this.db.getSessionDistractions(sessionId);
    
    if (!session || visits.length === 0) {
      return {
        score: 100,
        breakdown: { timeOnTask: 100, distractionRate: 100, recoverySpeed: 100, consistency: 100 },
        grade: 'A+',
        summary: 'No activity recorded yet.',
      };
    }

    // 1. Time on Task (40% weight)
    // Calculate total focused time vs total time
    const focusedVisits = visits.filter(v => v.is_focused);
    const totalDuration = visits.reduce((sum, v) => sum + (v.duration || 30), 0);
    const focusedDuration = focusedVisits.reduce((sum, v) => sum + (v.duration || 30), 0);
    const timeOnTask = totalDuration > 0 
      ? Math.round((focusedDuration / totalDuration) * 100)
      : 100;

    // 2. Distraction Rate (30% weight)
    // Distinguish between AI blocks (good - system helped user) vs actual distractions (bad - user went off-topic)
    // AI blocks: "Off-topic ... filtered:", "blocked", etc. - These are SUCCESSES, minimal penalty
    // Actual distractions: User navigating to off-topic content or bypassing warnings
    let aiBlockCount = 0;
    let actualDistractionCount = 0;
    let bypassedWarningCount = 0;
    
    for (const d of distractions) {
      const reason = (d.reason || '').toLowerCase();
      if (reason.includes('filtered:') || reason.includes('blocked (') || reason.includes('results blocked')) {
        // AI successfully filtered content - this is a SUCCESS, not a distraction
        aiBlockCount++;
      } else if (reason.includes('user chose to view') || reason.includes('view anyway')) {
        // User bypassed a warning - slight penalty
        bypassedWarningCount++;
      } else {
        // Actual distraction - user navigated to off-topic content
        actualDistractionCount++;
      }
    }
    
    // Calculate penalty:
    // - AI blocks: NO penalty (these helped the user stay focused!)
    // - Bypassed warnings: 3% each, max 15%
    // - Actual distractions: 8% each, max 40%
    const bypassPenalty = Math.min(bypassedWarningCount * 3, 15);
    const actualDistractionPenalty = Math.min(actualDistractionCount * 8, 40);
    const distractionPenalty = bypassPenalty + actualDistractionPenalty;
    const distractionRate = 100 - distractionPenalty;
    
    console.log(`[SessionManager] Focus score - AI blocks: ${aiBlockCount} (no penalty), Bypassed: ${bypassedWarningCount} (${bypassPenalty}%), Actual: ${actualDistractionCount} (${actualDistractionPenalty}%)`);

    // 3. Recovery Speed (15% weight)
    // How quickly did user return to task after distraction?
    let totalRecoveryTime = 0;
    let recoveryCount = 0;
    
    for (let i = 0; i < visits.length - 1; i++) {
      if (!visits[i].is_focused && visits[i + 1].is_focused) {
        const recovery = (visits[i + 1].duration || 30);
        totalRecoveryTime += recovery;
        recoveryCount++;
      }
    }
    
    const avgRecovery = recoveryCount > 0 ? totalRecoveryTime / recoveryCount : 0;
    // Fast recovery (< 30s) = 100, slow recovery (> 5min) = 0
    const recoverySpeed = avgRecovery === 0 
      ? 100 
      : Math.max(0, Math.min(100, 100 - (avgRecovery - 30) / 3));

    // 4. Consistency (15% weight)
    // Did user maintain focus consistently or have lots of switching?
    let switches = 0;
    for (let i = 0; i < visits.length - 1; i++) {
      if (visits[i].is_focused !== visits[i + 1].is_focused) {
        switches++;
      }
    }
    const switchRate = visits.length > 1 ? switches / (visits.length - 1) : 0;
    const consistency = Math.round((1 - switchRate) * 100);

    // Calculate weighted score (ensure all values are finite to prevent NaN)
    const safeTimeOnTask = Number.isFinite(timeOnTask) ? timeOnTask : 100;
    const safeDistractionRate = Number.isFinite(distractionRate) ? distractionRate : 100;
    const safeRecoverySpeed = Number.isFinite(recoverySpeed) ? recoverySpeed : 100;
    const safeConsistency = Number.isFinite(consistency) ? consistency : 100;
    
    const score = Math.round(
      safeTimeOnTask * 0.4 +
      safeDistractionRate * 0.3 +
      safeRecoverySpeed * 0.15 +
      safeConsistency * 0.15
    );

    // Determine grade
    let grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
    if (score >= 95) grade = 'A+';
    else if (score >= 85) grade = 'A';
    else if (score >= 75) grade = 'B';
    else if (score >= 65) grade = 'C';
    else if (score >= 50) grade = 'D';
    else grade = 'F';

    // Generate summary
    let summary: string;
    if (score >= 90) {
      summary = 'Excellent focus! You stayed on task with minimal distractions.';
    } else if (score >= 75) {
      summary = 'Good session. Some distractions but you recovered well.';
    } else if (score >= 60) {
      summary = 'Decent effort. Try to minimize context switching next time.';
    } else if (score >= 40) {
      summary = 'Challenging session. Consider shorter focus blocks.';
    } else {
      summary = 'Lots of distractions. Try a quieter environment or break tasks into smaller chunks.';
    }

    return {
      score,
      breakdown: {
        timeOnTask,
        distractionRate,
        recoverySpeed: Math.round(recoverySpeed),
        consistency,
      },
      grade,
      summary,
    };
  }

  /**
   * Get real-time focus stats for active session
   */
  getLiveStats(sessionId: string): {
    focusedMinutes: number;
    distractedMinutes: number;
    currentStreak: number;
    longestStreak: number;
    distractionsBlocked: number;
  } {
    const session = this.db.getSession(sessionId);
    const visits = this.db.getSessionVisits(sessionId);
    const distractions = this.db.getSessionDistractions(sessionId);
    
    let focusedTime = 0;
    let distractedTime = 0;
    let currentStreak = 0;
    let longestStreak = 0;
    let streak = 0;

    for (const visit of visits) {
      const duration = visit.duration || 30;
      if (visit.is_focused) {
        focusedTime += duration;
        streak++;
        if (streak > longestStreak) longestStreak = streak;
      } else {
        distractedTime += duration;
        streak = 0;
      }
    }

    // Check if still on a streak
    if (visits.length > 0 && visits[visits.length - 1].is_focused) {
      currentStreak = streak;
    }

    // Get actual elapsed time since session started
    let totalSessionSeconds = 0;
    if (session && !session.ended_at) {
      const sessionStart = new Date(session.started_at).getTime();
      totalSessionSeconds = Math.floor((Date.now() - sessionStart) / 1000);
    }
      
    // Calculate how much of elapsed time was focused vs distracted
    // Total recorded time from visits
      const recordedTime = focusedTime + distractedTime;
    
    // If there's unaccounted time, attribute it based on last visit state
      if (totalSessionSeconds > recordedTime) {
      const unaccountedTime = totalSessionSeconds - recordedTime;
        const lastVisitFocused = visits.length === 0 || visits[visits.length - 1]?.is_focused !== false;
        if (lastVisitFocused) {
        focusedTime += unaccountedTime;
        } else {
        distractedTime += unaccountedTime;
      }
    }
    
    // Cap both at actual elapsed time to prevent overflow
    focusedTime = Math.min(focusedTime, totalSessionSeconds);
    distractedTime = Math.min(distractedTime, totalSessionSeconds - focusedTime);

    return {
      focusedMinutes: Math.round(focusedTime / 60),
      distractedMinutes: Math.round(distractedTime / 60),
      currentStreak,
      longestStreak,
      distractionsBlocked: distractions.length,
    };
  }
}
