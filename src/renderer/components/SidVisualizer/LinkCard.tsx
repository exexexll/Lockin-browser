/**
 * Link Card Component
 * 
 * Visual card for search results with screenshot preview, favicon, title, snippet.
 * Supports drag-to-viewport functionality to open links in new tabs.
 */

import React, { useState, useRef, useCallback } from 'react';
import { ExternalLink, Clock, Image as ImageIcon, AlertCircle } from 'lucide-react';

export interface LinkCardData {
  id: string;
  url: string;
  title: string;
  snippet: string;
  domain: string;
  favicon?: string;
  screenshotUrl?: string;
  screenshotThumbnail?: string;
  relevanceScore?: number;
  readingTime?: number; // in minutes
  category?: string;
  categoryColor?: string;
  source?: string; // 'serpapi-google' | 'serpapi-news' | 'reddit' | 'twitter' | 'apify'
  timestamp?: string;
}

export interface LinkCardProps {
  data: LinkCardData;
  onOpen?: (url: string) => void;
  onDragStart?: (e: React.DragEvent, data: LinkCardData) => void;
  onDragEnd?: (e: React.DragEvent) => void;
  className?: string;
  compact?: boolean;
}

export const LinkCard: React.FC<LinkCardProps> = ({
  data,
  onOpen,
  onDragStart,
  onDragEnd,
  className = '',
  compact = false,
}) => {
  const [isHovered, setIsHovered] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const handleClick = useCallback(() => {
    if (onOpen) {
      onOpen(data.url);
    } else {
      // Fallback: use window.lockin.navigate or createTab
      window.lockin?.createTab?.(data.url);
    }
  }, [data.url, onOpen]);

  const handleDragStart = useCallback((e: React.DragEvent) => {
    setIsDragging(true);
    
    // Set drag data
    e.dataTransfer.effectAllowed = 'link';
    e.dataTransfer.setData('text/plain', data.url);
    e.dataTransfer.setData('application/json', JSON.stringify({
      type: 'link-card',
      url: data.url,
      title: data.title,
      id: data.id,
    }));

    // Create drag preview (use card element or create custom preview)
    if (cardRef.current) {
      const rect = cardRef.current.getBoundingClientRect();
      const dragImage = cardRef.current.cloneNode(true) as HTMLElement;
      dragImage.style.width = `${rect.width}px`;
      dragImage.style.height = `${rect.height}px`;
      dragImage.style.position = 'absolute';
      dragImage.style.top = '-1000px';
      dragImage.style.opacity = '0.8';
      document.body.appendChild(dragImage);
      e.dataTransfer.setDragImage(dragImage, rect.width / 2, rect.height / 2);
      setTimeout(() => document.body.removeChild(dragImage), 0);
    }

    if (onDragStart) {
      onDragStart(e, data);
    }
  }, [data, onDragStart]);

  const handleDragEnd = useCallback((e: React.DragEvent) => {
    setIsDragging(false);
    if (onDragEnd) {
      onDragEnd(e);
    }
  }, [onDragEnd]);

  const handleImageError = useCallback(() => {
    setImageError(true);
  }, []);

  // Extract domain from URL
  const displayDomain = data.domain || (data.url ? new URL(data.url).hostname.replace('www.', '') : '');

  return (
    <div
      ref={cardRef}
      draggable
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onClick={handleClick}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={`
        group relative bg-white/5 hover:bg-white/10 border border-white/10 hover:border-purple-500/30
        rounded-xl p-4 cursor-pointer transition-all duration-200
        ${isDragging ? 'opacity-50 scale-95' : ''}
        ${compact ? 'p-3' : ''}
        ${className}
      `}
      style={{
        transform: isDragging ? 'scale(0.95)' : undefined,
      }}
    >
      {/* Screenshot Preview */}
      {(data.screenshotUrl || data.screenshotThumbnail) && !imageError && (
        <div className="relative w-full h-32 mb-3 rounded-lg overflow-hidden bg-black/20">
          <img
            src={data.screenshotThumbnail || data.screenshotUrl}
            alt={data.title}
            onError={handleImageError}
            className="w-full h-full object-cover"
            loading="lazy"
          />
          {/* Overlay gradient for text readability */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
        </div>
      )}

      {/* Favicon and Domain */}
      <div className="flex items-center gap-2 mb-2">
        {data.favicon ? (
          <img
            src={data.favicon}
            alt=""
            className="w-4 h-4 rounded"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
            }}
          />
        ) : (
          <div className="w-4 h-4 rounded bg-purple-500/20 border border-purple-500/30" />
        )}
        <span className="text-xs text-white/50 truncate flex-1">{displayDomain}</span>
        {data.source && (
          <span className="text-[10px] px-1.5 py-0.5 bg-white/5 rounded text-white/30">
            {data.source.split('-')[0]}
          </span>
        )}
      </div>

      {/* Title */}
      <h3 className="text-sm font-medium text-white/90 group-hover:text-white line-clamp-2 mb-2 transition-colors">
        {data.title}
      </h3>

      {/* Snippet */}
      {!compact && (
        <p className="text-xs text-white/60 line-clamp-2 mb-3">
          {data.snippet}
        </p>
      )}

      {/* Footer: Metadata */}
      <div className="flex items-center justify-between gap-2 mt-auto pt-2 border-t border-white/5">
        <div className="flex items-center gap-3 text-[10px] text-white/40">
          {data.readingTime !== undefined && data.readingTime > 0 && (
            <div className="flex items-center gap-1">
              <Clock className="w-3 h-3" />
              <span>{data.readingTime}m read</span>
            </div>
          )}
          {data.relevanceScore !== undefined && (
            <span className="text-purple-400/60">
              {data.relevanceScore}% match
            </span>
          )}
        </div>
        <ExternalLink className="w-3.5 h-3.5 text-white/20 group-hover:text-purple-400 transition-colors flex-shrink-0" />
      </div>

      {/* Category Badge (if provided) */}
      {data.category && data.categoryColor && (
        <div
          className="absolute top-3 right-3 px-2 py-1 rounded text-[10px] font-medium"
          style={{
            backgroundColor: `${data.categoryColor}20`,
            color: data.categoryColor,
            border: `1px solid ${data.categoryColor}40`,
          }}
        >
          {data.category}
        </div>
      )}

      {/* Drag indicator (when hovering) */}
      {isHovered && !isDragging && (
        <div className="absolute inset-0 border-2 border-dashed border-purple-500/50 rounded-xl pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity" />
      )}
    </div>
  );
};


