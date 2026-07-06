import React, { useState, useEffect, useRef, useCallback, memo } from 'react';
import { Search, HelpCircle, Sparkles, Clock, X, ChevronRight, Loader2 } from 'lucide-react';
import { useMusicVisualizer } from '../hooks/useMusicVisualizer';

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
  backgroundImage?: string;
  backgroundDim?: number;
  accentColor?: string;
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
  backgroundImage, 
  backgroundDim = 0.7,
  accentColor = '#6366f1'
}) => {
  // Music visualizer hook - for spinning disc and vibrancy toggle
  const { 
    activeTab, 
    musicTabs,
    hasMusic, 
    vibrancy,
    toggleVibrancy
  } = useMusicVisualizer();
  
  // Use active tab if available, otherwise use the first music tab
  // This ensures the disc shows even when music is paused
  const activeMusicTab = activeTab || (musicTabs.length > 0 ? musicTabs[0] : null);
  
  // CRITICAL: Derive isPlaying from activeMusicTab, NOT from the hook's activeTab
  // This ensures the disc spins when activeMusicTab is playing, even if activeTab is null
  const isMusicPlaying = activeMusicTab?.playback?.isPlaying ?? false;

  // ============ ARTWORK PERSISTENCE ============
  // Keep track of last successfully loaded artwork to prevent flickering
  const lastGoodArtworkRef = useRef<string | null>(null);
  
  // Update last good artwork when we have a valid one
  useEffect(() => {
    const currentArtwork = activeMusicTab?.artwork?.url;
    console.log('[WelcomeScreen] artwork check:', {
      tabId: activeMusicTab?.tabId?.slice(0,8),
      artworkUrl: currentArtwork?.slice(0, 60),
      lastGood: lastGoodArtworkRef.current?.slice(0, 60),
      track: activeMusicTab?.track?.title
    });
    if (currentArtwork && currentArtwork.length > 10) {
      lastGoodArtworkRef.current = currentArtwork;
    }
  }, [activeMusicTab?.artwork?.url, activeMusicTab?.tabId, activeMusicTab?.track?.title]);
  
  // Use last good artwork as fallback
  const discArtworkUrl = activeMusicTab?.artwork?.url || lastGoodArtworkRef.current;

  // ============ SMOOTH SONG TRANSITION SYSTEM ============
  // Track previous song for cross-fade transitions (GPU-efficient: opacity only)
  const [prevSongData, setPrevSongData] = useState<{
    artworkUrl: string | null;
    colors: { vibrant?: string; darkVibrant?: string; gradient?: string } | null;
    title: string | null;
  } | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [transitionPhase, setTransitionPhase] = useState<'idle' | 'fade-out'>('idle');
  const transitionTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  // Track the target title we're transitioning TO (to avoid re-triggering during same transition)
  const transitionTargetRef = useRef<string | null>(null);
  
  // Track if currently transitioning (ref to avoid stale closures)
  const isTransitioningRef = useRef(false);
  
  // Track last known title to force transitions even when other props change
  const lastTitleRef = useRef<string | null>(null);
  
  // Detect song changes and trigger cross-fade
  // Transition triggers on TITLE change (more reliable than artwork URL which may load later)
  useEffect(() => {
    const currentUrl = activeMusicTab?.artwork?.url || null;
    const currentTitle = activeMusicTab?.track?.title || null;
    const currentColors = activeMusicTab?.artwork?.colors || null;
    
    // Check if title actually changed (using ref for reliable comparison)
    const titleChanged = currentTitle && lastTitleRef.current !== currentTitle;
    
    if (titleChanged) {
      console.log('[Transition] Title changed from:', lastTitleRef.current, 'to:', currentTitle);
      
      // Check if we're already transitioning TO this same song
      if (transitionTargetRef.current === currentTitle) {
        console.log('[Transition] Already transitioning to this song, skipping');
        return;
      }
      
      // Capture previous song data BEFORE we start transitioning
      const previousData = {
        artworkUrl: prevSongData?.artworkUrl || lastGoodArtworkRef.current || null,
        colors: prevSongData?.colors || null,
        title: lastTitleRef.current,
      };
      
      // Set prev data immediately so transition layers have correct data
      if (previousData.artworkUrl || previousData.title) {
        setPrevSongData(previousData);
      }
      
      // Start NEW transition
      console.log('[Transition] Starting transition, prev data:', previousData.title);
      transitionTargetRef.current = currentTitle;
      isTransitioningRef.current = true;
      setIsTransitioning(true);
      setTransitionPhase('idle');
      
      // Clear any existing timeout
      if (transitionTimeoutRef.current) {
        clearTimeout(transitionTimeoutRef.current);
      }
      
      // Trigger fade-out after a small delay (for browser to paint)
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setTransitionPhase('fade-out');
        });
      });
      
      // End transition after animation completes (600ms for smoother fade)
      transitionTimeoutRef.current = setTimeout(() => {
        console.log('[Transition] Ending transition');
        isTransitioningRef.current = false;
        setIsTransitioning(false);
        setTransitionPhase('idle');
        transitionTargetRef.current = null;
        lastTitleRef.current = currentTitle;
        
        // Get the LATEST values at the end of transition
        setPrevSongData({
          artworkUrl: activeMusicTab?.artwork?.url || null,
          colors: activeMusicTab?.artwork?.colors || null,
          title: currentTitle,
        });
      }, 600);
      
    } else if (!lastTitleRef.current && currentTitle) {
      // First song - just set the data, no transition needed
      console.log('[Transition] First song, setting initial data:', currentTitle);
      lastTitleRef.current = currentTitle;
      setPrevSongData({
        artworkUrl: currentUrl,
        colors: currentColors,
        title: currentTitle,
      });
    } else if (lastTitleRef.current === currentTitle && !isTransitioningRef.current) {
      // Same song AND not transitioning - silently update artwork/colors when they become available
      if (currentUrl !== prevSongData?.artworkUrl || JSON.stringify(currentColors) !== JSON.stringify(prevSongData?.colors)) {
        setPrevSongData({
          artworkUrl: currentUrl,
          colors: currentColors,
          title: currentTitle,
        });
      }
    }
    
    return () => {
      if (transitionTimeoutRef.current) {
        clearTimeout(transitionTimeoutRef.current);
      }
    };
  }, [activeMusicTab?.artwork?.url, activeMusicTab?.track?.title, activeMusicTab?.artwork?.colors]);
  // ============ END TRANSITION SYSTEM ============

  // Helper to create color variants
  const getColorWithOpacity = (opacity: number) => {
    const hex = accentColor.replace('#', '');
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${opacity})`;
  };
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

  // Determine if we should show album art background (vibrancy active + has music)
  const showAlbumBackground = vibrancy.isActive && hasMusic && activeMusicTab?.artwork?.url;
  const albumArtUrl = activeMusicTab?.artwork?.url;
  
  // CRITICAL: Hide background image INSTANTLY when vibrancy is active (prevents flash during tab switches)
  const hideBackgroundForVibrancy = vibrancy.isActive;
  
  // Get vibrancy-aware accent color - prefer vibrancy.colors when active (authoritative source)
  const dynamicAccentColor = vibrancy.isActive 
    ? (vibrancy.colors?.vibrant || activeMusicTab?.artwork?.colors?.vibrant || accentColor)
    : accentColor;
  
  // Helper to get dynamic color with opacity
  const getDynamicColorWithOpacity = (opacity: number) => {
    const hex = dynamicAccentColor.replace('#', '');
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${opacity})`;
  };
  
  // Check if current music is a YouTube video (has video ID)
  const getYouTubeVideoId = () => {
    if (!activeMusicTab?.artwork?.url) return null;
    const url = activeMusicTab.artwork.url;
    // Extract video ID from ytimg.com URL
    const match = url.match(/\/vi\/([a-zA-Z0-9_-]+)\//);
    return match ? match[1] : null;
  };
  
  const youtubeVideoId = getYouTubeVideoId();
  const showVideoBackground = vibrancy.isActive && hasMusic && youtubeVideoId && isMusicPlaying;
  
  // Get high-res version of album art for background
  const getHighResAlbumArt = (url: string | undefined) => {
    if (!url) return '';
    // YouTube/YouTube Music - get maxres
    if (url.includes('ytimg.com')) {
      return url.replace(/\/[a-z]+default\.jpg/, '/maxresdefault.jpg').replace(/sddefault/, 'maxresdefault');
    }
    // Google user content - get larger size
    if (url.includes('googleusercontent.com')) {
      return url.replace(/=w\d+-h\d+/, '=w1920-h1920').replace(/=s\d+/, '=s1920');
    }
    // Spotify - get largest
    if (url.includes('i.scdn.co')) {
      return url.replace(/\/image\/ab67616d[^/]*\//, '/image/ab67616d0000b273/');
    }
    return url;
  };

  return (
    <div 
      className="h-full w-full flex flex-col items-center justify-center relative overflow-hidden welcome-screen-container"
      style={{ 
        // CRITICAL: Make container transparent when vibrancy is active
        // This prevents the bg-[#0a0a0a] from flashing during tab switches
        backgroundColor: hideBackgroundForVibrancy ? 'transparent' : '#0a0a0a'
      }}
    >
      {/* Default Custom Background - CSS hidden via body.vibrancy-active for instant hide during tab switches */}
      {backgroundImage && (
        <div className="vibrancy-hide-when-active">
          <img 
            src={backgroundImage}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            style={{ opacity: hideBackgroundForVibrancy ? 0 : 1 }}
            loading="eager"
            decoding="async"
          />
          <div 
            className="absolute inset-0 bg-black"
            style={{ opacity: hideBackgroundForVibrancy ? 0 : backgroundDim }}
          />
        </div>
      )}
      
      {/* YouTube Video Background - shows when vibrancy is active and playing YouTube */}
      {/* CPU Optimized: Uses contain and lazy loading */}
      {showVideoBackground && youtubeVideoId && (
        <div 
          className="absolute inset-0 overflow-hidden transition-opacity duration-500 ease-out"
          style={{ contain: 'strict' }}
        >
          <iframe
            key={youtubeVideoId}
            src={`https://www.youtube.com/embed/${youtubeVideoId}?autoplay=0&mute=1&controls=0&showinfo=0&rel=0&loop=1&playlist=${youtubeVideoId}&modestbranding=1&disablekb=1&fs=0&iv_load_policy=3&playsinline=1`}
            className="absolute pointer-events-none"
            style={{ 
              border: 'none',
              filter: 'blur(20px) saturate(1.3) brightness(0.6)',
              width: '150vw',
              height: '150vh',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              contain: 'strict',
              willChange: 'transform'
            }}
            allow="autoplay; encrypted-media"
            loading="lazy"
            title="Background Video"
          />
          {/* Dark overlay for readability */}
          <div 
            className="absolute inset-0"
            style={{ 
              background: `linear-gradient(180deg, 
                rgba(0,0,0,0.5) 0%, 
                rgba(0,0,0,0.6) 50%, 
                ${activeMusicTab?.artwork?.colors?.darkVibrant || 'rgba(0,0,0,0.8)'} 100%)`,
              contain: 'paint'
            }}
          />
        </div>
      )}
      
      {/* Album Art Background - Cross-fade between songs (GPU-efficient: opacity only) */}
      {hasMusic && !showVideoBackground && (
        <>
          {/* CURRENT SONG LAYER - always visible when vibrancy active */}
          {activeMusicTab?.artwork?.url && (
            <div 
              className="absolute inset-0"
              style={{ 
                opacity: showAlbumBackground ? 1 : 0,
                transition: 'opacity 0.5s ease-out'
              }}
            >
              <img 
                key={albumArtUrl}
                src={getHighResAlbumArt(albumArtUrl)}
                alt=""
                className="absolute inset-0 w-full h-full object-cover"
                crossOrigin="anonymous"
                referrerPolicy="no-referrer"
                style={{ 
                  transform: 'scale(1.05)',
                  filter: 'blur(30px) saturate(1.2)'
                }}
                loading="eager"
                decoding="async"
              />
              {/* Gradient overlay for readability */}
              <div 
                className="absolute inset-0"
                style={{ 
                  background: `linear-gradient(180deg, 
                    rgba(0,0,0,0.4) 0%, 
                    rgba(0,0,0,0.6) 40%, 
                    ${activeMusicTab?.artwork?.colors?.darkVibrant || 'rgba(0,0,0,0.8)'} 100%)`,
                  transition: 'background 0.8s cubic-bezier(0.4, 0, 0.2, 1)'
                }}
              />
              {/* Color tint overlay */}
              <div 
                className="absolute inset-0 mix-blend-overlay"
                style={{ 
                  opacity: 0.3,
                  background: activeMusicTab?.artwork?.colors?.gradient || 'transparent',
                  transition: 'background 0.8s cubic-bezier(0.4, 0, 0.2, 1)'
                }}
              />
            </div>
          )}
          
          {/* PREVIOUS SONG LAYER - overlays on top, fades out during transition */}
          {isTransitioning && prevSongData?.artworkUrl && showAlbumBackground && (
            <div 
              className="absolute inset-0 pointer-events-none"
              style={{ 
                opacity: transitionPhase === 'fade-out' ? 0 : 1,
                transition: 'opacity 0.6s ease-out',
                zIndex: 1
              }}
            >
              <img 
                src={getHighResAlbumArt(prevSongData.artworkUrl)}
                alt=""
                className="absolute inset-0 w-full h-full object-cover"
                crossOrigin="anonymous"
                referrerPolicy="no-referrer"
                style={{ 
                  transform: 'scale(1.05)',
                  filter: 'blur(30px) saturate(1.2)'
                }}
              />
              <div 
                className="absolute inset-0"
                style={{ 
                  background: `linear-gradient(180deg, 
                    rgba(0,0,0,0.4) 0%, 
                    rgba(0,0,0,0.6) 40%, 
                    ${prevSongData.colors?.darkVibrant || 'rgba(0,0,0,0.8)'} 100%)`
                }}
              />
              <div 
                className="absolute inset-0 mix-blend-overlay"
                style={{ 
                  opacity: 0.3,
                  background: prevSongData.colors?.gradient || 'transparent'
                }}
              />
            </div>
          )}
        </>
      )}
      
      {/* Spinning Disc with Song Info OR Editable Title */}
      <div className="mb-8 relative z-10">
        {/* CRITICAL: When vibrancy is active, ALWAYS show disc (never show title) to prevent flash during tab switches */}
        {(vibrancy.isActive || (hasMusic && activeMusicTab && (discArtworkUrl || isMusicPlaying))) ? (
          /* Spinning Disc with Song Info - shows when vibrancy active OR music is playing/has artwork */
          <div className="flex flex-col items-center gap-4 mt-12">
            {/* Spinning Disc - double-click to toggle vibrancy */}
            <div 
              className="relative cursor-pointer group"
              onDoubleClick={() => {
                if (activeMusicTab?.tabId) {
                  toggleVibrancy(activeMusicTab.tabId);
                }
              }}
              title="Double-click to toggle browser vibrancy"
            >
              {/* Vibrancy glow effect - smooth color and opacity transition */}
              <div 
                className="absolute inset-0 rounded-full blur-3xl scale-150"
                style={{ 
                  // Prefer vibrancy.colors when active for consistent coloring
                  background: vibrancy.isActive 
                    ? (vibrancy.colors?.gradient || vibrancy.colors?.vibrant || activeMusicTab?.artwork?.colors?.gradient || activeMusicTab?.artwork?.colors?.vibrant || accentColor)
                    : (activeMusicTab?.artwork?.colors?.gradient || activeMusicTab?.artwork?.colors?.vibrant || accentColor),
                  opacity: vibrancy.isActive ? 0.6 : 0,
                  transition: 'opacity 0.5s ease-out, background 0.8s cubic-bezier(0.4, 0, 0.2, 1)'
                }}
              />
              
              {/* Disc container - always has animation, uses animation-play-state for smooth pause/resume */}
              <div 
                className="relative w-32 h-32 rounded-full overflow-hidden shadow-2xl group-hover:scale-105 animate-spin-slow"
                style={{ 
                  animationDuration: '4s',
                  // Use animation-play-state for instant, smooth pause/resume without resetting rotation
                  animationPlayState: (isMusicPlaying || isTransitioning) ? 'running' : 'paused',
                  // Prefer vibrancy.colors when active for consistent coloring
                  boxShadow: `0 0 ${vibrancy.isActive ? '60px' : '32px'} ${
                    (vibrancy.isActive ? vibrancy.colors?.vibrant : null) || activeMusicTab?.artwork?.colors?.vibrant 
                      ? `${(vibrancy.isActive ? vibrancy.colors?.vibrant : null) || activeMusicTab?.artwork?.colors?.vibrant}${vibrancy.isActive ? '80' : '40'}` 
                      : 'rgba(0,0,0,0.5)'
                  }`,
                  transition: 'box-shadow 0.6s ease-out, transform 0.2s ease-out'
                }}
              >
                {/* Album Art - cross-fade using opacity (GPU-efficient) */}
                <div className="relative w-full h-full">
                  {/* Default gradient background - always present as base layer */}
                  <div 
                    className="absolute inset-0 w-full h-full"
                    style={{ 
                      // Prefer vibrancy.colors when active for consistent coloring  
                      background: `linear-gradient(135deg, ${(vibrancy.isActive ? vibrancy.colors?.vibrant : null) || activeMusicTab?.artwork?.colors?.vibrant || accentColor}, ${(vibrancy.isActive ? vibrancy.colors?.darkVibrant : null) || activeMusicTab?.artwork?.colors?.darkVibrant || accentColor}88)`,
                      transition: 'background 0.8s cubic-bezier(0.4, 0, 0.2, 1)'
                    }}
                  />
                  
                  {/* Current artwork - shows on top of gradient when available */}
                  {/* Uses discArtworkUrl which includes fallback to last good artwork */}
                  {discArtworkUrl && (
                    <img 
                      key={discArtworkUrl}
                      src={discArtworkUrl} 
                      alt="Album Art"
                      className="absolute inset-0 w-full h-full object-cover"
                      style={{ transition: 'opacity 0.3s ease-out' }}
                      draggable={false}
                      crossOrigin="anonymous"
                      referrerPolicy="no-referrer"
                      onLoad={() => {
                        // Update last good artwork on successful load
                        lastGoodArtworkRef.current = discArtworkUrl;
                      }}
                      onError={(e) => {
                        console.log('[WelcomeScreen] Image load error for:', discArtworkUrl?.slice(0, 60));
                        // Hide broken image, gradient will show through
                        (e.target as HTMLImageElement).style.opacity = '0';
                      }}
                    />
                  )}
                  
                  {/* Previous artwork - overlays on top, fades out during transition */}
                  {isTransitioning && prevSongData?.artworkUrl && (
                    <img 
                      src={prevSongData.artworkUrl}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                      crossOrigin="anonymous"
                      referrerPolicy="no-referrer"
                      style={{ 
                        opacity: transitionPhase === 'fade-out' ? 0 : 1,
                        transition: 'opacity 0.5s ease-out'
                      }}
                      draggable={false}
                    />
                  )}
                </div>
                
                {/* Center hole + Paused indicator */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="w-8 h-8 rounded-full bg-black/80 border-2 border-white/10 flex items-center justify-center">
                    {/* Paused indicator - don't show during transitions (disc keeps spinning) */}
                    {!isMusicPlaying && !isTransitioning && (
                      <div className="flex gap-0.5">
                        <div className="w-1 h-3 bg-white/80 rounded-sm" />
                        <div className="w-1 h-3 bg-white/80 rounded-sm" />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
            
            {/* Song Title - cross-fade on song change (GPU-efficient: opacity only) */}
            <div className="relative max-w-lg px-4 h-10 flex items-center justify-center">
              {/* Current title - always visible underneath */}
              <h2 
                className="text-2xl md:text-3xl font-semibold truncate text-center"
                style={{ 
                  fontFamily: "'Inter', 'SF Pro Display', -apple-system, sans-serif",
                  letterSpacing: '-0.01em',
                  // Soft, muted color from album with high white blend - easy on the eyes
                  // Prefer vibrancy.colors when active (authoritative source)
                  color: vibrancy.isActive
                    ? (() => {
                        const vibrantColor = vibrancy.colors?.vibrant || activeMusicTab?.artwork?.colors?.vibrant;
                        if (!vibrantColor) return 'rgba(255, 255, 255, 0.9)';
                        // Mix vibrant color with white for a soft, muted look
                        const hex = vibrantColor.replace('#', '');
                        const r = Math.min(255, parseInt(hex.substring(0, 2), 16) * 0.3 + 200);
                        const g = Math.min(255, parseInt(hex.substring(2, 4), 16) * 0.3 + 200);
                        const b = Math.min(255, parseInt(hex.substring(4, 6), 16) * 0.3 + 200);
                        return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
                      })()
                    : 'rgba(255, 255, 255, 0.9)',
                  textShadow: '0 2px 8px rgba(0,0,0,0.4)',
                  transition: 'color 0.6s ease-out, text-shadow 0.3s ease-out'
                }}
              >
                {activeMusicTab?.track?.title || 'Now Playing'}
              </h2>
              {/* Previous title - overlays on top, fades out during transition */}
              {isTransitioning && prevSongData?.title && (
                <h2 
                  className="absolute inset-0 flex items-center justify-center text-2xl md:text-3xl font-semibold truncate text-center pointer-events-none"
                  style={{ 
                    fontFamily: "'Inter', 'SF Pro Display', -apple-system, sans-serif",
                    letterSpacing: '-0.01em',
                    // Use previous song's colors - soft, muted look
                    color: prevSongData.colors?.vibrant
                      ? (() => {
                          const hex = prevSongData.colors.vibrant.replace('#', '');
                          const r = Math.min(255, parseInt(hex.substring(0, 2), 16) * 0.3 + 200);
                          const g = Math.min(255, parseInt(hex.substring(2, 4), 16) * 0.3 + 200);
                          const b = Math.min(255, parseInt(hex.substring(4, 6), 16) * 0.3 + 200);
                          return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
                        })()
                      : 'rgba(255, 255, 255, 0.9)',
                    textShadow: '0 2px 8px rgba(0,0,0,0.4)',
                    opacity: transitionPhase === 'fade-out' ? 0 : 1,
                    transition: 'opacity 0.5s ease-out'
                  }}
                >
                  {prevSongData.title}
                </h2>
              )}
            </div>
          </div>
        ) : (
          /* Editable Title - shown when no music. CSS-hidden via body.vibrancy-active */
          <div className="vibrancy-hide-when-active">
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
                className="text-7xl md:text-8xl font-black tracking-tight text-white bg-transparent border-b-2 border-white/30 focus:border-white/60 outline-none text-center px-4 py-2 min-w-[200px]"
              style={{ 
                fontFamily: "'Inter', 'SF Pro Display', -apple-system, sans-serif",
                  letterSpacing: '-0.03em'
              }}
              maxLength={30}
            />
          ) : (
            <h1 
              onClick={() => setIsEditingTitle(true)}
                className="text-7xl md:text-8xl font-black tracking-tight text-white cursor-pointer hover:text-white/80 transition-colors select-none"
              style={{ 
                fontFamily: "'Inter', 'SF Pro Display', -apple-system, sans-serif",
                  letterSpacing: '-0.03em',
                  textShadow: '0 4px 30px rgba(0,0,0,0.6)'
              }}
              title="Click to edit"
            >
              {titleText}
            </h1>
            )}
          </div>
        )}
      </div>
      
      {/* Search box with help button - uses vibrancy colors */}
      <form onSubmit={handleSearch} className="w-full max-w-lg px-6 mb-10 relative z-10">
        <div className="relative flex items-center gap-2">
          <div className="relative flex-1">
            {isResearchMode ? (
              <Sparkles className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 pointer-events-none transition-colors duration-500" style={{ color: dynamicAccentColor }} />
            ) : (
              <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-white/30 pointer-events-none" />
            )}
            <input
              ref={inputRef}
              type="text"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              placeholder={isResearchMode ? "What would you like to research?" : `Search with ${SEARCH_ENGINES[searchEngine].name} or type / for AI...`}
              className={`w-full py-4 pl-14 pr-28 bg-white/[0.05] border rounded-2xl text-white text-base placeholder-white/30 focus:outline-none transition-all duration-500 truncate ${
                isResearchMode 
                  ? '' 
                  : 'border-white/[0.1] focus:border-white/25 focus:bg-white/[0.08]'
              }`}
              style={isResearchMode ? {
                borderColor: getDynamicColorWithOpacity(0.5),
                backgroundColor: getDynamicColorWithOpacity(0.05),
                boxShadow: `0 0 20px ${getDynamicColorWithOpacity(0.2)}`
              } : undefined}
              disabled={isSearching}
            />
            
            {/* AI Research mode indicator - uses vibrancy colors */}
            {isResearchMode && (
              <div className="absolute right-4 top-1/2 -translate-y-1/2 flex items-center gap-2">
                {isSearching ? (
                  <Loader2 className="w-4 h-4 animate-spin transition-colors duration-500" style={{ color: dynamicAccentColor }} />
                ) : (
                  <span 
                    className="text-xs px-2 py-1 rounded transition-all duration-500"
                    style={{ color: dynamicAccentColor, backgroundColor: getDynamicColorWithOpacity(0.15) }}
                  >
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

        {/* Tooltip for new users - appears above search box - uses vibrancy colors */}
        {showTooltip && (
          <div className="absolute left-6 right-6 bottom-full mb-3 bg-[#1a1a24] border border-white/10 rounded-xl p-4 shadow-2xl z-30 transition-all duration-500">
            <button
              onClick={dismissTooltip}
              className="absolute top-3 right-3 text-white/30 hover:text-white/60 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-start gap-3">
              <div 
                className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 transition-all duration-500"
                style={{ backgroundColor: getDynamicColorWithOpacity(0.2) }}
              >
                <Sparkles className="w-4 h-4 transition-colors duration-500" style={{ color: dynamicAccentColor }} />
              </div>
              <div>
                <h4 className="text-sm font-medium text-white mb-1">AI Research Concierge</h4>
                <p className="text-xs text-white/50 mb-2">
                  Type <code className="bg-white/10 px-1.5 py-0.5 rounded transition-colors duration-500" style={{ color: getDynamicColorWithOpacity(0.8) }}>/</code> followed by your research query to let AI find, analyze, and organize sources for you.
                </p>
                <p className="text-xs text-white/40">
                  Example: <code className="text-white/60">/climate change research articles</code>
                </p>
              </div>
            </div>
          </div>
        )}
      </form>
      
      {/* Search Engine Switcher - uses vibrancy colors */}
      <div className="flex items-center gap-2 mb-8 relative z-10 bg-white/5 rounded-full px-2 py-1.5 transition-all duration-500">
        {(Object.keys(SEARCH_ENGINES) as SearchEngineKey[]).map((key) => {
          const engine = SEARCH_ENGINES[key];
          const isSelected = searchEngine === key;
          return (
            <button
              key={key}
              onClick={() => changeSearchEngine(key)}
              className={`
                relative p-2 rounded-full transition-all duration-300
                ${isSelected 
                  ? 'scale-110' 
                  : 'opacity-50 hover:opacity-100 hover:bg-white/10'
                }
              `}
              style={isSelected ? {
                backgroundColor: getDynamicColorWithOpacity(0.2),
                boxShadow: `0 0 15px ${getDynamicColorWithOpacity(0.4)}, inset 0 0 0 2px ${getDynamicColorWithOpacity(0.5)}`
              } : undefined}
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
          <svg width="140" height="40" className="opacity-80 mb-2" style={{ transition: 'all 0.5s' }}>
            {stats.recentScores.length > 1 && stats.recentScores.some(s => s > 0) ? (
              <>
                <line x1="4" y1="10" x2="136" y2="10" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                <line x1="4" y1="20" x2="136" y2="20" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                <line x1="4" y1="30" x2="136" y2="30" stroke="rgba(255,255,255,0.05)" strokeWidth="1" />
                <path
                  d={generateGraphPath()}
                  fill="none"
                  stroke={getDynamicColorWithOpacity(0.7)}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ transition: 'stroke 0.5s' }}
                />
                {stats.recentScores.map((score, i) => {
                  const x = 4 + (i / Math.max(stats.recentScores.length - 1, 1)) * 132;
                  const y = 4 + 32 - (score / 100) * 32;
                  return <circle key={i} cx={x} cy={y} r="3" fill={getDynamicColorWithOpacity(0.9)} style={{ transition: 'fill 0.5s' }} />;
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
                className={`px-3 py-1.5 text-[10px] uppercase tracking-wider rounded-md cursor-pointer transition-all duration-300 ${
                  timePeriod === period 
                    ? 'text-white/70' 
                    : 'text-white/30 hover:text-white/50 hover:bg-white/5'
                }`}
                style={timePeriod === period ? {
                  backgroundColor: getDynamicColorWithOpacity(0.2)
                } : undefined}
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

      {/* AI Research History - uses vibrancy colors */}
      {researchHistory.length > 0 && (
        <div className="mt-10 w-full max-w-lg px-6 relative z-10">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-white/30" />
              <h3 className="text-xs uppercase tracking-wider text-white/40">Recent Research</h3>
            </div>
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
                className="w-full text-left px-4 py-3 bg-white/[0.03] hover:bg-white/[0.06] border border-white/5 rounded-xl transition-all duration-300 group"
                style={{
                  borderColor: vibrancy.isActive ? getDynamicColorWithOpacity(0.1) : undefined
                }}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <Sparkles className="w-3 h-3 flex-shrink-0 transition-colors duration-500" style={{ color: dynamicAccentColor }} />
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
