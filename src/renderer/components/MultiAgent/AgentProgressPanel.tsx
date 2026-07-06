/**
 * Agent Progress Panel
 * 
 * Displays the current state of multi-agent execution including:
 * - Current phase and step
 * - Agent activities (thinking, planning, executing)
 * - Progress indicators
 * - Real-time updates
 */

import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

// ============================================================================
// TYPES
// ============================================================================

export interface AgentStatus {
  id: string;
  name: string;
  state: 'idle' | 'thinking' | 'planning' | 'executing' | 'verifying' | 'complete' | 'error';
  message?: string;
  progress?: number;
  startTime?: number;
  endTime?: number;
}

export interface ExecutionProgress {
  planId: string;
  goal: string;
  status: 'planning' | 'executing' | 'verifying' | 'complete' | 'failed' | 'paused';
  currentPhase: number;
  totalPhases: number;
  currentStep: number;
  totalSteps: number;
  agents: AgentStatus[];
  logs: LogEntry[];
  startTime: number;
  estimatedCompletion?: number;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  level: 'info' | 'warn' | 'error' | 'success' | 'debug';
  agent: string;
  message: string;
  details?: any;
}

interface AgentProgressPanelProps {
  progress: ExecutionProgress | null;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  onPause?: () => void;
  onResume?: () => void;
  onCancel?: () => void;
  theme?: 'light' | 'dark';
}

// ============================================================================
// AGENT STATUS COMPONENT
// ============================================================================

const AgentStatusBadge: React.FC<{ agent: AgentStatus }> = ({ agent }) => {
  const stateColors = {
    idle: 'bg-gray-400',
    thinking: 'bg-blue-500 animate-pulse',
    planning: 'bg-purple-500 animate-pulse',
    executing: 'bg-green-500 animate-pulse',
    verifying: 'bg-yellow-500 animate-pulse',
    complete: 'bg-green-600',
    error: 'bg-red-500',
  };

  const stateIcons = {
    idle: '○',
    thinking: '🧠',
    planning: '📋',
    executing: '⚡',
    verifying: '✓',
    complete: '✅',
    error: '❌',
  };

  const duration = agent.endTime && agent.startTime 
    ? ((agent.endTime - agent.startTime) / 1000).toFixed(1) 
    : agent.startTime 
      ? ((Date.now() - agent.startTime) / 1000).toFixed(1)
      : null;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 border border-white/10"
    >
      <span className={`w-2 h-2 rounded-full ${stateColors[agent.state]}`} />
      <span className="text-sm font-medium text-white/80">{agent.name}</span>
      <span className="text-lg">{stateIcons[agent.state]}</span>
      {agent.message && (
        <span className="text-xs text-white/50 truncate max-w-[150px]">{agent.message}</span>
      )}
      {duration && (
        <span className="text-xs text-white/40 ml-auto">{duration}s</span>
      )}
    </motion.div>
  );
};

// ============================================================================
// PROGRESS BAR COMPONENT
// ============================================================================

