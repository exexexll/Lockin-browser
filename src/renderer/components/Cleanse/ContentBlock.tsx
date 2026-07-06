/**
 * ContentBlock - Individual content block renderer
 */

import React, { memo, useState } from 'react';
import { Play, ExternalLink } from 'lucide-react';
import { ContentBlock as ContentBlockType } from './useCleanse';

interface ContentBlockProps {
  block: ContentBlockType;
}

const ContentBlockComponent: React.FC<ContentBlockProps> = memo(({ block }) => {
  const [imageError, setImageError] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);

  // Handle string content
  if (typeof block.content === 'string') {
    switch (block.type) {
      case 'heading':
        const HeadingTag = `h${block.level || 2}` as keyof JSX.IntrinsicElements;
        return (
          <HeadingTag className={`cleanse-heading cleanse-h${block.level || 2}`}>
            {block.content}
          </HeadingTag>
        );

      case 'paragraph':
        return <p className="cleanse-paragraph">{block.content}</p>;

      case 'quote':
        return (
          <blockquote className="cleanse-quote">
            {block.content}
          </blockquote>
        );

      case 'list':
        return (
          <ul className="cleanse-list">
            {block.content.split('\n').map((item, i) => (
              <li key={i}>{item.replace(/^[•\-*]\s*/, '')}</li>
            ))}
          </ul>
        );

      case 'code':
        return (
          <pre className="cleanse-code">
            <code>{block.content}</code>
          </pre>
        );

      default:
        return <p className="cleanse-paragraph">{block.content}</p>;
    }
  }

  // Handle media content
  const mediaContent = block.content as { src: string; alt?: string; caption?: string; width?: number; height?: number };

  if (block.type === 'image') {
    return (
      <figure className="cleanse-figure">
        <div className="cleanse-image-container">
          {!imageLoaded && !imageError && (
            <div className="cleanse-image-placeholder">
              <div className="w-8 h-8 border-2 border-purple-400 border-t-transparent rounded-full animate-spin" />
            </div>
          )}
          
          {imageError ? (
            <div className="cleanse-image-error">
              <span>Image could not be loaded</span>
            </div>
          ) : (
            <img
              src={mediaContent.src}
              alt={mediaContent.alt || ''}
              className={`cleanse-image ${imageLoaded ? 'loaded' : 'loading'}`}
              onLoad={() => setImageLoaded(true)}
              onError={() => setImageError(true)}
              loading="lazy"
            />
          )}
        </div>
        
        {mediaContent.caption && (
          <figcaption className="cleanse-caption">
            {mediaContent.caption}
          </figcaption>
        )}
      </figure>
    );
  }

  if (block.type === 'video') {
    // Check if it's a YouTube/Vimeo embed
    const isYouTube = mediaContent.src.includes('youtube.com') || mediaContent.src.includes('youtu.be');
    const isVimeo = mediaContent.src.includes('vimeo.com');

    if (isYouTube || isVimeo) {
      // Convert to embed URL if needed
      let embedUrl = mediaContent.src;
      if (isYouTube && !embedUrl.includes('/embed/')) {
        const videoId = embedUrl.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\s]+)/)?.[1];
        if (videoId) {
          embedUrl = `https://www.youtube.com/embed/${videoId}`;
        }
      }

      return (
        <figure className="cleanse-figure">
          <div className="cleanse-video-container">
            <iframe
              src={embedUrl}
              className="cleanse-video-embed"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              title={mediaContent.caption || 'Video'}
            />
          </div>
          {mediaContent.caption && (
            <figcaption className="cleanse-caption">
              {mediaContent.caption}
            </figcaption>
          )}
        </figure>
      );
    }

    // Regular video
    return (
      <figure className="cleanse-figure">
        <div className="cleanse-video-container">
          <video
            src={mediaContent.src}
            controls
            className="cleanse-video"
            preload="metadata"
          >
            Your browser does not support video playback.
          </video>
        </div>
        {mediaContent.caption && (
          <figcaption className="cleanse-caption">
            {mediaContent.caption}
          </figcaption>
        )}
      </figure>
    );
  }

  // Fallback for unknown types
  return null;
});

ContentBlockComponent.displayName = 'ContentBlock';

export default ContentBlockComponent;

