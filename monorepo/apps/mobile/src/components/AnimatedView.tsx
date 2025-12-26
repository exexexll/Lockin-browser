import React, { useEffect, useRef } from 'react';
import { Animated, ViewStyle, StyleProp } from 'react-native';

type AnimationType = 'fade' | 'fadeSlideUp' | 'fadeSlideDown' | 'fadeSlideLeft' | 'fadeSlideRight' | 'scale' | 'bounce';

interface AnimatedViewProps {
  children: React.ReactNode;
  type?: AnimationType;
  delay?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}

export function AnimatedView({ 
  children, 
  type = 'fade', 
  delay = 0, 
  duration = 300,
  style 
}: AnimatedViewProps) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(type.includes('Up') ? 20 : type.includes('Down') ? -20 : 0)).current;
  const translateX = useRef(new Animated.Value(type.includes('Left') ? 20 : type.includes('Right') ? -20 : 0)).current;
  const scale = useRef(new Animated.Value(type === 'scale' ? 0.9 : type === 'bounce' ? 0.8 : 1)).current;

  useEffect(() => {
    const animations: Animated.CompositeAnimation[] = [
      Animated.timing(opacity, {
        toValue: 1,
        duration,
        delay,
        useNativeDriver: true,
      }),
    ];

    if (type.includes('slide') || type.includes('Slide')) {
      animations.push(
        Animated.timing(translateY, {
          toValue: 0,
          duration,
          delay,
          useNativeDriver: true,
        }),
        Animated.timing(translateX, {
          toValue: 0,
          duration,
          delay,
          useNativeDriver: true,
        })
      );
    }

    if (type === 'scale') {
      animations.push(
        Animated.timing(scale, {
          toValue: 1,
          duration,
          delay,
          useNativeDriver: true,
        })
      );
    }

    if (type === 'bounce') {
      animations.push(
        Animated.spring(scale, {
          toValue: 1,
          delay,
          friction: 5,
          tension: 80,
          useNativeDriver: true,
        })
      );
    }

    Animated.parallel(animations).start();
  }, [delay, duration, type]);

  const animatedStyle: Animated.WithAnimatedObject<ViewStyle> = {
    opacity,
    transform: [
      { translateY },
      { translateX },
      { scale },
    ],
  };

  return (
    <Animated.View style={[animatedStyle, style]}>
      {children}
    </Animated.View>
  );
}

// Staggered list animation helper
interface StaggeredListProps {
  children: React.ReactNode[];
  staggerDelay?: number;
  type?: AnimationType;
  duration?: number;
}

export function StaggeredList({ 
  children, 
  staggerDelay = 50, 
  type = 'fadeSlideUp',
  duration = 300 
}: StaggeredListProps) {
  return (
    <>
      {React.Children.map(children, (child, index) => (
        <AnimatedView 
          key={index} 
          type={type} 
          delay={index * staggerDelay}
          duration={duration}
        >
          {child}
        </AnimatedView>
      ))}
    </>
  );
}

// Pulse animation for loading states
interface PulseViewProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  duration?: number;
}

export function PulseView({ children, style, duration = 1000 }: PulseViewProps) {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.5,
          duration: duration / 2,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: duration / 2,
          useNativeDriver: true,
        }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [duration]);

  return (
    <Animated.View style={[{ opacity }, style]}>
      {children}
    </Animated.View>
  );
}

// Shimmer placeholder for loading
interface ShimmerProps {
  width: number | string;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

export function Shimmer({ width, height, borderRadius = 8, style }: ShimmerProps) {
  const shimmerAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmerAnim, {
          toValue: 1,
          duration: 1500,
          useNativeDriver: true,
        }),
        Animated.timing(shimmerAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, []);

  const animatedStyle: Animated.WithAnimatedObject<ViewStyle> = {
    width: typeof width === 'number' ? width : undefined,
    height,
    borderRadius,
    backgroundColor: 'rgba(255,255,255,0.08)',
    opacity: shimmerAnim.interpolate({
      inputRange: [0, 0.5, 1],
      outputRange: [0.3, 0.7, 0.3],
    }),
  };

  // Handle string widths separately for type safety
  const widthStyle = typeof width === 'string' 
    ? { width: width as `${number}%` | 'auto' }
    : undefined;

  return (
    <Animated.View style={[animatedStyle, style, widthStyle]} />
  );
}
