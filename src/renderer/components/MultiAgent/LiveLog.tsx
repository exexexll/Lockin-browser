/**
 * Live Log Component
 * 
 * Real-time log viewer for multi-agent system with:
 * - Auto-scroll
 * - Filtering by level and agent
 * - Search
 * - Copy to clipboard
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

// ============================================================================
// TYPES
// ============================================================================

export interface LogEntry {
  id: string;
  timestamp: number;
  level: 'debug' | 'info' | 'warn' | 'error' | 'success';
  agent: string;
  message: string;
  details?: any;
  category?: string;
}

interface LiveLogProps {
  logs: LogEntry[];
  maxHeight?: number;
  autoScroll?: boolean;
  showTimestamps?: boolean;
  showAgent?: boolean;
  onClear?: () => void;
  className?: string;
}

// ============================================================================
// CONSTANTS
// ============================================================================

const levelConfig = {
  debug: {
    color: 'text-gray-400',
    bg: 'bg-gray-500/10',
    icon: '🔍',
    label: 'DEBUG',
  },
  info: {
    color: 'text-blue-400',
    bg: 'bg-blue-500/10',
    icon: 'ℹ️',
    label: 'INFO',
  },
  warn: {
    color: 'text-yellow-400',
    bg: 'bg-yellow-500/10',
    icon: '⚠️',
    label: 'WARN',
  },
  error: {
    color: 'text-red-400',
    bg: 'bg-red-500/10',
    icon: '❌',
    label: 'ERROR',
  },
  success: {
    color: 'text-green-400',
    bg: 'bg-green-500/10',
    icon: '✅',
    label: 'SUCCESS',
  },
};

const agentColors: Record<string, string> = {
  orchestrator: 'text-purple-400',
  intent_analyzer: 'text-blue-400',
  planner: 'text-cyan-400',
  executor: 'text-green-400',
  verifier: 'text-yellow-400',
  context_manager: 'text-orange-400',
  tool_registry: 'text-pink-400',
  default: 'text-white/60',
};

// ============================================================================
// LOG ROW COMPONENT
// ============================================================================

const LogRow: React.FC<{
  log: LogEntry;
  showTimestamp: boolean;
  showAgent: boolean;
  isNew: boolean;
}> = ({ log, showTimestamp, showAgent, isNew }) => {
  const [showDetails, setShowDetails] = useState(false);
  const config = levelConfig[log.level];
  const agentColor = agentColors[log.agent.toLowerCase()] || agentColors.default;

  const time = new Date(log.timestamp).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  return (
    <motion.div
      initial={isNew ? { opacity: 0, x: -10 } : false}
      animate={{ opacity: 1, x: 0 }}
      className={`
        group px-2 py-1 rounded hover:bg-white/5 font-mono text-xs
        ${isNew ? config.bg : ''}
      `}
    >
      <div className="flex items-start gap-2">
        {/* Timestamp */}
        {showTimestamp && (
          <span className="text-white/30 shrink-0 tabular-nums">{time}</span>
        )}

        {/* Level Icon */}
        <span className="shrink-0">{config.icon}</span>

        {/* Level Label */}
        <span className={`shrink-0 w-14 ${config.color} font-semibold`}>
          [{config.label}]
        </span>

        {/* Agent */}
        {showAgent && (
          <span className={`shrink-0 ${agentColor}`}>
            [{log.agent}]
          </span>
        )}

        {/* Message */}
        <span className="text-white/80 break-all flex-1">
          {log.message}
        </span>

        {/* Details Toggle */}
        {log.details && (
          <button
            onClick={() => setShowDetails(!showDetails)}
            className="shrink-0 text-white/30 hover:text-white/60 opacity-0 group-hover:opacity-100 transition-opacity"
          >
            {showDetails ? '▼' : '▶'}
          </button>
        )}
      </div>

      {/* Details Panel */}
      <AnimatePresence>
        {showDetails && log.details && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <pre className="mt-1 ml-6 p-2 bg-black/30 rounded text-white/50 text-[10px] overflow-x-auto">
              {JSON.stringify(log.details, null, 2)}
            </pre>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export const LiveLog: React.FC<LiveLogProps> = ({
  logs,
  maxHeight = 400,
  autoScroll = true,
  showTimestamps = true,
  showAgent = true,
  onClear,
  className = '',
}) => {
  const [filter, setFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [isPaused, setIsPaused] = useState(false);
  const [newLogIds, setNewLogIds] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const prevLogCountRef = useRef(logs.length);

  // Mark new logs
  useEffect(() => {
    if (logs.length > prevLogCountRef.current) {
      const newIds = new Set(
        logs.slice(prevLogCountRef.current).map(l => l.id)
      );
      setNewLogIds(newIds);
      
      // Clear "new" status after animation
      setTimeout(() => setNewLogIds(new Set()), 1000);
    }
    prevLogCountRef.current = logs.length;
  }, [logs.length]);

  // Auto-scroll
  useEffect(() => {
    if (autoScroll && !isPaused && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs, autoScroll, isPaused]);

  // Filter logs
  const filteredLogs = logs.filter(log => {
    // Level filter
    if (filter !== 'all' && log.level !== filter) return false;
    
    // Search filter
    if (search) {
      const searchLower = search.toLowerCase();
      return (
        log.message.toLowerCase().includes(searchLower) ||
        log.agent.toLowerCase().includes(searchLower) ||
        log.category?.toLowerCase().includes(searchLower)
      );
    }
    
    return true;
  });

  // Copy to clipboard
  const copyLogs = useCallback(() => {
    const text = filteredLogs.map(log => {
      const time = new Date(log.timestamp).toISOString();
      return `[${time}] [${log.level.toUpperCase()}] [${log.agent}] ${log.message}`;
    }).join('\n');
    
    navigator.clipboard.writeText(text);
  }, [filteredLogs]);

  // Stats
  const levelCounts = logs.reduce((acc, log) => {
    acc[log.level] = (acc[log.level] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div className={`flex flex-col bg-gray-900/80 rounded-lg border border-white/10 ${className}`}>
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-white/80">Live Log</span>
          <span className="text-xs text-white/40">({filteredLogs.length} entries)</span>
          
          {/* Level Stats */}
          <div className="flex items-center gap-1 ml-2">
            {Object.entries(levelCounts).map(([level, count]) => {
              const config = levelConfig[level as keyof typeof levelConfig];
              return (
                <span 
                  key={level}
                  className={`text-[10px] px-1.5 py-0.5 rounded ${config.bg} ${config.color}`}
                >
                  {count}
                </span>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Auto-scroll toggle */}
          <button
            onClick={() => setIsPaused(!isPaused)}
            className={`text-xs px-2 py-1 rounded transition-colors ${
              isPaused ? 'bg-yellow-500/20 text-yellow-400' : 'bg-white/10 text-white/60'
            }`}
          >
            {isPaused ? '⏸ Paused' : '▶ Live'}
          </button>

          {/* Copy button */}
          <button
            onClick={copyLogs}
            className="text-xs px-2 py-1 rounded bg-white/10 text-white/60 hover:text-white/80 transition-colors"
          >
            📋 Copy
          </button>

          {/* Clear button */}
          {onClear && (
            <button
              onClick={onClear}
              className="text-xs px-2 py-1 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors"
            >
              🗑 Clear
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-white/10">
        {/* Level filter */}
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="text-xs bg-white/10 text-white/80 rounded px-2 py-1 border border-white/10 focus:outline-none focus:border-blue-500/50"
        >
          <option value="all">All Levels</option>
          <option value="debug">Debug</option>
          <option value="info">Info</option>
          <option value="warn">Warning</option>
          <option value="error">Error</option>
          <option value="success">Success</option>
        </select>

        {/* Search */}
        <div className="relative flex-1">
          <input
            type="text"
            placeholder="Search logs..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full text-xs bg-white/10 text-white/80 rounded px-3 py-1 pl-7 border border-white/10 focus:outline-none focus:border-blue-500/50"
          />
          <span className="absolute left-2 top-1/2 -translate-y-1/2 text-white/30 text-xs">🔍</span>
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Log Content */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-2 space-y-0.5"
        style={{ maxHeight }}
        onScroll={(e) => {
          const target = e.target as HTMLDivElement;
          const isAtBottom = target.scrollHeight - target.scrollTop <= target.clientHeight + 50;
          if (isAtBottom && isPaused) {
            setIsPaused(false);
          }
        }}
      >
        {filteredLogs.length === 0 ? (
          <div className="text-center text-white/30 py-8 text-sm">
            {logs.length === 0 ? 'No logs yet' : 'No matching logs'}
          </div>
        ) : (
          filteredLogs.map(log => (
            <LogRow
              key={log.id}
              log={log}
              showTimestamp={showTimestamps}
              showAgent={showAgent}
              isNew={newLogIds.has(log.id)}
            />
          ))
        )}
      </div>

      {/* Scroll to bottom indicator */}
      {isPaused && (
        <button
          onClick={() => {
            setIsPaused(false);
            if (scrollRef.current) {
              scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
            }
          }}
          className="sticky bottom-0 w-full py-1 text-xs text-center bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 transition-colors"
        >
          ↓ New logs available - Click to scroll down
        </button>
      )}
    </div>
  );
};

// ============================================================================
// COMPACT LOG VIEW (for sidebar)
// ============================================================================

export const CompactLog: React.FC<{
  logs: LogEntry[];
  maxItems?: number;
}> = ({ logs, maxItems = 5 }) => {
  const recentLogs = logs.slice(-maxItems);

  return (
    <div className="space-y-1">
      {recentLogs.map(log => {
        const config = levelConfig[log.level];
        return (
          <div key={log.id} className="flex items-start gap-1 text-[10px] font-mono">
            <span>{config.icon}</span>
            <span className={`${config.color} truncate`}>{log.message}</span>
          </div>
        );
      })}
    </div>
  );
};

// ============================================================================
// EXPORTS
// ============================================================================

export default LiveLog;
