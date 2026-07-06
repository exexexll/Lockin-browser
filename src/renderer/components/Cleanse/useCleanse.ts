/**
 * useCleanse Hook - React hook for Cleanse feature state management
 */

import { useState, useEffect, useCallback, useRef } from 'react';

// Types (mirrored from main process for renderer use)
export type CleanseStage = 'idle' | 'capturing' | 'extracting' | 'restructuring' | 'complete' | 'error';

export interface ContentBlock {
  id: string;
  type: 'heading' | 'paragraph' | 'image' | 'video' | 'quote' | 'list' | 'code';
  content: string | { src: string; alt?: string; caption?: string };
  level?: number;
  sourceRef: string;
}

export interface SourceReference {
  id: string;
  originalText: string;
  location: string;
}

export interface CleanseDocument {
  id: string;
  title: string;
  summary: string;
  readTime: number;
  content: ContentBlock[];
  sourceMap: SourceReference[];
  topics: string[];
  metadata: {
    url: string;
    domain: string;
    extractedAt: number;
    wordCount: number;
    language: string;
  };
}

export interface Citation {
  refId: string;
  quote: string;
  relevance: number;
  url?: string; // Clickable link to source
}

export interface QAMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  timestamp: number;
}

export interface CleanseProgress {
  sessionId: string;
  stage: CleanseStage;
  progress: number;
  message: string;
}

export interface CleanseSession {
  id: string;
  tabId: string;
  url: string;
  stage: CleanseStage;
  progress: number;
  document: CleanseDocument | null;
  messages: QAMessage[];
  error?: string;
  createdAt?: number;
  updatedAt?: number;
}

export interface UseCleanseResult {
  // State
  isOpen: boolean;
  isProcessing: boolean;
  stage: CleanseStage;
  progress: number;
  message: string;
  document: CleanseDocument | null;
  messages: QAMessage[];
  error: string | null;
  isAsking: boolean;
  streamingResponse: string;
  isSearchPage: boolean; // Whether current URL is a search engine page
  
  // Actions
  openPanel: () => void;
  closePanel: () => void;
  startCleanse: (tabId: string) => Promise<void>;
  cancelCleanse: () => void;
  askQuestion: (question: string) => Promise<void>;
  copyDocument: (format: 'markdown' | 'html' | 'text') => Promise<boolean>;
  clearCleanse: () => void; // Clear current cleanse state
  
  // Helpers
  hasDocument: boolean;
  sessionId: string | null;
  canCleanse: boolean; // Whether cleanse is allowed on current page
}

