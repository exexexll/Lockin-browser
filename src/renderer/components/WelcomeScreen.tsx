import React, { useState, useEffect, useRef, useCallback, memo } from 'react';
import { Search, HelpCircle, Sparkles, Clock, X, ChevronRight, Loader2 } from 'lucide-react';

// Import search engine icons
import GoogleIcon from '../assets/Google.png';
import BingIcon from '../assets/Bing.png';
import DuckduckgoIcon from '../assets/Duckduckgo.png';
import BraveIcon from '../assets/Brave.png';
import EcosiaIcon from '../assets/Ecosia.png';
import YoutubeIcon from '../assets/youtube.png';
import PerplexityIcon from '../assets/perplexity.png';

// Search engine configurations
export const SEARCH_ENGINES = {
  google: {
    name: 'Google',
    url: 'https://www.google.com/search?q=',
    icon: GoogleIcon,
  },
  bing: {
    name: 'Bing',
    url: 'https://www.bing.com/search?q=',
    icon: BingIcon,
  },
  duckduckgo: {
    name: 'DuckDuckGo',
    url: 'https://duckduckgo.com/?q=',
    icon: DuckduckgoIcon,
  },
  brave: {
    name: 'Brave',
    url: 'https://search.brave.com/search?q=',
    icon: BraveIcon,
  },
  ecosia: {
    name: 'Ecosia',
    url: 'https://www.ecosia.org/search?q=',
    icon: EcosiaIcon,
  },
  youtube: {
    name: 'YouTube',
    url: 'https://www.youtube.com/results?search_query=',
    icon: YoutubeIcon,
  },
  perplexity: {
    name: 'Perplexity',
    url: 'https://www.perplexity.ai/search?q=',
    icon: PerplexityIcon,
  },
} as const;

export type SearchEngineKey = keyof typeof SEARCH_ENGINES;

// Helper to get current search engine
export const getSelectedSearchEngine = (): SearchEngineKey => {
  return (localStorage.getItem('lockin-search-engine') as SearchEngineKey) || 'google';
};

export const getSearchUrl = (query: string): string => {
  const engine = SEARCH_ENGINES[getSelectedSearchEngine()];
  return `${engine.url}${encodeURIComponent(query)}`;
};

interface WelcomeScreenProps {
  onStartSession: () => void;
  onStartResearch?: (query: string) => void;
  onViewAllResearch?: () => void;
  backgroundImage?: string;
  backgroundDim?: number;
}

interface FocusStats {
  avgFocusScore: number;
  totalMinutes: number;
  recentScores: number[];
  sessionCount: number;
}

interface ResearchHistory {
  id: string;
  query: string;
  refinedQuery?: string;
  summary: string;
  totalResults: number;
  albumsCreated: string[];
  createdAt: string;
  deviceType: string;
}

type TimePeriod = 'day' | 'week' | 'month';

