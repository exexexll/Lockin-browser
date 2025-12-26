import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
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
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    // Auto-dismiss after 8 seconds
    const timer = setTimeout(() => {
      setVisible(false);
      setTimeout(onDismiss, 300);
    }, 8000);
    
    return () => clearTimeout(timer);
  }, [onDismiss]);

  const handleContinueAnyway = () => {
    // Persist this choice so we don't show the warning again for this domain/query
    if (url) {
      window.lockin.dismissDomain(url);
    }
    // Also dismiss the search query itself
    window.lockin.dismissDomain(`search:${query}`);
    setVisible(false);
    setTimeout(onDismiss, 300);
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[9999] flex items-center justify-center"
          style={{
            background: 'rgba(0, 0, 0, 0.7)',
            backdropFilter: 'blur(8px)',
          }}
        >
          <motion.div
            initial={{ y: -20, scale: 0.95 }}
            animate={{ y: 0, scale: 1 }}
            exit={{ y: -20, scale: 0.95 }}
            className="max-w-md w-full mx-4"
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
                onClick={() => {
                  setVisible(false);
                  setTimeout(onDismiss, 300);
                }}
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
                onClick={() => {
                  setVisible(false);
                  setTimeout(onGoBack, 300);
                }}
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

            {/* Progress bar */}
            <motion.div
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: 8, ease: 'linear' }}
              className="h-1 bg-orange-500/50 origin-left"
            />
          </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default SearchWarning;

