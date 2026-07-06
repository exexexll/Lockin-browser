/**
 * Step Timeline Component
 * 
 * Visual timeline showing all steps in the execution plan
 * with status indicators and expandable details.
 */

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

// ============================================================================
// TYPES
// ============================================================================

export interface TimelineStep {
  id: string;
  phaseIndex: number;
  stepIndex: number;
  action: string;
  description: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  startTime?: number;
  endTime?: number;
  result?: any;
  error?: string;
  toolUsed?: string;
  userMessage?: string;
}

export interface TimelinePhase {
  id: string;
  index: number;
  name: string;
  description: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  steps: TimelineStep[];
}

interface StepTimelineProps {
  phases: TimelinePhase[];
  currentPhaseIndex: number;
  currentStepIndex: number;
  compact?: boolean;
  onStepClick?: (step: TimelineStep) => void;
}

// ============================================================================
// STATUS HELPERS
// ============================================================================

const statusConfig = {
  pending: {
    color: 'bg-gray-500/30 border-gray-500/50',
    icon: '○',
    textColor: 'text-gray-400',
    lineColor: 'bg-gray-500/30',
  },
  running: {
    color: 'bg-blue-500/30 border-blue-500 animate-pulse',
    icon: '◉',
    textColor: 'text-blue-400',
    lineColor: 'bg-blue-500/50',
  },
  completed: {
    color: 'bg-green-500/30 border-green-500',
    icon: '✓',
    textColor: 'text-green-400',
    lineColor: 'bg-green-500/50',
  },
  failed: {
    color: 'bg-red-500/30 border-red-500',
    icon: '✕',
    textColor: 'text-red-400',
    lineColor: 'bg-red-500/50',
  },
  skipped: {
    color: 'bg-yellow-500/30 border-yellow-500/50',
    icon: '⊘',
    textColor: 'text-yellow-400',
    lineColor: 'bg-yellow-500/30',
  },
};

// ============================================================================
// STEP ITEM COMPONENT
// ============================================================================

