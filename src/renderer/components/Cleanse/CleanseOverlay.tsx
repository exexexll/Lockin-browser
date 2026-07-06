/**
 * CleanseOverlay - Full-page overlay showing cleansed content
 * With frameless AI panel that blurs into the content
 */

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { X, Send, Loader2, ExternalLink, Sparkles, Globe, FileText } from 'lucide-react';
import { CleanseDocument, QAMessage, Citation } from './useCleanse';
import ReaderView from './ReaderView';
import './cleanse.css';

// Helper functions
function adjustBrightness(hex: string, percent: number): string {
  try {
    const num = parseInt(hex.replace('#', ''), 16);
    const r = Math.max(0, Math.min(255, (num >> 16) + percent));
    const g = Math.max(0, Math.min(255, ((num >> 8) & 0x00FF) + percent));
    const b = Math.max(0, Math.min(255, (num & 0x0000FF) + percent));
    return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
  } catch {
    return hex;
  }
}

function hexToRgba(hex: string, alpha: number): string {
  try {
    const num = parseInt(hex.replace('#', ''), 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  } catch {
    return `rgba(139, 92, 246, ${alpha})`;
  }
}

function getDomain(url: string): string {
  try {
    return new URL(url).hostname.replace('www.', '');
  } catch {
    return '';
  }
}

interface VibrancyColors {
  vibrant?: string;
  darkVibrant?: string;
  muted?: string;
  darkMuted?: string;
  lightVibrant?: string;
  lightMuted?: string;
}

interface CleanseOverlayProps {
  document?: CleanseDocument | null;
  messages: QAMessage[];
  isAsking: boolean;
  streamingResponse: string;
  onAsk: (question: string) => void;
  onClose: () => void;
  vibrancyColors?: VibrancyColors | null;
  isLoading?: boolean;
  progress?: number;
}

// Open URL in mini window
const openInMiniWindow = (url: string, title?: string) => {
  window.lockin?.openUrlInMiniPlayer?.({ url, title }).catch(() => {
    window.lockin?.openExternal?.(url);
  });
};

// Message content with clickable citations
const MessageContent: React.FC<{ content: string; citations?: Citation[] }> = ({ content, citations }) => {
  const parts = content.split(/(\[[^\]]+\]\([^)]+\)|\[block-\d+\]|\[media-\d+\]|\[Source\s*\d+\])/g);
  
  return (
    <>
      {parts.map((part, i) => {
        const linkMatch = part.match(/\[([^\]]+)\]\(([^)]+)\)/);
        if (linkMatch) {
          return (
            <a key={i} href={linkMatch[2]} className="qa-link" onClick={(e) => {
              e.preventDefault();
              openInMiniWindow(linkMatch[2], linkMatch[1]);
            }}>
              {linkMatch[1]} <ExternalLink className="w-3 h-3 inline-block" />
            </a>
          );
        }
        
        const citeMatch = part.match(/\[(block-\d+|media-\d+)\]/i);
        if (citeMatch) {
          const citation = citations?.find(c => c.refId.toLowerCase() === citeMatch[1].toLowerCase());
          return (
            <span key={i} className="qa-cite-article" title={citation?.quote || 'From article'}
              onClick={() => citation?.url && openInMiniWindow(citation.url)}
              style={{ cursor: citation?.url ? 'pointer' : 'help' }}>📄</span>
          );
        }
        
        const sourceMatch = part.match(/\[Source\s*(\d+)\]/i);
        if (sourceMatch) {
          const sourceNum = parseInt(sourceMatch[1]) - 1;
          const citation = citations?.find(c => c.refId === `web-${sourceNum}`);
          return (
            <span key={i} className="qa-cite-web" title={citation?.quote || 'Web source'}
              onClick={() => citation?.url && openInMiniWindow(citation.url, citation.quote)}>
              <Globe className="w-3 h-3 inline-block" />
            </span>
          );
        }
        
        return <span key={i}>{part}</span>;
      })}
    </>
  );
};

