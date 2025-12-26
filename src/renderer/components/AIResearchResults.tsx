import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Sparkles, Check, CheckSquare, Square, ExternalLink, 
  Loader2, ChevronDown, ChevronRight, X, Clock,
  RefreshCw, AlertCircle, Globe, Brain, Filter, CheckCircle, Send, MessageCircle,
  Zap, BookOpen
} from 'lucide-react';

interface ResearchResult {
  id: string;
  url: string;
  title: string;
  snippet: string;
  category: string;
  categoryColor: string;
  relevanceScore: number;
  readingTime: number;
  isRead: boolean;
  isSelected: boolean;
  // Extended analysis fields
  detailedAnalysis?: string;
  keyFacts?: string[];
}

interface ResearchCategory {
  name: string;
  color: string;
  results: ResearchResult[];
  isExpanded: boolean;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  isStreaming?: boolean;
}

interface AIResearchResultsProps {
  query: string;
  onClose?: () => void;
  onOpenTabs?: (sources: ResearchResult[]) => void;
}

// Progress steps with smooth transitions
const PROGRESS_STEPS = [
  { id: 'searching', label: 'Searching', icon: Globe },
  { id: 'parsing', label: 'Parsing', icon: Filter },
  { id: 'analyzing', label: 'Analyzing', icon: Brain },
  { id: 'generating', label: 'Generating', icon: Zap },
  { id: 'processing', label: 'Processing', icon: BookOpen },
  { id: 'complete', label: 'Complete', icon: CheckCircle },
];

// ============= PERSISTENT SESSION CACHE =============
interface CachedSession {
  status: 'loading' | 'streaming' | 'ready' | 'error';
  currentStep: number;
  progress: number;
  streamedSummary: string;
  keyInsights: string[];
  categories: ResearchCategory[];
  chatHistory: ChatMessage[];
  error: string | null;
  timestamp: number;
  sourcesLoaded: boolean;
}

const sessionCache = new Map<string, CachedSession>();

const getCacheKey = (query: string) => `research:${query.toLowerCase().trim()}`;

