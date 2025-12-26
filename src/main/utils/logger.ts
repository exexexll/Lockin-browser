/**
 * Production-ready logger utility
 * Only outputs logs in development mode unless explicitly set to verbose
 */

const isDev = process.env.NODE_ENV !== 'production';
const isVerbose = process.env.LOCKIN_VERBOSE === 'true';

export const logger = {
  /**
   * Debug logs - only in development
   */
  debug: (...args: any[]) => {
    if (isDev || isVerbose) {
      console.log('[Lockin Debug]', ...args);
    }
  },

  /**
   * Info logs - always shown
   */
  info: (...args: any[]) => {
    console.log('[Lockin]', ...args);
  },

  /**
   * Warning logs - always shown
   */
  warn: (...args: any[]) => {
    console.warn('[Lockin Warning]', ...args);
  },

  /**
   * Error logs - always shown
   */
  error: (...args: any[]) => {
    console.error('[Lockin Error]', ...args);
  },

  /**
   * Performance timing - only in development
   */
  time: (label: string) => {
    if (isDev) {
      console.time(`[Lockin Perf] ${label}`);
    }
  },

  timeEnd: (label: string) => {
    if (isDev) {
      console.timeEnd(`[Lockin Perf] ${label}`);
    }
  },

  /**
   * Group logs - only in development
   */
  group: (label: string) => {
    if (isDev) {
      console.group(`[Lockin] ${label}`);
    }
  },

  groupEnd: () => {
    if (isDev) {
      console.groupEnd();
    }
  },
};

export default logger;