// Remove memo to ensure proper remounting
const CleanseOverlay: React.FC<CleanseOverlayProps> = ({
  document,
  messages,
  isAsking,
  streamingResponse,
  onAsk,
  onClose,
  vibrancyColors,
  isLoading = false,
  progress = 0,
}) => {
  const [question, setQuestion] = useState('');
  const [showQA, setShowQA] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const documentUrl = document?.metadata?.url;
  
  // Close QA panel when document changes (different article/tab)
  useEffect(() => {
    setShowQA(false);
    setQuestion('');
  }, [documentUrl]); // Reset when document URL changes

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingResponse]);

  useEffect(() => {
    if (showQA) setTimeout(() => inputRef.current?.focus(), 150);
  }, [showQA]);

  const handleSubmit = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    if (question.trim() && !isAsking) {
      onAsk(question.trim());
      setQuestion('');
    }
  }, [question, isAsking, onAsk]);

  const closeQA = useCallback(() => setShowQA(false), []);

  const overlayStyle = useMemo(() => {
    const hasVibrancy = vibrancyColors && (vibrancyColors.darkVibrant || vibrancyColors.vibrant || vibrancyColors.muted);
    const baseColor = vibrancyColors?.darkVibrant || vibrancyColors?.darkMuted || vibrancyColors?.vibrant || '#0c0c12';
    const accentColor = vibrancyColors?.vibrant || vibrancyColors?.muted || '#8b5cf6';
    const lightAccent = vibrancyColors?.lightVibrant || vibrancyColors?.lightMuted || '#a78bfa';
    const mutedAccent = vibrancyColors?.muted || vibrancyColors?.darkMuted || '#6366f1';
    
    const bgColor = hasVibrancy ? adjustBrightness(baseColor, -40) : '#0c0c12';
    const bgGradient = `linear-gradient(180deg, ${bgColor} 0%, ${adjustBrightness(bgColor, -30)} 100%)`;
    
    return {
      '--cleanse-bg': bgColor,
      '--cleanse-bg-light': adjustBrightness(bgColor, 15),
      '--cleanse-accent': accentColor,
      '--cleanse-accent-light': lightAccent,
      '--cleanse-accent-muted': mutedAccent,
      '--cleanse-accent-10': hexToRgba(accentColor, 0.1),
      '--cleanse-accent-20': hexToRgba(accentColor, 0.2),
      '--cleanse-accent-40': hexToRgba(accentColor, 0.4),
      '--cleanse-text': vibrancyColors?.lightMuted || '#f5f5f7',
      '--cleanse-text-muted': hexToRgba(vibrancyColors?.lightMuted || '#ffffff', 0.6),
      '--cleanse-background': bgGradient,
      background: bgGradient,
    } as React.CSSProperties;
  }, [vibrancyColors]);

  // Get unique citations with URLs
  const allCitations = useMemo(() => {
    const citations: Citation[] = [];
    const seen = new Set<string>();
    messages.forEach(msg => {
      msg.citations?.forEach(cite => {
        if (cite.url && !seen.has(cite.url)) {
          seen.add(cite.url);
          citations.push(cite);
        }
      });
    });
    return citations;
  }, [messages]);

  return (
    <div className="cleanse-overlay" style={overlayStyle}>
      {/* Progress bar */}
      {isLoading && (
        <div className="cleanse-progress-bar">
          <div className="cleanse-progress-fill" style={{ width: `${progress}%` }} />
        </div>
      )}
      
      {/* Floating actions - minimal */}
      <div className="cleanse-floating-bar">
        <button onClick={() => setShowQA(!showQA)} className={`cleanse-action-btn ${showQA ? 'active' : ''}`} title="Ask AI">
          <Sparkles className="w-4 h-4" />
          {messages.length > 0 && <span className="cleanse-badge">{messages.length}</span>}
        </button>

        <button onClick={onClose} className="cleanse-action-btn" title="Close">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Main content */}
      <div className="cleanse-overlay-content">
        {document && document.content && document.content.length > 0 ? (
          <ReaderView document={document} isStreaming={isLoading} />
        ) : isLoading ? (
          <div className="cleanse-streaming-placeholder">
            <div className="cleanse-streaming-title">{document?.title || 'Processing article...'}</div>
            <div className="cleanse-streaming-skeleton">
              <div className="skeleton-line w-full" />
              <div className="skeleton-line w-4/5" />
              <div className="skeleton-line w-full" />
              <div className="skeleton-line w-3/4" />
            </div>
            <div className="cleanse-streaming-status">
              {progress < 30 ? 'Capturing page...' : progress < 60 ? 'Extracting text...' : progress < 85 ? 'Processing...' : 'Organizing...'}
            </div>
          </div>
        ) : null}
      </div>

      {/* Frameless AI Panel */}
      <div className={`qa-native-panel ${showQA ? 'open' : ''}`}>
        {/* Blur gradient - click to close */}
        <div className="qa-blur-top" onClick={closeQA} />
        
        {/* Panel body */}
        <div className="qa-panel-body">
          <div className="qa-panel-content">
            <div className="qa-messages-col">
              {messages.length === 0 && !isAsking ? (
                <div className="qa-welcome">
                  <Sparkles className="w-5 h-5 opacity-50" />
                  <p className="qa-welcome-title">Ask about this article</p>
                  <p className="qa-welcome-sub">Web search enabled for questions beyond the article</p>
                </div>
              ) : (
                <div className="qa-messages">
                  {messages.map((msg) => (
                    <div key={msg.id} className={`qa-msg ${msg.role}`}>
                      {msg.role === 'assistant' && (
                        <div className="qa-msg-avatar"><Sparkles className="w-3 h-3" /></div>
                      )}
                      <div className="qa-msg-content">
                        <MessageContent content={msg.content} citations={msg.citations} />
                      </div>
                    </div>
                  ))}
                  
                  {isAsking && (
                    <div className="qa-msg assistant">
                      <div className="qa-msg-avatar"><Sparkles className="w-3 h-3" /></div>
                      <div className="qa-msg-content">
                        {streamingResponse || <Loader2 className="w-4 h-4 animate-spin opacity-50" />}
                        {streamingResponse && <span className="qa-cursor" />}
                      </div>
                    </div>
                  )}
                  
                  <div ref={messagesEndRef} />
                </div>
              )}
              
              {/* Inline sources */}
              {allCitations.length > 0 && (
                <div className="qa-sources-inline">
                  {allCitations.slice(0, 5).map((cite, i) => (
                    <button key={i} className="qa-source-chip" onClick={() => cite.url && openInMiniWindow(cite.url, cite.quote)}>
                      {cite.refId.startsWith('web') ? <Globe className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
                      <span>{getDomain(cite.url || '') || cite.quote?.slice(0, 20)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          
          {/* Input */}
          <form onSubmit={handleSubmit} className="qa-input-form">
            <div className="qa-input-wrapper">
              <input
                ref={inputRef}
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask anything..."
                className="qa-input"
                disabled={isAsking}
              />
              <button type="submit" disabled={!question.trim() || isAsking} className="qa-send-btn">
                {isAsking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

CleanseOverlay.displayName = 'CleanseOverlay';

export default CleanseOverlay;
