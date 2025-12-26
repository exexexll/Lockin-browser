import React, { useEffect, useState, memo, useCallback } from 'react';
import {
  ChevronLeft,
  Plus,
  Clock,
  Target,
  TrendingUp,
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
} from 'lucide-react';
import logoImage from '../assets/logo.png';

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
const ActiveExtensionsPanel = memo<{
  hasActiveSession?: boolean;
  onFocusLockClick?: () => void;
  focusLockActive?: boolean;
  onShowToast?: (message: string, type: 'success' | 'error') => void;
}>(({ hasActiveSession, onFocusLockClick, focusLockActive, onShowToast }) => {
  const [extensions, setExtensions] = useState<Extension[]>([]);
  const [chromeExtensions, setChromeExtensions] = useState<ChromeExtensionQuickToggle[]>([]);
  const [isExpanded, setIsExpanded] = useState(true);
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

  const enabledExtensions = extensions.filter(e => e.type === 'builtin');
  const hasAnyExtensions = enabledExtensions.length > 0 || chromeExtensions.length > 0;
  
  if (!hasAnyExtensions) return null;

  return (
    <div className="mt-1 ml-8 mr-2">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex items-center gap-1 text-[10px] text-white/40 hover:text-white/60 mb-1"
      >
        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        Quick Toggles
      </button>
      
        {isExpanded && (
            <div className="max-h-[160px] overflow-y-auto space-y-0.5 pr-1 scrollbar-thin">
              {enabledExtensions.map(ext => (
                <button
                  key={ext.id}
                  onClick={() => handleToggle(ext)}
                  disabled={loading === ext.id}
              className={`w-full flex items-center justify-between p-1.5 rounded-lg text-xs ${
                    ext.enabled 
                  ? 'border' 
                      : 'bg-white/5 text-white/40 border border-transparent hover:bg-white/10'
                  } ${loading === ext.id ? 'opacity-50' : ''}`}
              style={ext.enabled ? {
                background: 'rgba(var(--lockin-accent-rgb), 0.2)',
                color: 'var(--lockin-accent)',
                borderColor: 'rgba(var(--lockin-accent-rgb), 0.3)',
              } : undefined}
                >
                  <div className="flex items-center gap-1.5">
                    {getExtensionIcon(ext.name)}
                    <span className="truncate text-[11px]">{ext.name}</span>
                  </div>
              <div 
                className="w-6 h-3.5 rounded-full"
                style={{ background: ext.enabled ? 'var(--lockin-accent)' : 'rgba(255,255,255,0.2)' }}
              >
                <div
                      className="w-2.5 h-2.5 mt-0.5 rounded-full bg-white"
                  style={{ transform: `translateX(${ext.enabled ? 12 : 2}px)` }}
                    />
                  </div>
                </button>
              ))}
              
              {chromeExtensions.map(ext => (
                <button
                  key={ext.id}
                  onClick={() => handleChromeToggle(ext)}
                  disabled={loading === ext.id}
              className={`w-full flex items-center justify-between p-1.5 rounded-lg text-xs ${
                    ext.enabled 
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' 
                      : 'bg-white/5 text-white/40 border border-transparent hover:bg-white/10'
                  } ${loading === ext.id ? 'opacity-50' : ''}`}
                >
                  <div className="flex items-center gap-1.5">
                    {ext.iconBase64 ? (
                  <img src={`data:image/png;base64,${ext.iconBase64}`} alt="" className="w-3.5 h-3.5 rounded" />
                    ) : (
                      <Puzzle className="w-3.5 h-3.5" />
                    )}
                    <span className="truncate text-[11px]">{ext.name.split(' ')[0]}</span>
                  </div>
              <div className={`w-6 h-3.5 rounded-full ${ext.enabled ? 'bg-emerald-500' : 'bg-white/20'}`}>
                <div
                      className="w-2.5 h-2.5 mt-0.5 rounded-full bg-white"
                  style={{ transform: `translateX(${ext.enabled ? 12 : 2}px)` }}
                    />
                  </div>
                </button>
              ))}
            </div>
        )}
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

  if (!expanded) {
  return (
    <div
        className="rounded-xl p-2"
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

  return (
    <div
      className="rounded-xl p-3"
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

// Sidebar Button - Memoized
const SidebarButton = memo<{
  onClick: () => void;
  expanded: boolean;
  icon: React.ReactNode;
  label: string;
  badge?: React.ReactNode;
}>(({ onClick, expanded, icon, label, badge }) => (
  <button
    onClick={onClick}
    className={`w-full flex items-center p-2 rounded-lg hover:bg-white/5 ${expanded ? 'justify-start gap-3' : 'justify-center'}`}
  >
    <div className="relative flex-shrink-0">
      {icon}
      {badge}
    </div>
    {expanded && <span className="text-sm text-white/60">{label}</span>}
  </button>
));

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
}) => {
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

  const sidebarWidth = expanded ? 320 : 60;
  
  // Track transitioning state for will-change optimization
  const [isTransitioning, setIsTransitioning] = useState(false);
  const transitionTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  
  // Trigger transition state when expanded changes
  useEffect(() => {
    setIsTransitioning(true);
    // Clear any existing timeout
    if (transitionTimeoutRef.current) {
      clearTimeout(transitionTimeoutRef.current);
    }
    // Remove transitioning class after animation completes (200ms)
    transitionTimeoutRef.current = setTimeout(() => {
      setIsTransitioning(false);
    }, 220);
    
    return () => {
      if (transitionTimeoutRef.current) {
        clearTimeout(transitionTimeoutRef.current);
      }
    };
  }, [expanded]);

  return (
    <div
      className={`h-full flex flex-col flex-shrink-0 relative z-20 overflow-hidden sidebar-container ${isTransitioning ? 'transitioning' : ''}`}
      style={{
        width: sidebarWidth,
        minWidth: sidebarWidth,
      }}
      onClick={!expanded ? () => onToggle(true) : undefined}
    >
      {/* Click overlay for collapsed state */}
      {!expanded && (
        <div 
          className="absolute inset-0 z-50 hover:bg-white/5 cursor-pointer"
          onClick={() => onToggle(true)}
        />
      )}
      
      {/* Header */}
      <div className="h-[52px] flex items-center drag-region px-4">
        <div className="flex items-center gap-2.5">
          <img 
            src={logoImage} 
            alt="Lockin" 
            className="w-7 h-7 object-contain flex-shrink-0"
            style={{ filter: grayscaleLogo ? 'grayscale(100%) contrast(1.1)' : 'none' }}
          />
          <span 
            className={`font-display font-bold text-lg whitespace-nowrap ${grayscaleLogo ? 'text-white' : 'gradient-text'}`}
            style={{
              opacity: expanded ? 1 : 0,
              transform: expanded ? 'translateX(0)' : 'translateX(-8px)',
              transition: 'opacity 150ms ease-out, transform 150ms ease-out',
              pointerEvents: expanded ? 'auto' : 'none',
            }}
          >
            Lockin
          </span>
        </div>
        <div className="flex-1" style={{ display: expanded ? 'block' : 'none' }} />
          <button
          onClick={(e) => { e.stopPropagation(); onToggle(false); }}
          className="no-drag p-1.5 rounded-lg hover:bg-white/10 flex-shrink-0"
          style={{
            opacity: expanded ? 1 : 0,
            transform: expanded ? 'translateX(0)' : 'translateX(8px)',
            transition: 'opacity 150ms ease-out, transform 150ms ease-out',
            pointerEvents: expanded ? 'auto' : 'none',
          }}
          >
            <ChevronLeft className="w-4 h-4 text-white/50" />
          </button>
      </div>

      {/* Current Session */}
      <div className="py-2 px-3">
        {currentSession ? (
          <ActiveSessionCard
            session={currentSession}
            expanded={expanded}
            onEndSession={onEndSession}
          />
        ) : (
          <button
            onClick={onNewSession}
            className="w-full rounded-2xl flex items-center group hover:brightness-110"
            style={{
              background: 'linear-gradient(135deg, rgba(var(--lockin-accent-rgb), 0.15) 0%, rgba(var(--lockin-accent-rgb), 0.05) 100%)',
              border: '1px solid rgba(var(--lockin-accent-rgb), 0.2)',
              padding: expanded ? 12 : 8,
              gap: expanded ? 12 : 0,
              justifyContent: expanded ? 'flex-start' : 'center',
            }}
          >
            <div 
              className="rounded-xl flex items-center justify-center group-hover:scale-105 flex-shrink-0"
              style={{
                background: 'rgba(var(--lockin-accent-rgb), 0.2)',
                width: expanded ? 40 : 32,
                height: expanded ? 40 : 32,
              }}
            >
              <Plus style={{ color: 'var(--lockin-accent)', width: expanded ? 20 : 16, height: expanded ? 20 : 16 }} />
            </div>
            {expanded && (
              <div className="text-left">
                <p className="text-sm font-bold text-white/90 whitespace-nowrap">Start Focus Session</p>
                <p className="text-[10px] text-white/40 whitespace-nowrap uppercase tracking-wider">Define your goal</p>
            </div>
            )}
          </button>
        )}
      </div>

      {/* Session History */}
      <div className={`flex-1 px-3 py-2 ${expanded ? 'overflow-y-auto overflow-x-hidden' : 'overflow-hidden'}`}>
        {expanded && (
          <div>
          <div className="flex items-center gap-2 mb-3 px-1">
                <Clock className="w-4 h-4 text-white/40" />
              <span className="text-xs font-medium text-white/40 uppercase tracking-wider">Recent Sessions</span>
              </div>
              
              <div className="space-y-2">
              {pastSessions.map((session) => (
                  <button
                    key={session.id}
                    onClick={() => onViewSession(session.id)}
                  className="w-full text-left p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.06] border border-white/5 group"
                  >
                    <div className="flex items-start justify-between mb-2">
                    <span className="text-xs text-white/40">{formatDate(session.startedAt)}</span>
                      {session.focusScore !== null && (
                        <div className={`flex items-center gap-1 ${getScoreColor(session.focusScore)}`}>
                          <TrendingUp className="w-3 h-3" />
                        <span className="text-xs font-mono font-medium">{session.focusScore}%</span>
                        </div>
                      )}
                    </div>
                  <p className="text-sm text-white/80 line-clamp-2 mb-2">{session.goal}</p>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1 text-xs text-white/30">
                        <Clock className="w-3 h-3" />
                        {formatDuration(session.startedAt, session.endedAt)}
                      </div>
                    <Eye className="w-3.5 h-3.5 text-white/20 group-hover:text-white/40" />
                    </div>
                  </button>
                ))}

                {pastSessions.length === 0 && (
                  <div className="text-center py-8 text-white/30">
                    <Target className="w-8 h-8 mx-auto mb-2 opacity-50" />
                    <p className="text-sm">No sessions yet</p>
                    <p className="text-xs mt-1">Start one to begin tracking</p>
                  </div>
                )}
              </div>
            </div>
        )}
      </div>

      {/* Bottom actions */}
      <div className="p-3 border-t border-white/5 space-y-1">
        <SidebarButton onClick={onHistoryClick} expanded={expanded} icon={<History className="w-5 h-5 text-white/60" />} label="History" />
        <SidebarButton onClick={onAlbumsClick} expanded={expanded} icon={<Folder className="w-5 h-5 text-indigo-400" />} label="Albums" />
        <SidebarButton 
          onClick={onDeviceSyncClick!} 
          expanded={expanded} 
          icon={<Cloud className="w-5 h-5 text-emerald-400" />} 
          label="Device Sync"
          badge={isSyncConnected ? <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-green-400 rounded-full animate-pulse" /> : undefined}
        />
        <SidebarButton onClick={onExtensionsClick} expanded={expanded} icon={<Puzzle className="w-5 h-5 text-cyan-400" />} label="Extensions" />

        <div className="h-px bg-white/5 my-2 mx-2" />

          {expanded && (
          <>
            <div className="px-4 py-2">
              <p className="text-[10px] font-bold text-white/20 uppercase tracking-[0.2em] mb-2">Extensions</p>
            </div>
          <ActiveExtensionsPanel 
            hasActiveSession={!!currentSession}
            onFocusLockClick={onFocusLockClick}
            focusLockActive={focusLockActive}
            onShowToast={onShowToast}
          />
          </>
        )}

        <SidebarButton onClick={onImportClick} expanded={expanded} icon={<Download className="w-5 h-5 text-white/60" />} label="Import Data" />
        <SidebarButton onClick={onSettingsClick} expanded={expanded} icon={<Settings className="w-5 h-5 text-white/60" />} label="Settings" />
      </div>
    </div>
  );
};

export default memo(Sidebar);
