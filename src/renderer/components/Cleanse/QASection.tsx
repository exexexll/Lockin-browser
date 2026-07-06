/**
 * QASection - Question and answer interface for cleansed content
 */

import React, { memo, useState, useRef, useEffect } from 'react';
import { Send, MessageCircle, User, Bot, Loader2 } from 'lucide-react';
import { CleanseDocument, QAMessage, Citation } from './useCleanse';
import CitationBadge from './CitationBadge';

interface QASectionProps {
  document: CleanseDocument;
  messages: QAMessage[];
  isAsking: boolean;
  streamingResponse: string;
  onAsk: (question: string) => void;
}

const SUGGESTED_QUESTIONS = [
  'What are the main points?',
  'Summarize in 3 bullets',
  'Explain the key concepts',
];

const QASection: React.FC<QASectionProps> = memo(({
  document,
  messages,
  isAsking,
  streamingResponse,
  onAsk,
}) => {
  const [question, setQuestion] = useState('');
  const [isExpanded, setIsExpanded] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingResponse]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (question.trim() && !isAsking) {
      onAsk(question.trim());
      setQuestion('');
      setIsExpanded(true);
    }
  };

  const handleSuggestedQuestion = (q: string) => {
    if (!isAsking) {
      onAsk(q);
      setIsExpanded(true);
    }
  };

  const renderMessageContent = (content: string) => {
    // Replace citation references with styled badges
    const parts = content.split(/(\[(?:block-\d+|media-\d+|ref-\d+)\])/gi);
    
    return parts.map((part, i) => {
      const match = part.match(/\[(block-\d+|media-\d+|ref-\d+)\]/i);
      if (match) {
        const refId = match[1];
        const source = document.sourceMap.find(s => s.id.toLowerCase() === refId.toLowerCase());
        return (
          <CitationBadge
            key={i}
            refId={refId}
            quote={source?.originalText}
            location={source?.location}
          />
        );
      }
      return <span key={i}>{part}</span>;
    });
  };

  return (
    <div className={`cleanse-qa ${isExpanded ? 'expanded' : ''}`}>
      {/* Collapse/expand handle */}
      {messages.length > 0 && (
        <button
          className="cleanse-qa-handle"
          onClick={() => setIsExpanded(!isExpanded)}
        >
          <MessageCircle className="w-4 h-4" />
          <span>{messages.length} message{messages.length !== 1 ? 's' : ''}</span>
        </button>
      )}

      {/* Messages area */}
      {isExpanded && messages.length > 0 && (
        <div className="cleanse-qa-messages">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`cleanse-qa-message ${msg.role}`}
            >
              <div className="cleanse-qa-avatar">
                {msg.role === 'user' ? (
                  <User className="w-4 h-4" />
                ) : (
                  <Bot className="w-4 h-4" />
                )}
              </div>
              <div className="cleanse-qa-content">
                {msg.role === 'assistant' 
                  ? renderMessageContent(msg.content)
                  : msg.content
                }
                
                {/* Citations list */}
                {msg.citations && msg.citations.length > 0 && (
                  <div className="cleanse-qa-citations">
                    <div className="text-xs text-white/40 mb-2">Sources:</div>
                    {msg.citations.map((citation, i) => (
                      <div key={i} className="cleanse-qa-citation-item">
                        <span className="text-purple-400">[{citation.refId}]</span>
                        <span className="text-white/60">"{citation.quote.slice(0, 100)}..."</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          
          {/* Streaming response */}
          {isAsking && streamingResponse && (
            <div className="cleanse-qa-message assistant">
              <div className="cleanse-qa-avatar">
                <Bot className="w-4 h-4" />
              </div>
              <div className="cleanse-qa-content">
                {renderMessageContent(streamingResponse)}
                <span className="inline-block w-2 h-4 bg-purple-400 animate-pulse ml-0.5" />
              </div>
            </div>
          )}
          
          {/* Loading indicator */}
          {isAsking && !streamingResponse && (
            <div className="cleanse-qa-message assistant">
              <div className="cleanse-qa-avatar">
                <Bot className="w-4 h-4" />
              </div>
              <div className="cleanse-qa-content">
                <Loader2 className="w-4 h-4 animate-spin text-purple-400" />
              </div>
            </div>
          )}
          
          <div ref={messagesEndRef} />
        </div>
      )}

      {/* Suggested questions (only show when no messages) */}
      {messages.length === 0 && !isExpanded && (
        <div className="cleanse-qa-suggestions">
          {SUGGESTED_QUESTIONS.map((q, i) => (
            <button
              key={i}
              onClick={() => handleSuggestedQuestion(q)}
              className="cleanse-qa-suggestion"
              disabled={isAsking}
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Input area */}
      <form onSubmit={handleSubmit} className="cleanse-qa-input">
        <MessageCircle className="w-4 h-4 text-white/40" />
        <input
          ref={inputRef}
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about this content..."
          className="flex-1 bg-transparent text-sm text-white placeholder-white/40 outline-none"
          disabled={isAsking}
        />
        <button
          type="submit"
          disabled={!question.trim() || isAsking}
          className="p-1.5 rounded hover:bg-white/10 text-purple-400 disabled:text-white/20 disabled:hover:bg-transparent transition-colors"
        >
          {isAsking ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
        </button>
      </form>
    </div>
  );
});

QASection.displayName = 'QASection';

export default QASection;

