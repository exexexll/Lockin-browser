import { useState, useEffect, useCallback } from 'react';

interface Session {
  id: string;
  goal: string;
  context: string;
  files: string[];
  startedAt: Date;
  endedAt: Date | null;
  summary: string | null;
  focusScore: number | null;
  totalPages: number;
  focusedPages: number;
  distractions: number;
  // Enhanced session fields
  isPaused?: boolean;
  pausedAt?: Date | null;
  totalPausedTime?: number;
  targetDuration?: number | null;
  breaksTaken?: number;
}

export function useSession() {
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [isPaused, setIsPaused] = useState(false);

  const refreshSessions = useCallback(async () => {
    try {
      const [current, all, paused] = await Promise.all([
        window.lockin.getCurrentSession(),
        window.lockin.getSessions(),
        window.lockin.isSessionPaused?.() ?? false,
      ]);
      setCurrentSession(current);
      setSessions(all);
      setIsPaused(paused);
    } catch (error) {
      console.error('Error loading sessions:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSessions();
  }, [refreshSessions]);

  // Listen for session changes from other windows (multi-window sync)
  useEffect(() => {
    const unsubSessionStarted = window.lockin.onSessionStarted?.((session: Session) => {
      console.log('[useSession] Session started in another window:', session.goal);
      setCurrentSession(session);
      setIsPaused(false);
      refreshSessions();
    });

    const unsubSessionEnded = window.lockin.onSessionEnded?.(() => {
      console.log('[useSession] Session ended in another window');
      setCurrentSession(null);
      setIsPaused(false);
      refreshSessions();
    });

    const unsubSessionsUpdated = window.lockin.onSessionsUpdated?.((updatedSessions: Session[]) => {
      console.log('[useSession] Sessions updated from another window');
      setSessions(updatedSessions);
    });

    const unsubSessionPaused = window.lockin.onSessionPaused?.(() => {
      console.log('[useSession] Session paused');
      setIsPaused(true);
    });

    const unsubSessionResumed = window.lockin.onSessionResumed?.(() => {
      console.log('[useSession] Session resumed');
      setIsPaused(false);
    });

    const unsubSessionRecovered = window.lockin.onSessionRecovered?.((session: Session) => {
      console.log('[useSession] Session recovered from crash:', session?.goal);
      setCurrentSession(session);
      refreshSessions();
    });

    const unsubBreakReminder = window.lockin.onBreakReminder?.(() => {
      console.log('[useSession] Break reminder received');
      // The notification is shown by the main process
    });

    return () => {
      unsubSessionStarted?.();
      unsubSessionEnded?.();
      unsubSessionsUpdated?.();
      unsubSessionPaused?.();
      unsubSessionResumed?.();
      unsubSessionRecovered?.();
      unsubBreakReminder?.();
    };
  }, [refreshSessions]);

  const startSession = useCallback(async (goal: string, context: string, files: string[] = []) => {
    try {
      const session = await window.lockin.createSession({ goal, context, files });
      setCurrentSession(session);
      setIsPaused(false);
      await refreshSessions();
      return session;
    } catch (error) {
      console.error('Error starting session:', error);
      throw error;
    }
  }, [refreshSessions]);

  const endSession = useCallback(async (sessionId: string) => {
    try {
      const result = await window.lockin.endSession(sessionId);
      setCurrentSession(null);
      setIsPaused(false);
      await refreshSessions();
      return result;
    } catch (error) {
      console.error('Error ending session:', error);
      throw error;
    }
  }, [refreshSessions]);

  const pauseSession = useCallback(async () => {
    try {
      const result = await window.lockin.pauseSession?.();
      if (result) {
        setIsPaused(true);
      }
      return result;
    } catch (error) {
      console.error('Error pausing session:', error);
      return false;
    }
  }, []);

  const resumeSession = useCallback(async () => {
    try {
      const result = await window.lockin.resumeSession?.();
      if (result) {
        setIsPaused(false);
      }
      return result;
    } catch (error) {
      console.error('Error resuming session:', error);
      return false;
    }
  }, []);

  const getSessionStats = useCallback(async (sessionId: string) => {
    try {
      return await window.lockin.getSessionStats(sessionId);
    } catch (error) {
      console.error('Error getting session stats:', error);
      return null;
    }
  }, []);

  const getActiveSessionTime = useCallback(async (sessionId: string) => {
    try {
      return await window.lockin.getActiveSessionTime?.(sessionId) ?? 0;
    } catch (error) {
      console.error('Error getting active session time:', error);
      return 0;
    }
  }, []);

  return {
    currentSession,
    sessions,
    loading,
    isPaused,
    startSession,
    endSession,
    pauseSession,
    resumeSession,
    getSessionStats,
    getActiveSessionTime,
    refreshSessions,
  };
}
