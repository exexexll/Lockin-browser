/**
 * ProcessingView - Loading/progress view during cleanse
 */

import React, { memo } from 'react';
import { Loader2, Camera, FileText, Sparkles, Check } from 'lucide-react';
import { CleanseStage } from './useCleanse';

interface ProcessingViewProps {
  stage: CleanseStage;
  progress: number;
  message: string;
  onCancel: () => void;
}

const STAGES = [
  { id: 'capturing', label: 'Capturing page', icon: Camera },
  { id: 'extracting', label: 'Extracting content', icon: FileText },
  { id: 'restructuring', label: 'Organizing with AI', icon: Sparkles },
];

const ProcessingView: React.FC<ProcessingViewProps> = memo(({
  stage,
  progress,
  message,
  onCancel,
}) => {
  const currentStageIndex = STAGES.findIndex(s => s.id === stage);

  return (
    <div className="flex flex-col items-center justify-center h-full px-8">
      {/* Progress circle */}
      <div className="relative w-32 h-32 mb-8">
        <svg className="w-full h-full transform -rotate-90">
          {/* Background circle */}
          <circle
            cx="64"
            cy="64"
            r="56"
            fill="none"
            stroke="rgba(255,255,255,0.1)"
            strokeWidth="8"
          />
          {/* Progress circle */}
          <circle
            cx="64"
            cy="64"
            r="56"
            fill="none"
            stroke="url(#progressGradient)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={`${progress * 3.52} 352`}
            className="transition-all duration-300"
          />
          <defs>
            <linearGradient id="progressGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#a855f7" />
              <stop offset="100%" stopColor="#6366f1" />
            </linearGradient>
          </defs>
        </svg>
        
        {/* Center content */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <Loader2 className="w-8 h-8 text-purple-400 animate-spin mb-1" />
          <span className="text-2xl font-bold text-white">{progress}%</span>
        </div>
      </div>

      {/* Stage message */}
      <p className="text-white/80 text-lg mb-8">{message}</p>

      {/* Stage indicators */}
      <div className="flex flex-col gap-3 w-full max-w-xs mb-8">
        {STAGES.map((s, index) => {
          const Icon = s.icon;
          const isComplete = index < currentStageIndex;
          const isCurrent = index === currentStageIndex;
          const isPending = index > currentStageIndex;

          return (
            <div
              key={s.id}
              className={`flex items-center gap-3 px-4 py-2 rounded-lg transition-all ${
                isCurrent ? 'bg-purple-500/20 border border-purple-500/30' :
                isComplete ? 'bg-emerald-500/10' :
                'bg-white/5'
              }`}
            >
              <div className={`w-6 h-6 rounded-full flex items-center justify-center ${
                isComplete ? 'bg-emerald-500' :
                isCurrent ? 'bg-purple-500' :
                'bg-white/10'
              }`}>
                {isComplete ? (
                  <Check className="w-3.5 h-3.5 text-white" />
                ) : isCurrent ? (
                  <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
                ) : (
                  <Icon className="w-3.5 h-3.5 text-white/40" />
                )}
              </div>
              <span className={`text-sm ${
                isComplete ? 'text-emerald-400' :
                isCurrent ? 'text-purple-400' :
                'text-white/40'
              }`}>
                {s.label}
              </span>
            </div>
          );
        })}
      </div>

      {/* Cancel button */}
      <button
        onClick={onCancel}
        className="px-4 py-2 text-sm text-white/60 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
      >
        Cancel
      </button>
    </div>
  );
});

ProcessingView.displayName = 'ProcessingView';

export default ProcessingView;

