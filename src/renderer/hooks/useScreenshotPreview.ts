/**
 * useScreenshotPreview Hook
 * 
 * Fetches and caches screenshot previews for URLs.
 * Used by LinkCard to display visual URL previews.
 * 
 * Features:
 * - Automatic screenshot fetching from backend
 * - In-memory caching with TTL
 * - Loading and error states
 * - Retry logic with exponential backoff
 * - Batch fetching support
 * - Fallback to placeholder images
 * 
 * @module useScreenshotPreview
 */

import { useState, useEffect, useCallback, useRef } from 'react';

// ============= Types =============

export interface ScreenshotData {
  url: string;
  thumbnail: string; // Base64 encoded
  screenshot?: string; // Full screenshot, base64 encoded
  title?: string;
  favicon?: string;
  capturedAt: number;
}

export interface UseScreenshotPreviewOptions {
  /** URL to fetch screenshot for */
  url: string;
  /** Whether to enable fetching (default: true) */
  enabled?: boolean;
  /** Backend API URL (default: from env or localhost:3000) */
  apiUrl?: string;
  /** Thumbnail width (default: 400) */
  thumbnailWidth?: number;
  /** Thumbnail height (default: 300) */
  thumbnailHeight?: number;
  /** Retry attempts (default: 2) */
  retryAttempts?: number;
  /** Whether to use full screenshot (default: false - use thumbnail) */
  fullScreenshot?: boolean;
}

export interface UseScreenshotPreviewReturn {
  /** Screenshot data if available */
  data: ScreenshotData | null;
  /** Whether screenshot is loading */
  isLoading: boolean;
  /** Error if fetch failed */
  error: Error | null;
  /** Manually refetch screenshot */
  refetch: () => void;
  /** Image source URL (data URI) */
  imageSrc: string | null;
}

// ============= Cache =============

interface CacheEntry {
  data: ScreenshotData;
  expiresAt: number;
}

const screenshotCache = new Map<string, CacheEntry>();
const pendingRequests = new Map<string, Promise<ScreenshotData>>();
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes

// Clean up expired entries periodically
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of screenshotCache.entries()) {
    if (entry.expiresAt <= now) {
      screenshotCache.delete(key);
    }
  }
}, 60000);

// ============= API Helpers =============

async function fetchScreenshot(
  url: string,
  apiUrl: string,
  options: { thumbnailWidth?: number; thumbnailHeight?: number } = {}
): Promise<ScreenshotData> {
  const { thumbnailWidth = 400, thumbnailHeight = 300 } = options;

  const response = await fetch(`${apiUrl}/api/screenshot`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      url,
      options: {
        thumbnailWidth,
        thumbnailHeight,
        format: 'jpeg',
        quality: 75,
      },
    }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Unknown error' }));
    throw new Error(error.message || `Failed to fetch screenshot: ${response.status}`);
  }

  const result = await response.json();
  
  if (!result.success || !result.data) {
    throw new Error(result.error?.message || 'Screenshot capture failed');
  }

  return {
    url: result.data.url,
    thumbnail: result.data.thumbnail,
    screenshot: result.data.screenshot,
    title: result.data.title,
    favicon: result.data.favicon,
    capturedAt: result.data.capturedAt,
  };
}

// ============= Hook Implementation =============

