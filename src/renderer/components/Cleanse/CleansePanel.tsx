/**
 * CleansePanel - Main panel container for cleanse feature
 */

import React, { memo, useCallback } from 'react';
import { X, Copy, FileText, Code, FileJson, RefreshCw } from 'lucide-react';
import { useCleanse } from './useCleanse';
import ProcessingView from './ProcessingView';
import ReaderView from './ReaderView';
import QASection from './QASection';
import './cleanse.css';

interface CleansePanelProps {
  tabId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onStartCleanse: () => void;
}

const CleansePanel: React.FC<CleansePanelProps> = memo(({
  tabId,
  isOpen,
  onClose,
  onStartCleanse,
}) => {
  const {
    isProcessing,
    stage,
    progress,
    message,
    document,
    messages,
    error,
    isAsking,
    streamingResponse,
    startCleanse,
    cancelCleanse,
    askQuestion,
    copyDocument,
  } = useCleanse(tabId);

  // Handle start/retry cleanse
  const handleStartCleanse = useCallback(() => {
    if (tabId) {
      startCleanse(tabId);
    }
  }, [tabId, startCleanse]);

  // Handle copy with format
  const handleCopy = useCallback(async (format: 'markdown' | 'html' | 'text') => {
    const success = await copyDocument(format);
    // TODO: Show toast notification
    console.log('Copy result:', success ? 'Success' : 'Failed');
  }, [copyDocument]);

  if (!isOpen) return null;

  const showProcessing = isProcessing && !document;
  const showReader = document !== null;
  const showError = error && stage === 'error' && !document;
  const showEmpty = stage === 'idle' && !document && !error;

  return (
    <div className="cleanse-panel">
      {/* Header */}
      <div className="cleanse-header">
        <div className="flex items-center gap-2">
          <span className="text-lg">✨</span>
          <span className="font-medium text-white">Cleanse</span>
          {document && (
            <span className="text-xs text-white/40">
              {document.metadata.wordCount} words • {document.readTime} min read
            </span>
          )}
        </div>
        
        <div className="flex items-center gap-1">
          {document && (
            <>
              {/* Copy dropdown */}
              <div className="relative group">
                <button
                  className="p-1.5 rounded hover:bg-white/10 text-white/60 hover:text-white transition-colors"
                  title="Copy content"
                >
                  <Copy className="w-4 h-4" />
                </button>
                <div className="absolute right-0 top-full mt-1 bg-[#1a1a24] border border-white/10 rounded-lg shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50 min-w-[140px]">
                  <button
                    onClick={() => handleCopy('markdown')}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs text-white/70 hover:bg-white/10 hover:text-white"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Markdown
                  </button>
                  <button
                    onClick={() => handleCopy('html')}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs text-white/70 hover:bg-white/10 hover:text-white"
                  >
                    <Code className="w-3.5 h-3.5" />
                    HTML
                  </button>
                  <button
                    onClick={() => handleCopy('text')}
                    className="w-full flex items-center gap-2 px-3 py-2 text-xs text-white/70 hover:bg-white/10 hover:text-white"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    Plain Text
                  </button>
                </div>
              </div>
              
              {/* Re-cleanse button */}
              <button
                onClick={handleStartCleanse}
                className="p-1.5 rounded hover:bg-white/10 text-white/60 hover:text-white transition-colors"
                title="Re-cleanse page"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </>
          )}
          
          {/* Close button */}
          <button
            onClick={onClose}
            className="p-1.5 rounded hover:bg-white/10 text-white/60 hover:text-white transition-colors"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="cleanse-content">
        {/* Empty state - prompt to cleanse */}
        {showEmpty && (
          <div className="flex flex-col items-center justify-center h-full text-center px-8">
            <div className="text-6xl mb-6">✨</div>
            <h2 className="text-xl font-semibold text-white mb-2">
              Cleanse This Page
            </h2>
            <p className="text-white/60 mb-6 max-w-sm">
              Transform this webpage into a clean, readable article with AI-powered extraction.
            </p>
            <button
              onClick={handleStartCleanse}
              className="px-6 py-3 bg-purple-500 hover:bg-purple-600 text-white rounded-lg font-medium transition-colors"
            >
              Start Cleanse
            </button>
          </div>
        )}

        {/* Processing state */}
        {showProcessing && (
          <ProcessingView
            stage={stage}
            progress={progress}
            message={message}
            onCancel={cancelCleanse}
          />
        )}

        {/* Error state */}
        {showError && (
          <div className="flex flex-col items-center justify-center h-full text-center px-8">
            <div className="text-6xl mb-6">😔</div>
            <h2 className="text-xl font-semibold text-white mb-2">
              Cleanse Failed
            </h2>
            <p className="text-white/60 mb-6 max-w-sm">
              {error}
            </p>
            <button
              onClick={handleStartCleanse}
              className="px-6 py-3 bg-purple-500 hover:bg-purple-600 text-white rounded-lg font-medium transition-colors"
            >
              Try Again
            </button>
          </div>
        )}

        {/* Reader view with document */}
        {showReader && document && (
          <div className="flex flex-col h-full">
            <div className="flex-1 overflow-y-auto">
              <ReaderView document={document} />
            </div>
            
            {/* Q&A Section at bottom */}
            <QASection
              document={document}
              messages={messages}
              isAsking={isAsking}
              streamingResponse={streamingResponse}
              onAsk={askQuestion}
            />
          </div>
        )}
      </div>
    </div>
  );
});

CleansePanel.displayName = 'CleansePanel';

export default CleansePanel;

