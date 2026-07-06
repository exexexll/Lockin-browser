/**
 * Research Panel Component
 * 
 * Displays streaming research results in the sidebar with:
 * - Typewriter streaming for AI summary
 * - Key insights as they arrive
 * - Source cards that can be opened
 * - Progress indicators
 * - Follow-up question support
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Search, 
  Loader2, 
  X, 
  ExternalLink, 
  ChevronDown, 
  ChevronUp,
  Sparkles,
  FileText,
  Globe,
  BookOpen,
  Lightbulb,
  RefreshCw,
  MessageSquare,
  Send,
  ArrowRight,
  CheckCircle
} from 'lucide-react';

// ============= Types =============

export interface ResearchSource {
  id: string;
  url: string;
  title: string;
  snippet: string;
  domain: string;
  category?: string;
  categoryColor?: string;
  relevanceScore?: number;
  favicon?: string;
}

export interface ResearchState {
  isActive: boolean;
  query: string;
  status: 'idle' | 'searching' | 'analyzing' | 'streaming' | 'complete' | 'error';
  progress: number;
  progressMessage?: string;
  summary: string;
  keyInsights: string[];
  sources: ResearchSource[];
  error?: string;
}

export interface ResearchPanelProps {
  isVisible: boolean;
  onClose: () => void;
  onOpenSource: (url: string) => void;
  onNewResearch?: (query: string) => void;
  className?: string;
}

// ============= Component =============

export const ResearchPanel: React.FC<ResearchPanelProps> = ({
  isVisible,
  onClose,
  onOpenSource,
  onNewResearch,
  className = '',
}) => {
  // State
  const [researchState, setResearchState] = useState<ResearchState>({
    isActive: false,
    query: '',
    status: 'idle',
    progress: 0,
    summary: '',
    keyInsights: [],
    sources: [],
  });
  
  const [expandedSources, setExpandedSources] = useState(true);
  const [followUpInput, setFollowUpInput] = useState('');
  const [isFollowUpMode, setIsFollowUpMode] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  
  // Refs
  const summaryRef = useRef<HTMLDivElement>(null);
  const streamBufferRef = useRef('');
  
  // Auto-scroll summary as it streams
  useEffect(() => {
    if (summaryRef.current && researchState.status === 'streaming') {
      summaryRef.current.scrollTop = summaryRef.current.scrollHeight;
    }
  }, [streamingText, researchState.status]);
  
  // Set up event listeners for research events
  useEffect(() => {
    const cleanupFns: Array<() => void> = [];
    
    // Research start
    if (window.lockin?.onSidResearchStart) {
      const cleanup = window.lockin.onSidResearchStart((data: { requestId: string; query?: string }) => {
        console.log('[ResearchPanel] Research started:', data.requestId);
        setResearchState(prev => ({
          ...prev,
          isActive: true,
          query: data.query || prev.query,
          status: 'searching',
          progress: 5,
          progressMessage: 'Starting research...',
          summary: '',
          keyInsights: [],
          sources: [],
          error: undefined,
        }));
        streamBufferRef.current = '';
        setStreamingText('');
      });
      cleanupFns.push(cleanup);
    }
    
    // Research progress
    if (window.lockin?.onSidResearchProgress) {
      const cleanup = window.lockin.onSidResearchProgress((data: { progress: number; stage: string; message?: string }) => {
        console.log('[ResearchPanel] Progress:', data.progress, data.stage);
        setResearchState(prev => ({
          ...prev,
          progress: data.progress,
          progressMessage: data.message || getStageMessage(data.stage),
          status: data.stage === 'complete' ? 'complete' : 
                  data.stage === 'generating' || data.stage === 'streaming' ? 'streaming' :
                  data.stage === 'analyzing' ? 'analyzing' : 'searching',
        }));
      });
      cleanupFns.push(cleanup);
    }
    
    // Research streaming chunk (typewriter effect)
    if (window.lockin?.onSidResearchChunk) {
      const cleanup = window.lockin.onSidResearchChunk((chunk: string) => {
        streamBufferRef.current += chunk;
        setStreamingText(streamBufferRef.current);
        setResearchState(prev => ({
          ...prev,
          status: 'streaming',
          summary: streamBufferRef.current,
        }));
      });
      cleanupFns.push(cleanup);
    }
    
    // Key insight received
    if (window.lockin?.onSidResearchInsight) {
      const cleanup = window.lockin.onSidResearchInsight((insight: string) => {
        console.log('[ResearchPanel] Insight:', insight);
        setResearchState(prev => ({
          ...prev,
          keyInsights: [...prev.keyInsights, insight],
        }));
      });
      cleanupFns.push(cleanup);
    }
    
    // Sources received
    if (window.lockin?.onSidResearchSources) {
      const cleanup = window.lockin.onSidResearchSources((sources: ResearchSource[]) => {
        console.log('[ResearchPanel] Sources received:', sources.length);
        setResearchState(prev => ({
          ...prev,
          sources: sources,
        }));
      });
      cleanupFns.push(cleanup);
    }
    
    // Research complete
    if (window.lockin?.onSidResearchResult) {
      const cleanup = window.lockin.onSidResearchResult((data: any) => {
        console.log('[ResearchPanel] Research complete');
        setResearchState(prev => ({
          ...prev,
          isActive: false,
          status: 'complete',
          progress: 100,
          summary: data.summary || prev.summary,
          keyInsights: data.keyInsights || prev.keyInsights,
          sources: data.results || prev.sources,
        }));
      });
      cleanupFns.push(cleanup);
    }
    
    // Research error
    if (window.lockin?.onSidResearchError) {
      const cleanup = window.lockin.onSidResearchError((data: { error?: { message?: string } }) => {
        console.error('[ResearchPanel] Error:', data.error);
        setResearchState(prev => ({
          ...prev,
          isActive: false,
          status: 'error',
          error: data.error?.message || 'Research failed',
        }));
      });
      cleanupFns.push(cleanup);
    }
    
    return () => {
      cleanupFns.forEach(fn => fn());
    };
  }, []);
  
  // Helper to get stage message
  const getStageMessage = (stage: string): string => {
    const messages: Record<string, string> = {
      'searching': 'Searching sources...',
      'parsing': 'Understanding your query...',
      'analyzing': 'Analyzing results...',
      'generating': 'Generating summary...',
      'streaming': 'Writing insights...',
      'enhancing': 'Enhancing with content...',
      'complete': 'Research complete!',
    };
    return messages[stage] || 'Processing...';
  };
  
  // Handle follow-up question
  const handleFollowUp = useCallback(async () => {
    if (!followUpInput.trim()) return;
    
    const question = followUpInput.trim();
    setFollowUpInput('');
    
    // Send follow-up to backend
    try {
      await window.lockin?.sidSendMessage?.({
        type: 'research:followup',
        data: {
          originalQuery: researchState.query,
          question,
        },
        timestamp: Date.now(),
      });
    } catch (err) {
      console.error('[ResearchPanel] Follow-up error:', err);
    }
  }, [followUpInput, researchState.query]);
  
  // Handle new research
  const handleNewResearch = useCallback(() => {
    setResearchState({
      isActive: false,
      query: '',
      status: 'idle',
      progress: 0,
      summary: '',
      keyInsights: [],
      sources: [],
    });
    setStreamingText('');
    streamBufferRef.current = '';
    setIsFollowUpMode(false);
  }, []);
  
  if (!isVisible) return null;
  
  const { status, progress, progressMessage, summary, keyInsights, sources, error, query } = researchState;
  const isLoading = status === 'searching' || status === 'analyzing' || status === 'streaming';
  const hasResults = summary || sources.length > 0;
  
  return (
    <div className={`flex flex-col h-full bg-gradient-to-b from-[#1a1a2e] to-[#16162a] ${className}`}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/5">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-purple-400" />
          <span className="text-sm font-medium text-white/90">Research</span>
          {isLoading && (
            <Loader2 className="w-3 h-3 text-purple-400 animate-spin ml-1" />
          )}
        </div>
        <div className="flex items-center gap-1">
          {hasResults && (
            <button
              onClick={handleNewResearch}
              className="p-1.5 hover:bg-white/10 rounded-lg transition-colors text-white/50 hover:text-white"
              title="New research"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-white/10 rounded-lg transition-colors text-white/50 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
      
      {/* Progress Bar */}
      {isLoading && (
        <div className="px-4 py-2 border-b border-white/5">
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] text-white/50">{progressMessage}</span>
            <span className="text-[10px] text-purple-400">{progress}%</span>
          </div>
          <div className="h-1 bg-white/5 rounded-full overflow-hidden">
            <div 
              className="h-full bg-gradient-to-r from-purple-500 to-cyan-500 transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}
      
      {/* Query Display */}
      {query && (
        <div className="px-4 py-2 border-b border-white/5 bg-white/3">
          <div className="flex items-center gap-2">
            <Search className="w-3 h-3 text-white/40 flex-shrink-0" />
            <span className="text-xs text-white/60 truncate">{query}</span>
          </div>
        </div>
      )}
      
      {/* Content */}
      <div className="flex-1 overflow-y-auto custom-scrollbar">
        {/* Error State */}
        {status === 'error' && (
          <div className="p-4">
            <div className="flex items-center gap-2 px-3 py-2 bg-red-500/10 border border-red-500/30 rounded-xl text-red-300 text-xs">
              <X className="w-3.5 h-3.5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          </div>
        )}
        
        {/* Idle State */}
        {status === 'idle' && !hasResults && (
          <div className="flex flex-col items-center justify-center h-full p-6 text-center">
            <div className="w-12 h-12 rounded-full bg-purple-500/10 flex items-center justify-center mb-3">
              <Search className="w-6 h-6 text-purple-400" />
            </div>
            <h3 className="text-white/70 font-medium text-sm mb-1">Research Assistant</h3>
            <p className="text-white/40 text-xs max-w-[200px]">
              Ask Sid to research any topic and get AI-powered insights with sources
            </p>
          </div>
        )}
        
        {/* Summary Section - Streaming */}
        {(summary || streamingText) && (
          <div className="p-4 border-b border-white/5">
            <div className="flex items-center gap-2 mb-3">
              <Sparkles className="w-3.5 h-3.5 text-purple-400" />
              <span className="text-xs font-medium text-white/70">Summary</span>
            </div>
            <div 
              ref={summaryRef}
              className="text-sm text-white/80 leading-relaxed max-h-[300px] overflow-y-auto custom-scrollbar pr-2"
            >
              {status === 'streaming' ? (
                <>
                  {streamingText}
                  <span className="inline-block w-2 h-4 bg-purple-400 ml-0.5 animate-pulse" />
                </>
              ) : (
                summary
              )}
            </div>
          </div>
        )}
        
        {/* Key Insights */}
        {keyInsights.length > 0 && (
          <div className="p-4 border-b border-white/5">
            <div className="flex items-center gap-2 mb-3">
              <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-xs font-medium text-white/70">Key Insights</span>
            </div>
            <div className="space-y-2">
              {keyInsights.map((insight, idx) => (
                <div 
                  key={idx}
                  className="flex items-start gap-2 px-3 py-2 bg-amber-500/5 border border-amber-500/10 rounded-lg"
                >
                  <CheckCircle className="w-3 h-3 text-amber-400 mt-0.5 flex-shrink-0" />
                  <span className="text-xs text-white/70 leading-relaxed">{insight}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        
        {/* Sources Section */}
        {sources.length > 0 && (
          <div className="p-4">
            <button
              onClick={() => setExpandedSources(!expandedSources)}
              className="flex items-center justify-between w-full mb-3"
            >
              <div className="flex items-center gap-2">
                <Globe className="w-3.5 h-3.5 text-cyan-400" />
                <span className="text-xs font-medium text-white/70">
                  Sources ({sources.length})
                </span>
              </div>
              {expandedSources ? (
                <ChevronUp className="w-3.5 h-3.5 text-white/40" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-white/40" />
              )}
            </button>
            
            {expandedSources && (
              <div className="space-y-2">
                {sources.map((source) => (
                  <SourceCard 
                    key={source.id} 
                    source={source} 
                    onOpen={onOpenSource} 
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      
      {/* Follow-up Input */}
      {hasResults && status === 'complete' && (
        <div className="p-3 border-t border-white/5">
          <div className="flex items-center gap-2">
            <div className="flex-1 relative">
              <input
                type="text"
                value={followUpInput}
                onChange={(e) => setFollowUpInput(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleFollowUp()}
                placeholder="Ask a follow-up question..."
                className="w-full pl-3 pr-8 py-2 bg-white/5 border border-white/10 rounded-lg text-white placeholder-white/30 text-xs focus:outline-none focus:border-purple-500/50 transition-colors"
              />
              <button
                onClick={handleFollowUp}
                disabled={!followUpInput.trim()}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-purple-400 hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============= Source Card Sub-component =============

interface SourceCardProps {
  source: ResearchSource;
  onOpen: (url: string) => void;
}

const SourceCard: React.FC<SourceCardProps> = ({ source, onOpen }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  
  // Extract domain for favicon
  const domain = source.domain || (() => {
    try {
      return new URL(source.url).hostname.replace('www.', '');
    } catch {
      return '';
    }
  })();
  
  const favicon = source.favicon || `https://www.google.com/s2/favicons?domain=${domain}&sz=32`;
  
  return (
    <div 
      className="group bg-white/3 hover:bg-white/5 border border-white/5 hover:border-purple-500/20 rounded-lg p-2.5 cursor-pointer transition-all"
      onClick={() => onOpen(source.url)}
    >
      <div className="flex items-start gap-2">
        {/* Favicon */}
        <img
          src={favicon}
          alt=""
          className="w-4 h-4 rounded mt-0.5 flex-shrink-0"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = 'none';
          }}
        />
        
        <div className="flex-1 min-w-0">
          {/* Title */}
          <h4 className="text-xs font-medium text-white/80 group-hover:text-white line-clamp-2 mb-0.5 transition-colors">
            {source.title}
          </h4>
          
          {/* Domain */}
          <span className="text-[10px] text-white/40">{domain}</span>
          
          {/* Snippet (expandable) */}
          {source.snippet && (
            <p className={`text-[10px] text-white/50 mt-1 leading-relaxed ${isExpanded ? '' : 'line-clamp-2'}`}>
              {source.snippet}
            </p>
          )}
        </div>
        
        {/* Category Badge */}
        {source.category && source.categoryColor && (
          <span 
            className="text-[9px] px-1.5 py-0.5 rounded flex-shrink-0"
            style={{ 
              backgroundColor: `${source.categoryColor}15`,
              color: source.categoryColor,
              border: `1px solid ${source.categoryColor}30`,
            }}
          >
            {source.category}
          </span>
        )}
        
        {/* Open Icon */}
        <ExternalLink className="w-3 h-3 text-white/20 group-hover:text-purple-400 flex-shrink-0 mt-0.5 transition-colors" />
      </div>
      
      {/* Relevance Score */}
      {source.relevanceScore !== undefined && (
        <div className="flex items-center justify-end mt-1.5 pt-1.5 border-t border-white/5">
          <span className="text-[9px] text-purple-400/60">
            {source.relevanceScore}% match
          </span>
        </div>
      )}
    </div>
  );
};

export default ResearchPanel;
