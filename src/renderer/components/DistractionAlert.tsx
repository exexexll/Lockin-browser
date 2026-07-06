import React, { useState, useEffect, memo, useCallback } from 'react';
import { AlertTriangle, ArrowLeft, Shield, Clock, Target } from 'lucide-react';

interface DistractionAlertProps {
  distraction: {
    url: string;
    reason: string;
    suggestion: string;
  };
  onDismiss: () => void;
  onGoBack: () => void;
}

const DistractionAlert: React.FC<DistractionAlertProps> = ({
  distraction,
  onDismiss,
  onGoBack,
}) => {
  const [countdown, setCountdown] = useState(5);
  const [canContinue, setCanContinue] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  // Entrance animation
  useEffect(() => {
    requestAnimationFrame(() => setIsVisible(true));
  }, []);

  // Countdown before user can continue
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    } else {
      setCanContinue(true);
    }
  }, [countdown]);

  const getDomain = useCallback((url: string): string => {
    try {
      return new URL(url).hostname;
    } catch {
      return url;
    }
  }, []);
  
  // Extract search query from URL if it's a search
  const getSearchQuery = useCallback((url: string): string | null => {
    try {
      const urlObj = new URL(url);
      // Common search query parameters
      const queryParams = ['q', 'query', 'search', 'text', 'keyword', 'p'];
      for (const param of queryParams) {
        const value = urlObj.searchParams.get(param);
        if (value && value.length > 2) {
          return value.toLowerCase().split(/\s+/)[0]; // First word of query
        }
      }
      return null;
    } catch {
      return null;
    }
  }, []);
  
  const searchKeyword = getSearchQuery(distraction.url);

  const handleContinue = useCallback(() => {
    // For YouTube search, dismiss the specific search query, not the entire domain
    try {
      const urlObj = new URL(distraction.url);
      if (urlObj.hostname.includes('youtube.com') && urlObj.pathname === '/results') {
        const searchQuery = urlObj.searchParams.get('search_query');
        if (searchQuery) {
          // Dismiss the YouTube search query specifically
          (window as any).lockin?.dismissDomain?.(`search:yt:${searchQuery}`);
        }
      } else {
        // For other sites, dismiss the domain
        (window as any).lockin?.dismissDomain?.(distraction.url);
      }
    } catch {
      (window as any).lockin?.dismissDomain?.(distraction.url);
    }
    onDismiss();
  }, [distraction.url, onDismiss]);

  const handleWhitelist = useCallback(async () => {
    try {
      await (window as any).lockin?.addToContentWhitelist?.(getDomain(distraction.url));
      onDismiss();
    } catch (e) {
      console.error('Failed to whitelist:', e);
    }
  }, [distraction.url, getDomain, onDismiss]);

  const handleKeywordWhitelist = useCallback(async () => {
    if (!searchKeyword) return;
    try {
      await (window as any).lockin?.addKeywordToWhitelist?.(searchKeyword);
      onDismiss();
    } catch (e) {
      console.error('Failed to whitelist keyword:', e);
    }
  }, [searchKeyword, onDismiss]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center transition-opacity duration-300"
      style={{ 
        backgroundColor: 'rgba(0, 0, 0, 0.9)',
        opacity: isVisible ? 1 : 0
      }}
    >
      {/* CSS animated background - GPU accelerated */}
      <div className="absolute inset-0 overflow-hidden">
        <div
          className="absolute inset-0"
          style={{
            background: 'linear-gradient(135deg, rgba(239,68,68,0.15) 0%, transparent 50%, rgba(245,158,11,0.15) 100%)',
            animation: 'pulse-bg 3s ease-in-out infinite',
          }}
        />
      </div>

      <div
        className="relative w-full max-w-md mx-4 transition-all duration-300"
        style={{
          transform: isVisible ? 'scale(1) translateY(0)' : 'scale(0.9) translateY(20px)',
          opacity: isVisible ? 1 : 0
        }}
      >
        {/* Card */}
        <div className="bg-[#12121a] rounded-3xl overflow-hidden border border-red-500/30 shadow-2xl">
          {/* Warning header - CSS shimmer animation */}
          <div className="relative h-2 bg-gradient-to-r from-red-500 via-amber-500 to-red-500 overflow-hidden">
            <div
              className="absolute inset-0 bg-gradient-to-r from-transparent via-white/50 to-transparent"
              style={{ animation: 'shimmer 2s linear infinite' }}
            />
          </div>
          
          <div className="p-8">
            {/* Icon - CSS shake animation */}
            <div className="flex justify-center mb-6">
              <div
                className="w-20 h-20 rounded-2xl bg-gradient-to-br from-red-500/20 to-amber-500/20 flex items-center justify-center"
                style={{ animation: 'shake 2.5s ease-in-out infinite' }}
              >
                <AlertTriangle className="w-10 h-10 text-amber-400" />
              </div>
            </div>

            {/* Title */}
            <h2 className="text-2xl font-bold text-center text-white mb-2">
              Off Track Alert
            </h2>
            
            <p className="text-center text-white/50 text-sm mb-6">
              This doesn't look related to your current goal
            </p>

            {/* Site info */}
            <div className="bg-white/5 rounded-2xl p-4 mb-6">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-xl bg-red-500/20 flex items-center justify-center">
                  <Shield className="w-5 h-5 text-red-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-white truncate">
                    {getDomain(distraction.url)}
                  </p>
                  <p className="text-xs text-white/40">Flagged as distraction</p>
                </div>
              </div>
              
              <p className="text-sm text-white/70 leading-relaxed">
                {distraction.reason}
              </p>
            </div>

            {/* Suggestion */}
            <div className="flex items-start gap-3 mb-8 text-sm">
              <Target className="w-5 h-5 text-indigo-400 flex-shrink-0 mt-0.5" />
              <p className="text-white/60">
                <span className="text-indigo-400 font-medium">Suggestion: </span>
                {distraction.suggestion || 'Return to your task and stay focused!'}
              </p>
            </div>

            {/* Actions */}
            <div className="space-y-3">
              <button
                onClick={onGoBack}
                className="w-full flex items-center justify-center gap-3 px-6 py-4 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 text-white font-semibold shadow-lg shadow-indigo-500/30 hover:shadow-indigo-500/50 transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
              >
                <ArrowLeft className="w-5 h-5" />
                Go Back to Work
              </button>
              
              <button
                onClick={canContinue ? handleContinue : undefined}
                disabled={!canContinue}
                className={`w-full flex items-center justify-center gap-2 px-6 py-3 rounded-xl transition-all ${
                  canContinue
                    ? 'bg-white/5 hover:bg-white/10 text-white/60 hover:text-white/80'
                    : 'bg-white/[0.02] text-white/30 cursor-not-allowed'
                }`}
              >
                {canContinue ? (
                  'I understand, continue anyway'
                ) : (
                  <>
                    <Clock className="w-4 h-4" />
                    Wait {countdown}s to continue...
                  </>
                )}
              </button>
            </div>
            
            {/* Subtle whitelist options */}
            <div className="mt-6 pt-4 border-t border-white/5 flex flex-col items-center gap-2">
              <button
                onClick={handleWhitelist}
                className="text-xs text-green-400/40 hover:text-green-400/70 transition-colors underline underline-offset-2"
                title={`Always allow ${getDomain(distraction.url)}`}
              >
                always allow {getDomain(distraction.url)}
              </button>
              
              {searchKeyword && (
                <button
                  onClick={handleKeywordWhitelist}
                  className="text-xs text-indigo-400/40 hover:text-indigo-400/70 transition-colors underline underline-offset-2"
                  title={`Always allow searches for "${searchKeyword}"`}
                >
                  always allow "{searchKeyword}" searches
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* CSS Animations */}
      <style>{`
        @keyframes pulse-bg {
          0%, 100% { opacity: 0.5; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.05); }
        }
        @keyframes shimmer {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(100%); }
        }
        @keyframes shake {
          0%, 100% { transform: rotate(0deg); }
          10% { transform: rotate(-10deg); }
          20% { transform: rotate(10deg); }
          30% { transform: rotate(0deg); }
        }
      `}</style>
    </div>
  );
};

export default memo(DistractionAlert);