const StepItem: React.FC<{
  step: TimelineStep;
  isLast: boolean;
  isCurrent: boolean;
  compact?: boolean;
  onClick?: () => void;
}> = ({ step, isLast, isCurrent, compact = false, onClick }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const config = statusConfig[step.status];

  const duration = step.endTime && step.startTime
    ? ((step.endTime - step.startTime) / 1000).toFixed(2)
    : null;

  return (
    <div className="relative">
      {/* Connector Line */}
      {!isLast && (
        <div 
          className={`absolute left-[11px] top-6 w-0.5 h-full ${config.lineColor}`}
        />
      )}

      <div 
        className={`
          flex items-start gap-3 p-2 rounded-lg transition-colors cursor-pointer
          ${isCurrent ? 'bg-blue-500/10' : 'hover:bg-white/5'}
        `}
        onClick={() => {
          if (!compact) setIsExpanded(!isExpanded);
          onClick?.();
        }}
      >
        {/* Status Dot */}
        <div className={`
          w-6 h-6 rounded-full border-2 flex items-center justify-center text-xs shrink-0
          ${config.color}
        `}>
          <span className={config.textColor}>{config.icon}</span>
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className={`font-medium text-sm ${config.textColor}`}>
              {step.action}
            </span>
            {step.toolUsed && (
              <span className="text-xs px-1.5 py-0.5 bg-white/10 rounded text-white/50">
                {step.toolUsed}
              </span>
            )}
            {duration && (
              <span className="text-xs text-white/40 ml-auto">
                {duration}s
              </span>
            )}
          </div>

          {!compact && (
            <p className="text-xs text-white/50 mt-0.5 truncate">
              {step.description}
            </p>
          )}

          {/* User Message */}
          {step.userMessage && step.status === 'running' && (
            <motion.div
              initial={{ opacity: 0, y: -5 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-2 text-xs text-blue-300 bg-blue-500/10 px-2 py-1 rounded"
            >
              💬 {step.userMessage}
            </motion.div>
          )}

          {/* Error Message */}
          {step.error && (
            <motion.div
              initial={{ opacity: 0, y: -5 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-2 text-xs text-red-300 bg-red-500/10 px-2 py-1 rounded"
            >
              ⚠️ {step.error}
            </motion.div>
          )}

          {/* Expanded Details */}
          <AnimatePresence>
            {isExpanded && step.result && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <div className="mt-2 p-2 bg-black/30 rounded text-xs font-mono text-white/60 max-h-32 overflow-auto">
                  <pre>{JSON.stringify(step.result, null, 2)}</pre>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// PHASE SECTION COMPONENT
// ============================================================================

const PhaseSection: React.FC<{
  phase: TimelinePhase;
  isCurrent: boolean;
  currentStepIndex: number;
  compact?: boolean;
  onStepClick?: (step: TimelineStep) => void;
}> = ({ phase, isCurrent, currentStepIndex, compact, onStepClick }) => {
  const [isCollapsed, setIsCollapsed] = useState(!isCurrent && phase.status !== 'running');
  const config = statusConfig[phase.status];

  const completedSteps = phase.steps.filter(s => s.status === 'completed').length;
  const totalSteps = phase.steps.length;

  return (
    <div className="mb-4">
      {/* Phase Header */}
      <div 
        className={`
          flex items-center gap-2 p-2 rounded-lg cursor-pointer transition-colors
          ${isCurrent ? 'bg-purple-500/10 border border-purple-500/30' : 'hover:bg-white/5'}
        `}
        onClick={() => setIsCollapsed(!isCollapsed)}
      >
        <div className={`
          w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm
          ${config.color}
        `}>
          {phase.index + 1}
        </div>

        <div className="flex-1">
          <div className="flex items-center gap-2">
            <span className={`font-medium ${config.textColor}`}>
              {phase.name}
            </span>
            <span className="text-xs text-white/40">
              {completedSteps}/{totalSteps} steps
            </span>
          </div>
          {!compact && (
            <p className="text-xs text-white/50">{phase.description}</p>
          )}
        </div>

        <motion.span
          animate={{ rotate: isCollapsed ? 0 : 180 }}
          className="text-white/50"
        >
          ▼
        </motion.span>
      </div>

      {/* Steps */}
      <AnimatePresence>
        {!isCollapsed && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="ml-4 mt-2 space-y-1">
              {phase.steps.map((step, idx) => (
                <StepItem
                  key={step.id}
                  step={step}
                  isLast={idx === phase.steps.length - 1}
                  isCurrent={isCurrent && step.stepIndex === currentStepIndex}
                  compact={compact}
                  onClick={() => onStepClick?.(step)}
                />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export const StepTimeline: React.FC<StepTimelineProps> = ({
  phases,
  currentPhaseIndex,
  currentStepIndex,
  compact = false,
  onStepClick,
}) => {
  // Summary stats
  const totalSteps = phases.reduce((sum, p) => sum + p.steps.length, 0);
  const completedSteps = phases.reduce(
    (sum, p) => sum + p.steps.filter(s => s.status === 'completed').length, 
    0
  );
  const failedSteps = phases.reduce(
    (sum, p) => sum + p.steps.filter(s => s.status === 'failed').length,
    0
  );

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="flex items-center justify-between text-xs text-white/50 px-2">
        <span>{phases.length} phases • {totalSteps} steps</span>
        <span>
          <span className="text-green-400">{completedSteps} done</span>
          {failedSteps > 0 && (
            <span className="text-red-400 ml-2">{failedSteps} failed</span>
          )}
        </span>
      </div>

      {/* Progress Bar */}
      <div className="h-1 bg-white/10 rounded-full overflow-hidden">
        <motion.div
          className="h-full bg-gradient-to-r from-purple-500 to-blue-500"
          initial={{ width: 0 }}
          animate={{ width: `${(completedSteps / totalSteps) * 100}%` }}
          transition={{ duration: 0.5 }}
        />
      </div>

      {/* Phases */}
      <div className="space-y-2">
        {phases.map((phase, idx) => (
          <PhaseSection
            key={phase.id}
            phase={phase}
            isCurrent={idx === currentPhaseIndex}
            currentStepIndex={currentStepIndex}
            compact={compact}
            onStepClick={onStepClick}
          />
        ))}
      </div>
    </div>
  );
};

// ============================================================================
// MINI TIMELINE (for collapsed view)
// ============================================================================

export const MiniTimeline: React.FC<{
  phases: TimelinePhase[];
  currentPhaseIndex: number;
}> = ({ phases, currentPhaseIndex }) => {
  return (
    <div className="flex items-center gap-1">
      {phases.map((phase, idx) => {
        const config = statusConfig[phase.status];
        const isCurrent = idx === currentPhaseIndex;

        return (
          <React.Fragment key={phase.id}>
            <motion.div
              className={`
                w-6 h-6 rounded-full flex items-center justify-center text-xs
                ${config.color}
                ${isCurrent ? 'ring-2 ring-blue-400 ring-offset-2 ring-offset-gray-900' : ''}
              `}
              animate={isCurrent ? { scale: [1, 1.1, 1] } : {}}
              transition={{ repeat: Infinity, duration: 2 }}
            >
              <span className={config.textColor}>{idx + 1}</span>
            </motion.div>
            {idx < phases.length - 1 && (
              <div className={`w-8 h-0.5 ${config.lineColor}`} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

// ============================================================================
// EXPORTS
// ============================================================================

export default StepTimeline;
