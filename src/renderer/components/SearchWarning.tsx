import React, { useEffect, useState, memo, useCallback } from 'react';
import { AlertTriangle, X, ArrowLeft } from 'lucide-react';

interface SearchWarningProps {
  query: string;
  warning: string;
  goal: string;
  url?: string; // Current URL to dismiss the domain
  onDismiss: () => void;
  onGoBack: () => void;
}

const SearchWarning: React.FC<SearchWarningProps> = ({
  query,
  warning,
  goal,
  url,
  onDismiss,
  onGoBack,
}) => {
  const [visible, setVisible] = useState(false);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    // Trigger entrance animation
    requestAnimationFrame(() => setVisible(true));
    
    // Auto-dismiss after 8 seconds
    const timer = setTimeout(() => {
      setExiting(true);
      setTimeout(onDismiss, 300);
    }, 8000);
    
    return () => clearTimeout(timer);
  }, [onDismiss]);

  const handleClose = useCallback(() => {
    setExiting(true);
    setTimeout(onDismiss, 300);
  }, [onDismiss]);

  const handleContinueAnyway = useCallback(() => {
    // Persist this choice so we don't show the warning again for this domain/query
    if (url) {
      window.lockin.dismissDomain(url);
    }
    // Also dismiss the search query itself
    window.lockin.dismissDomain(`search:${query}`);
    setExiting(true);
    setTimeout(onDismiss, 300);
  }, [url, query, onDismiss]);

  const handleGoBack = useCallback(() => {
    setExiting(true);
    setTimeout(onGoBack, 300);
  }, [onGoBack]);

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center transition-opacity duration-200"
      style={{
        background: 'rgba(0, 0, 0, 0.7)',
        backdropFilter: 'blur(8px)',
        opacity: visible && !exiting ? 1 : 0,
        pointerEvents: visible && !exiting ? 'auto' : 'none',
      }}
    >
      <div
        className="max-w-md w-full mx-4 transition-all duration-200"
        style={{
          transform: visible && !exiting ? 'translateY(0) scale(1)' : 'translateY(-20px) scale(0.95)',
        }}
      >
        <div 
          className="rounded-2xl overflow-hidden shadow-2xl"
          style={{
            background: 'linear-gradient(135deg, rgba(251, 146, 60, 0.2) 0%, rgba(234, 88, 12, 0.15) 100%)',
            border: '1px solid rgba(251, 146, 60, 0.4)',
            backdropFilter: 'blur(20px)',
          }}
        >
          {/* Header */}
          <div className="px-4 py-3 flex items-center gap-3 border-b border-orange-500/20">
            <div className="w-10 h-10 rounded-xl bg-orange-500/20 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5 text-orange-400" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-orange-300">Off-Topic Search Detected</h3>
              <p className="text-xs text-white/50">This search may not help with your goal</p>
            </div>
            <button
              onClick={handleClose}
              className="p-2 rounded-lg hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4 text-white/40" />
            </button>
          </div>

          {/* Content */}
          <div className="p-4 space-y-3">
            <div className="bg-black/20 rounded-xl p-3">
              <p className="text-xs text-white/40 mb-1">You searched for:</p>
              <p className="text-white font-medium">"{query}"</p>
            </div>
            
            <p className="text-sm text-white/70">{warning}</p>
            
            <div className="bg-black/20 rounded-xl p-3">
              <p className="text-xs text-white/40 mb-1">Your current goal:</p>
              <p className="text-sm text-emerald-400 font-medium line-clamp-2">{goal}</p>
            </div>
          </div>

          {/* Actions */}
          <div className="px-4 pb-4 flex gap-2">
            <button
              onClick={handleGoBack}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-orange-500/20 hover:bg-orange-500/30 text-orange-300 text-sm font-medium transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Go Back
            </button>
            <button
              onClick={handleContinueAnyway}
              className="flex-1 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-white/60 text-sm font-medium transition-colors"
            >
              Continue Anyway
            </button>
          </div>

          {/* Progress bar - CSS animation instead of Framer Motion */}
          <div
            className="h-1 bg-orange-500/50 origin-left"
            style={{
              animation: 'progress-shrink 8s linear forwards',
            }}
          />
        </div>
      </div>

      {/* CSS Animation */}
      <style>{`
        @keyframes progress-shrink {
          from { transform: scaleX(1); }
          to { transform: scaleX(0); }
        }
      `}</style>
    </div>
  );
};

export default memo(SearchWarning);