export function useCleanse(tabId: string | null, currentUrl?: string | null): UseCleanseResult {
  // Panel state
  const [isOpen, setIsOpen] = useState(false);
  
  // Session state
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [stage, setStage] = useState<CleanseStage>('idle');
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [document, setDocument] = useState<CleanseDocument | null>(null);
  const [messages, setMessages] = useState<QAMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  
  // Q&A state
  const [isAsking, setIsAsking] = useState(false);
  const [streamingResponse, setStreamingResponse] = useState('');
  
  // Search page state
  const [isSearchPage, setIsSearchPage] = useState(false);
  
  // Refs
  const currentSessionId = useRef<string | null>(null);
  const currentPage = useRef<string | null>(null);
  const prevTabId = useRef<string | null>(null);
  const documentRef = useRef<CleanseDocument | null>(null);
  const stageRef = useRef<CleanseStage>('idle');
  
  // Keep refs in sync with state
  documentRef.current = document;
  stageRef.current = stage;
  
  // Reset Q&A state when tab changes to prevent stuck loading states
  useEffect(() => {
    if (prevTabId.current !== null && prevTabId.current !== tabId) {
      // Tab changed - reset any in-progress Q&A
      setIsAsking(false);
      setStreamingResponse('');
    }
    prevTabId.current = tabId;
  }, [tabId]);

  // Helper to get page identity from URL (origin + pathname)
  // Different articles = different page identity, should clear cleanse
  const getPageIdentity = useCallback((url: string): string | null => {
    try {
      const parsed = new URL(url);
      // Use origin + pathname (ignore query params and hash for identity)
      return parsed.origin + parsed.pathname;
    } catch {
      return null;
    }
  }, []);

  // Check if URL is a default/blocked page that should not have cleanse
  const isBlockedPage = useCallback((url: string | null | undefined): boolean => {
    if (!url || url === '' || url === 'about:blank') return true;
    
    // Check blocked URL patterns
    const blockedPatterns = [
      /^about:/,
      /^chrome:/,
      /^chrome-extension:/,
      /^electron:/,
      /^file:/,
      /^data:/,
      /^javascript:/,
      /^blob:/,
      /^lockin:/,  // Internal app pages
    ];
    
    for (const pattern of blockedPatterns) {
      if (pattern.test(url)) return true;
    }
    
    // Check for new tab pages
    if (url.includes('newtab') || url.includes('new-tab')) return true;
    
    return false;
  }, []);
  
  // FAST: Check if URL is a search engine page (synchronous - no IPC)
  // This is a client-side implementation to avoid async IPC delays
  const isSearchEngineUrl = useCallback((url: string): boolean => {
    try {
      const parsed = new URL(url);
      const hostname = parsed.hostname.toLowerCase();
      const pathname = parsed.pathname.toLowerCase();
      
      // Search engine hostnames
      const searchHosts = [
        'www.google.com', 'google.com',
        'www.bing.com', 'bing.com',
        'duckduckgo.com', 'www.duckduckgo.com',
        'www.ecosia.org', 'ecosia.org',
        'search.brave.com',
        'search.yahoo.com',
        'www.baidu.com', 'baidu.com',
        'yandex.com', 'yandex.ru',
        'www.startpage.com', 'startpage.com',
        'www.qwant.com', 'qwant.com',
      ];
      
      // Check for Google country TLDs (google.co.uk, google.de, etc)
      const isGoogleTLD = hostname.match(/^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/);
      const isSearchHost = searchHosts.includes(hostname) || isGoogleTLD !== null;
      
      if (isSearchHost) {
        // Must have search query or path to be blocked
        const searchPaths = ['/search', '/results'];
        if (parsed.searchParams.has('q') || 
            parsed.searchParams.has('query') ||
            searchPaths.some(p => pathname.startsWith(p))) {
          return true;
        }
      }
      
      return false;
    } catch {
      return true; // Invalid URLs are blocked
    }
  }, []);

  // Clear all cleanse state
  const clearCleanse = useCallback(() => {
    setSessionId(null);
    setDocument(null);
    setStage('idle');
    setProgress(0);
    setMessage('');
    setMessages([]);
    setError(null);
    setStreamingResponse('');
    currentSessionId.current = null;
    
    // Also clear on backend
    if (tabId) {
      window.lockin?.cleanseClearForTab?.(tabId).catch(console.error);
    }
  }, [tabId]);

  // Check URL and handle domain changes - NOW SYNCHRONOUS for instant UI
  // FIXED: Use refs for document/stage to avoid dependency loop that causes freezing
  const checkUrl = useCallback((url: string | null) => {
    // Handle blocked pages
    if (!url || isBlockedPage(url)) {
      setIsSearchPage(true); // Treat blocked as search to disable button
      // Clear cleanse if we're on a blocked page (use refs to avoid dependency loop)
      if (documentRef.current || stageRef.current !== 'idle') {
        console.log(`[useCleanse] Navigated to blocked page: ${url}, clearing cleanse`);
        clearCleanse();
      }
      currentPage.current = null;
      return;
    }

    // FAST: Check if it's a search page SYNCHRONOUSLY (no IPC call!)
    const isSearch = isSearchEngineUrl(url);
    setIsSearchPage(isSearch);
    
    // If navigated to search page, clear cleanse (use refs to avoid dependency loop)
    if (isSearch && (documentRef.current || stageRef.current !== 'idle')) {
      console.log(`[useCleanse] Navigated to search page: ${url}, clearing cleanse`);
      clearCleanse();
      currentPage.current = null;
      return;
    }

    // Check page change (different article/page should clear cleanse)
    const newPage = getPageIdentity(url);
    if (currentPage.current && newPage && currentPage.current !== newPage) {
      // Page changed - clear cleanse state
      console.log(`[useCleanse] Page changed: ${currentPage.current} → ${newPage}, clearing cleanse`);
      clearCleanse();
    }
    currentPage.current = newPage;
  }, [getPageIdentity, clearCleanse, isBlockedPage, isSearchEngineUrl]); // Removed document, stage to break loop

  // Check for existing session when tab changes
  // OPTIMIZED: Set initial state immediately, then load session in background
  useEffect(() => {
    if (!tabId) {
      setSessionId(null);
      setDocument(null);
      setStage('idle');
      setIsSearchPage(false);
      currentPage.current = null;
      return;
    }

    // FAST: Reset to idle state immediately - don't wait for IPC
    // This prevents the "stuck loading" feeling
    setStage('idle');
    setProgress(0);
    setMessage('');
    
    // Then check if there's an existing session for this tab (in background)
    window.lockin?.cleanseGetSessionForTab?.(tabId).then((session: CleanseSession | null) => {
      if (session) {
        setSessionId(session.id);
        setStage(session.stage);
        setProgress(session.progress);
        setDocument(session.document);
        setMessages(session.messages);
        setError(session.error || null);
        currentSessionId.current = session.id;
        
        // Set page identity from session URL
        if (session.url) {
          currentPage.current = getPageIdentity(session.url);
        }
      }
    }).catch(console.error);
  }, [tabId, getPageIdentity]);

  // Check URL changes for search page detection and page change
  useEffect(() => {
    if (currentUrl) {
      checkUrl(currentUrl);
    }
  }, [currentUrl, checkUrl]);

  // Track last progress update time
  const lastProgressTime = useRef<number>(Date.now());
  
  // Listen for progress updates - document included for streaming
  useEffect(() => {
    const unsubscribe = window.lockin?.onCleanseProgress?.((data: CleanseProgress & { document?: CleanseDocument }) => {
      // CRITICAL FIX: Accept events if sessionId matches OR if we're waiting for a session
      // (race condition: backend sends events before IPC returns with sessionId)
      const isOurSession = data.sessionId === currentSessionId.current;
      const isWaitingForSession = currentSessionId.current === null && 
        ['capturing', 'extracting', 'restructuring'].includes(data.stage);
      
      if (isOurSession || isWaitingForSession) {
        // Update last progress time
        lastProgressTime.current = Date.now();
        
        // If we were waiting, capture the sessionId now
        if (isWaitingForSession && data.sessionId) {
          console.log('[useCleanse] Captured sessionId from progress event:', data.sessionId);
          currentSessionId.current = data.sessionId;
          setSessionId(data.sessionId);
        }
        
        setStage(data.stage);
        setProgress(data.progress);
        setMessage(data.message);

        // Use document directly from progress event (streaming chunks)
        if (data.document) {
          setDocument(data.document);
        }

        if (data.stage === 'error') {
          setError(data.message);
        }
      }
    });

    return () => {
      unsubscribe?.();
    };
  }, []);
  
  // RECOVERY: Poll backend if stuck in processing state (no updates for 10+ seconds)
  useEffect(() => {
    if (!['capturing', 'extracting', 'restructuring'].includes(stage)) {
      return; // Only poll while processing
    }
    
    const pollInterval = setInterval(async () => {
      const timeSinceLastUpdate = Date.now() - lastProgressTime.current;
      
      // If no update for 10 seconds, poll backend for current state
      if (timeSinceLastUpdate > 10000 && currentSessionId.current) {
        console.log('[useCleanse] No progress for 10s, polling backend...');
        
        try {
          const session = await window.lockin?.cleanseGetSessionForTab?.(tabId || '');
          if (session) {
            console.log('[useCleanse] Poll result:', session.stage, session.progress);
            
            // Update state from polled session
            setStage(session.stage);
            setProgress(session.progress);
            if (session.document) {
              setDocument(session.document);
            }
            if (session.error) {
              setError(session.error);
            }
            
            lastProgressTime.current = Date.now(); // Reset timer
            
            // If backend says complete but we're stuck, force completion
            if (session.stage === 'complete' && session.document) {
              console.log('[useCleanse] Recovered stuck session - complete with document');
            }
          } else {
            // Session not found - reset state
            console.log('[useCleanse] Session not found in backend, resetting...');
            setStage('idle');
            setProgress(0);
            setError('Session expired - please try again');
          }
        } catch (err) {
          console.error('[useCleanse] Poll failed:', err);
        }
      }
      
      // Timeout after 60 seconds - something is very wrong
      if (timeSinceLastUpdate > 60000) {
        console.error('[useCleanse] Cleanse stuck for 60s, auto-resetting');
        setStage('error');
        setError('Cleanse timed out - please try again');
        currentSessionId.current = null;
      }
    }, 5000); // Poll every 5 seconds
    
    return () => clearInterval(pollInterval);
  }, [stage, tabId]);

  // Listen for Q&A streaming responses
  useEffect(() => {
    const unsubscribe = window.lockin?.onCleanseAnswerChunk?.((data: {
      sessionId: string;
      chunk: string;
      done: boolean;
      citations?: Citation[];
    }) => {
      if (data.sessionId === currentSessionId.current) {
        if (data.done) {
          // Final response - add to messages
          setMessages(prev => [...prev, {
            id: `msg-${Date.now()}`,
            role: 'assistant',
            content: data.chunk,
            citations: data.citations,
            timestamp: Date.now(),
          }]);
          setStreamingResponse('');
          setIsAsking(false);
        } else {
          // Streaming chunk
          setStreamingResponse(prev => prev + data.chunk);
        }
      }
    });

    return () => {
      unsubscribe?.();
    };
  }, []);

  // Actions
  const openPanel = useCallback(() => {
    setIsOpen(true);
  }, []);

  const closePanel = useCallback(() => {
    setIsOpen(false);
  }, []);

  const startCleanse = useCallback(async (targetTabId: string) => {
    console.log('[useCleanse] startCleanse called with tabId:', targetTabId);
    setError(null);
    setStage('capturing');
    setProgress(0);
    setMessage('Starting cleanse...');
    setDocument(null);
    setMessages([]);
    setIsOpen(true);

    try {
      console.log('[useCleanse] Calling cleanseStart IPC...');
      const result = await window.lockin?.cleanseStart?.(targetTabId);
      console.log('[useCleanse] cleanseStart returned:', result);
      
      if (result?.status === 'started') {
        setSessionId(result.sessionId);
        currentSessionId.current = result.sessionId;
        console.log('[useCleanse] Cleanse started, sessionId:', result.sessionId);
      } else {
        const errorMsg = result?.error || 'Failed to start cleanse';
        console.error('[useCleanse] Cleanse failed:', errorMsg);
        setError(errorMsg);
        setStage('error');
      }
    } catch (err: any) {
      console.error('[useCleanse] Exception in cleanseStart:', err);
      setError(err.message || 'Failed to start cleanse');
      setStage('error');
    }
  }, []);

  const cancelCleanse = useCallback(() => {
    if (currentSessionId.current) {
      window.lockin?.cleanseCancel?.(currentSessionId.current);
      setStage('idle');
      setProgress(0);
      setError('Cancelled');
    }
  }, []);

  const askQuestion = useCallback(async (question: string) => {
    if (!currentSessionId.current || isAsking) return;

    // Add user message immediately
    setMessages(prev => [...prev, {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: question,
      timestamp: Date.now(),
    }]);

    setIsAsking(true);
    setStreamingResponse('');

    try {
      await window.lockin?.cleanseAsk?.({
        sessionId: currentSessionId.current,
        question,
      });
    } catch (err: any) {
      setError(err.message || 'Failed to ask question');
      setIsAsking(false);
    }
  }, [isAsking]);

  const copyDocument = useCallback(async (format: 'markdown' | 'html' | 'text'): Promise<boolean> => {
    if (!currentSessionId.current) return false;

    try {
      const result = await window.lockin?.cleanseCopy?.(currentSessionId.current, format);
      return result?.success || false;
    } catch (err) {
      console.error('Copy failed:', err);
      return false;
    }
  }, []);

  return {
    // State
    isOpen,
    isProcessing: ['capturing', 'extracting', 'restructuring'].includes(stage),
    stage,
    progress,
    message,
    document,
    messages,
    error,
    isAsking,
    streamingResponse,
    isSearchPage,
    
    // Actions
    openPanel,
    closePanel,
    startCleanse,
    cancelCleanse,
    askQuestion,
    copyDocument,
    clearCleanse,
    
    // Helpers
    hasDocument: document !== null,
    sessionId,
    // Can cleanse if: not a search/blocked page AND not currently processing
    canCleanse: !isSearchPage && !isBlockedPage(currentUrl) && stage !== 'capturing' && stage !== 'extracting' && stage !== 'restructuring',
  };
}

