/**
 * Research Result Utilities
 * 
 * Utilities for mapping research results from backend to UI components.
 * Supports screenshot thumbnails from backend and automatic screenshot fetching.
 */

import { LinkCardData } from './LinkCard';

// ============= Types =============

export interface BackendResearchResult {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  relevanceScore?: number;
  domain?: string;
  /** Screenshot thumbnail from backend (base64 or data URL) */
  screenshotThumbnail?: string;
  /** Full screenshot from backend */
  screenshot?: string;
  /** Timestamp of result */
  timestamp?: string;
  /** Author for social media results */
  author?: string;
  /** Upvotes for Reddit */
  upvotes?: number;
}

// ============= Helper Functions =============

/**
 * Extract domain from URL
 */
function extractDomain(url: string): string {
  try {
    const urlObj = new URL(url);
    return urlObj.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * Generate a unique ID for a research result
 */
function generateResultId(url: string, source: string): string {
  try {
    const urlObj = new URL(url);
    return `${source}-${urlObj.hostname}-${urlObj.pathname.slice(0, 50)}`.replace(/[^a-zA-Z0-9-]/g, '-');
  } catch {
    return `${source}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }
}

/**
 * Get source display name
 */
export function getSourceDisplayName(source: string): string {
  const sourceMap: Record<string, string> = {
    'serpapi-google': 'Google',
    'serpapi-news': 'News',
    'serpapi-youtube': 'YouTube',
    'serpapi-scholar': 'Scholar',
    'twitter': 'X/Twitter',
    'reddit': 'Reddit',
    'apify': 'Web',
    'unknown': 'Web',
  };
  return sourceMap[source] || source;
}

/**
 * Get source color
 */
export function getSourceColor(source: string): string {
  const colorMap: Record<string, string> = {
    'serpapi-google': '#4285f4',
    'serpapi-news': '#ea4335',
    'serpapi-youtube': '#ff0000',
    'serpapi-scholar': '#4285f4',
    'twitter': '#1da1f2',
    'reddit': '#ff4500',
    'apify': '#00d1b2',
    'unknown': '#a855f7',
  };
  return colorMap[source] || '#a855f7';
}

// ============= Mapping Functions =============

/**
 * Map research result from backend format to LinkCardData format
 * Preserves screenshots if provided by backend
 */
export function mapResearchResultToLinkCard(result: BackendResearchResult): LinkCardData {
  const domain = result.domain || extractDomain(result.url);
  const source = result.source || 'unknown';
  
  // Process screenshot thumbnail
  let screenshotThumbnail = result.screenshotThumbnail;
  if (screenshotThumbnail && !screenshotThumbnail.startsWith('data:')) {
    // Add data URL prefix if not present
    screenshotThumbnail = `data:image/jpeg;base64,${screenshotThumbnail}`;
  }
  
  return {
    id: generateResultId(result.url, source),
    url: result.url,
    title: result.title || 'Untitled',
    snippet: result.snippet || '',
    domain,
    source: source as any,
    relevanceScore: result.relevanceScore,
    screenshotUrl: result.screenshot,
    screenshotThumbnail,
    favicon: `https://www.google.com/s2/favicons?domain=${domain}&sz=32`,
    // Category derived from source
    category: getSourceDisplayName(source),
    categoryColor: getSourceColor(source),
  };
}

/**
 * Map array of research results to LinkCardData array
 */
export function mapResearchResultsToLinkCards(results: BackendResearchResult[]): LinkCardData[] {
  if (!results || !Array.isArray(results)) return [];
  return results.map(mapResearchResultToLinkCard);
}

/**
 * Sort results by relevance score
 */
export function sortResultsByRelevance(results: LinkCardData[]): LinkCardData[] {
  return [...results].sort((a, b) => {
    const scoreA = a.relevanceScore ?? 0;
    const scoreB = b.relevanceScore ?? 0;
    return scoreB - scoreA;
  });
}

/**
 * Group results by source
 */
export function groupResultsBySource(results: LinkCardData[]): Map<string, LinkCardData[]> {
  const groups = new Map<string, LinkCardData[]>();
  
  for (const result of results) {
    const source = result.source || 'unknown';
    if (!groups.has(source)) {
      groups.set(source, []);
    }
    groups.get(source)!.push(result);
  }
  
  return groups;
}

/**
 * Deduplicate results by URL
 */
export function deduplicateResults(results: LinkCardData[]): LinkCardData[] {
  const seen = new Set<string>();
  return results.filter(result => {
    const normalizedUrl = result.url.toLowerCase().replace(/\/$/, '');
    if (seen.has(normalizedUrl)) {
      return false;
    }
    seen.add(normalizedUrl);
    return true;
  });
}