const ProgressBar: React.FC<{ 
  current: number; 
  total: number; 
  label: string;
  color?: string;
}> = ({ current, total, label, color = 'bg-blue-500' }) => {
  const percentage = total > 0 ? Math.round((current / total) * 100) : 0;

  return (
    <div className="w-full">
      <div className="flex justify-between text-xs text-white/60 mb-1">
        <span>{label}</span>
        <span>{current} / {total} ({percentage}%)</span>
      </div>
      <div className="h-2 bg-white/10 rounded-full overflow-hidden">
        <motion.div
          className={`h-full ${color} rounded-full`}
          initial={{ width: 0 }}
          animate={{ width: `${percentage}%` }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
        />
      </div>
    </div>
  );
};

// ============================================================================
// THINKING ANIMATION
// ============================================================================

const ThinkingAnimation: React.FC<{ message?: string }> = ({ message }) => {
  const [dots, setDots] = useState('');

  useEffect(() => {
    const interval = setInterval(() => {
      setDots(d => d.length >= 3 ? '' : d + '.');
    }, 400);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex items-center gap-3 p-4 bg-blue-500/10 border border-blue-500/30 rounded-lg">
      <div className="relative">
        <div className="w-8 h-8 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
        <span className="absolute inset-0 flex items-center justify-center text-sm">🧠</span>
      </div>
      <div>
        <div className="text-sm font-medium text-blue-400">
          Thinking{dots}
        </div>
        {message && (
          <div className="text-xs text-white/50 mt-0.5">{message}</div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export const AgentProgressPanel: React.FC<AgentProgressPanelProps> = ({
  progress,
  isCollapsed = false,
  onToggleCollapse,
  onPause,
  onResume,
  onCancel,
  theme = 'dark',
}) => {
  const [showLogs, setShowLogs] = useState(false);

  if (!progress) {
    return null;
  }

  const isActive = ['planning', 'executing', 'verifying'].includes(progress.status);
  const isPaused = progress.status === 'paused';
  const isComplete = progress.status === 'complete';
  const isFailed = progress.status === 'failed';

  const activeAgent = progress.agents.find(a => 
    ['thinking', 'planning', 'executing', 'verifying'].includes(a.state)
  );

  const elapsedTime = ((Date.now() - progress.startTime) / 1000).toFixed(0);
  const estimatedRemaining = progress.estimatedCompletion 
    ? Math.max(0, Math.round((progress.estimatedCompletion - Date.now()) / 1000))
    : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      className={`
        rounded-xl border backdrop-blur-xl
        ${theme === 'dark' 
          ? 'bg-gray-900/90 border-white/10 text-white' 
          : 'bg-white/90 border-gray-200 text-gray-900'
        }
      `}
    >
      {/* Header */}
      <div 
        className="flex items-center justify-between px-4 py-3 border-b border-white/10 cursor-pointer"
        onClick={onToggleCollapse}
      >
        <div className="flex items-center gap-3">
          <div className={`
            w-3 h-3 rounded-full
            ${isActive ? 'bg-green-500 animate-pulse' : ''}
            ${isPaused ? 'bg-yellow-500' : ''}
            ${isComplete ? 'bg-green-600' : ''}
            ${isFailed ? 'bg-red-500' : ''}
          `} />
          <div>
            <div className="font-medium text-sm truncate max-w-[250px]">
              {progress.goal}
            </div>
            <div className="text-xs text-white/50">
              Phase {progress.currentPhase}/{progress.totalPhases} • 
              Step {progress.currentStep}/{progress.totalSteps}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-white/40">{elapsedTime}s</span>
          <motion.span
            animate={{ rotate: isCollapsed ? 0 : 180 }}
            className="text-white/50"
          >
            ▼
          </motion.span>
        </div>
      </div>

      {/* Expanded Content */}
      <AnimatePresence>
        {!isCollapsed && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="p-4 space-y-4">
              {/* Active Agent Status */}
              {activeAgent && (
                <ThinkingAnimation message={activeAgent.message} />
              )}

              {/* Progress Bars */}
              <div className="space-y-3">
                <ProgressBar
                  current={progress.currentPhase}
                  total={progress.totalPhases}
                  label="Phases"
                  color="bg-purple-500"
                />
                <ProgressBar
                  current={progress.currentStep}
                  total={progress.totalSteps}
                  label="Steps"
                  color="bg-blue-500"
                />
              </div>

              {/* Agent Statuses */}
              <div className="space-y-2">
                <div className="text-xs text-white/50 uppercase tracking-wider">Agents</div>
                <div className="grid grid-cols-2 gap-2">
                  {progress.agents.map(agent => (
                    <AgentStatusBadge key={agent.id} agent={agent} />
                  ))}
                </div>
              </div>

              {/* Time Estimate */}
              {estimatedRemaining !== null && estimatedRemaining > 0 && (
                <div className="text-xs text-white/50 text-center">
                  Estimated time remaining: {estimatedRemaining}s
                </div>
              )}

              {/* Control Buttons */}
              {isActive && (
                <div className="flex justify-center gap-2 pt-2">
                  {!isPaused && onPause && (
                    <button
                      onClick={onPause}
                      className="px-4 py-1.5 text-xs bg-yellow-500/20 hover:bg-yellow-500/30 
                               text-yellow-400 rounded-lg transition-colors"
                    >
                      ⏸ Pause
                    </button>
                  )}
                  {isPaused && onResume && (
                    <button
                      onClick={onResume}
                      className="px-4 py-1.5 text-xs bg-green-500/20 hover:bg-green-500/30 
                               text-green-400 rounded-lg transition-colors"
                    >
                      ▶ Resume
                    </button>
                  )}
                  {onCancel && (
                    <button
                      onClick={onCancel}
                      className="px-4 py-1.5 text-xs bg-red-500/20 hover:bg-red-500/30 
                               text-red-400 rounded-lg transition-colors"
                    >
                      ✕ Cancel
                    </button>
                  )}
                </div>
              )}

              {/* Logs Toggle */}
              <button
                onClick={() => setShowLogs(!showLogs)}
                className="w-full text-xs text-white/50 hover:text-white/70 py-2 transition-colors"
              >
                {showLogs ? '▲ Hide Logs' : '▼ Show Logs'} ({progress.logs.length})
              </button>

              {/* Logs Panel */}
              <AnimatePresence>
                {showLogs && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="max-h-48 overflow-y-auto bg-black/30 rounded-lg p-2 space-y-1">
                      {progress.logs.slice(-50).map(log => (
                        <LogEntryRow key={log.id} log={log} />
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Completion Status */}
      {isComplete && (
        <div className="px-4 py-3 bg-green-500/10 border-t border-green-500/30 text-green-400 text-center text-sm">
          ✅ Task completed successfully
        </div>
      )}
      {isFailed && (
        <div className="px-4 py-3 bg-red-500/10 border-t border-red-500/30 text-red-400 text-center text-sm">
          ❌ Task failed
        </div>
      )}
    </motion.div>
  );
};

// ============================================================================
// LOG ENTRY ROW
// ============================================================================

const LogEntryRow: React.FC<{ log: LogEntry }> = ({ log }) => {
  const levelColors = {
    info: 'text-blue-400',
    warn: 'text-yellow-400',
    error: 'text-red-400',
    success: 'text-green-400',
    debug: 'text-gray-400',
  };

  const levelIcons = {
    info: 'ℹ️',
    warn: '⚠️',
    error: '❌',
    success: '✅',
    debug: '🔍',
  };

  const time = new Date(log.timestamp).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div className="flex items-start gap-2 text-xs font-mono">
      <span className="text-white/30 shrink-0">{time}</span>
      <span className="shrink-0">{levelIcons[log.level]}</span>
      <span className="text-white/50 shrink-0">[{log.agent}]</span>
      <span className={levelColors[log.level]}>{log.message}</span>
    </div>
  );
};

// ============================================================================
// EXPORTS
// ============================================================================

export default AgentProgressPanel;
