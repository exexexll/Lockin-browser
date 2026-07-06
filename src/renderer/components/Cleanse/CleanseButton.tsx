/**
 * CleanseButton - Toolbar button to trigger page cleansing
 */

import React, { memo } from 'react';
import { Sparkles, Check, Loader2, AlertCircle } from 'lucide-react';

interface CleanseButtonProps {
  isActive: boolean;
  isProcessing: boolean;
  hasDocument: boolean;
  hasError: boolean;
  onClick: () => void;
}

const CleanseButton: React.FC<CleanseButtonProps> = memo(({
  isActive,
  isProcessing,
  hasDocument,
  hasError,
  onClick,
}) => {
  // Determine icon and styling based on state
  const getIcon = () => {
    if (isProcessing) {
      return <Loader2 className="w-4 h-4 animate-spin" />;
    }
    if (hasError) {
      return <AlertCircle className="w-4 h-4" />;
    }
    if (hasDocument) {
      return (
        <div className="relative">
          <Sparkles className="w-4 h-4" />
          <Check className="w-2 h-2 absolute -bottom-0.5 -right-0.5 text-emerald-400" />
        </div>
      );
    }
    return <Sparkles className="w-4 h-4" />;
  };

  const getBackgroundClass = () => {
    if (hasError) return 'bg-red-500/20 text-red-400';
    if (isActive || isProcessing || hasDocument) return 'bg-purple-500/20 text-purple-400';
    return 'hover:bg-white/5 text-white/60';
  };

  return (
    <button
      onClick={onClick}
      className={`p-2 rounded-lg transition-colors ${getBackgroundClass()}`}
      title={
        isProcessing ? 'Cleansing page...' :
        hasDocument ? 'View cleansed content' :
        hasError ? 'Cleanse failed - click to retry' :
        'Cleanse page - Extract clean content'
      }
      disabled={isProcessing}
    >
      {getIcon()}
    </button>
  );
});

CleanseButton.displayName = 'CleanseButton';

export default CleanseButton;