const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ 
  onStartSession, 
  onStartResearch,
  onViewAllResearch,
  backgroundImage, 
  backgroundDim = 0.7 
}) => {
  const [searchValue, setSearchValue] = useState('');
  const [stats, setStats] = useState<FocusStats>({ avgFocusScore: 0, totalMinutes: 0, recentScores: [], sessionCount: 0 });
  const [timePeriod, setTimePeriod] = useState<TimePeriod>('week');
  const [isResearchMode, setIsResearchMode] = useState(false);
  const [showTooltip, setShowTooltip] = useState(false);
  const [researchHistory, setResearchHistory] = useState<ResearchHistory[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  
  // Search engine selection
  const [searchEngine, setSearchEngine] = useState<SearchEngineKey>(() => {
    return (localStorage.getItem('lockin-search-engine') as SearchEngineKey) || 'google';
  });
  
  const inputRef = useRef<HTMLInputElement>(null);

  // Editable title state
  const [titleText, setTitleText] = useState(() => {
    return localStorage.getItem('lockin-title') || 'LOCK. IN.';
  });
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  
  // Focus input when editing starts
  useEffect(() => {
    if (isEditingTitle && titleInputRef.current) {
      titleInputRef.current.focus();
      titleInputRef.current.select();
    }
  }, [isEditingTitle]);
  
  // Save title to localStorage
  const saveTitle = () => {
    const trimmed = titleText.trim() || 'LOCK. IN.';
    setTitleText(trimmed);
    localStorage.setItem('lockin-title', trimmed);
    setIsEditingTitle(false);
  };

  // Load stats on mount and period change
  useEffect(() => {
    fetchStats(timePeriod);
  }, [timePeriod]);

  // Load research history
  useEffect(() => {
    loadResearchHistory();
    
    // Check if user has seen tooltip
    const hasSeenTooltip = localStorage.getItem('lockin-research-tooltip-seen');
    if (!hasSeenTooltip) {
      setShowTooltip(true);
    }
  }, []);

  // Detect / command modes for research
  useEffect(() => {
    setIsResearchMode(searchValue.startsWith('/'));
  }, [searchValue]);

  const loadResearchHistory = async () => {
    try {
      const history = await window.lockin?.getResearchHistory?.(5) || [];
      setResearchHistory(history);
    } catch (e) {
      console.error('Failed to load research history:', e);
    }
  };

  const fetchStats = async (period: TimePeriod) => {
    try {
      const sessions = await window.lockin?.getSessions?.() || [];
      const now = new Date();
      let cutoffDate = new Date();
      
      if (period === 'day') {
        cutoffDate.setHours(now.getHours() - 24);
      } else if (period === 'week') {
        cutoffDate.setDate(now.getDate() - 7);
      } else {
        cutoffDate.setMonth(now.getMonth() - 1);
      }
      
      const filteredSessions = sessions.filter((s: any) => {
        const sessionDate = new Date(s.startedAt);
        return sessionDate >= cutoffDate;
      });
      
      const completedSessions = filteredSessions.filter((s: any) => s.endedAt);
      
      const scoresForAvg: number[] = [];
      const scoresForGraph: number[] = [];
      
      completedSessions.slice(0, 10).forEach((s: any) => {
        let score = 0;
        if (s.focusScore !== null && s.focusScore !== undefined && s.focusScore > 0) {
          score = s.focusScore;
        } else if (s.startedAt && s.endedAt) {
          const durationMins = (new Date(s.endedAt).getTime() - new Date(s.startedAt).getTime()) / 60000;
          score = Math.min(100, Math.round((durationMins / 60) * 100));
        }
        if (score > 0) {
          scoresForAvg.push(score);
        }
        scoresForGraph.push(score);
      });
      
      const avg = scoresForAvg.length > 0 
        ? Math.round(scoresForAvg.reduce((a, b) => a + b, 0) / scoresForAvg.length) 
        : 0;
      
      const totalMins = filteredSessions.reduce((acc: number, s: any) => {
        if (s.startedAt) {
          const start = new Date(s.startedAt).getTime();
          const end = s.endedAt ? new Date(s.endedAt).getTime() : Date.now();
          return acc + Math.round((end - start) / 60000);
        }
        return acc;
      }, 0);
      
      setStats({
        avgFocusScore: avg,
        totalMinutes: totalMins,
        recentScores: scoresForGraph.slice(0, 7).reverse(),
        sessionCount: filteredSessions.length,
      });
    } catch (e) {
      console.error('Failed to fetch stats:', e);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchValue.trim();
    if (!query) return;

    // Check for /sid command - redirect to selected search engine then show Sid
    if (query.toLowerCase().startsWith('/sid')) {
      const message = query.slice(4).trim() || 'hello';
      setSearchValue('');
      // Navigate to the selected search engine first
      const engineConfig = SEARCH_ENGINES[searchEngine];
      const searchHomeUrl = engineConfig.url.replace(/search\?q=$|\/search\?q=$|\?q=$|\/\?q=$|results\?search_query=$/i, '').replace(/\/$/, '');
      window.lockin?.navigate?.(searchHomeUrl || 'https://www.google.com');
      // Then send Sid message after page loads
      setTimeout(async () => {
        try {
          await window.lockin?.sidEnable?.();
          await window.lockin?.sidSendMessage?.(message);
        } catch (e) {
          console.error('[WelcomeScreen] Sid error:', e);
        }
      }, 1500);
      return;
    }

    // Check for / prefix for AI research
    if (query.startsWith('/')) {
      const researchQuery = query.slice(1).trim();
      if (researchQuery && onStartResearch) {
        setIsSearching(true);
        try {
          await onStartResearch(researchQuery);
        } finally {
          setIsSearching(false);
          setSearchValue('');
        }
      }
      return;
    }

    // Regular search using selected engine
    const engine = SEARCH_ENGINES[searchEngine];
    window.lockin?.navigate?.(`${engine.url}${encodeURIComponent(query)}`);
  };

  const dismissTooltip = useCallback(() => {
    setShowTooltip(false);
    localStorage.setItem('lockin-research-tooltip-seen', 'true');
  }, []);

  // Change search engine
  const changeSearchEngine = (engine: SearchEngineKey) => {
    setSearchEngine(engine);
    localStorage.setItem('lockin-search-engine', engine);
  };

  const formatTime = (minutes: number) => {
    if (minutes === 0) return '0m';
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  };

  const formatTimeAgo = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);
    
    if (seconds < 60) return 'just now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86400)}d ago`;
  };

  const generateGraphPath = () => {
    const scores = stats.recentScores;
    if (scores.length < 2) return '';
    
    const width = 140;
    const height = 40;
    const padding = 4;
    const graphWidth = width - padding * 2;
    const graphHeight = height - padding * 2;
    
    const points = scores.map((score, i) => {
      const x = padding + (i / (scores.length - 1)) * graphWidth;
      const y = padding + graphHeight - (score / 100) * graphHeight;
      return `${x},${y}`;
    });
    
    return `M${points.join(' L')}`;
  };

  const handlePeriodChange = (period: TimePeriod) => {
    setTimePeriod(period);
  };

  return (
    <div className="h-full w-full flex flex-col items-center justify-center bg-[#0a0a0a] relative overflow-hidden">
      {/* Custom Background */}
      {backgroundImage && (
        <>
          <img 
            src={backgroundImage}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            loading="eager"
            decoding="async"
          />
          <div 
            className="absolute inset-0 bg-black transition-opacity duration-300"
            style={{ opacity: backgroundDim }}
          />
        </>
      )}
      
      {/* Editable Title */}
      <div className="mb-8 relative z-10">
        {isEditingTitle ? (
          <input
            ref={titleInputRef}
            type="text"
            value={titleText}
            onChange={(e) => setTitleText(e.target.value)}
            onBlur={saveTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') saveTitle();
              if (e.key === 'Escape') {
                setTitleText(localStorage.getItem('lockin-title') || 'LOCK. IN.');
                setIsEditingTitle(false);
              }
            }}
            className="text-6xl md:text-7xl font-black tracking-tight text-white bg-transparent border-b-2 border-white/30 focus:border-white/60 outline-none text-center px-4 py-2 min-w-[200px]"
            style={{ 
              fontFamily: "'Inter', 'SF Pro Display', -apple-system, sans-serif",
              letterSpacing: '-0.02em'
            }}
            maxLength={30}
          />
        ) : (
          <h1 
            onClick={() => setIsEditingTitle(true)}
            className="text-6xl md:text-7xl font-black tracking-tight text-white cursor-pointer hover:text-white/80 transition-colors select-none"
            style={{ 
              fontFamily: "'Inter', 'SF Pro Display', -apple-system, sans-serif",
              letterSpacing: '-0.02em',
              textShadow: '0 4px 20px rgba(0,0,0,0.5)'
            }}
            title="Click to edit"
          >
            {titleText}
          </h1>
        )}
      </div>
      
      {/* Search box with help button */}
      <form onSubmit={handleSearch} className="w-full max-w-lg px-6 mb-10 relative z-10">
        <div className="relative flex items-center gap-2">
          <div className="relative flex-1">
            {isResearchMode ? (
              <Sparkles className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-indigo-400 pointer-events-none" />
            ) : (
              <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-white/30 pointer-events-none" />
            )}
            <input
              ref={inputRef}
              type="text"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              placeholder={isResearchMode ? "What would you like to research?" : `Search with ${SEARCH_ENGINES[searchEngine].name} or type / for AI...`}
              className={`w-full py-4 pl-14 pr-28 bg-white/[0.05] border rounded-2xl text-white text-base placeholder-white/30 focus:outline-none transition-all truncate ${
                isResearchMode 
                  ? 'border-indigo-500/50 focus:border-indigo-400 bg-indigo-500/5' 
                  : 'border-white/[0.1] focus:border-white/25 focus:bg-white/[0.08]'
              }`}
              disabled={isSearching}
            />
            
            {/* AI Research mode indicator */}
            {isResearchMode && (
              <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-2">
                {isSearching ? (
                  <Loader2 className="w-4 h-4 text-indigo-400 animate-spin" />
                ) : (
                  <span className="text-xs text-indigo-400 bg-indigo-500/10 px-2 py-1 rounded">
                    AI Research
                  </span>
                )}
              </div>
            )}
          </div>
          
          {/* Help button */}
          <button
            type="button"
            onClick={() => setShowTooltip(!showTooltip)}
            className="w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/5 transition-colors text-white/30 hover:text-white/60"
            title="How to use AI Research"
          >
            <HelpCircle className="w-5 h-5" />
          </button>
        </div>

        {/* Tooltip for new users - appears above search box */}
        {showTooltip && (
          <div className="absolute left-6 right-6 bottom-full mb-3 bg-[#1a1a24] border border-white/10 rounded-xl p-4 shadow-2xl z-30">
            <button
              onClick={dismissTooltip}
              className="absolute top-3 right-3 text-white/30 hover:text-white/60 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-indigo-500/20 flex items-center justify-center flex-shrink-0">
                <Sparkles className="w-4 h-4 text-indigo-400" />
              </div>
              <div>
                <h4 className="text-sm font-medium text-white mb-1">AI Research Concierge</h4>
                <p className="text-xs text-white/50 mb-2">
                  Type <code className="bg-white/10 px-1.5 py-0.5 rounded text-indigo-300">/</code> followed by your research query to let AI find, analyze, and organize sources for you.
                </p>
                <p className="text-xs text-white/40">
                  Example: <code className="text-white/60">/climate change research articles</code>
                </p>
              </div>
            </div>
          </div>
        )}
      </form>
      
      {/* Search Engine Switcher */}
      <div className="flex items-center gap-2 mb-8 relative z-10 bg-white/5 rounded-full px-2 py-1.5">
        {(Object.keys(SEARCH_ENGINES) as SearchEngineKey[]).map((key) => {
          const engine = SEARCH_ENGINES[key];
          const isSelected = searchEngine === key;
          return (
            <button
              key={key}
              onClick={() => changeSearchEngine(key)}
              className={`
                relative p-2 rounded-full transition-all duration-200
                ${isSelected 
                  ? 'bg-white/15 ring-2 ring-white/30 scale-110' 
                  : 'opacity-50 hover:opacity-100 hover:bg-white/10'
                }
              `}
              title={engine.name}
            >
              <img 
                src={engine.icon} 
                alt={engine.name}
                className="w-6 h-6 object-contain"
              />
            </button>
          );
        })}
      </div>
      
      {/* Focus Stats */}
      <div className="flex items-center gap-10 text-white/40 relative z-10">
        <div className="text-center">
          <div className="text-4xl font-light text-white/80">
            {stats.avgFocusScore > 0 ? `${stats.avgFocusScore}%` : '—'}
          </div>
          <div className="text-xs uppercase tracking-wider mt-1 text-white/40">Avg Focus</div>
        </div>
        
        <div className="flex flex-col items-center">
          <svg width="140" height="40" className="opacity-80 mb-2">
            {stats.recentScores.length > 1 && stats.recentScores.some(s => s > 0) ? (
              <>
                <line x1="4" y1="10" x2="136" y2="10" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                <line x1="4" y1="20" x2="136" y2="20" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                <line x1="4" y1="30" x2="136" y2="30" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                <path
                  d={generateGraphPath()}
                  fill="none"
                  stroke="rgba(130,180,255,0.7)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {stats.recentScores.map((score, i) => {
                  const x = 4 + (i / Math.max(stats.recentScores.length - 1, 1)) * 132;
                  const y = 4 + 32 - (score / 100) * 32;
                  return <circle key={i} cx={x} cy={y} r="3" fill="rgba(130,180,255,0.9)" />;
                })}
              </>
            ) : (
              <text x="70" y="24" textAnchor="middle" fill="rgba(255,255,255,0.25)" fontSize="12">No data yet</text>
            )}
          </svg>
          <div className="flex gap-1.5">
            {(['day', 'week', 'month'] as TimePeriod[]).map(period => (
              <button
                key={period}
                type="button"
                onClick={() => handlePeriodChange(period)}
                className={`px-3 py-1.5 text-[10px] uppercase tracking-wider rounded-md cursor-pointer transition-all ${
                  timePeriod === period 
                    ? 'bg-white/15 text-white/70' 
                    : 'text-white/30 hover:text-white/50 hover:bg-white/5'
                }`}
              >
                {period === 'day' ? '24h' : period === 'week' ? '7d' : '30d'}
              </button>
            ))}
          </div>
        </div>
        
        <div className="text-center">
          <div className="text-4xl font-light text-white/80">
            {stats.totalMinutes > 0 ? formatTime(stats.totalMinutes) : '—'}
          </div>
          <div className="text-xs uppercase tracking-wider mt-1 text-white/40">Time Focused</div>
        </div>
      </div>
      
      {/* Session count hint */}
      {stats.sessionCount > 0 && (
        <div className="mt-6 text-[11px] text-white/20 relative z-10">
          {stats.sessionCount} session{stats.sessionCount !== 1 ? 's' : ''} in this period
        </div>
      )}

      {/* AI Research History */}
      {researchHistory.length > 0 && (
        <div className="mt-10 w-full max-w-lg px-6 relative z-10">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-white/30" />
              <h3 className="text-xs uppercase tracking-wider text-white/40">Recent Research</h3>
            </div>
            {onViewAllResearch && researchHistory.length > 3 && (
              <button
                onClick={onViewAllResearch}
                className="text-xs text-indigo-400 hover:text-indigo-300 transition-colors"
              >
                View All ({researchHistory.length})
              </button>
            )}
          </div>
          <div className="space-y-2">
            {researchHistory.slice(0, 3).map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  // Directly open the research tab with this query
                  if (onStartResearch) {
                    onStartResearch(item.query);
                  }
                }}
                className="w-full text-left px-4 py-3 bg-white/[0.03] hover:bg-white/[0.06] border border-white/5 rounded-xl transition-colors group"
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <Sparkles className="w-3 h-3 text-indigo-400 flex-shrink-0" />
                      <span className="text-sm text-white/80 truncate">{item.query}</span>
                    </div>
                    <div className="text-xs text-white/40 truncate">
                      {item.totalResults} sources • {formatTimeAgo(item.createdAt)}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-white/20 group-hover:text-white/40 transition-colors flex-shrink-0" />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
      
      <style>{`
        .head {
          transform-origin: 100px 28px;
          animation: head-look 12s ease-in-out infinite;
        }
        @keyframes head-look {
          0%, 100% { transform: translate(0, 0); }
          20%, 40% { transform: translate(-2px, 1px); }
          45%, 65% { transform: translate(0, -1px); }
          70%, 85% { transform: translate(2px, 0); }
        }
        .left-hand { animation: type-l 0.5s ease-in-out infinite; }
        .right-hand { animation: type-r 0.5s ease-in-out infinite; animation-delay: 0.15s; }
        @keyframes type-l { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(2px); } }
        @keyframes type-r { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(2px); } }
        .left-arm { transform-origin: 45px 85px; animation: arm-move 2s ease-in-out infinite; }
        .right-arm { transform-origin: 155px 85px; animation: arm-move 2s ease-in-out infinite; animation-delay: 0.5s; }
        @keyframes arm-move { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(1deg); } }
        .screen-glow { animation: glow 5s ease-in-out infinite; }
        @keyframes glow { 0%, 100% { fill: rgba(25,30,45,0.95); } 50% { fill: rgba(30,35,55,0.95); } }
        .screen-content { animation: content-pulse 6s ease-in-out infinite; }
        @keyframes content-pulse { 0%, 100% { opacity: 0.4; } 50% { opacity: 0.45; } }
      `}</style>
    </div>
  );
};

export default memo(WelcomeScreen);
