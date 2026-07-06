/**
 * Tool Calling Indicator Component
 * 
 * Displays Cursor-style multi-step agentic tool calling indicators
 * Shows active tool calls with status, parameters, and results
 */

import React, { useState, useEffect } from 'react';
import { Loader2, CheckCircle, XCircle, Clock, ChevronDown, ChevronUp } from 'lucide-react';

export interface ToolCallEvent {
  id: string;
  toolName: string;
  parameters: Record<string, any>;
  status: 'pending' | 'running' | 'completed' | 'failed';
  result?: any;
  error?: string;
  timestamp: number;
  stepNumber?: number;
  totalSteps?: number;
  duration?: number;
}

interface ToolCallingIndicatorProps {
  activeToolCalls: ToolCallEvent[];
  className?: string;
}

interface ToolCallItemProps {
  toolCall: ToolCallEvent;
  isExpanded: boolean;
  onToggle: () => void;
}

const ToolCallItem: React.FC<ToolCallItemProps> = ({ toolCall, isExpanded, onToggle }) => {
  const { toolName, status, parameters, result, error, stepNumber, totalSteps, duration } = toolCall;

  const getStatusIcon = () => {
    switch (status) {
      case 'pending':
        return <Clock className="w-3.5 h-3.5 text-gray-400" />;
      case 'running':
        return <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin" />;
      case 'completed':
        return <CheckCircle className="w-3.5 h-3.5 text-green-500" />;
      case 'failed':
        return <XCircle className="w-3.5 h-3.5 text-red-500" />;
      default:
        return <div className="w-3.5 h-3.5 rounded-full bg-gray-400" />;
    }
  };

  const getStatusColor = () => {
    switch (status) {
      case 'pending':
        return 'bg-gray-100/10 text-gray-300 border-gray-500/20';
      case 'running':
        return 'bg-blue-500/10 text-blue-300 border-blue-500/30';
      case 'completed':
        return 'bg-green-500/10 text-green-300 border-green-500/30';
      case 'failed':
        return 'bg-red-500/10 text-red-300 border-red-500/30';
      default:
        return 'bg-gray-100/10 text-gray-300 border-gray-500/20';
    }
  };

  const formatToolName = (name: string): string => {
    // Convert snake_case to Title Case
    return name
      .split('_')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  };

  const formatValue = (value: any, maxLength: number = 100): string => {
    if (value === null || value === undefined) return 'null';
    if (typeof value === 'string') {
      return value.length > maxLength ? value.substring(0, maxLength) + '...' : value;
    }
    if (typeof value === 'object') {
      const str = JSON.stringify(value, null, 2);
      return str.length > maxLength ? str.substring(0, maxLength) + '...' : str;
    }
    return String(value);
  };

  return (
    <div
      className={`border rounded-lg p-2.5 mb-2 cursor-pointer transition-all hover:opacity-80 ${getStatusColor()}`}
      onClick={onToggle}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          {getStatusIcon()}
          <span className="font-medium text-xs truncate">{formatToolName(toolName)}</span>
          {stepNumber && totalSteps && (
            <span className="text-[10px] opacity-75 whitespace-nowrap">
              (Step {stepNumber}/{totalSteps})
            </span>
          )}
          {duration !== undefined && status !== 'running' && (
            <span className="text-[10px] opacity-60 ml-auto whitespace-nowrap">
              {duration}ms
            </span>
          )}
        </div>
        {isExpanded ? (
          <ChevronUp className="w-3.5 h-3.5 opacity-60" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 opacity-60" />
        )}
      </div>

      {isExpanded && (
        <div className="mt-2.5 pt-2.5 border-t border-current border-opacity-20 space-y-2 text-xs">
          {Object.keys(parameters || {}).length > 0 && (
            <div>
              <div className="font-semibold mb-1 text-[10px] uppercase tracking-wide opacity-75">Parameters:</div>
              <pre className="bg-black/20 rounded p-1.5 text-[10px] overflow-x-auto max-h-32 overflow-y-auto">
                {JSON.stringify(parameters, null, 2)}
              </pre>
            </div>
          )}

          {status === 'running' && (
            <div className="flex items-center gap-2 text-[10px]">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Executing...</span>
            </div>
          )}

          {status === 'completed' && result !== undefined && (
            <div>
              <div className="font-semibold mb-1 text-[10px] uppercase tracking-wide opacity-75">Result:</div>
              <pre className="bg-black/20 rounded p-1.5 text-[10px] overflow-x-auto max-h-32 overflow-y-auto">
                {formatValue(result, 500)}
              </pre>
            </div>
          )}

          {status === 'failed' && error && (
            <div>
              <div className="font-semibold mb-1 text-[10px] uppercase tracking-wide text-red-400">Error:</div>
              <div className="bg-red-500/20 rounded p-1.5 text-[10px] text-red-300">
                {error}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const ToolCallingIndicator: React.FC<ToolCallingIndicatorProps> = ({
  activeToolCalls,
  className = '',
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Auto-expand failed tool calls
  useEffect(() => {
    activeToolCalls.forEach(toolCall => {
      if (toolCall.status === 'failed' && !expandedIds.has(toolCall.id)) {
        setExpandedIds(prev => new Set(prev).add(toolCall.id));
      }
    });
  }, [activeToolCalls]);

  if (activeToolCalls.length === 0) {
    return null;
  }

  // Show running and pending first, then completed/failed
  const sortedCalls = [...activeToolCalls].sort((a, b) => {
    const statusOrder = { running: 0, pending: 1, failed: 2, completed: 3 };
    return statusOrder[a.status] - statusOrder[b.status];
  });

  const activeCount = activeToolCalls.filter(tc => tc.status === 'running' || tc.status === 'pending').length;

  return (
    <div className={`tool-calling-indicator ${className}`}>
      <div className="mb-2 flex items-center justify-between">
        <div className="text-[10px] font-semibold text-white/50 uppercase tracking-wide">
          Tool Calls {activeCount > 0 && <span className="text-blue-400">({activeCount} active)</span>}
        </div>
      </div>
      <div className="space-y-1.5">
        {sortedCalls.map(toolCall => (
          <ToolCallItem
            key={toolCall.id}
            toolCall={toolCall}
            isExpanded={expandedIds.has(toolCall.id)}
            onToggle={() => toggleExpand(toolCall.id)}
          />
        ))}
      </div>
    </div>
  );
};

/**
 * Hook to manage tool call events from IPC
 */
export function useToolCallingIndicator() {
  const [activeToolCalls, setActiveToolCalls] = useState<ToolCallEvent[]>([]);

  useEffect(() => {
    if (!window.lockin) return;

    const toolCallMap = new Map<string, ToolCallEvent>();

    const handleToolCallStart = (event: ToolCallEvent) => {
      toolCallMap.set(event.id, {
        ...event,
        timestamp: event.timestamp || Date.now(),
        status: 'pending',
      });
      updateToolCalls();
    };

    const handleToolCallProgress = (event: Partial<ToolCallEvent> & { id: string }) => {
      const existing = toolCallMap.get(event.id);
      if (existing) {
        toolCallMap.set(event.id, {
          ...existing,
          ...event,
          status: event.status || existing.status,
        });
        updateToolCalls();
      }
    };

    const handleToolCallComplete = (event: { id: string; result?: any }) => {
      const existing = toolCallMap.get(event.id);
      if (existing) {
        toolCallMap.set(event.id, {
          ...existing,
          status: 'completed',
          result: event.result,
          duration: Date.now() - existing.timestamp,
        });
        updateToolCalls();
        
        // Remove completed calls after 5 seconds
        setTimeout(() => {
          toolCallMap.delete(event.id);
          updateToolCalls();
        }, 5000);
      }
    };

    const handleToolCallError = (event: { id: string; error: string }) => {
      const existing = toolCallMap.get(event.id);
      if (existing) {
        toolCallMap.set(event.id, {
          ...existing,
          status: 'failed',
          error: event.error,
          duration: Date.now() - existing.timestamp,
        });
        updateToolCalls();
        
        // Keep failed calls for 10 seconds
        setTimeout(() => {
          toolCallMap.delete(event.id);
          updateToolCalls();
        }, 10000);
      }
    };

    const updateToolCalls = () => {
      setActiveToolCalls(Array.from(toolCallMap.values()));
    };

    // Subscribe to events (assuming these are added to window.lockin)
    const cleanupStart = window.lockin.onSidToolCallStart?.(handleToolCallStart) || (() => {});
    const cleanupProgress = window.lockin.onSidToolCallProgress?.(handleToolCallProgress) || (() => {});
    const cleanupComplete = window.lockin.onSidToolCallComplete?.(handleToolCallComplete) || (() => {});
    const cleanupError = window.lockin.onSidToolCallError?.(handleToolCallError) || (() => {});

    return () => {
      cleanupStart();
      cleanupProgress();
      cleanupComplete();
      cleanupError();
    };
  }, []);

  return activeToolCalls;
}
