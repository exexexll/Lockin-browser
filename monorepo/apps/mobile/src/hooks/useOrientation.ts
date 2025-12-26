import { useState, useEffect } from 'react';
import { Dimensions, ScaledSize } from 'react-native';

export type Orientation = 'portrait' | 'landscape';

interface OrientationInfo {
  orientation: Orientation;
  width: number;
  height: number;
  isPortrait: boolean;
  isLandscape: boolean;
  aspectRatio: number;
}

export function useOrientation(): OrientationInfo {
  const [dimensions, setDimensions] = useState(() => Dimensions.get('window'));

  useEffect(() => {
    const subscription = Dimensions.addEventListener('change', ({ window }) => {
      setDimensions(window);
    });

    return () => subscription?.remove();
  }, []);

  const isPortrait = dimensions.height >= dimensions.width;

  return {
    orientation: isPortrait ? 'portrait' : 'landscape',
    width: dimensions.width,
    height: dimensions.height,
    isPortrait,
    isLandscape: !isPortrait,
    aspectRatio: dimensions.width / dimensions.height,
  };
}

// Responsive sizing utilities
export function useResponsiveSize() {
  const { width, height, isPortrait, isLandscape } = useOrientation();
  
  // Base sizes for iPhone 14 Pro (393 x 852)
  const baseWidth = 393;
  const baseHeight = 852;
  
  const widthScale = width / baseWidth;
  const heightScale = height / baseHeight;
  const scale = Math.min(widthScale, heightScale);

  return {
    // Responsive sizing functions
    wp: (percentage: number) => (width * percentage) / 100,
    hp: (percentage: number) => (height * percentage) / 100,
    sp: (size: number) => Math.round(size * scale),
    
    // Breakpoints
    isSmall: width < 375,
    isMedium: width >= 375 && width < 414,
    isLarge: width >= 414,
    isTablet: width >= 768,
    
    // Layout helpers
    columns: isLandscape ? 2 : 1,
    itemWidth: isLandscape ? (width - 48) / 2 : width - 32,
    
    // Spacing
    spacing: {
      xs: scale * 4,
      sm: scale * 8,
      md: scale * 16,
      lg: scale * 24,
      xl: scale * 32,
    },
    
    // Font sizes
    fontSize: {
      xs: Math.round(10 * scale),
      sm: Math.round(12 * scale),
      md: Math.round(14 * scale),
      lg: Math.round(16 * scale),
      xl: Math.round(20 * scale),
      xxl: Math.round(24 * scale),
      xxxl: Math.round(32 * scale),
    },
  };
}

