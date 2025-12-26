/**
 * Optimized animation presets for Framer Motion
 * These use simpler easing and shorter durations for better performance
 */

// Check if user prefers reduced motion
export const prefersReducedMotion = (): boolean => {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
         document.documentElement.classList.contains('reduced-motion');
};

// Fast, minimal transition for most elements
export const fastTransition = {
  duration: 0.1,
  ease: [0.4, 0, 0.2, 1], // ease-out
};

// Snappy transition for interactive elements
export const snappyTransition = {
  duration: 0.15,
  ease: [0.4, 0, 0.2, 1],
};

// Modal transitions
export const modalTransition = {
  duration: 0.2,
  ease: [0.4, 0, 0.2, 1],
};

// Layout transitions (for AnimatePresence)
export const layoutTransition = {
  duration: 0.12,
  layout: { duration: 0.15, ease: [0.4, 0, 0.2, 1] },
};

// Fade variants
export const fadeVariants = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
};

// Scale fade variants (for modals, popovers)
export const scaleFadeVariants = {
  initial: { opacity: 0, scale: 0.95 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.95 },
};

// Slide variants
export const slideUpVariants = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 10 },
};

export const slideDownVariants = {
  initial: { opacity: 0, y: -10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
};

export const slideRightVariants = {
  initial: { opacity: 0, x: -10 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -10 },
};

export const slideLeftVariants = {
  initial: { opacity: 0, x: 10 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: 10 },
};

// No animation variants (for reduced motion)
export const noAnimationVariants = {
  initial: {},
  animate: {},
  exit: {},
};

// Get variants based on reduced motion preference
export const getVariants = (variants: typeof fadeVariants) => {
  return prefersReducedMotion() ? noAnimationVariants : variants;
};

// Get transition based on reduced motion preference
export const getTransition = (transition: typeof fastTransition) => {
  return prefersReducedMotion() ? { duration: 0.001 } : transition;
};

// Optimized spring preset - less bouncy, faster
export const optimizedSpring = {
  type: 'spring' as const,
  damping: 30,
  stiffness: 400,
  mass: 0.8,
};

// Gentle spring for subtle animations
export const gentleSpring = {
  type: 'spring' as const,
  damping: 25,
  stiffness: 300,
};

// Stagger children helper
export const staggerContainer = {
  animate: {
    transition: {
      staggerChildren: 0.03,
    },
  },
};

// Performance-optimized hover state
export const hoverScale = {
  whileHover: { scale: 1.02 },
  whileTap: { scale: 0.98 },
  transition: fastTransition,
};