// Generate unique request ID
const generateRequestId = () => `req_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

// Format text: remove asterisks and style headers
const formatResearchText = (text: string): React.ReactNode[] => {
  if (!text) return [];
  
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    
    // Check for markdown bold headers like **Key Insights:**
    const boldMatch = trimmed.match(/^\*\*(.+?)\*\*:?\s*$/);
    if (boldMatch) {
      elements.push(
        <span key={index} className="block text-base font-semibold text-white mt-4 mb-2">
          {boldMatch[1].replace(/\*\*/g, '')}
        </span>
      );
      return;
    }
    
    // Check for inline bold text **text**
    if (trimmed.includes('**')) {
      const parts = trimmed.split(/\*\*(.+?)\*\*/g);
      elements.push(
        <span key={index} className="block">
          {parts.map((part, i) => 
            i % 2 === 1 
              ? <span key={i} className="font-semibold text-white">{part}</span>
              : part
          )}
        </span>
      );
      if (index < lines.length - 1) elements.push(<br key={`br-${index}`} />);
      return;
    }
    
    // Check for section headers (lines ending with colon, all caps, or numbered headers)
    const headerPatterns = [
      /^(KEY FINDINGS|KEY INSIGHTS|RECOMMENDATIONS|OVERVIEW|SUMMARY|CONCLUSION|ANALYSIS|COMPARISON|FINDINGS):?\s*$/i,
      /^\d+\.\s*\*\*(.+)\*\*:?\s*$/,  // Numbered bold headers
      /^#+\s+(.+)$/,  // Markdown headers
    ];
    
    let isHeader = false;
    for (const pattern of headerPatterns) {
      const match = trimmed.match(pattern);
      if (match) {
        elements.push(
          <span key={index} className="block text-base font-semibold text-white mt-4 mb-2">
            {(match[1] || trimmed).replace(/[#*]/g, '').trim()}
          </span>
        );
        isHeader = true;
        break;
      }
    }
    
    if (!isHeader) {
      // Regular text - just clean up any remaining asterisks
      const cleanedLine = trimmed.replace(/\*\*/g, '');
      if (cleanedLine) {
        elements.push(
          <span key={index} className="block text-white/80">
            {cleanedLine}
          </span>
        );
      }
      if (index < lines.length - 1 && lines[index + 1]?.trim()) {
        elements.push(<br key={`br-${index}`} />);
      }
    }
  });
  
  return elements;
};

// ====================================================

const AIResearchResults: React.FC<AIResearchResultsProps> = ({
  query,
  onClose,
  onOpenTabs,
}) => {
  const cacheKey = getCacheKey(query);
  let cachedSession = sessionCache.get(cacheKey);
  
  // ONLY restore from cache if research is complete ('ready') or failed ('error')
  // In-progress states ('loading', 'streaming') should NOT be restored because:
  // 1. The event listener was removed when component unmounted
  // 2. Backend events were lost
  // 3. We can't resume mid-stream, must restart
  if (cachedSession && (cachedSession.status === 'loading' || cachedSession.status === 'streaming')) {
    sessionCache.delete(cacheKey);
    cachedSession = undefined;
  }
  
  // Initialize state from cache if available (only 'ready' or 'error' states now)
  const [status, setStatus] = useState<'loading' | 'streaming' | 'ready' | 'error'>(
    cachedSession?.status || 'loading'
  );
  const [currentStep, setCurrentStep] = useState(cachedSession?.currentStep || 0);
  const [progress, setProgress] = useState(cachedSession?.progress || 0);
  const [streamedSummary, setStreamedSummary] = useState(cachedSession?.streamedSummary || '');
  const [keyInsights, setKeyInsights] = useState<string[]>(cachedSession?.keyInsights || []);
  const [categories, setCategories] = useState<ResearchCategory[]>(cachedSession?.categories || []);
  const [selectedCount, setSelectedCount] = useState(0);
  const [error, setError] = useState<string | null>(cachedSession?.error || null);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>(cachedSession?.chatHistory || []);
  const [followUpInput, setFollowUpInput] = useState('');
  const [isProcessingFollowUp, setIsProcessingFollowUp] = useState(false);
  const [expandedResult, setExpandedResult] = useState<string | null>(null);
  const [sourcesLoaded, setSourcesLoaded] = useState(cachedSession?.sourcesLoaded || false);
  const [streamingFollowUp, setStreamingFollowUp] = useState(''); // Current streaming follow-up response
  const [showNewConversationModal, setShowNewConversationModal] = useState(false);
  const [newConversationData, setNewConversationData] = useState<{ reason: string; suggestedQuery: string } | null>(null);
  
  // hasStarted should only be true if we have COMPLETED cached results
  const hasStarted = useRef(cachedSession?.status === 'ready' || cachedSession?.status === 'error');
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const summaryEndRef = useRef<HTMLDivElement>(null);
  const requestIdRef = useRef<string | null>(null);
  const followUpRequestIdRef = useRef<string | null>(null);
  const cleanupFnsRef = useRef<(() => void)[]>([]);
  const followUpCleanupRef = useRef<(() => void) | null>(null);
  const isResearchingRef = useRef(false); // Track if research is in progress
  const isMountedRef = useRef(true); // Track if component is mounted

  // Save to cache ONLY for completed states ('ready' or 'error')
  // Don't cache in-progress states - they can't be properly resumed
  useEffect(() => {
    if (status === 'ready' || status === 'error') {
      sessionCache.set(cacheKey, {
        status,
        currentStep,
        progress,
        streamedSummary,
        keyInsights,
        categories,
        chatHistory,
        error,
        timestamp: Date.now(),
        sourcesLoaded,
      });
    }
  }, [status, currentStep, progress, streamedSummary, keyInsights, categories, chatHistory, error, cacheKey, sourcesLoaded]);

  // Scroll to end of summary as it streams
  useEffect(() => {
    if (summaryEndRef.current && status === 'streaming') {
      summaryEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [streamedSummary, status]);

  // Start research when component mounts (only if not cached)
  useEffect(() => {
    if (query && !hasStarted.current) {
      hasStarted.current = true;
      startStreamingResearch();
    }
  }, [query]);

  // Track mounted state and cleanup on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      // Only cleanup listener if research is done
      // If research is still running, keep listener active so we can save to cache
      // The listener will self-cleanup when it receives 'complete' or 'error'
      if (!isResearchingRef.current) {
        cleanupFnsRef.current.forEach(fn => fn());
      }
    };
  }, []);

  // Update selected count when categories change
  useEffect(() => {
    const count = categories.reduce((acc, cat) => 
      acc + cat.results.filter(r => r.isSelected).length, 0
    );
    setSelectedCount(count);
  }, [categories]);

  // Scroll chat to bottom
  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [chatHistory]);

  const startStreamingResearch = async () => {
    isResearchingRef.current = true;
    try {
      setStatus('loading');
      setError(null);
      setProgress(0);
      setCurrentStep(0);
      setStreamedSummary('');
      setKeyInsights([]);
      setCategories([]);
      setSourcesLoaded(false);

      const requestId = generateRequestId();
      requestIdRef.current = requestId;

      // Set up SINGLE event listener for all streaming events (more reliable with contextBridge)
      if (!window.lockin.onResearchEvent) {
        throw new Error('Streaming API not available');
      }

      const cleanup = window.lockin.onResearchEvent((event: { type: string; requestId: string; data: any }) => {
        // Filter events for this request
        if (event.requestId !== requestId) return;

        // Skip state updates if component unmounted (but still process complete for cache)
        const canUpdateState = isMountedRef.current;

        switch (event.type) {
          case 'progress': {
            if (!canUpdateState) return;
            const progressData = event.data as { stage: string; percent: number };
            const stepIndex = PROGRESS_STEPS.findIndex(s => s.id === progressData.stage);
            if (stepIndex >= 0) setCurrentStep(stepIndex);
            setProgress(progressData.percent);
            if (progressData.stage === 'generating') {
              setStatus('streaming');
            }
            break;
          }
          case 'chunk': {
            if (!canUpdateState) return;
            const chunk = event.data as string;
            setStreamedSummary(prev => prev + chunk);
            break;
          }
          case 'insight': {
            if (!canUpdateState) return;
            const insight = event.data as string;
            setKeyInsights(prev => [...prev, insight]);
            break;
          }
          case 'sources': {
            if (!canUpdateState) return;
            const sources = event.data as any[];
            const results: ResearchResult[] = sources.map((r: any) => ({ ...r, isSelected: true }));
            const categoryMap = new Map<string, ResearchResult[]>();
            results.forEach(result => {
              const cat = result.category || 'Other';
              const existing = categoryMap.get(cat) || [];
              existing.push(result);
              categoryMap.set(cat, existing);
            });
            const cats: ResearchCategory[] = Array.from(categoryMap.entries()).map(([name, results]) => ({
              name,
              color: results[0]?.categoryColor || '#64748b',
              results,
              isExpanded: true,
            }));
            setCategories(cats);
            setSourcesLoaded(true);
            break;
          }
          case 'complete': {
            const response = event.data;
            isResearchingRef.current = false;
            
            // Build final data for cache
            const resultsData: ResearchResult[] = (response.results || []).map((r: any) => ({ ...r, isSelected: true }));
            const categoryMap = new Map<string, ResearchResult[]>();
            resultsData.forEach((result: ResearchResult) => {
              const cat = result.category || 'Other';
              const existing = categoryMap.get(cat) || [];
              existing.push(result);
              categoryMap.set(cat, existing);
            });
            const catsData: ResearchCategory[] = Array.from(categoryMap.entries()).map(([name, results]) => ({
              name,
              color: results[0]?.categoryColor || '#64748b',
              results,
              isExpanded: true,
            }));
            
            let chatContent = response.summary || '';
            if (response.keyInsights?.length > 0) {
              chatContent += '\n\n**Key Insights:**\n' + response.keyInsights.map((insight: string, i: number) => `${i + 1}. ${insight}`).join('\n');
            }
            chatContent += '\n\nYou can select which sources to open, or ask me to refine the results.';
            
            const chatData: ChatMessage[] = [{
              id: 'initial',
              role: 'assistant',
              content: chatContent,
              timestamp: new Date(),
            }];
            
            // ALWAYS save to cache (even if unmounted) - this is the key fix
            sessionCache.set(cacheKey, {
              status: 'ready',
              currentStep: 5,
              progress: 100,
              streamedSummary: response.summary || '',
              keyInsights: response.keyInsights || [],
              categories: catsData,
              chatHistory: chatData,
              error: null,
              timestamp: Date.now(),
              sourcesLoaded: true,
            });
            
            // Only update React state if still mounted
            if (canUpdateState) {
              if (response.summary) {
                setStreamedSummary(response.summary);
              }
              setCategories(catsData);
              setChatHistory(chatData);
              setSourcesLoaded(true);
              setStatus('ready');
            }
            
            // Cleanup listener after completion
            cleanup();
            break;
          }
          case 'error': {
            const errorMsg = event.data as string;
            isResearchingRef.current = false;
            
            // Save error to cache
            sessionCache.set(cacheKey, {
              status: 'error',
              currentStep: 0,
              progress: 0,
              streamedSummary: '',
              keyInsights: [],
              categories: [],
              chatHistory: [],
              error: errorMsg,
              timestamp: Date.now(),
              sourcesLoaded: false,
            });
            
            if (canUpdateState) {
              setError(errorMsg);
              setStatus('error');
            }
            
            // Cleanup listener after error
            cleanup();
            break;
          }
        }
      });

      cleanupFnsRef.current = [cleanup];

      // Check if streaming API is available - fallback to non-streaming
      if (typeof window.lockin?.createResearchStreaming !== 'function') {
        // Fallback to non-streaming
        const response = await window.lockin.createResearch?.(query);
        if (response?.error) {
          throw new Error(response.error);
        }
        
        // Process results
        const results: ResearchResult[] = (response?.results || []).map((r: any) => ({
          ...r,
          isSelected: true,
        }));
        
        const categoryMap = new Map<string, ResearchResult[]>();
        results.forEach(result => {
          const cat = result.category || 'Other';
          const existing = categoryMap.get(cat) || [];
          existing.push(result);
          categoryMap.set(cat, existing);
        });
        
        const cats: ResearchCategory[] = Array.from(categoryMap.entries()).map(([name, results]) => ({
          name,
          color: results[0]?.categoryColor || '#64748b',
          results,
          isExpanded: true,
        }));
        
        setCategories(cats);
        setStreamedSummary(response?.summary || '');
        setKeyInsights(response?.keyInsights || []);
        setSourcesLoaded(true);
        
        let chatContent = response?.summary || '';
        if (response?.keyInsights?.length > 0) {
          chatContent += '\n\n**Key Insights:**\n' + response.keyInsights.map((insight: string, i: number) => `${i + 1}. ${insight}`).join('\n');
        }
        chatContent += '\n\nYou can select which sources to open, or ask me to refine the results.';
        
        setChatHistory([{
          id: 'initial',
          role: 'assistant',
          content: chatContent,
          timestamp: new Date(),
        }]);
        
        setStatus('ready');
        return;
      }
      
      const result = await window.lockin.createResearchStreaming(query, requestId);
      
      if (result?.error) {
        throw new Error(result.error);
      }
      
      // NOTE: Do NOT set isResearchingRef.current = false here!
      // The research runs in background. isResearchingRef is set to false
      // in the 'complete' or 'error' event handlers.

    } catch (err: any) {
      isResearchingRef.current = false;
      setError(err.message || 'Research failed. Please try again.');
      setStatus('error');
    }
  };

  const handleFollowUp = async () => {
    if (!followUpInput.trim() || isProcessingFollowUp) return;

    const userMessage: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: followUpInput,
      timestamp: new Date(),
    };

    setChatHistory(prev => [...prev, userMessage]);
    const question = followUpInput;
    setFollowUpInput('');
    setIsProcessingFollowUp(true);
    setStreamingFollowUp('');

    // Generate request ID for follow-up
    const requestId = `followup_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    followUpRequestIdRef.current = requestId;

    try {
      // Check if streaming follow-up API is available
      const lockin = window.lockin as any;
      
      // Debug: Log all available APIs
      console.log('[AIResearch] Checking follow-up APIs:', {
        hasLockin: !!lockin,
        followUpStreaming: typeof lockin?.followUpStreaming,
        onFollowUpEvent: typeof lockin?.onFollowUpEvent,
        allKeys: lockin ? Object.keys(lockin).slice(0, 20) : [],
        followKeys: lockin ? Object.keys(lockin).filter(k => k.toLowerCase().includes('follow')) : [],
      });
      
      if (!lockin?.followUpStreaming || !lockin?.onFollowUpEvent) {
        console.error('[AIResearch] Follow-up APIs not found!');
        throw new Error('Follow-up streaming API not available. Please fully restart the app (Ctrl+C then npm run dev).');
      }

      // Set up event listener for streaming response
      const cleanup = window.lockin.onFollowUpEvent((event: { type: string; requestId: string; data: any }) => {
        if (event.requestId !== requestId) return;

        switch (event.type) {
          case 'chunk': {
            const chunk = event.data as string;
            setStreamingFollowUp(prev => prev + chunk);
            break;
          }
          case 'progress': {
            // Could show progress indicator if needed
            break;
          }
          case 'new_conversation': {
            // User asked an unrelated question - offer to start new search
            const data = event.data as { reason: string; suggestedQuery: string };
            setNewConversationData(data);
            setShowNewConversationModal(true);
            setIsProcessingFollowUp(false);
            setStreamingFollowUp('');
            cleanup();
            break;
          }
          case 'complete': {
            const response = event.data;
            const assistantMessage: ChatMessage = {
              id: `assistant-${Date.now()}`,
              role: 'assistant',
              content: response.response || streamingFollowUp,
              timestamp: new Date(),
            };
            setChatHistory(prev => [...prev, assistantMessage]);
            setStreamingFollowUp('');
            setIsProcessingFollowUp(false);
            
            // If response suggests new search, show subtle prompt
            if (response.needsNewSearch && response.suggestedQuery) {
              setNewConversationData({
                reason: 'I found that a new search might help answer your question better.',
                suggestedQuery: response.suggestedQuery,
              });
            }
            cleanup();
            break;
          }
          case 'error': {
            const errorMsg = event.data as string;
            const errorMessage: ChatMessage = {
              id: `assistant-${Date.now()}`,
              role: 'assistant',
              content: `Sorry, I couldn't process that: ${errorMsg}`,
              timestamp: new Date(),
            };
            setChatHistory(prev => [...prev, errorMessage]);
            setStreamingFollowUp('');
            setIsProcessingFollowUp(false);
            cleanup();
            break;
          }
        }
      });

      followUpCleanupRef.current = cleanup;

      // Get all results for context
      const allResults = categories.flatMap(cat => cat.results);
      
      // Format chat history for backend
      const historyForBackend = chatHistory.map(m => ({
        role: m.role,
        content: m.content,
      }));

      // Start streaming follow-up
      const result = await window.lockin.followUpStreaming(
        requestId,
        query,
        historyForBackend,
        question,
        allResults
      );

      if (result?.error) {
        throw new Error(result.error);
      }

    } catch (err: any) {
      console.error('[AIResearch] Follow-up error:', err);
      const errorMessage: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: `Sorry, I couldn't process that request: ${err.message}`,
        timestamp: new Date(),
      };
      setChatHistory(prev => [...prev, errorMessage]);
      setStreamingFollowUp('');
      setIsProcessingFollowUp(false);
    }
  };

  // Handle starting a new conversation from the modal
  const handleStartNewConversation = (suggestedQuery: string) => {
    setShowNewConversationModal(false);
    setNewConversationData(null);
    // Navigate to a new research tab with the suggested query
    if (onClose) {
      // Close this tab and open a new one
      onClose();
    }
    // Open new research tab (this will be handled by parent component)
    window.lockin?.navigate?.(`lockin://research?q=${encodeURIComponent(suggestedQuery)}`);
  };

  // Handle continuing in current conversation
  const handleContinueConversation = () => {
    setShowNewConversationModal(false);
    setNewConversationData(null);
  };

  const toggleCategory = (categoryIndex: number) => {
    setCategories(prev => prev.map((cat, i) => 
      i === categoryIndex ? { ...cat, isExpanded: !cat.isExpanded } : cat
    ));
  };

  const toggleResult = (categoryIndex: number, resultIndex: number) => {
    setCategories(prev => prev.map((cat, ci) => 
      ci === categoryIndex ? {
        ...cat,
        results: cat.results.map((r, ri) => 
          ri === resultIndex ? { ...r, isSelected: !r.isSelected } : r
        ),
      } : cat
    ));
  };

  const selectAll = () => {
    setCategories(prev => prev.map(cat => ({
      ...cat,
      results: cat.results.map(r => ({ ...r, isSelected: true })),
    })));
  };

  const deselectAll = () => {
    setCategories(prev => prev.map(cat => ({
      ...cat,
      results: cat.results.map(r => ({ ...r, isSelected: false })),
    })));
  };

  const handleOpenSelected = () => {
    const selectedResults = categories.flatMap(cat => cat.results.filter(r => r.isSelected));
    if (selectedResults.length === 0) return;
    onOpenTabs?.(selectedResults);
  };

  const totalResults = categories.reduce((acc, cat) => acc + cat.results.length, 0);
  const stepIndex = PROGRESS_STEPS.findIndex(s => s.id === 'complete');

  // Streaming/Loading state with typewriter effect
  if (status === 'loading' || status === 'streaming') {
    return (
      <div className="h-full w-full flex flex-col bg-[#0a0a0f]">
        {/* Header */}
        <div className="flex-shrink-0 flex items-center justify-between px-6 py-4 border-b border-white/5">
          <div className="flex items-center gap-3">
            <div 
              className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ background: 'rgba(var(--lockin-accent-rgb), 0.2)' }}
            >
              <Sparkles className="w-5 h-5" style={{ color: 'var(--lockin-accent)' }} />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">AI Research</h2>
              <p className="text-xs text-white/50">Searching for: {query}</p>
            </div>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-white/5 text-white/40 hover:text-white/60 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Main content - split when streaming */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left: Streaming text */}
          <div className={`flex flex-col transition-all duration-500 ${status === 'streaming' ? 'w-3/5' : 'w-full'}`}>
            {/* Progress Bar */}
            <div className="px-6 pt-6">
              <div className="h-1.5 bg-white/5 rounded-full overflow-hidden mb-4">
                <motion.div
                  className="h-full rounded-full"
                  initial={{ width: 0 }}
                  animate={{ width: `${progress}%` }}
                  transition={{ duration: 0.3, ease: "easeOut" }}
                  style={{
                    background: 'var(--lockin-accent)',
                    backgroundSize: '200% 100%',
                    animation: status === 'streaming' ? 'shimmer 2s linear infinite' : 'none',
                  }}
                />
              </div>

              {/* Steps */}
              <div className="flex justify-between mb-6">
                {PROGRESS_STEPS.map((step, index) => {
                  const Icon = step.icon;
                  const isActive = index === currentStep;
                  const isComplete = index < currentStep;
                  
                  return (
                    <div key={step.id} className="flex flex-col items-center gap-1.5">
                      <motion.div 
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                          isComplete ? 'bg-purple-500/30 text-purple-400' :
                          isActive ? 'bg-purple-500/20 text-purple-400' :
                          'bg-white/5 text-white/20'
                        }`}
                        animate={isActive ? { scale: [1, 1.1, 1] } : {}}
                        transition={{ duration: 1, repeat: isActive ? Infinity : 0 }}
                      >
                        {isComplete ? (
                          <Check className="w-4 h-4" />
                        ) : (
                          <Icon className={`w-4 h-4 ${isActive ? 'animate-pulse' : ''}`} />
                        )}
                      </motion.div>
                      <span className={`text-[10px] ${
                        isActive || isComplete ? 'text-white/60' : 'text-white/20'
                      }`}>
                        {step.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Streaming Summary Display */}
            {status === 'streaming' && streamedSummary && (
              <div className="flex-1 overflow-y-auto px-6 pb-6">
                <div className="bg-white/[0.02] rounded-2xl border border-white/5 p-6">
                  <div className="flex items-center gap-2 mb-4">
                    <div className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
                    <span className="text-xs font-medium text-purple-400">Generating Analysis</span>
                  </div>
                  
                  {/* Typewriter text display */}
                  <div className="prose prose-invert prose-sm max-w-none text-sm leading-relaxed">
                    {formatResearchText(streamedSummary)}
                    <motion.span
                      className="inline-block w-0.5 h-4 bg-purple-400 ml-0.5"
                      animate={{ opacity: [1, 0, 1] }}
                      transition={{ duration: 0.8, repeat: Infinity }}
                    />
                  </div>
                  <div ref={summaryEndRef} />
                </div>

                {/* Key Insights as they arrive */}
                {keyInsights.length > 0 && (
                  <motion.div 
                    className="mt-4 space-y-2"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                  >
                    <p className="text-xs text-white/40 font-medium">Key Insights</p>
                    {keyInsights.map((insight, i) => (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.1 }}
                        className="flex items-start gap-2 p-3 bg-purple-500/5 rounded-lg border border-purple-500/10"
                      >
                        <Zap className="w-4 h-4 text-purple-400 mt-0.5 flex-shrink-0" />
                        <span className="text-xs text-white/70">{insight}</span>
                      </motion.div>
                    ))}
                  </motion.div>
                )}
              </div>
            )}

            {/* Centered loading spinner when not streaming yet */}
            {status === 'loading' && !streamedSummary && (
              <div className="flex-1 flex flex-col items-center justify-center p-8">
                <motion.div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4"
                  style={{ background: 'rgba(var(--lockin-accent-rgb), 0.2)' }}
                  animate={{ rotate: 360 }}
                  transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
                >
                  <Sparkles className="w-8 h-8 text-purple-400" />
                </motion.div>
                <p className="text-white/50 text-sm">Searching the web...</p>
              </div>
            )}
          </div>

          {/* Right: Sources preview (appears when streaming) */}
          <AnimatePresence>
            {status === 'streaming' && sourcesLoaded && (
              <motion.div
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: '40%', opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={{ duration: 0.4, ease: 'easeOut' }}
                className="border-l border-white/5 flex flex-col overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-white/5">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-white/40" />
                    <span className="text-sm font-medium text-white/70">Sources</span>
                    <span className="text-xs text-white/30">({totalResults})</span>
                  </div>
                </div>
                
                <div className="flex-1 overflow-y-auto p-3">
                  {categories.map((category, catIndex) => (
                    <motion.div
                      key={category.name}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: catIndex * 0.1 }}
                      className="mb-3"
                    >
                      <div className="flex items-center gap-2 px-2 py-1.5">
                        <div 
                          className="w-2 h-2 rounded-full flex-shrink-0"
                          style={{ backgroundColor: category.color }}
                        />
                        <span className="text-xs font-medium text-white/60">{category.name}</span>
                        <span className="text-[10px] text-white/30">({category.results.length})</span>
                      </div>
                      <div className="space-y-1">
                        {category.results.slice(0, 3).map((result, resIndex) => (
                          <motion.div
                            key={result.id}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: catIndex * 0.1 + resIndex * 0.05 }}
                            className="px-2 py-2 bg-white/[0.02] rounded-lg"
                          >
                            <p className="text-xs text-white/70 truncate">{result.title}</p>
                            <p className="text-[10px] text-white/30 truncate">
                              {new URL(result.url).hostname.replace('www.', '')}
                            </p>
                          </motion.div>
                        ))}
                        {category.results.length > 3 && (
                          <p className="text-[10px] text-white/30 px-2">
                            +{category.results.length - 3} more
                          </p>
                        )}
                      </div>
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    );
  }

  // Error state
  if (status === 'error') {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center bg-[#0a0a0f] p-8">
        <div className="w-full max-w-md text-center">
          <div className="w-16 h-16 rounded-2xl bg-red-500/20 flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-8 h-8 text-red-400" />
          </div>
          <h2 className="text-xl font-semibold text-white mb-2">Research Failed</h2>
          <p className="text-sm text-white/50 mb-6">{error || 'Something went wrong'}</p>
          <div className="flex gap-3 justify-center">
            <button
              onClick={onClose}
              className="px-6 py-3 bg-white/5 hover:bg-white/10 text-white/70 rounded-xl transition-colors"
            >
              Close
            </button>
            <button
              onClick={() => {
                // Clear cache and restart
                sessionCache.delete(cacheKey);
                hasStarted.current = false;
                startStreamingResearch();
              }}
              className="px-6 py-3 bg-purple-600 hover:bg-purple-500 text-white rounded-xl transition-colors flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Results state with chat
  return (
    <div className="h-full w-full flex flex-col bg-[#0a0a0f]">
      {/* Header */}
      <div className="flex-shrink-0 border-b border-white/5 px-6 py-4">
        <div className="flex items-center gap-4">
          <div 
            className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{ background: 'rgba(var(--lockin-accent-rgb), 0.2)' }}
          >
            <Sparkles className="w-5 h-5" style={{ color: 'var(--lockin-accent)' }} />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-semibold text-white">Research: {query}</h2>
            <div className="flex items-center gap-4 text-sm mt-1">
              <span className="text-white/40">
                <span className="text-white/70 font-medium">{totalResults}</span> sources
              </span>
              <span className="text-white/40">
                <span className="text-purple-400 font-medium">{selectedCount}</span> selected
              </span>
            </div>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-white/5 text-white/40 hover:text-white/60 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Main content - split view */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Chat + Follow-up */}
        <div className="w-2/5 border-r border-white/5 flex flex-col min-w-[300px]">
          {/* Chat history */}
          <div 
            ref={chatContainerRef}
            className="flex-1 overflow-y-auto p-4 space-y-4"
          >
            {chatHistory.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-2xl px-4 py-3 ${
                    msg.role === 'user'
                      ? 'bg-purple-600 text-white'
                      : 'bg-white/5 text-white/80'
                  }`}
                >
                  {msg.role === 'assistant' && (
                    <div className="flex items-center gap-2 mb-2">
                      <Sparkles className="w-3 h-3 text-purple-400" />
                      <span className="text-xs font-medium text-purple-400">AI Research</span>
                    </div>
                  )}
                  <div className="text-sm leading-relaxed">
                    {msg.role === 'assistant' ? formatResearchText(msg.content) : msg.content}
                  </div>
                  <p className="text-[10px] mt-2 opacity-50">
                    {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
            ))}
            {/* Streaming follow-up response */}
            {isProcessingFollowUp && (
              <div className="flex justify-start">
                <div className="max-w-[90%] bg-white/5 rounded-2xl px-4 py-3">
                  <div className="flex items-center gap-2 mb-2">
                    <Sparkles className="w-3 h-3 text-purple-400" />
                    <span className="text-xs font-medium text-purple-400">AI Research</span>
                    {!streamingFollowUp && (
                      <Loader2 className="w-3 h-3 text-purple-400 animate-spin ml-2" />
                    )}
                  </div>
                  {streamingFollowUp ? (
                    <div className="text-sm leading-relaxed text-white/80">
                      {formatResearchText(streamingFollowUp)}
                      <motion.span
                        className="inline-block w-0.5 h-4 bg-purple-400 ml-0.5"
                        animate={{ opacity: [1, 0, 1] }}
                        transition={{ duration: 0.8, repeat: Infinity }}
                      />
                    </div>
                  ) : (
                    <p className="text-sm text-white/50">Thinking...</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Follow-up input */}
          <div className="flex-shrink-0 p-4 border-t border-white/5">
            <div className="flex items-center gap-2 mb-2">
              <MessageCircle className="w-4 h-4 text-white/30" />
              <span className="text-xs text-white/40">Ask a follow-up question</span>
            </div>
            <div className="relative flex gap-2">
              <input
                type="text"
                value={followUpInput}
                onChange={(e) => setFollowUpInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleFollowUp()}
                placeholder="Refine search, filter by topic..."
                className="flex-1 py-3 px-4 bg-white/5 border border-white/10 rounded-xl text-white text-sm placeholder-white/30 focus:outline-none focus:border-purple-500/50 transition-colors"
                disabled={isProcessingFollowUp}
              />
              <button
                onClick={handleFollowUp}
                disabled={!followUpInput.trim() || isProcessingFollowUp}
                className="px-4 py-3 bg-purple-600 hover:bg-purple-500 disabled:opacity-30 disabled:cursor-not-allowed rounded-xl text-white transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Right: Results list */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Selection controls */}
          <div className="flex-shrink-0 px-4 py-3 border-b border-white/5 flex items-center justify-end gap-4">
            <button
              onClick={selectAll}
              className="text-xs text-white/50 hover:text-white/70 transition-colors"
            >
              Select all
            </button>
            <button
              onClick={deselectAll}
              className="text-xs text-white/50 hover:text-white/70 transition-colors"
            >
              Deselect all
            </button>
          </div>

          {/* Results */}
          <div className="flex-1 overflow-y-auto p-4">
            {categories.map((category, catIndex) => (
              <div key={category.name} className="mb-4">
                {/* Category header */}
                <button
                  onClick={() => toggleCategory(catIndex)}
                  className="w-full flex items-center gap-2 px-3 py-2 hover:bg-white/5 rounded-lg transition-colors"
                >
                  {category.isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-white/40" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-white/40" />
                  )}
                  <div 
                    className="w-3 h-3 rounded-full flex-shrink-0"
                    style={{ backgroundColor: category.color }}
                  />
                  <span className="text-sm font-medium text-white/80">{category.name}</span>
                  <span className="text-xs text-white/40">({category.results.length})</span>
                </button>

                {/* Category results */}
                <AnimatePresence>
                  {category.isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="pl-4 space-y-1 mt-1">
                        {category.results.map((result, resIndex) => (
                          <div key={result.id} className="space-y-1">
                            <div
                              className={`flex items-start gap-3 p-3 rounded-lg transition-colors cursor-pointer ${
                                result.isSelected ? 'bg-white/5' : 'hover:bg-white/[0.02]'
                              }`}
                              onClick={() => toggleResult(catIndex, resIndex)}
                            >
                              {/* Checkbox */}
                              <div className="mt-0.5 flex-shrink-0">
                                {result.isSelected ? (
                                  <CheckSquare className="w-4 h-4 text-purple-400" />
                                ) : (
                                  <Square className="w-4 h-4 text-white/30" />
                                )}
                              </div>

                              {/* Result info */}
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2 mb-1">
                                  <span className="text-sm text-white/80 truncate font-medium">
                                    {result.title}
                                  </span>
                                  {(result.detailedAnalysis || result.keyFacts) && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setExpandedResult(expandedResult === result.id ? null : result.id);
                                      }}
                                      className="p-0.5 rounded hover:bg-white/10 text-white/30 hover:text-white/60 transition-colors"
                                    >
                                      {expandedResult === result.id ? (
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      ) : (
                                        <ChevronRight className="w-3.5 h-3.5" />
                                      )}
                                    </button>
                                  )}
                                </div>
                                <p className="text-xs text-white/40 line-clamp-2 mb-1">
                                  {result.snippet}
                                </p>
                                <div className="flex items-center gap-3 text-[10px] text-white/30">
                                  <span>{new URL(result.url).hostname.replace('www.', '')}</span>
                                  {result.readingTime > 0 && (
                                    <span className="flex items-center gap-1">
                                      <Clock className="w-3 h-3" />
                                      {result.readingTime}m read
                                    </span>
                                  )}
                                  <span className="text-purple-400/60">
                                    {result.relevanceScore}% match
                                  </span>
                                </div>
                              </div>

                              {/* Open link button */}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  window.open(result.url, '_blank');
                                }}
                                className="p-1.5 rounded hover:bg-white/10 text-white/30 hover:text-white/60 transition-colors flex-shrink-0"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            
                            {/* Expanded details */}
                            <AnimatePresence>
                              {expandedResult === result.id && (result.detailedAnalysis || result.keyFacts) && (
                                <motion.div
                                  initial={{ opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: 'auto' }}
                                  exit={{ opacity: 0, height: 0 }}
                                  className="ml-10 mr-3 overflow-hidden"
                                >
                                  <div className="p-3 bg-white/[0.02] rounded-lg border border-white/5 space-y-2">
                                    {result.detailedAnalysis && (
                                      <div>
                                        <span className="text-[10px] text-purple-400/80 font-medium uppercase tracking-wide">Analysis</span>
                                        <p className="text-xs text-white/50 mt-1">{result.detailedAnalysis}</p>
                                      </div>
                                    )}
                                    {result.keyFacts && result.keyFacts.length > 0 && (
                                      <div>
                                        <span className="text-[10px] text-purple-400/80 font-medium uppercase tracking-wide">Key Facts</span>
                                        <ul className="mt-1 space-y-0.5">
                                          {result.keyFacts.map((fact, i) => (
                                            <li key={i} className="text-xs text-white/50 flex items-start gap-1.5">
                                              <span className="text-purple-400/60">•</span>
                                              <span>{fact}</span>
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ))}

            {/* Empty state */}
            {categories.length === 0 && (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center mb-4">
                  <Sparkles className="w-8 h-8 text-white/20" />
                </div>
                <p className="text-white/40">No results found</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom action bar */}
      <div className="flex-shrink-0 border-t border-white/5 p-4">
        <div className="flex items-center justify-between">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-white/60 hover:text-white/80 hover:bg-white/5 rounded-lg transition-colors"
          >
            Close
          </button>

          <button
            onClick={handleOpenSelected}
            disabled={selectedCount === 0}
            className="px-6 py-3 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl transition-colors flex items-center gap-2 hover:brightness-110"
            style={{ background: 'var(--lockin-accent)' }}
          >
            <Check className="w-4 h-4" />
            Open {selectedCount} tab{selectedCount !== 1 ? 's' : ''}
          </button>
        </div>
      </div>

      {/* CSS for shimmer animation */}
      <style>{`
        @keyframes shimmer {
          0% { background-position: -200% 0; }
          100% { background-position: 200% 0; }
        }
      `}</style>

      {/* New Conversation Modal */}
      <AnimatePresence>
        {showNewConversationModal && newConversationData && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50"
            onClick={handleContinueConversation}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="bg-gradient-to-br from-[#1a1a24] to-[#0d0d12] border border-white/10 rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-purple-500/20 flex items-center justify-center">
                  <MessageCircle className="w-5 h-5 text-purple-400" />
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-white">New Topic Detected</h3>
                  <p className="text-xs text-white/50">Your question seems unrelated to the current research</p>
                </div>
              </div>

              <p className="text-sm text-white/70 mb-4 leading-relaxed">
                {newConversationData.reason}
              </p>

              {newConversationData.suggestedQuery && (
                <div className="bg-white/5 rounded-xl p-3 mb-5 border border-white/10">
                  <p className="text-xs text-white/40 mb-1">Suggested search:</p>
                  <p className="text-sm text-white/90 font-medium">
                    "{newConversationData.suggestedQuery}"
                  </p>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  onClick={handleContinueConversation}
                  className="flex-1 py-2.5 px-4 text-sm text-white/60 hover:text-white/80 hover:bg-white/5 rounded-xl transition-colors"
                >
                  Stay Here
                </button>
                <button
                  onClick={() => handleStartNewConversation(newConversationData.suggestedQuery)}
                  className="flex-1 py-2.5 px-4 text-sm bg-purple-600 hover:bg-purple-500 text-white rounded-xl transition-colors flex items-center justify-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  New Search
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AIResearchResults;
