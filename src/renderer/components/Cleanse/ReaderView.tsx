/**
 * ReaderView - Clean article display for cleansed content
 */

import React, { memo } from 'react';
import { ExternalLink, Clock, Globe } from 'lucide-react';
import { CleanseDocument, ContentBlock } from './useCleanse';
import ContentBlockComponent from './ContentBlock';

interface ReaderViewProps {
  document: CleanseDocument;
  isStreaming?: boolean;
}

const ReaderView: React.FC<ReaderViewProps> = memo(({ document, isStreaming = false }) => {
  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  return (
    <article className="cleanse-reader">
      {/* Title */}
      <h1 className="cleanse-title">{document.title}</h1>
      
      {/* Metadata */}
      <div className="cleanse-meta">
        <div className="flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5" />
          <a 
            href={document.metadata.url}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-white transition-colors flex items-center gap-1"
          >
            {document.metadata.domain}
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
        <span className="text-white/20">•</span>
        <div className="flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" />
          <span>{document.readTime} min read</span>
        </div>
        <span className="text-white/20">•</span>
        <span>Extracted {formatDate(document.metadata.extractedAt)}</span>
      </div>

      {/* Summary - shows placeholder while streaming */}
      {document.summary ? (
        <blockquote className="cleanse-summary">
          {document.summary}
        </blockquote>
      ) : isStreaming ? (
        <div className="cleanse-summary-placeholder">
          <div className="skeleton-line w-full h-4 mb-2" />
          <div className="skeleton-line w-3/4 h-4" />
          <span className="text-xs opacity-40 mt-2 block">Summary generating...</span>
        </div>
      ) : null}

      {/* Topics - shows placeholder while streaming */}
      {document.topics.length > 0 ? (
        <div className="cleanse-topics">
          {document.topics.map((topic, i) => (
            <span key={i} className="cleanse-topic">
              {topic}
            </span>
          ))}
        </div>
      ) : isStreaming ? (
        <div className="cleanse-topics-placeholder">
          <div className="skeleton-tag" /><div className="skeleton-tag" /><div className="skeleton-tag" />
        </div>
      ) : null}

      {/* Divider */}
      <hr className="cleanse-divider" />

      {/* Content blocks */}
      <div className="cleanse-body">
        {document.content.map((block) => (
          <ContentBlockComponent key={block.id} block={block} />
        ))}
      </div>

      {/* Footer */}
      <footer className="cleanse-footer">
        <p>
          Original source:{' '}
          <a 
            href={document.metadata.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-purple-400 hover:text-purple-300 transition-colors"
          >
            {document.metadata.url}
          </a>
        </p>
        <p className="text-white/40 text-xs mt-2">
          {document.metadata.wordCount} words • {document.metadata.language.toUpperCase()}
        </p>
      </footer>
    </article>
  );
});

ReaderView.displayName = 'ReaderView';

export default ReaderView;

