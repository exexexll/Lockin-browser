import React, { useEffect, useState, useCallback, memo } from 'react';
import logoImage from '../assets/logo.png';

interface StartupAnimationProps {
  onComplete: () => void;
}

// Safe localStorage helper - handles private browsing and errors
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
      // Silently fail in private browsing
    }
  },
};

// Check if user prefers reduced motion
const prefersReducedMotion = (): boolean => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};

const StartupAnimation: React.FC<StartupAnimationProps> = memo(({ onComplete }) => {
  const [phase, setPhase] = useState<'logo' | 'expand' | 'fade'>('logo');
  const [isSkipping, setIsSkipping] = useState(false);
  const reducedMotion = prefersReducedMotion();

  // Skip animation handler
  const handleSkip = useCallback(() => {
    setIsSkipping(true);
    setPhase('fade');
    // Quick exit when skipping
    setTimeout(() => onComplete(), 300);
  }, [onComplete]);

  // Handle click anywhere to skip (after initial delay)
  const [canSkip, setCanSkip] = useState(false);
  
  useEffect(() => {
    // Allow skipping after 500ms (so accidental clicks don't skip)
    const skipTimer = setTimeout(() => setCanSkip(true), 500);
    return () => clearTimeout(skipTimer);
  }, []);

  useEffect(() => {
    // If reduced motion is preferred, complete immediately
    if (reducedMotion) {
      onComplete();
      return;
    }

    // Safety timeout - always complete within 5 seconds no matter what
    const safetyTimeout = setTimeout(() => {
      console.log('[StartupAnimation] Safety timeout triggered');
      onComplete();
    }, 5000);

    // Normal animation phases
    const expandTimer = setTimeout(() => {
      if (!isSkipping) setPhase('expand');
    }, 800);
    
    const fadeTimer = setTimeout(() => {
      if (!isSkipping) setPhase('fade');
    }, 1600);
    
    const completeTimer = setTimeout(() => {
      if (!isSkipping) onComplete();
    }, 2200);

    return () => {
      clearTimeout(safetyTimeout);
      clearTimeout(expandTimer);
      clearTimeout(fadeTimer);
      clearTimeout(completeTimer);
    };
  }, [onComplete, reducedMotion, isSkipping]);

  // Handle keyboard skip (Space or Enter or Escape)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (canSkip && (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape')) {
        e.preventDefault();
        handleSkip();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canSkip, handleSkip]);

  // If reduced motion, don't render anything (immediate complete)
  if (reducedMotion) return null;

  return (
    <div
      className="fixed inset-0 z-[9999999] flex items-center justify-center overflow-hidden cursor-pointer"
      style={{
        background: 'linear-gradient(135deg, #0a0a0f 0%, #12121a 50%, #0a0a0f 100%)',
        opacity: phase === 'fade' ? 0 : 1,
        transition: isSkipping ? 'opacity 300ms ease' : 'opacity 600ms cubic-bezier(0.4, 0, 0.2, 1)',
        pointerEvents: phase === 'fade' ? 'none' : 'auto',
      }}
      onClick={canSkip ? handleSkip : undefined}
      role="presentation"
      aria-label="Loading animation - click or press any key to skip"
    >
      {/* Ambient glow effect */}
      <div
        className="absolute"
        style={{
          width: phase === 'expand' ? '200vw' : '300px',
          height: phase === 'expand' ? '200vh' : '300px',
          background: 'radial-gradient(circle, rgba(99, 102, 241, 0.15) 0%, transparent 70%)',
          transition: 'all 800ms cubic-bezier(0.4, 0, 0.2, 1)',
          transform: phase === 'logo' ? 'scale(0.8)' : 'scale(1)',
        }}
      />

      {/* Particle rings */}
      <div
        className="absolute"
        style={{
          width: '400px',
          height: '400px',
          border: '1px solid rgba(99, 102, 241, 0.2)',
          borderRadius: '50%',
          opacity: phase === 'logo' ? 1 : 0,
          transform: phase === 'logo' ? 'scale(1)' : 'scale(2)',
          transition: 'all 800ms cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      />
      <div
        className="absolute"
        style={{
          width: '300px',
          height: '300px',
          border: '1px solid rgba(99, 102, 241, 0.3)',
          borderRadius: '50%',
          opacity: phase === 'logo' ? 1 : 0,
          transform: phase === 'logo' ? 'scale(1)' : 'scale(1.8)',
          transition: 'all 700ms cubic-bezier(0.4, 0, 0.2, 1) 100ms',
        }}
      />

      {/* Main content */}
      <div
        className="relative flex flex-col items-center"
        style={{
          transform: phase === 'expand' ? 'scale(1.1) translateY(-20px)' : 'scale(1)',
          opacity: phase === 'fade' ? 0 : 1,
          transition: 'all 600ms cubic-bezier(0.34, 1.56, 0.64, 1)',
        }}
      >
        {/* Logo with glow */}
        <div
          className="relative"
          style={{
            animation: phase === 'logo' ? 'logoFloat 2s ease-in-out infinite' : 'none',
          }}
        >
          {/* Logo glow */}
          <div
            className="absolute inset-0 blur-2xl"
            style={{
              background: 'radial-gradient(circle, rgba(99, 102, 241, 0.5) 0%, transparent 70%)',
              transform: 'scale(1.5)',
              opacity: phase === 'logo' ? 0.8 : 0,
              transition: 'opacity 500ms ease',
            }}
          />
          
          {/* Logo image */}
          <img
            src={logoImage}
            alt="Lockin"
            style={{
              width: phase === 'expand' ? '100px' : '80px',
              height: phase === 'expand' ? '100px' : '80px',
              objectFit: 'contain',
              filter: 'drop-shadow(0 0 30px rgba(99, 102, 241, 0.5))',
              transition: 'all 500ms cubic-bezier(0.34, 1.56, 0.64, 1)',
              animation: phase === 'logo' ? 'logoPulse 1.5s ease-in-out infinite' : 'none',
            }}
          />
        </div>

        {/* Brand name */}
        <h1
          className="mt-6 font-display font-bold tracking-tight"
          style={{
            fontSize: phase === 'expand' ? '42px' : '36px',
            background: 'linear-gradient(135deg, #f8fafc 0%, #94a3b8 50%, #f8fafc 100%)',
            backgroundSize: '200% 200%',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            animation: 'shimmer 2s ease-in-out infinite',
            opacity: phase === 'logo' ? 1 : phase === 'expand' ? 1 : 0,
            transform: phase === 'logo' 
              ? 'translateY(0)' 
              : phase === 'expand' 
                ? 'translateY(-5px)' 
                : 'translateY(-10px)',
            transition: 'all 500ms cubic-bezier(0.4, 0, 0.2, 1)',
          }}
        >
          Lockin
        </h1>

        {/* Tagline */}
        <p
          className="mt-2 text-white/50 text-sm tracking-widest uppercase"
          style={{
            opacity: phase === 'logo' ? 1 : 0,
            transform: phase === 'logo' ? 'translateY(0)' : 'translateY(10px)',
            transition: 'all 400ms cubic-bezier(0.4, 0, 0.2, 1) 200ms',
          }}
        >
          Focus. Flow. Achieve.
        </p>

        {/* Loading indicator */}
        <div
          className="mt-8 flex items-center gap-2"
          style={{
            opacity: phase === 'logo' ? 1 : 0,
            transition: 'opacity 300ms ease',
          }}
        >
          <div className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="w-1.5 h-1.5 rounded-full bg-indigo-400"
                style={{
                  animation: `dotBounce 1s ease-in-out ${i * 0.15}s infinite`,
                }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Skip hint */}
      <div
        className="absolute bottom-8 left-1/2 -translate-x-1/2 text-white/30 text-xs tracking-wider"
        style={{
          opacity: canSkip && phase === 'logo' ? 1 : 0,
          transition: 'opacity 300ms ease',
        }}
      >
        Click or press any key to skip
      </div>

      {/* CSS Animations */}
      <style>{`
        @keyframes logoFloat {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-5px); }
        }
        
        @keyframes logoPulse {
          0%, 100% { filter: drop-shadow(0 0 30px rgba(99, 102, 241, 0.5)); }
          50% { filter: drop-shadow(0 0 40px rgba(99, 102, 241, 0.7)); }
        }
        
        @keyframes shimmer {
          0%, 100% { background-position: 0% 50%; }
          50% { background-position: 100% 50%; }
        }
        
        @keyframes dotBounce {
          0%, 80%, 100% { transform: scale(1); opacity: 0.5; }
          40% { transform: scale(1.3); opacity: 1; }
        }
      `}</style>
    </div>
  );
});

export default StartupAnimation;

// Export helper for checking/setting startup animation preference
export const startupAnimationUtils = {
  shouldShowAnimation: (): boolean => {
    const hasSeenAnimation = safeLocalStorage.getItem('lockin-startup-seen');
    const alwaysShowStartup = safeLocalStorage.getItem('lockin-always-show-startup') === 'true';
    return !hasSeenAnimation || alwaysShowStartup;
  },
  
  markAsSeen: (): void => {
    safeLocalStorage.setItem('lockin-startup-seen', 'true');
  },
  
  setAlwaysShow: (value: boolean): void => {
    safeLocalStorage.setItem('lockin-always-show-startup', value.toString());
  },
  
  getAlwaysShow: (): boolean => {
    return safeLocalStorage.getItem('lockin-always-show-startup') === 'true';
  },
  
  resetForTesting: (): void => {
    try {
      localStorage.removeItem('lockin-startup-seen');
    } catch {}
  },
};
