/**
 * BrowserVibrancy Component
 * Handles browser-wide color theming based on album artwork
 */

import React, { useEffect, useState, useRef } from 'react';
import './BrowserVibrancy.css';

interface ColorPalette {
  vibrant: string;
  darkVibrant: string;
  lightVibrant: string;
  muted: string;
  darkMuted: string;
  lightMuted: string;
  gradient: string;
  radialGradient: string;
}

interface VibrancyState {
  isActive: boolean;
  sourceTabId: string | null;
  colors: ColorPalette | null;
  transitionDuration: number;
  mode: 'gradient' | 'solid' | 'animated';
}

interface BrowserVibrancyProps {
  vibrancy: VibrancyState;
  defaultColors?: ColorPalette;
  intensity?: number;  // 0-1
}

export const BrowserVibrancy: React.FC<BrowserVibrancyProps> = ({
  vibrancy,
  defaultColors,
  intensity = 0.8
}) => {
  // Track the last known colors so we can keep rendering during fade-out
  const lastColorsRef = useRef<ColorPalette | null>(vibrancy.colors || defaultColors || null);
  
  // Update last known colors whenever we get new ones
  useEffect(() => {
    if (vibrancy.colors) {
      lastColorsRef.current = vibrancy.colors;
    } else if (defaultColors) {
      lastColorsRef.current = defaultColors;
    }
  }, [vibrancy.colors, defaultColors]);

  // Apply CSS custom properties to document root
  useEffect(() => {
    const root = document.documentElement;
    const colors = vibrancy.colors || defaultColors;

    if (vibrancy.isActive && colors) {
      root.style.setProperty('--vibrancy-active', '1');
      root.style.setProperty('--vibrancy-vibrant', colors.vibrant);
      root.style.setProperty('--vibrancy-dark-vibrant', colors.darkVibrant);
      root.style.setProperty('--vibrancy-light-vibrant', colors.lightVibrant);
      root.style.setProperty('--vibrancy-muted', colors.muted);
      root.style.setProperty('--vibrancy-dark-muted', colors.darkMuted);
      root.style.setProperty('--vibrancy-light-muted', colors.lightMuted);
      root.style.setProperty('--vibrancy-gradient', colors.gradient);
      root.style.setProperty('--vibrancy-radial-gradient', colors.radialGradient);
      root.style.setProperty('--vibrancy-intensity', intensity.toString());
      root.style.setProperty('--vibrancy-transition', `${vibrancy.transitionDuration}ms`);
    } else {
      root.style.setProperty('--vibrancy-active', '0');
      // DON'T remove properties immediately - keep them for transitions
      // They'll be overwritten when vibrancy is enabled again
    }

    // Add/remove class to body
    if (vibrancy.isActive) {
      document.body.classList.add('vibrancy-active');
    } else {
      document.body.classList.remove('vibrancy-active');
    }
  }, [vibrancy, defaultColors, intensity]);

  // CRITICAL: Always render when vibrancy is active - no delays, no conditional unmounting
  // This prevents any flash during tab switches
  if (!vibrancy.isActive) {
    return null;
  }

  // Use current colors or last known colors
  const colors = vibrancy.colors || lastColorsRef.current;
  if (!colors) {
    return null;
  }

  return (
    <>
      {/* Background overlay - ALWAYS visible when vibrancy is active */}
      <div 
        className="vibrancy-overlay visible"
        style={{
          '--gradient': colors.gradient,
          '--radial-gradient': colors.radialGradient,
          '--transition': `${vibrancy.transitionDuration}ms`,
          '--intensity': intensity,
          opacity: intensity,
          pointerEvents: 'none',
        } as React.CSSProperties}
      >
        {/* Animated gradient layers */}
        <div className="vibrancy-layer layer-1" />
        <div className="vibrancy-layer layer-2" />
        <div className="vibrancy-layer layer-3" />
        
        {/* Noise texture for depth */}
        <div className="vibrancy-noise" />
      </div>
    </>
  );
};

/**
 * Hook to access vibrancy state and controls
 */
export function useBrowserVibrancy() {
  const [vibrancy, setVibrancy] = useState<VibrancyState>({
    isActive: false,
    sourceTabId: null,
    colors: null,
    transitionDuration: 300,
    mode: 'gradient'
  });

  useEffect(() => {
    const unsubVibrancy = window.lockin?.onMusicVibrancyChanged?.((state: VibrancyState) => {
      setVibrancy(state);
    });

    window.lockin?.getMusicVibrancy?.().then((state: VibrancyState) => {
      if (state) setVibrancy(state);
    });

    return () => {
      unsubVibrancy?.();
    };
  }, []);

  const toggleVibrancy = (tabId: string) => {
    window.lockin?.toggleMusicVibrancy?.(tabId);
  };

  return {
    vibrancy,
    toggleVibrancy,
    isActive: vibrancy.isActive,
    colors: vibrancy.colors
  };
}

export default BrowserVibrancy;
