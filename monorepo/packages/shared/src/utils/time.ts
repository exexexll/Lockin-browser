/**
 * Time utilities
 */

// Get current ISO timestamp
export function nowISO(): string {
  return new Date().toISOString();
}

// Get current Unix timestamp in milliseconds
export function nowMs(): number {
  return Date.now();
}

// Get current Unix timestamp in seconds
export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

// Add minutes to a date
export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

// Add hours to a date
export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

// Add days to a date
export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

// Check if timestamp is expired
export function isExpired(timestamp: string | number | Date): boolean {
  const date = typeof timestamp === 'string' || typeof timestamp === 'number' 
    ? new Date(timestamp) 
    : timestamp;
  return date.getTime() < Date.now();
}

// Format duration in human readable format
export function formatDuration(seconds: number): string {
  if (seconds < 60) {
    return `${Math.round(seconds)}s`;
  }
  
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const secs = Math.round(seconds % 60);
    return secs > 0 ? `${minutes}m ${secs}s` : `${minutes}m`;
  }
  
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

// Parse ISO string to Date
export function parseISO(isoString: string): Date {
  return new Date(isoString);
}

// Get time ago string
export function timeAgo(date: Date | string | number): string {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  const seconds = Math.floor((Date.now() - d.getTime()) / 1000);
  
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  
  return d.toLocaleDateString();
}

// Alias for timeAgo
export const formatRelativeTime = timeAgo;
