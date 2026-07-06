import React, { useEffect, useState, memo, useCallback, lazy, Suspense } from 'react';
import {
  ChevronLeft,
  Plus,
  Clock,
  Target,
  Settings,
  Download,
  Pause,
  History,
  Eye,
  Shield,
  Flame,
  Folder,
  Puzzle,
  Moon,
  Timer,
  Sparkles,
  BookOpen,
  StickyNote,
  ChevronDown,
  ChevronUp,
  Lock,
  Cloud,
  Mic,
  TrendingUp,
} from 'lucide-react';
import logoImage from '../assets/logo.png';

// Lazy load Agent View (Sid 2.0)
const AgentView = lazy(() => import('./SidVisualizer/AgentView').then(module => ({ default: module.AgentView })));

interface Extension {
  id: string;
  name: string;
  enabled: boolean;
  type: 'builtin' | 'user';
  icon?: string;
}

interface ChromeExtensionQuickToggle {
  id: string;
  name: string;
  enabled: boolean;
  loaded: boolean;
  quickToggle: boolean;
  iconBase64?: string;
}

interface Session {
  id: string;
  goal: string;
  startedAt: Date;
  endedAt: Date | null;
  focusScore: number | null;
  summary: string | null;
  totalPages?: number;
  focusedPages?: number;
}

interface Profile {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
}

interface SidebarProps {
  expanded: boolean;
  onToggle: (expanded: boolean) => void;
  currentSession: Session | null;
  sessions: Session[];
  onNewSession: () => void;
  onEndSession: () => void;
  onViewSession: (sessionId: string) => void;
  currentProfile: Profile | null;
  onProfileClick: () => void;
  onSettingsClick: () => void;
  onImportClick: () => void;
  onHistoryClick: () => void;
  onAlbumsClick: () => void;
  onExtensionsClick: () => void;
  onFocusLockClick?: () => void;
  focusLockActive?: boolean;
  onShowToast?: (message: string, type: 'success' | 'error') => void;
  grayscaleLogo?: boolean;
  onDeviceSyncClick?: () => void;
  isSyncConnected?: boolean;
  vibrancyColor?: string | null;  // Dynamic color from music vibrancy
  activeView?: 'browse' | 'agent';  // Made optional - no longer used for tabs
  onViewChange?: (view: 'browse' | 'agent') => void;  // Made optional - no longer used for tabs
}

// Get icon for extension
const getExtensionIcon = (name: string) => {
  switch (name) {
    case 'Dark Reader': return <Moon className="w-3.5 h-3.5" />;
    case 'Focus Timer': return <Timer className="w-3.5 h-3.5" />;
    case 'Ghost Autocomplete': return <Sparkles className="w-3.5 h-3.5" />;
    case 'Reading Mode': return <BookOpen className="w-3.5 h-3.5" />;
    case 'Note Overlay': return <StickyNote className="w-3.5 h-3.5" />;
    case 'Focus Lock': return <Lock className="w-3.5 h-3.5" />;
    default: return <Puzzle className="w-3.5 h-3.5" />;
  }
};

