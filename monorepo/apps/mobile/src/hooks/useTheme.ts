import { useState, useEffect, useCallback } from 'react';
import * as SecureStore from 'expo-secure-store';

// Match desktop theme interface
export interface Theme {
  accentColor: string;
  transparency: number;
  darkMode: boolean;
  grayscaleLogo?: boolean;
  welcomeBackground?: string;
  welcomeBackgroundDim?: number;
}

// Default theme matching desktop
const DEFAULT_THEME: Theme = {
  accentColor: '#6366f1', // Indigo - matches desktop
  transparency: 0.15,
  darkMode: true,
  grayscaleLogo: false,
  welcomeBackgroundDim: 0.7,
};

// Color palette matching desktop browser
export const COLORS = {
  // Primary
  primary: '#6366f1',
  primaryLight: '#818cf8',
  primaryDark: '#4f46e5',
  
  // Background
  background: '#0a0a0f',
  backgroundSecondary: '#111118',
  backgroundTertiary: '#1a1a24',
  surface: 'rgba(255, 255, 255, 0.03)',
  surfaceHover: 'rgba(255, 255, 255, 0.05)',
  surfaceActive: 'rgba(255, 255, 255, 0.08)',
  
  // Border
  border: 'rgba(255, 255, 255, 0.08)',
  borderLight: 'rgba(255, 255, 255, 0.05)',
  borderFocused: 'rgba(99, 102, 241, 0.5)',
  
  // Text
  text: '#ffffff',
  textSecondary: 'rgba(255, 255, 255, 0.7)',
  textMuted: 'rgba(255, 255, 255, 0.5)',
  textDisabled: 'rgba(255, 255, 255, 0.3)',
  
  // Status
  success: '#22c55e',
  successBg: 'rgba(34, 197, 94, 0.15)',
  warning: '#f59e0b',
  warningBg: 'rgba(245, 158, 11, 0.15)',
  error: '#ef4444',
  errorBg: 'rgba(239, 68, 68, 0.15)',
  info: '#3b82f6',
  infoBg: 'rgba(59, 130, 246, 0.15)',
  
  // Tab/Album colors (matching desktop)
  tabColors: {
    grey: '#6b7280',
    blue: '#3b82f6',
    purple: '#8b5cf6',
    pink: '#ec4899',
    red: '#ef4444',
    orange: '#f97316',
    yellow: '#eab308',
    green: '#22c55e',
    teal: '#14b8a6',
    cyan: '#06b6d4',
  },
};

const THEME_STORAGE_KEY = 'lockin_theme';

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(DEFAULT_THEME);
  const [isLoading, setIsLoading] = useState(true);

  // Load theme from storage
  useEffect(() => {
    loadTheme();
  }, []);

  const loadTheme = async () => {
    try {
      const savedTheme = await SecureStore.getItemAsync(THEME_STORAGE_KEY);
      if (savedTheme) {
        const parsed = JSON.parse(savedTheme) as Theme;
        setThemeState({ ...DEFAULT_THEME, ...parsed });
      }
    } catch (error) {
      console.error('[useTheme] Failed to load theme:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const setTheme = useCallback(async (newTheme: Partial<Theme>) => {
    const updated = { ...theme, ...newTheme };
    setThemeState(updated);
    try {
      await SecureStore.setItemAsync(THEME_STORAGE_KEY, JSON.stringify(updated));
    } catch (error) {
      console.error('[useTheme] Failed to save theme:', error);
    }
  }, [theme]);

  // Calculate dynamic colors based on accent
  const hexToRgb = (hex: string) => {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result
      ? {
          r: parseInt(result[1], 16),
          g: parseInt(result[2], 16),
          b: parseInt(result[3], 16),
        }
      : { r: 99, g: 102, b: 241 };
  };

  const rgb = hexToRgb(theme.accentColor);
  const accentColor = theme.accentColor;
  const translucentColor = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${theme.transparency})`;
  const accentBg = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.15)`;
  const accentBorder = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.3)`;

  return {
    theme,
    setTheme,
    isLoading,
    accentColor,
    translucentColor,
    accentBg,
    accentBorder,
    isDarkMode: theme.darkMode,
    colors: {
      ...COLORS,
      primary: accentColor,
      primaryBg: accentBg,
      primaryBorder: accentBorder,
    },
  };
}

// Hook for dynamic styles based on theme
export function useThemedStyles<T extends object>(
  stylesFn: (colors: typeof COLORS & { primary: string; primaryBg: string; primaryBorder: string }) => T
) {
  const { colors } = useTheme();
  return stylesFn(colors);
}

