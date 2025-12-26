import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { syncService, FocusSession } from '../../src/services/sync';
import { AnimatedView } from '../../src/components/AnimatedView';
import { useResponsiveSize } from '../../src/hooks/useOrientation';
import { COLORS, RADIUS, SPACING } from '../../src/constants/theme';

// Utility functions
const formatDuration = (seconds: number): string => {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
};

const timeAgo = (date: string): string => {
  const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return new Date(date).toLocaleDateString();
};

export default function SessionsScreen() {
  const [sessions, setSessions] = useState<FocusSession[]>([]);
  const [activeSession, setActiveSession] = useState<FocusSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const responsive = useResponsiveSize();

  const loadSessions = useCallback(async () => {
    // Use cached sessions from sync service (already authenticated via WebSocket)
    const cachedSessions = syncService.getCachedSessions();
    const cachedActive = syncService.getCachedActiveSession();
    
    if (cachedSessions.length > 0 || cachedActive) {
      setSessions(cachedSessions);
      setActiveSession(cachedActive);
    }
    
    setIsLoading(false);
  }, []);

  useEffect(() => {
    loadSessions();

    // Subscribe to session events
    const unsubStart = syncService.on('session:started', (session: FocusSession) => {
      setActiveSession(session);
      setSessions(prev => [session, ...prev.filter(s => s.id !== session.id)]);
    });

    const unsubEnd = syncService.on('session:ended', (sessionId: string) => {
      setActiveSession(prev => prev?.id === sessionId ? null : prev);
      loadSessions();
    });

    return () => {
      unsubStart();
      unsubEnd();
    };
  }, [loadSessions]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadSessions();
    setRefreshing(false);
  }, [loadSessions]);

  const getSessionDuration = (session: FocusSession) => {
    const start = new Date(session.started_at).getTime();
    const end = session.ended_at 
      ? new Date(session.ended_at).getTime()
      : Date.now();
    const pauseDuration = (session.total_paused_duration_seconds || 0) * 1000;
    return Math.floor((end - start - pauseDuration) / 1000);
  };

  const renderActiveSession = () => {
    if (!activeSession) return null;

    const focusRate = activeSession.total_pages_visited > 0 
      ? Math.round((activeSession.focused_pages / activeSession.total_pages_visited) * 100) 
      : 100;

    return (
      <AnimatedView type="fadeSlideUp" style={styles.activeSessionCard}>
        <View style={styles.activeHeader}>
          <View style={styles.liveIndicator}>
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>LIVE SESSION</Text>
          </View>
          <View style={styles.timerContainer}>
            <Ionicons name="time-outline" size={16} color={COLORS.text} style={{ marginRight: 4 }} />
            <Text style={styles.activeTime}>
              {formatDuration(getSessionDuration(activeSession))}
            </Text>
          </View>
        </View>
        
        <Text style={[styles.activeGoal, { fontSize: responsive.fontSize.lg }]}>
          {activeSession.goal}
        </Text>
        
        {activeSession.context && (
          <Text style={styles.activeContext}>{activeSession.context}</Text>
        )}

        <View style={styles.activeStats}>
          <View style={styles.statItem}>
            <View style={styles.statIconContainer}>
              <Ionicons name="documents-outline" size={18} color={COLORS.info} />
            </View>
            <Text style={styles.statValue}>{activeSession.total_pages_visited}</Text>
            <Text style={styles.statLabel}>Pages</Text>
          </View>
          <View style={styles.statItem}>
            <View style={[styles.statIconContainer, { backgroundColor: COLORS.successBg }]}>
              <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.success} />
            </View>
            <Text style={styles.statValue}>{focusRate}%</Text>
            <Text style={styles.statLabel}>Focus Rate</Text>
          </View>
          <View style={styles.statItem}>
            <View style={[styles.statIconContainer, { backgroundColor: COLORS.warningBg }]}>
              <Ionicons name="alert-circle-outline" size={18} color={COLORS.warning} />
            </View>
            <Text style={styles.statValue}>{activeSession.distraction_count}</Text>
            <Text style={styles.statLabel}>Distractions</Text>
          </View>
        </View>
      </AnimatedView>
    );
  };

  const renderSession = ({ item, index }: { item: FocusSession; index: number }) => {
    const duration = getSessionDuration(item);
    const isCompleted = item.status === 'completed';
    const isAbandoned = item.status === 'abandoned';
    
    return (
      <AnimatedView 
        type="fadeSlideUp" 
        delay={index * 30}
        style={styles.sessionCard}
      >
        <View style={styles.sessionHeader}>
          <View style={[
            styles.statusBadge,
            isCompleted && styles.statusCompleted,
            isAbandoned && styles.statusAbandoned,
          ]}>
            <Ionicons 
              name={isCompleted ? 'checkmark' : isAbandoned ? 'close' : 'pause'} 
              size={14} 
              color={isCompleted ? COLORS.success : isAbandoned ? COLORS.error : COLORS.textMuted} 
            />
          </View>
          <View style={styles.sessionTimeContainer}>
            <Text style={styles.sessionTime}>{timeAgo(item.started_at)}</Text>
            <Text style={styles.sessionDuration}>{formatDuration(duration)}</Text>
          </View>
        </View>

        <Text style={styles.sessionGoal} numberOfLines={2}>
          {item.goal}
        </Text>

        <View style={styles.sessionMeta}>
          {item.focus_score !== null && item.focus_score !== undefined && (
            <View style={styles.metaItem}>
              <Ionicons name="analytics-outline" size={14} color={COLORS.primary} />
              <Text style={styles.metaText}>{Math.round(item.focus_score * 100)}% focus</Text>
            </View>
          )}
          {item.concentration_score !== null && item.concentration_score !== undefined && (
            <View style={styles.metaItem}>
              <Ionicons name="bulb-outline" size={14} color={COLORS.warning} />
              <Text style={styles.metaText}>{Math.round(item.concentration_score * 100)}% concentration</Text>
            </View>
          )}
          {item.total_pages_visited > 0 && (
            <View style={styles.metaItem}>
              <Ionicons name="documents-outline" size={14} color={COLORS.textMuted} />
              <Text style={styles.metaText}>{item.total_pages_visited} pages</Text>
            </View>
          )}
        </View>

        {item.summary && (
          <View style={styles.summaryContainer}>
            <Text style={styles.sessionSummary} numberOfLines={2}>
              {item.summary}
            </Text>
          </View>
        )}
      </AnimatedView>
    );
  };

  if (isLoading) {
    return (
      <View style={styles.container}>
        <View style={styles.loadingContainer}>
          <Ionicons name="timer-outline" size={32} color={COLORS.primary} />
          <Text style={styles.loadingText}>Loading sessions...</Text>
        </View>
      </View>
    );
  }

  const completedSessions = sessions.filter(s => s.status === 'completed');
  const totalFocusTime = sessions.reduce((acc, s) => acc + getSessionDuration(s), 0);

  return (
    <View style={styles.container}>
      {/* Quick Stats */}
      {!activeSession && sessions.length > 0 && (
        <AnimatedView type="fadeSlideUp" style={styles.quickStats}>
          <View style={styles.quickStatItem}>
            <Text style={styles.quickStatValue}>{completedSessions.length}</Text>
            <Text style={styles.quickStatLabel}>Completed</Text>
          </View>
          <View style={styles.quickStatDivider} />
          <View style={styles.quickStatItem}>
            <Text style={styles.quickStatValue}>{formatDuration(totalFocusTime)}</Text>
            <Text style={styles.quickStatLabel}>Total Focus</Text>
          </View>
        </AnimatedView>
      )}

      {renderActiveSession()}

      <FlatList
        data={sessions.filter(s => s.id !== activeSession?.id)}
        keyExtractor={(item) => item.id}
        renderItem={renderSession}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.primary}
          />
        }
        ListHeaderComponent={
          sessions.filter(s => s.id !== activeSession?.id).length > 0 ? (
            <Text style={styles.listHeader}>Session History</Text>
          ) : null
        }
        ListEmptyComponent={
          <AnimatedView type="fade" style={styles.emptyState}>
            <View style={styles.emptyIconContainer}>
              <Ionicons name="timer-outline" size={40} color={COLORS.primary} />
            </View>
            <Text style={[styles.emptyStateText, { fontSize: responsive.fontSize.xl }]}>
              No sessions yet
            </Text>
            <Text style={[styles.emptyStateSubtext, { fontSize: responsive.fontSize.md }]}>
              Start a focus session from your desktop browser to track your productivity
            </Text>
          </AnimatedView>
        }
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: SPACING.md,
  },
  loadingText: {
    color: COLORS.textMuted,
    fontSize: 14,
  },
  quickStats: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.lg,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.md,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  quickStatItem: {
    alignItems: 'center',
    flex: 1,
  },
  quickStatValue: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  quickStatLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 4,
  },
  quickStatDivider: {
    width: 1,
    height: 32,
    backgroundColor: COLORS.border,
    marginHorizontal: SPACING.xl,
  },
  activeSessionCard: {
    margin: SPACING.lg,
    padding: SPACING.xl,
    backgroundColor: COLORS.primaryBg,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  activeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  liveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.success,
    ...Platform.select({
      ios: {
        shadowColor: COLORS.success,
        shadowOffset: { width: 0, height: 0 },
        shadowOpacity: 0.8,
        shadowRadius: 4,
      },
    }),
  },
  liveText: {
    color: COLORS.success,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  timerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeTime: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  activeGoal: {
    color: COLORS.text,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  activeContext: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: SPACING.lg,
  },
  activeStats: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingTop: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  statItem: {
    alignItems: 'center',
  },
  statIconContainer: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.infoBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  statValue: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  statLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  listContent: {
    padding: SPACING.lg,
    paddingTop: SPACING.sm,
    paddingBottom: 100,
  },
  listHeader: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: SPACING.md,
    marginTop: SPACING.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sessionCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sessionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  statusBadge: {
    width: 28,
    height: 28,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceActive,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusCompleted: {
    backgroundColor: COLORS.successBg,
  },
  statusAbandoned: {
    backgroundColor: COLORS.errorBg,
  },
  sessionTimeContainer: {
    alignItems: 'flex-end',
  },
  sessionTime: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  sessionDuration: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  sessionGoal: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
    marginBottom: SPACING.md,
    lineHeight: 22,
  },
  sessionMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.md,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  summaryContainer: {
    marginTop: SPACING.md,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  sessionSummary: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    fontStyle: 'italic',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
    paddingHorizontal: SPACING.xl,
  },
  emptyIconContainer: {
    width: 72,
    height: 72,
    borderRadius: RADIUS.xl,
    backgroundColor: COLORS.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  emptyStateText: {
    color: COLORS.text,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  emptyStateSubtext: {
    color: COLORS.textMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
});