// Active Extensions Quick Toggle Panel - Memoized
// NOTE: Now used inside GadgetContainer which handles expand/collapse
const ActiveExtensionsPanel = memo<{
  hasActiveSession?: boolean;
  onFocusLockClick?: () => void;
  focusLockActive?: boolean;
  onShowToast?: (message: string, type: 'success' | 'error') => void;
}>(({ hasActiveSession, onFocusLockClick, focusLockActive, onShowToast }) => {
  const [extensions, setExtensions] = useState<Extension[]>([]);
  const [chromeExtensions, setChromeExtensions] = useState<ChromeExtensionQuickToggle[]>([]);
  const [loading, setLoading] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    
    const fetchExtensions = async () => {
      try {
        const exts = await (window as any).lockin?.getExtensions?.();
        if (isMounted && exts) setExtensions(exts);
        
        const chromeExts = await (window as any).lockin?.chromeExt?.getAll?.();
        if (isMounted && chromeExts) {
          setChromeExtensions(chromeExts.filter((e: ChromeExtensionQuickToggle) => e.quickToggle));
        }
      } catch {}
    };
    fetchExtensions();
    
    // Refresh less frequently (60 seconds)
    const interval = setInterval(fetchExtensions, 60000);
    
    const unsub = (window as any).lockin?.chromeExt?.onExtensionUpdated?.((ext: ChromeExtensionQuickToggle) => {
      if (ext.quickToggle) {
        setChromeExtensions(prev => {
          const existing = prev.find(e => e.id === ext.id);
          return existing ? prev.map(e => e.id === ext.id ? ext : e) : [...prev, ext];
        });
      } else {
        setChromeExtensions(prev => prev.filter(e => e.id !== ext.id));
      }
    });
    
    return () => {
      isMounted = false;
      clearInterval(interval);
      unsub?.();
    };
  }, []);

  const handleToggle = useCallback(async (ext: Extension) => {
    if (ext.name === 'Focus Lock') {
      if (!ext.enabled) {
        if (!hasActiveSession) {
          onShowToast?.('Focus Lock requires an active focus session. Start a session first.', 'error');
          return;
        }
        onFocusLockClick?.();
        return;
      } else if (focusLockActive) {
          onShowToast?.('Focus Lock can only be disabled when your focus session ends.', 'error');
          return;
      }
    }
    
    setLoading(ext.id);
    try {
      await (window as any).lockin?.toggleExtension?.(ext.id, !ext.enabled);
      setExtensions(prev => prev.map(e => e.id === ext.id ? { ...e, enabled: !e.enabled } : e));
      
      if (!ext.enabled) {
        await (window as any).lockin?.reinjectExtension?.(ext.id);
      } else {
        await (window as any).lockin?.cleanupExtensionScripts?.();
      }
    } catch {
      onShowToast?.('Failed to toggle extension', 'error');
    } finally {
      setLoading(null);
    }
  }, [hasActiveSession, focusLockActive, onFocusLockClick, onShowToast]);

  const handleChromeToggle = useCallback(async (ext: ChromeExtensionQuickToggle) => {
    setLoading(ext.id);
    try {
      await (window as any).lockin?.chromeExt?.toggle?.(ext.id);
      setChromeExtensions(prev => prev.map(e => e.id === ext.id ? { ...e, enabled: !e.enabled } : e));
    } catch {
      onShowToast?.('Failed to toggle extension', 'error');
    } finally {
      setLoading(null);
    }
  }, [onShowToast]);

  // Sync Focus Lock extension state with actual focusLockActive state
  const enabledExtensions = extensions
    .filter(e => e.type === 'builtin')
    .map(ext => {
      if (ext.name === 'Focus Lock') {
        return { ...ext, enabled: focusLockActive ?? false };
      }
      return ext;
    });
  const hasAnyExtensions = enabledExtensions.length > 0 || chromeExtensions.length > 0;
  
  if (!hasAnyExtensions) {
    return (
      <div className="text-center py-3 text-white/30">
        <Puzzle className="w-5 h-5 mx-auto mb-1.5 opacity-50" />
        <p className="text-xs">No extensions enabled</p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {enabledExtensions.map(ext => (
        <button
          key={ext.id}
          onClick={() => handleToggle(ext)}
          disabled={loading === ext.id}
          className={`
            flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium
            transition-all duration-200
            ${ext.enabled 
              ? 'bg-white/10 text-white/80 border border-white/15' 
              : 'bg-white/[0.02] text-white/40 border border-transparent hover:border-white/10'
            }
            ${loading === ext.id ? 'opacity-50' : ''}
          `}
        >
          {getExtensionIcon(ext.name)}
          <span className="truncate">{ext.name}</span>
        </button>
      ))}
      
      {chromeExtensions.map(ext => (
        <button
          key={ext.id}
          onClick={() => handleChromeToggle(ext)}
          disabled={loading === ext.id}
          className={`
            flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium
            transition-all duration-200
            ${ext.enabled 
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' 
              : 'bg-white/[0.02] text-white/40 border border-transparent hover:border-white/10'
            }
            ${loading === ext.id ? 'opacity-50' : ''}
          `}
        >
          {ext.iconBase64 ? (
            <img 
              src={ext.iconBase64.startsWith('data:') ? ext.iconBase64 : `data:image/png;base64,${ext.iconBase64}`} 
              alt="" 
              className="w-3.5 h-3.5 rounded" 
            />
          ) : (
            <Puzzle className="w-3.5 h-3.5" />
          )}
          <span className="truncate">{ext.name.split(' ')[0]}</span>
        </button>
      ))}
    </div>
  );
});

