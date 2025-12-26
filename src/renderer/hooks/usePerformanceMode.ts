import { useState, useEffect, useCallback } from 'react';

interface PerformanceSettings {
  reducedMotion: boolean;
  reducedBlur: boolean;
  reducedEffects: boolean;
}

const STORAGE_KEY = 'lockin-performance-settings';

const defaultSettings: PerformanceSettings = {
  reducedMotion: false,
  reducedBlur: false,
  reducedEffects: false,
};

export function usePerformanceMode() {
  const [settings, setSettings] = useState<PerformanceSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return { ...defaultSettings, ...JSON.parse(saved) };
      }
    } catch {}
    return defaultSettings;
  });

  // Apply CSS classes to root element based on settings
  useEffect(() => {
    const root = document.documentElement;
    
    if (settings.reducedMotion) {
      root.classList.add('reduced-motion');
    } else {
      root.classList.remove('reduced-motion');
    }
    
    if (settings.reducedBlur) {
      root.classList.add('reduced-blur');
    } else {
      root.classList.remove('reduced-blur');
    }
    
    if (settings.reducedEffects) {
      root.classList.add('reduced-effects');
    } else {
      root.classList.remove('reduced-effects');
    }
  }, [settings]);

  // Check system preference for reduced motion
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    
    const handleChange = (e: MediaQueryListEvent) => {
      if (e.matches && !settings.reducedMotion) {
        // System prefers reduced motion, suggest enabling it
        console.log('[Performance] System prefers reduced motion');
      }
    };
    
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [settings.reducedMotion]);

  const updateSettings = useCallback((newSettings: Partial<PerformanceSettings>) => {
    setSettings(prev => {
      const updated = { ...prev, ...newSettings };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  }, []);

  const enablePerformanceMode = useCallback(() => {
    updateSettings({
      reducedMotion: true,
      reducedBlur: true,
      reducedEffects: true,
    });
  }, [updateSettings]);

  const disablePerformanceMode = useCallback(() => {
    updateSettings({
      reducedMotion: false,
      reducedBlur: false,
      reducedEffects: false,
    });
  }, [updateSettings]);

  const isPerformanceMode = settings.reducedMotion && settings.reducedBlur && settings.reducedEffects;

  return {
    settings,
    updateSettings,
    enablePerformanceMode,
    disablePerformanceMode,
    isPerformanceMode,
  };
}

