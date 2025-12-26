import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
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

  // Countdown before user can continue
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    } else {
      setCanContinue(true);
    }
  }, [countdown]);

  const getDomain = (url: string): string => {
    try {
      return new URL(url).hostname;
    } catch {
      return url;
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[100] flex items-center justify-center"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.9)' }}
    >
      {/* Animated background */}
      <div className="absolute inset-0 overflow-hidden">
        <motion.div
          animate={{ 
            scale: [1, 1.2, 1],
            opacity: [0.1, 0.2, 0.1]
          }}
          transition={{ duration: 3, repeat: Infinity }}
          className="absolute inset-0 bg-gradient-to-br from-red-500/20 via-transparent to-amber-500/20"
        />
      </div>

      <motion.div
        initial={{ scale: 0.9, y: 20 }}
        animate={{ scale: 1, y: 0 }}
        transition={{ type: 'spring', damping: 20 }}
        className="relative w-full max-w-md mx-4"
      >
        {/* Card */}
        <div className="bg-[#12121a] rounded-3xl overflow-hidden border border-red-500/30 shadow-2xl">
          {/* Warning header */}
          <div className="relative h-2 bg-gradient-to-r from-red-500 via-amber-500 to-red-500">
            <motion.div
              animate={{ x: ['-100%', '100%'] }}
              transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
              className="absolute inset-0 bg-gradient-to-r from-transparent via-white/50 to-transparent"
            />
          </div>
          
          <div className="p-8">
            {/* Icon */}
            <div className="flex justify-center mb-6">
              <motion.div
                animate={{ rotate: [0, -10, 10, 0] }}
                transition={{ duration: 0.5, repeat: Infinity, repeatDelay: 2 }}
                className="w-20 h-20 rounded-2xl bg-gradient-to-br from-red-500/20 to-amber-500/20 flex items-center justify-center"
              >
                <AlertTriangle className="w-10 h-10 text-amber-400" />
              </motion.div>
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
              <motion.button
                onClick={onGoBack}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="w-full flex items-center justify-center gap-3 px-6 py-4 rounded-xl bg-gradient-to-r from-indigo-500 to-purple-500 text-white font-semibold shadow-lg shadow-indigo-500/30 hover:shadow-indigo-500/50 transition-shadow"
              >
                <ArrowLeft className="w-5 h-5" />
                Go Back to Work
              </motion.button>
              
              <button
                onClick={canContinue ? () => {
                  // Dismiss the domain so we don't warn again for this site
                  (window as any).lockin?.dismissDomain?.(distraction.url);
                  onDismiss();
                } : undefined}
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
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
};

export default DistractionAlert;