// Active Session Card - Memoized
const ActiveSessionCard = memo<{
  session: Session;
  expanded: boolean;
  onEndSession: () => void;
}>(({ session, expanded, onEndSession }) => {
  const [liveStats, setLiveStats] = useState<{
    focusedMinutes: number;
    distractionsBlocked: number;
    currentStreak: number;
  } | null>(null);
  const [elapsedTime, setElapsedTime] = useState('0m');

  useEffect(() => {
    const updateElapsed = () => {
      const start = new Date(session.startedAt).getTime();
      const diffMs = Date.now() - start;
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMins / 60);
      setElapsedTime(diffHours > 0 ? `${diffHours}h ${diffMins % 60}m` : `${diffMins}m`);
    };
    
    updateElapsed();
    const timer = setInterval(updateElapsed, 1000);
    return () => clearInterval(timer);
  }, [session.startedAt]);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const stats = await (window as any).lockin?.getLiveStats?.(session.id);
        if (stats) setLiveStats(stats);
      } catch {}
    };
    
    fetchStats();
    const interval = setInterval(fetchStats, 15000); // Every 15s
    return () => clearInterval(interval);
  }, [session.id]);

  // Collapsed state
  if (!expanded) {
    return (
      <div
        className="rounded-xl p-2 session-card-enter"
        style={{
          background: 'linear-gradient(135deg, rgba(34, 197, 94, 0.15) 0%, rgba(34, 197, 94, 0.05) 100%)',
          border: '1px solid rgba(34, 197, 94, 0.2)',
        }}
      >
        <div className="flex items-center justify-center">
          <div className="w-9 h-9 rounded-full bg-emerald-500/20 flex items-center justify-center">
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  // Expanded state
  return (
    <div
      className="rounded-xl p-3 session-card-enter"
      style={{
        background: 'linear-gradient(135deg, rgba(34, 197, 94, 0.15) 0%, rgba(34, 197, 94, 0.05) 100%)',
        border: '1px solid rgba(34, 197, 94, 0.2)',
      }}
    >
      <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-emerald-400 uppercase tracking-wider flex items-center gap-1">
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Active Session
          </span>
          <div className="flex items-center gap-1 text-white/40 text-xs">
            <Clock className="w-3 h-3" />
            {elapsedTime}
          </div>
        </div>
        
      <p className="text-sm font-medium text-white/90 line-clamp-2 mb-3">{session.goal}</p>

        {liveStats && (
          <div className="grid grid-cols-3 gap-2 mb-3">
            <div className="bg-black/20 rounded-lg p-2 text-center">
              <div className="flex items-center justify-center gap-1 text-emerald-400">
                <Clock className="w-3 h-3" />
                <span className="text-sm font-bold">{liveStats.focusedMinutes}m</span>
              </div>
              <span className="text-[10px] text-white/40">Focused</span>
            </div>
            <div className="bg-black/20 rounded-lg p-2 text-center">
              <div className="flex items-center justify-center gap-1 text-amber-400">
                <Flame className="w-3 h-3" />
                <span className="text-sm font-bold">{liveStats.currentStreak}</span>
              </div>
              <span className="text-[10px] text-white/40">Streak</span>
            </div>
            <div className="bg-black/20 rounded-lg p-2 text-center">
              <div className="flex items-center justify-center gap-1 text-indigo-400">
                <Shield className="w-3 h-3" />
                <span className="text-sm font-bold">{liveStats.distractionsBlocked}</span>
              </div>
              <span className="text-[10px] text-white/40">Blocked</span>
            </div>
          </div>
        )}
        
        <button
          onClick={onEndSession}
        className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-white/80 text-sm font-medium"
        >
          <Pause className="w-4 h-4" />
          End Session
        </button>
    </div>
  );
});

// Sidebar Button - Memoized with smooth transitions
const SidebarButton = memo<{
  onClick: () => void;
  expanded: boolean;
  icon: React.ReactNode;
  label: string;
  badge?: React.ReactNode;
}>(({ onClick, expanded, icon, label, badge }) => (
  <button
    onClick={onClick}
    className="w-full flex items-center p-2 rounded-lg hover:bg-white/5"
    style={{
      justifyContent: expanded ? 'flex-start' : 'center',
      gap: expanded ? '12px' : '0',
      transition: 'gap 0.32s cubic-bezier(0.16, 1, 0.3, 1)',
    }}
  >
    <div className="relative flex-shrink-0" style={{ transition: 'transform 0.25s cubic-bezier(0.16, 1, 0.3, 1)' }}>
      {icon}
      {badge}
    </div>
    <span 
      className="text-sm text-white/60 whitespace-nowrap"
      style={{
        opacity: expanded ? 1 : 0,
        transform: expanded ? 'translateX(0)' : 'translateX(-6px)',
        transition: expanded 
          ? 'opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1) 0.08s, transform 0.28s cubic-bezier(0.16, 1, 0.3, 1) 0.05s'
          : 'opacity 0.12s cubic-bezier(0.4, 0, 1, 1), transform 0.15s cubic-bezier(0.4, 0, 1, 1)',
        pointerEvents: expanded ? 'auto' : 'none',
        width: expanded ? 'auto' : '0',
        overflow: 'hidden',
      }}
    >
      {label}
    </span>
  </button>
));

