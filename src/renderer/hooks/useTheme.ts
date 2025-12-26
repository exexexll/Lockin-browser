import { useState, useEffect } from 'react';

interface Theme {
  accentColor: string;
  transparency: number;
  darkMode: boolean;
  grayscaleLogo?: boolean;
  monochromeMode?: boolean; // Entire UI in black & white
  welcomeBackground?: string; // URL or base64 data URL for custom background
  welcomeBackgroundDim?: number; // 0-1, how much to dim the background (default 0.7)
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>({
    accentColor: '#6366f1',
    transparency: 0.15,
    darkMode: true,
  });

  useEffect(() => {
    loadTheme();
  }, []);

  const loadTheme = async () => {
    try {
      const savedTheme = await window.lockin.getTheme();
      if (savedTheme) {
        setThemeState(savedTheme);
      }
    } catch (error) {
      console.error('Error loading theme:', error);
    }
  };

  const setTheme = async (newTheme: Theme) => {
    setThemeState(newTheme);
    try {
      await window.lockin.setTheme(newTheme);
    } catch (error) {
      console.error('Error saving theme:', error);
    }
  };

  const accentColor = theme.accentColor;
  
  // Calculate translucent color from accent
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

  const rgb = hexToRgb(accentColor);
  const translucentColor = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${theme.transparency})`;

  return {
    theme,
    setTheme,
    accentColor,
    translucentColor,
    isDarkMode: theme.darkMode,
  };
}

