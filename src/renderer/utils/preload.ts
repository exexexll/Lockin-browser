/**
 * Preload utility for background component loading
 * Aggressively preloads components to eliminate loading delays
 */

type PreloadFunction = () => Promise<any>;

// Track loaded modules to avoid duplicate loading
const loadedModules = new Set<string>();

// Immediately preload a component (no waiting)
export const preloadNow = async (importFn: PreloadFunction, name?: string) => {
  if (name && loadedModules.has(name)) return;
  if (name) loadedModules.add(name);
  
  try {
    await importFn();
  } catch (e) {
    // Silently fail
  }
};

// Preload multiple components in parallel (fastest)
export const preloadAllNow = async (importFns: PreloadFunction[]) => {
  await Promise.all(importFns.map(fn => preloadNow(fn)));
};

// Use requestIdleCallback with fallback
const scheduleIdle = (callback: () => void, timeout = 1000) => {
  if ('requestIdleCallback' in window) {
    return (window as any).requestIdleCallback(callback, { timeout });
  }
  return setTimeout(callback, 50);
};

// Preload ALL sidebar items immediately on app load
export const preloadSidebarItems = () => {
  // These load in parallel immediately - no delay
  preloadAllNow([
    () => import('../components/ExtensionPanel'),
    () => import('../components/HistoryModal'),
    () => import('../components/TabAlbumsPanel'),
    () => import('../components/AlbumPanel'),
    () => import('../components/FocusLockModal'),
    () => import('../components/DeviceSyncPanel'),
    () => import('../components/ResearchHistoryPanel'),
  ]);
};

// Preload modals that open less frequently (after sidebar items)
export const preloadSecondaryModals = () => {
  scheduleIdle(() => {
    preloadAllNow([
      () => import('../components/SettingsModal'),
      () => import('../components/SessionModal'),
      () => import('../components/ProfileModal'),
      () => import('../components/ImportModal'),
      () => import('../components/DownloadsPanel'),
      () => import('../components/SessionDetails'),
    ]);
  }, 500);
};

// Preload everything - call this on app mount
export const preloadAllComponents = () => {
  // Immediately preload sidebar items (highest priority)
  preloadSidebarItems();
  
  // Then preload secondary modals
  preloadSecondaryModals();
  
  // Finally preload rarely-used components
  scheduleIdle(() => {
    preloadAllNow([
      () => import('../components/DistractionAlert'),
      () => import('../components/SearchWarning'),
      () => import('../components/AIResearchResults'),
      () => import('../components/OfflineGame'),
    ]);
  }, 1500);
};

// Legacy export for compatibility
export const preloadCommonModals = preloadAllComponents;

// Throttle function for event handlers
export const throttle = <T extends (...args: any[]) => any>(
  fn: T,
  wait: number
): T => {
  let lastTime = 0;
  let timeoutId: NodeJS.Timeout | null = null;
  
  return ((...args: Parameters<T>) => {
    const now = Date.now();
    const remaining = wait - (now - lastTime);
    
    if (remaining <= 0) {
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      lastTime = now;
      return fn(...args);
    } else if (!timeoutId) {
      timeoutId = setTimeout(() => {
        lastTime = Date.now();
        timeoutId = null;
        fn(...args);
      }, remaining);
    }
  }) as T;
};

// Debounce function for event handlers
export const debounce = <T extends (...args: any[]) => any>(
  fn: T,
  wait: number
): T => {
  let timeoutId: NodeJS.Timeout | null = null;
  
  return ((...args: Parameters<T>) => {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
    timeoutId = setTimeout(() => {
      fn(...args);
    }, wait);
  }) as T;
};

// Run callback when browser is idle
export const runWhenIdle = (callback: () => void, timeout = 2000) => {
  scheduleIdle(callback, timeout);
};