// Session End Animation Component
const SessionEndAnimation = memo<{
  expanded: boolean;
  sessionGoal: string;
  onComplete: () => void;
}>(({ expanded, sessionGoal, onComplete }) => {
  const [phase, setPhase] = useState<'complete' | 'exit'>('complete');
  
  useEffect(() => {
    // Show completion for 1.2s, then fade out
    const exitTimer = setTimeout(() => {
      setPhase('exit');
    }, 1200);
    
    // Call onComplete after exit animation
    const completeTimer = setTimeout(() => {
      onComplete();
    }, 1500);
    
    return () => {
      clearTimeout(exitTimer);
      clearTimeout(completeTimer);
    };
  }, [onComplete]);
  
  if (!expanded) {
    return (
      <div
        className={`rounded-xl p-2 ${phase === 'complete' ? 'session-complete-enter' : 'session-complete-exit'}`}
        style={{
          background: 'linear-gradient(135deg, rgba(34, 197, 94, 0.2) 0%, rgba(34, 197, 94, 0.08) 100%)',
          border: '1px solid rgba(34, 197, 94, 0.3)',
        }}
      >
        <div className="flex items-center justify-center">
          <div className="w-9 h-9 rounded-full bg-emerald-500/30 flex items-center justify-center">
            <svg className="w-5 h-5 checkmark-pop" viewBox="0 0 24 24" fill="none">
              <path 
                d="M5 13l4 4L19 7" 
                stroke="#22c55e" 
                strokeWidth="2.5" 
                strokeLinecap="round" 
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      </div>
    );
  }
  
  return (
    <div
      className={`rounded-xl p-4 ${phase === 'complete' ? 'session-complete-enter' : 'session-complete-exit'}`}
      style={{
        background: 'linear-gradient(135deg, rgba(34, 197, 94, 0.2) 0%, rgba(34, 197, 94, 0.08) 100%)',
        border: '1px solid rgba(34, 197, 94, 0.3)',
      }}
    >
      <div className="flex flex-col items-center text-center">
        {/* Animated checkmark circle */}
        <div className="relative w-14 h-14 mb-3">
          <svg className="w-14 h-14 -rotate-90" viewBox="0 0 40 40">
            <circle
              cx="20"
              cy="20"
              r="16"
              fill="none"
              stroke="rgba(34, 197, 94, 0.2)"
              strokeWidth="3"
            />
            <circle
              className="completion-ring"
              cx="20"
              cy="20"
              r="16"
              fill="none"
              stroke="#22c55e"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <svg className="w-6 h-6 checkmark-pop" viewBox="0 0 24 24" fill="none">
              <path 
                d="M5 13l4 4L19 7" 
                stroke="#22c55e" 
                strokeWidth="2.5" 
                strokeLinecap="round" 
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
        
        <span className="text-emerald-400 font-medium text-sm mb-1">Session Complete!</span>
        <span className="text-white/50 text-xs line-clamp-1">{sessionGoal}</span>
      </div>
    </div>
  );
});

// ============= Gadget Sub-Components =============

