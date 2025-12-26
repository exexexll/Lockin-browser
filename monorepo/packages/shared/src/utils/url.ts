/**
 * URL utilities
 */

// Extract domain from URL
export function extractDomain(url: string): string {
  try {
    const urlObj = new URL(url);
    return urlObj.hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

// Get favicon URL from website URL
export function getFaviconUrl(url: string, size = 32): string {
  try {
    const domain = extractDomain(url);
    return `https://www.google.com/s2/favicons?domain=${domain}&sz=${size}`;
  } catch {
    return '';
  }
}

// Check if URL is valid
export function isValidUrl(url: string): boolean {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

// Normalize URL (remove trailing slashes, fragments, etc.)
export function normalizeUrl(url: string): string {
  try {
    const urlObj = new URL(url);
    // Remove hash
    urlObj.hash = '';
    // Remove trailing slash from pathname
    urlObj.pathname = urlObj.pathname.replace(/\/+$/, '') || '/';
    return urlObj.toString();
  } catch {
    return url;
  }
}

// Check if URL is internal (same domain)
export function isSameDomain(url1: string, url2: string): boolean {
  try {
    return extractDomain(url1) === extractDomain(url2);
  } catch {
    return false;
  }
}

// Get URL without query params
export function getUrlWithoutParams(url: string): string {
  try {
    const urlObj = new URL(url);
    return `${urlObj.protocol}//${urlObj.host}${urlObj.pathname}`;
  } catch {
    return url;
  }
}

// Check if URL is a search engine results page
export function isSearchPage(url: string): boolean {
  const searchDomains = [
    'google.com',
    'bing.com',
    'duckduckgo.com',
    'yahoo.com',
    'baidu.com',
    'yandex.com',
  ];
  
  const domain = extractDomain(url);
  return searchDomains.some(d => domain.includes(d));
}

// Check if URL is a video platform
export function isVideoPlatform(url: string): boolean {
  const videoDomains = [
    'youtube.com',
    'youtu.be',
    'vimeo.com',
    'dailymotion.com',
    'twitch.tv',
  ];
  
  const domain = extractDomain(url);
  return videoDomains.some(d => domain.includes(d));
}

// Check if URL is a social media platform
export function isSocialMedia(url: string): boolean {
  const socialDomains = [
    'facebook.com',
    'twitter.com',
    'x.com',
    'instagram.com',
    'linkedin.com',
    'reddit.com',
    'tiktok.com',
  ];
  
  const domain = extractDomain(url);
  return socialDomains.some(d => domain.includes(d));
}