export function useScreenshotPreview(
  options: UseScreenshotPreviewOptions
): UseScreenshotPreviewReturn {
  const {
    url,
    enabled = true,
    apiUrl = process.env.SID_BACKEND_URL || 'http://localhost:3000',
    thumbnailWidth = 400,
    thumbnailHeight = 300,
    retryAttempts = 2,
    fullScreenshot = false,
  } = options;

  const [data, setData] = useState<ScreenshotData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const retryCount = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Generate cache key
  const cacheKey = `${url}-${thumbnailWidth}-${thumbnailHeight}`;

  // Check cache
  const getCached = useCallback(() => {
    const entry = screenshotCache.get(cacheKey);
    if (entry && entry.expiresAt > Date.now()) {
      return entry.data;
    }
    return null;
  }, [cacheKey]);

  // Set cache
  const setCache = useCallback((screenshotData: ScreenshotData) => {
    screenshotCache.set(cacheKey, {
      data: screenshotData,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
  }, [cacheKey]);

  // Fetch screenshot
  const fetchData = useCallback(async () => {
    if (!enabled || !url) return;

    // Check cache first
    const cached = getCached();
    if (cached) {
      setData(cached);
      setIsLoading(false);
      setError(null);
      return;
    }

    // Check if there's already a pending request for this URL
    if (pendingRequests.has(cacheKey)) {
      try {
        const result = await pendingRequests.get(cacheKey)!;
        setData(result);
        setIsLoading(false);
        setError(null);
      } catch (err: any) {
        setError(err);
        setIsLoading(false);
      }
      return;
    }

    setIsLoading(true);
    setError(null);

    // Create abort controller
    abortControllerRef.current = new AbortController();

    // Create fetch promise
    const fetchPromise = fetchScreenshot(url, apiUrl, { thumbnailWidth, thumbnailHeight });
    pendingRequests.set(cacheKey, fetchPromise);

    try {
      const result = await fetchPromise;
      setCache(result);
      setData(result);
      setError(null);
      retryCount.current = 0;
    } catch (err: any) {
      console.error('[useScreenshotPreview] Fetch failed:', err.message);

      // Retry logic
      if (retryCount.current < retryAttempts) {
        retryCount.current++;
        const delay = Math.pow(2, retryCount.current) * 1000; // Exponential backoff
        setTimeout(() => fetchData(), delay);
      } else {
        setError(err);
        retryCount.current = 0;
      }
    } finally {
      setIsLoading(false);
      pendingRequests.delete(cacheKey);
    }
  }, [enabled, url, apiUrl, thumbnailWidth, thumbnailHeight, cacheKey, getCached, setCache, retryAttempts]);

  // Refetch function
  const refetch = useCallback(() => {
    screenshotCache.delete(cacheKey);
    retryCount.current = 0;
    fetchData();
  }, [cacheKey, fetchData]);

  // Initial fetch
  useEffect(() => {
    fetchData();

    return () => {
      // Abort any pending requests on unmount
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchData]);

  // Generate image source
  const imageSrc = data
    ? `data:image/jpeg;base64,${fullScreenshot && data.screenshot ? data.screenshot : data.thumbnail}`
    : null;

  return {
    data,
    isLoading,
    error,
    refetch,
    imageSrc,
  };
}

// ============= Batch Fetching =============

/**
 * Fetch screenshots for multiple URLs in batch
 */
export async function fetchScreenshotsBatch(
  urls: string[],
  apiUrl: string = process.env.SID_BACKEND_URL || 'http://localhost:3000',
  options: { thumbnailWidth?: number; thumbnailHeight?: number } = {}
): Promise<Map<string, ScreenshotData | Error>> {
  const results = new Map<string, ScreenshotData | Error>();

  try {
    const response = await fetch(`${apiUrl}/api/screenshot/batch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        urls,
        options: {
          thumbnailWidth: options.thumbnailWidth || 400,
          thumbnailHeight: options.thumbnailHeight || 300,
          format: 'jpeg',
          quality: 75,
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Batch fetch failed: ${response.status}`);
    }

    const result = await response.json();

    if (result.results) {
      for (const [url, data] of Object.entries(result.results)) {
        if ((data as any).error) {
          results.set(url, new Error((data as any).error));
        } else {
          const screenshotData: ScreenshotData = {
            url,
            thumbnail: (data as any).thumbnail,
            screenshot: (data as any).screenshot,
            title: (data as any).title,
            favicon: (data as any).favicon,
            capturedAt: (data as any).capturedAt,
          };
          results.set(url, screenshotData);

          // Cache the result
          const cacheKey = `${url}-400-300`;
          screenshotCache.set(cacheKey, {
            data: screenshotData,
            expiresAt: Date.now() + CACHE_TTL_MS,
          });
        }
      }
    }
  } catch (err: any) {
    // Return error for all URLs
    for (const url of urls) {
      results.set(url, err);
    }
  }

  return results;
}

/**
 * Preload screenshots for URLs (useful for search results)
 */
export function preloadScreenshots(
  urls: string[],
  apiUrl?: string,
  options?: { thumbnailWidth?: number; thumbnailHeight?: number }
): void {
  // Filter out URLs that are already cached
  const uncachedUrls = urls.filter(url => {
    const cacheKey = `${url}-${options?.thumbnailWidth || 400}-${options?.thumbnailHeight || 300}`;
    const entry = screenshotCache.get(cacheKey);
    return !entry || entry.expiresAt <= Date.now();
  });

  if (uncachedUrls.length === 0) return;

  // Fetch in background
  fetchScreenshotsBatch(uncachedUrls, apiUrl, options).catch(err => {
    console.warn('[preloadScreenshots] Background fetch failed:', err.message);
  });
}

export default useScreenshotPreview;