// Voice Assistant Mini Widget for Sidebar
const VoiceAssistantMiniWidget = memo<{
  onFullViewClick: () => void;
  vibrancyColor?: string | null;
}>(({ onFullViewClick, vibrancyColor }) => {
  const [isConnected, setIsConnected] = useState(false);
  const [isListening, setIsListening] = useState(false);
  
  // Listen for voice assistant state updates from the backend
  useEffect(() => {
    const handleVoiceState = (state: { connected?: boolean; listening?: boolean }) => {
      if (state.connected !== undefined) setIsConnected(state.connected);
      if (state.listening !== undefined) setIsListening(state.listening);
    };
    
    // Subscribe to voice state updates if available
    const unsub = (window as any).lockin?.onVoiceStateChange?.(handleVoiceState);
    
    // Check initial state
    (window as any).lockin?.getVoiceState?.().then((state: any) => {
      if (state) handleVoiceState(state);
    }).catch(() => {});
    
    return () => unsub?.();
  }, []);

  const statusColor = isConnected ? (isListening ? (vibrancyColor || '#a855f7') : '#22c55e') : '#6b7280';
  const statusText = isListening ? 'Listening...' : isConnected ? 'Ready' : 'Click to start';
  
  return (
    <button
      onClick={onFullViewClick}
      className="w-full flex items-center gap-3 p-2.5 rounded-lg bg-white/[0.02] hover:bg-white/[0.05] 
                 border border-transparent hover:border-white/10 transition-all duration-200 group"
    >
      <div 
        className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 transition-all duration-300 ${isListening ? 'animate-pulse' : ''}`}
        style={{
          background: vibrancyColor ? `${vibrancyColor}20` : 'rgba(168, 85, 247, 0.15)',
          border: `1px solid ${isListening ? (vibrancyColor || '#a855f7') : 'rgba(168, 85, 247, 0.3)'}`,
          boxShadow: isListening ? `0 0 12px ${vibrancyColor || '#a855f7'}40` : 'none',
        }}
      >
        <Sparkles className="w-4 h-4" style={{ color: vibrancyColor || '#a855f7' }} />
      </div>
      <div className="flex-1 text-left">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-white/80">Sid 2.0</span>
          <div 
            className="w-1.5 h-1.5 rounded-full transition-colors"
            style={{ background: statusColor }}
          />
        </div>
        <span className="text-[10px] text-white/40">{statusText}</span>
      </div>
      <Mic className={`w-4 h-4 transition-colors ${isListening ? 'text-purple-400' : 'text-white/30 group-hover:text-white/50'}`} />
    </button>
  );
});

VoiceAssistantMiniWidget.displayName = 'VoiceAssistantMiniWidget';

// Start Session Button
const StartSessionButton = memo<{
  onClick: () => void;
  vibrancyColor?: string | null;
  getVibrancyRgb: () => string | null;
}>(({ onClick, vibrancyColor, getVibrancyRgb }) => (
  <button
    onClick={onClick}
    className="w-full flex items-center group p-2.5 gap-3 rounded-lg
               bg-white/[0.02] hover:bg-white/[0.05] border border-transparent hover:border-white/10
               transition-all duration-200"
  >
    <div 
      className="rounded-xl flex items-center justify-center flex-shrink-0 w-10 h-10 transition-transform duration-200 group-hover:scale-105"
      style={{
        background: vibrancyColor 
          ? `rgba(${getVibrancyRgb()}, 0.15)`
          : 'rgba(var(--lockin-accent-rgb), 0.12)',
      }}
    >
      <Plus style={{ 
        color: vibrancyColor || 'var(--lockin-accent)', 
        width: 20, 
        height: 20,
        strokeWidth: 2.5,
      }} />
    </div>
    <div className="text-left">
      <p className="text-sm font-medium text-white/80">Start Focus Session</p>
      <p className="text-[10px] text-white/40 uppercase tracking-wider">Define your goal</p>
    </div>
  </button>
));

StartSessionButton.displayName = 'StartSessionButton';

// Quick Actions Grid
const QuickActionsGrid = memo<{
  onHistoryClick: () => void;
  onAlbumsClick: () => void;
  onDeviceSyncClick: () => void;
  onExtensionsClick: () => void;
  onImportClick: () => void;
  onSettingsClick: () => void;
  isSyncConnected?: boolean;
}>(({ onHistoryClick, onAlbumsClick, onDeviceSyncClick, onExtensionsClick, onImportClick, onSettingsClick, isSyncConnected }) => (
  <div className="grid grid-cols-3 gap-1.5">
    <QuickActionButton icon={<History className="w-4 h-4" />} label="History" onClick={onHistoryClick} />
    <QuickActionButton icon={<Folder className="w-4 h-4" />} label="Albums" onClick={onAlbumsClick} color="#818cf8" />
    <QuickActionButton 
      icon={<Cloud className="w-4 h-4" />} 
      label="Sync" 
      onClick={onDeviceSyncClick} 
      color="#34d399"
      badge={isSyncConnected ? <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-green-400 rounded-full animate-pulse" /> : undefined}
    />
    <QuickActionButton icon={<Puzzle className="w-4 h-4" />} label="Extensions" onClick={onExtensionsClick} color="#22d3ee" />
    <QuickActionButton icon={<Download className="w-4 h-4" />} label="Import" onClick={onImportClick} />
    <QuickActionButton icon={<Settings className="w-4 h-4" />} label="Settings" onClick={onSettingsClick} />
  </div>
));

QuickActionsGrid.displayName = 'QuickActionsGrid';

// Single Quick Action Button
const QuickActionButton = memo<{
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  color?: string;
  badge?: React.ReactNode;
}>(({ icon, label, onClick, color, badge }) => (
  <button
    onClick={onClick}
    className="flex flex-col items-center gap-1.5 p-2.5 rounded-lg 
               bg-white/[0.02] hover:bg-white/[0.06] border border-transparent hover:border-white/10
               transition-all duration-200 group relative"
  >
    <div className="relative" style={{ color: color || 'rgba(255,255,255,0.5)' }}>
      {icon}
      {badge}
    </div>
    <span className="text-[9px] text-white/40 group-hover:text-white/60 font-medium uppercase tracking-wider transition-colors">
      {label}
    </span>
  </button>
));

QuickActionButton.displayName = 'QuickActionButton';

// Session History List
const SessionHistoryList = memo<{
  sessions: Session[];
  onViewSession: (sessionId: string) => void;
  formatDate: (date: Date) => string;
  formatDuration: (start: Date, end: Date | null) => string;
  getScoreColor: (score: number | null) => string;
}>(({ sessions, onViewSession, formatDate, formatDuration, getScoreColor }) => {
  if (sessions.length === 0) {
    return (
      <div className="text-center py-4 text-white/30">
        <Target className="w-6 h-6 mx-auto mb-1.5 opacity-50" />
        <p className="text-xs">No sessions yet</p>
        <p className="text-[10px] mt-0.5 text-white/20">Start one to begin tracking</p>
      </div>
    );
  }

  return (
    <div className="space-y-1.5 max-h-[250px] overflow-y-auto pr-1">
      {sessions.map((session) => {
        const displayScore = (session.focusScore && session.focusScore > 0)
          ? session.focusScore
          : ((session.totalPages ?? 0) > 0 
              ? Math.round(((session.focusedPages ?? 0) / (session.totalPages ?? 1)) * 100)
              : (session.endedAt ? 100 : null));
        
        return (
          <button
            key={session.id}
            onClick={() => onViewSession(session.id)}
            className="w-full text-left p-2.5 rounded-lg bg-white/[0.02] hover:bg-white/[0.05] 
                       border border-transparent hover:border-white/10 transition-all duration-200 group"
          >
            <div className="flex items-start justify-between mb-1">
              <span className="text-[10px] text-white/40 uppercase tracking-wider">
                {formatDate(session.startedAt)}
              </span>
              {displayScore !== null && (
                <div className={`flex items-center gap-1 ${getScoreColor(displayScore)}`}>
                  <TrendingUp className="w-3 h-3" />
                  <span className="text-xs font-mono font-medium">{displayScore}%</span>
                </div>
              )}
            </div>
            <p className="text-xs text-white/70 line-clamp-2 mb-1.5">{session.goal}</p>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1 text-[10px] text-white/30">
                <Clock className="w-3 h-3" />
                {formatDuration(session.startedAt, session.endedAt)}
              </div>
              <Eye className="w-3 h-3 text-white/20 group-hover:text-white/40 transition-colors" />
            </div>
          </button>
        );
      })}
    </div>
  );
});

SessionHistoryList.displayName = 'SessionHistoryList';

// ============= Main Sidebar Component =============

const Sidebar: React.FC<SidebarProps> = ({
  expanded,
  onToggle,
  currentSession,
  sessions,
  onNewSession,
  onEndSession,
  onViewSession,
  onSettingsClick,
  onImportClick,
  onHistoryClick,
  onAlbumsClick,
  onExtensionsClick,
  onFocusLockClick,
  focusLockActive,
  onShowToast,
  grayscaleLogo,
  onDeviceSyncClick,
  isSyncConnected,
  vibrancyColor,
  activeView,
  onViewChange,
}) => {
  // Helper for vibrancy-aware colors
  const getVibrancyRgb = useCallback(() => {
    if (!vibrancyColor) return null;
    const hex = vibrancyColor.replace('#', '');
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return `${r}, ${g}, ${b}`;
  }, [vibrancyColor]);
  
  // Session end animation state
  const [isEndingSession, setIsEndingSession] = useState(false);
  const [endingSessionGoal, setEndingSessionGoal] = useState('');
  const [showStartButton, setShowStartButton] = useState(true);
  
  // Handle session end with animation
  const handleEndSessionWithAnimation = useCallback(() => {
    if (currentSession) {
      setEndingSessionGoal(currentSession.goal);
      setIsEndingSession(true);
      setShowStartButton(false);
      onEndSession();
    }
  }, [currentSession, onEndSession]);
  
  // When session ends naturally (currentSession becomes null)
  useEffect(() => {
    if (!currentSession && !isEndingSession) {
      setShowStartButton(true);
    }
  }, [currentSession, isEndingSession]);
  
  // Animation complete callback
  const handleEndAnimationComplete = useCallback(() => {
    setIsEndingSession(false);
    setShowStartButton(true);
  }, []);
  
  const formatDuration = useCallback((start: Date, end: Date | null): string => {
    const endTime = end ? new Date(end).getTime() : Date.now();
    const diffMs = endTime - new Date(start).getTime();
    const mins = Math.floor(diffMs / 60000);
    const hours = Math.floor(mins / 60);
    return hours > 0 ? `${hours}h ${mins % 60}m` : `${mins}m`;
  }, []);

  const getScoreColor = useCallback((score: number | null): string => {
    if (score === null) return 'text-slate-400';
    if (score >= 80) return 'text-emerald-400';
    if (score >= 60) return 'text-amber-400';
    return 'text-red-400';
  }, []);

  const formatDate = useCallback((date: Date): string => {
    const now = new Date();
    const d = new Date(date);
    
    if (d.toDateString() === now.toDateString()) return 'Today';
    
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }, []);

  const pastSessions = sessions.filter(s => s.id !== currentSession?.id).slice(0, 8);

  // Width driven by expanded state - CSS handles smooth animation
  const sidebarWidth = expanded ? 320 : 12;

  // Hover trigger for opening (stays open until user clicks collapse)
  const hoverTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  
  // Handle hover enter on trigger edge - opens sidebar
  const handleMouseEnter = useCallback(() => {
    if (!expanded) {
      // Small delay before expanding to prevent accidental triggers
      hoverTimeoutRef.current = setTimeout(() => {
        onToggle(true);
      }, 120);
    }
  }, [expanded, onToggle]);
  
  // Handle hover leave - just cancel pending open, don't auto-close
  const handleMouseLeave = useCallback(() => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    // Sidebar stays open - user must click collapse button
  }, []);
  
  // Cleanup timeouts
  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
    };
  }, []);
  
  // Handle collapse button click - only way to close
  const handleCollapse = useCallback(() => {
    onToggle(false);
  }, [onToggle]);

  // Tab state: 'ai' or 'browser'
  const [activeTab, setActiveTab] = useState<'ai' | 'browser'>('browser');
  
  // Keyboard shortcuts
  useEffect(() => {
    if (!expanded) return;
    
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only handle when sidebar is focused (not when typing in inputs)
      const activeElement = document.activeElement;
      if (activeElement && (
        activeElement.tagName === 'INPUT' || 
        activeElement.tagName === 'TEXTAREA' ||
        activeElement.getAttribute('contenteditable') === 'true'
      )) {
        return;
      }
      
      // Escape to collapse sidebar
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCollapse();
      }
      
      // Arrow keys to switch tabs
      if (e.key === 'ArrowLeft' && activeTab === 'browser') {
        e.preventDefault();
        setActiveTab('ai');
      } else if (e.key === 'ArrowRight' && activeTab === 'ai') {
        e.preventDefault();
        setActiveTab('browser');
      }
    };
    
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [expanded, handleCollapse, activeTab]);

  // Show content based on expanded state
  const showContent = expanded;
  // Show trigger when collapsed
  const showTrigger = !expanded;

  return (
    <div
      className="h-full flex flex-col flex-shrink-0 relative z-50 overflow-hidden sidebar-container"
      style={{
        width: sidebarWidth,
        minWidth: sidebarWidth,
        background: showContent ? 'rgba(10, 10, 15, 0.98)' : 'transparent',
        borderRight: showContent ? '1px solid rgba(255, 255, 255, 0.06)' : 'none',
      }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {/* Trigger edge indicator - visible when collapsed or collapsing */}
      {showTrigger && (
        <div className="absolute inset-0 flex items-center justify-center cursor-pointer sidebar-trigger-edge">
          <div 
            className="w-[3px] h-16 rounded-full transition-all duration-200"
            style={{
              background: 'rgba(255,255,255,0.2)',
              boxShadow: '0 0 8px rgba(255,255,255,0.1)',
            }}
          />
        </div>
      )}
      
      {/* Main sidebar content - show when wide enough */}
      {showContent && (
        <div className="flex flex-col h-full">
          {/* Header with Logo */}
          <div className="h-[52px] flex items-center drag-region px-4">
            <div className="flex items-center gap-2.5">
              <img 
                src={logoImage} 
                alt="Lockin" 
                className="w-7 h-7 object-contain flex-shrink-0"
                style={{ 
                  filter: grayscaleLogo ? 'grayscale(100%) contrast(1.1)' : 'none',
                }}
              />
              <span className={`font-display font-bold text-lg whitespace-nowrap ${grayscaleLogo ? 'text-white' : 'gradient-text'}`}>
                Lockin
              </span>
            </div>
            <div className="flex-1" />
            <button
              onClick={(e) => { e.stopPropagation(); handleCollapse(); }}
              className="no-drag p-1.5 rounded-lg hover:bg-white/10 flex-shrink-0 transition-colors"
              title="Collapse sidebar"
            >
              <ChevronLeft className="w-4 h-4 text-white/50" />
            </button>
          </div>

          {/* Simple Two-Tab Bar */}
          <div className="flex border-b border-white/5">
            <button
              onClick={() => setActiveTab('ai')}
              className={`flex-1 py-2 text-xs font-medium transition-colors relative ${
                activeTab === 'ai' ? 'text-white' : 'text-white/40 hover:text-white/60'
              }`}
            >
              Sid AI
              {activeTab === 'ai' && (
                <div 
                  className="absolute bottom-0 left-4 right-4 h-0.5 rounded-full"
                  style={{ background: vibrancyColor || '#a855f7' }}
                />
              )}
            </button>
            <button
              onClick={() => setActiveTab('browser')}
              className={`flex-1 py-2 text-xs font-medium transition-colors relative ${
                activeTab === 'browser' ? 'text-white' : 'text-white/40 hover:text-white/60'
              }`}
            >
              Browser
              {activeTab === 'browser' && (
                <div className="absolute bottom-0 left-4 right-4 h-0.5 rounded-full bg-white/50" />
              )}
            </button>
          </div>

          {/* Tab Content */}
          {activeTab === 'ai' ? (
            /* ===== SID AI TAB ===== */
            <div className="flex-1 overflow-hidden">
              <Suspense
                fallback={
                  <div className="flex items-center justify-center py-16">
                    <Sparkles className="w-6 h-6 text-purple-400 animate-pulse" />
                  </div>
                }
              >
                <AgentView 
                  onOpenSettings={onSettingsClick}
                  onError={(err) => onShowToast?.(err, 'error')}
                  onOpenResult={(url) => {
                    (window as any).lockin?.createTab?.(url);
                  }}
                  vibrancyColor={vibrancyColor}
                  onCollapse={handleCollapse}
                />
              </Suspense>
            </div>
          ) : (
            /* ===== BROWSER TAB (Original Design) ===== */
            <div className="flex-1 px-3 py-3 overflow-y-auto overflow-x-hidden">
              {/* Current Session / Start Session */}
              <div className="mb-4">
                {currentSession ? (
                  <ActiveSessionCard
                    key={currentSession.id}
                    session={currentSession}
                    expanded={true}
                    onEndSession={handleEndSessionWithAnimation}
                  />
                ) : isEndingSession ? (
                  <SessionEndAnimation
                    expanded={true}
                    sessionGoal={endingSessionGoal}
                    onComplete={handleEndAnimationComplete}
                  />
                ) : showStartButton ? (
                  <StartSessionButton
                    onClick={onNewSession}
                    vibrancyColor={vibrancyColor}
                    getVibrancyRgb={getVibrancyRgb}
                  />
                ) : null}
              </div>

              {/* Session History */}
              <SessionHistoryList
                sessions={pastSessions}
                onViewSession={onViewSession}
                formatDate={formatDate}
                formatDuration={formatDuration}
                getScoreColor={getScoreColor}
              />

              {/* Quick Actions */}
              <QuickActionsGrid
                onHistoryClick={onHistoryClick}
                onAlbumsClick={onAlbumsClick}
                onDeviceSyncClick={onDeviceSyncClick!}
                onExtensionsClick={onExtensionsClick}
                onImportClick={onImportClick}
                onSettingsClick={onSettingsClick}
                isSyncConnected={isSyncConnected}
              />

              {/* Extensions Panel */}
              <ActiveExtensionsPanel
                hasActiveSession={!!currentSession}
                onFocusLockClick={onFocusLockClick}
                focusLockActive={focusLockActive}
                onShowToast={onShowToast}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default memo(Sidebar);
