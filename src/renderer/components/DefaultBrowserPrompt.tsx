import React, { useState, memo } from 'react';
import { X, Globe } from 'lucide-react';

interface DefaultBrowserPromptProps {
  onDismiss: () => void;
  onNeverShowAgain: () => void;
}

// Safe localStorage helper
const safeLocalStorage = {
  getItem: (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key: string, value: string): void => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Ignore errors
    }
  },
};

// Helper to check if we should show the prompt
export const shouldShowDefaultBrowserPrompt = (): boolean => {
  try {
    // Don't show if user dismissed permanently
    if (safeLocalStorage.getItem('lockin-default-browser-dismissed') === 'true') {
      return false;
    }
    
    const lastShown = safeLocalStorage.getItem('lockin-default-browser-last-shown');
    const rawTimesShown = safeLocalStorage.getItem('lockin-default-browser-times-shown');
    const timesShown = rawTimesShown ? parseInt(rawTimesShown, 10) : 0;
    const safeTimesShown = isNaN(timesShown) ? 0 : timesShown;
    
    // First time ever? Always show (after 3 seconds delay in App.tsx)
    if (!lastShown && safeTimesShown === 0) {
      return true;
    }
    
    // Don't show more than 5 times total (respect user's implicit no)
    if (safeTimesShown >= 5) {
      return false;
    }
    
    // Don't show if shown recently (within 3 days / 72 hours)
    if (lastShown) {
      const timestamp = parseInt(lastShown, 10);
      // Validate timestamp is a reasonable number (not NaN, positive, not too far in future)
      if (!isNaN(timestamp) && timestamp > 0 && timestamp < Date.now() + 86400000) {
        const hoursSinceLastShown = (Date.now() - timestamp) / (1000 * 60 * 60);
        if (hoursSinceLastShown < 72) {
          return false;
        }
      }
    }
    
    // After cooldown passed, show with 30% chance (subtle but not too rare)
    return Math.random() < 0.3;
  } catch {
    // On any error, don't show prompt
    return false;
  }
};

// Mark that we showed the prompt
export const markDefaultBrowserPromptShown = (): void => {
  safeLocalStorage.setItem('lockin-default-browser-last-shown', Date.now().toString());
  // Track how many times we've shown it (handle NaN edge case)
  const rawTimesShown = safeLocalStorage.getItem('lockin-default-browser-times-shown');
  const timesShown = rawTimesShown ? parseInt(rawTimesShown, 10) : 0;
  const safeTimesShown = isNaN(timesShown) ? 0 : timesShown;
  safeLocalStorage.setItem('lockin-default-browser-times-shown', (safeTimesShown + 1).toString());
};

// Dismiss permanently
export const dismissDefaultBrowserPromptPermanently = (): void => {
  safeLocalStorage.setItem('lockin-default-browser-dismissed', 'true');
};

const DefaultBrowserPrompt: React.FC<DefaultBrowserPromptProps> = memo(({ 
  onDismiss,
  onNeverShowAgain,
}) => {
  const [isClosing, setIsClosing] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  const handleSetDefault = async () => {
    if (isProcessing || isClosing) return; // Prevent double-click
    setIsProcessing(true);
    try {
      await window.lockin?.openDefaultBrowserSettings?.();
    } catch {
      // Ignore errors
    }
    onDismiss();
  };

  const handleClose = () => {
    if (isClosing) return; // Prevent double-click
    setIsClosing(true);
    setTimeout(onDismiss, 150);
  };

  const handleNeverShow = () => {
    if (isClosing) return; // Prevent double-click
    setIsClosing(true);
    setTimeout(onNeverShowAgain, 150);
  };

  return (
    <div 
      className={`
        fixed bottom-5 right-5 z-50
        w-[280px] rounded-xl overflow-hidden
        bg-black/60 backdrop-blur-xl
        border border-white/10
        shadow-xl shadow-black/30
        transform transition-all duration-150 ease-out
        ${isClosing ? 'opacity-0 translate-y-2 scale-95' : 'opacity-100 translate-y-0 scale-100'}
        animate-slide-up
      `}
    >
      {/* Close button */}
      <button
        onClick={handleClose}
        className="absolute top-2 right-2 p-1 rounded-full hover:bg-white/10 transition-colors"
      >
        <X className="w-3 h-3 text-white/40 hover:text-white/60" />
      </button>

      <div className="p-3.5">
        {/* Simple header */}
        <div className="flex items-center gap-2.5 mb-2">
          <div className="p-1.5 rounded-lg bg-white/10">
            <Globe className="w-4 h-4 text-white/70" />
          </div>
          <span className="text-sm font-medium text-white/90">Set as default browser?</span>
        </div>

        {/* Action buttons */}
        <div className="flex gap-2 mt-3">
          <button
            onClick={handleNeverShow}
            className="
              flex-1 py-1.5 px-3 rounded-lg
              bg-white/10 hover:bg-white/15
              text-white/60 text-xs font-medium
              transition-colors
            "
          >
            Not now
          </button>
          <button
            onClick={handleSetDefault}
            className="
              flex-1 py-1.5 px-3 rounded-lg
              bg-white/90 hover:bg-white
              text-black text-xs font-medium
              transition-colors
            "
          >
            Open Settings
          </button>
        </div>
      </div>

      <style>{`
        @keyframes slide-up {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-slide-up { animation: slide-up 0.2s ease-out; }
      `}</style>
    </div>
  );
});

export default DefaultBrowserPrompt;

