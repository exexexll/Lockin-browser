/**
 * CitationBadge - Inline citation reference component
 */

import React, { memo, useState } from 'react';

interface CitationBadgeProps {
  refId: string;
  quote?: string;
  location?: string;
}

const CitationBadge: React.FC<CitationBadgeProps> = memo(({
  refId,
  quote,
  location,
}) => {
  const [showTooltip, setShowTooltip] = useState(false);

  // Extract number from refId for display
  const displayNum = refId.match(/\d+/)?.[0] || refId;

  return (
    <span className="relative inline-block">
      <button
        className="cleanse-citation-badge"
        onMouseEnter={() => setShowTooltip(true)}
        onMouseLeave={() => setShowTooltip(false)}
        onClick={() => setShowTooltip(!showTooltip)}
        title={location || `Reference ${displayNum}`}
      >
        {displayNum}
      </button>
      
      {/* Tooltip */}
      {showTooltip && quote && (
        <div className="cleanse-citation-tooltip">
          {location && (
            <div className="text-xs text-purple-400 mb-1">{location}</div>
          )}
          <div className="text-sm text-white/80">
            "{quote.length > 150 ? quote.slice(0, 150) + '...' : quote}"
          </div>
        </div>
      )}
    </span>
  );
});

CitationBadge.displayName = 'CitationBadge';

export default CitationBadge;

