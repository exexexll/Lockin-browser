import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, 
  History, 
  Search, 
  Trash2, 
  Calendar,
  Clock,
  Globe,
  ExternalLink,
  BarChart3,
  Layers,
  ChevronDown,
  ChevronRight,
  Activity
} from 'lucide-react';

interface HistoryItem {
  id: number;
  url: string;
  title: string;
  favicon?: string;
  visited_at: string;
  visit_count: number;
}

interface GroupedHistoryItem {
  date_group?: string;
  time_group?: string;
  domain?: string;
  page_count: number;
  unique_domains?: number;
  domains?: string;
  titles?: string;
  last_visit?: string;
  visit_count?: number;
}

type ViewMode = 'timeline' | 'grouped' | 'domains';

interface HistoryModalProps {
  onClose: () => void;
  onNavigate: (url: string) => void;
}

const HistoryModal: React.FC<HistoryModalProps> = ({ onClose, onNavigate }) => {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [groupedHistory, setGroupedHistory] = useState<GroupedHistoryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>('timeline');
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  useEffect(() => {
    loadHistory();
  }, [viewMode]);

  const loadHistory = async () => {
    setLoading(true);
    try {
      if (viewMode === 'timeline') {
        const data = await window.lockin.getHistory({ limit: 500 });
        setHistory(data || []);
      } else if (viewMode === 'grouped') {
        const data = await (window.lockin as any).getGroupedHistory?.({ limit: 50, groupBy: 'hour' });
        setGroupedHistory(data || []);
      } else if (viewMode === 'domains') {
        const data = await (window.lockin as any).getGroupedHistory?.({ limit: 50, groupBy: 'domain' });
        setGroupedHistory(data || []);
      }
    } catch (error) {
      console.error('Failed to load history:', error);
    }
    setLoading(false);
  };

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
  };

  const handleDelete = async (id: number) => {
    await window.lockin.deleteHistoryItem(id);
    setHistory(prev => prev.filter(item => item.id !== id));
  };

  const handleClearAll = async () => {
    if (confirm('Are you sure you want to clear all browsing history?')) {
      await window.lockin.clearHistory();
      setHistory([]);
    }
  };

  const filteredHistory = useMemo(() => {
    if (!searchQuery) return history;
    const query = searchQuery.toLowerCase();
    return history.filter(item => 
      item.title?.toLowerCase().includes(query) || 
      item.url.toLowerCase().includes(query)
    );
  }, [history, searchQuery]);

  // Group history by date for timeline view
  const groupedHistoryByDate = useMemo(() => {
    const groups: { [key: string]: HistoryItem[] } = {};
    
    for (const item of filteredHistory) {
      const date = new Date(item.visited_at);
      const today = new Date();
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      
      let key: string;
      if (date.toDateString() === today.toDateString()) {
        key = 'Today';
      } else if (date.toDateString() === yesterday.toDateString()) {
        key = 'Yesterday';
      } else {
        key = date.toLocaleDateString('en-US', { 
          weekday: 'long', 
          month: 'long', 
          day: 'numeric' 
        });
      }
      
      if (!groups[key]) {
        groups[key] = [];
      }
      groups[key].push(item);
    }
    
    return groups;
  }, [filteredHistory]);

  const formatTimeGroup = (timeStr: string): string => {
    if (!timeStr) return 'Unknown time';
    try {
      const date = new Date(timeStr);
      const today = new Date();
      const isToday = date.toDateString() === today.toDateString();
      
      if (isToday) {
        return `Today at ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}`;
      }
      
      return date.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return timeStr;
    }
  };

  const formatTime = (dateStr: string): string => {
    return new Date(dateStr).toLocaleTimeString('en-US', { 
      hour: 'numeric', 
      minute: '2-digit',
      hour12: true 
    });
  };

  const getDomain = (url: string): string => {
    try {
      return new URL(url).hostname.replace('www.', '');
    } catch {
      return url;
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-3xl h-[600px] glass-heavy rounded-2xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-white/5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/20 flex items-center justify-center">
              <History className="w-5 h-5 text-indigo-400" />
            </div>
            <div>
              <h2 className="text-lg font-display font-semibold text-white">History</h2>
              <p className="text-sm text-white/50">
                {viewMode === 'timeline' ? `${filteredHistory.length} pages visited` : 
                 viewMode === 'grouped' ? `${groupedHistory.length} time groups` :
                 `${groupedHistory.length} domains`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleClearAll}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 text-sm transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              Clear All
            </button>
            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-white/5 transition-colors"
            >
              <X className="w-5 h-5 text-white/60" />
            </button>
          </div>
        </div>

        {/* View Mode Tabs */}
        <div className="flex items-center gap-2 px-4 pt-4">
          <button
            onClick={() => setViewMode('timeline')}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all ${
              viewMode === 'timeline' 
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30' 
                : 'bg-white/5 text-white/60 hover:bg-white/10'
            }`}
          >
            <Clock className="w-4 h-4" />
            Timeline
          </button>
          <button
            onClick={() => setViewMode('grouped')}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all ${
              viewMode === 'grouped' 
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30' 
                : 'bg-white/5 text-white/60 hover:bg-white/10'
            }`}
          >
            <Layers className="w-4 h-4" />
            By Time
          </button>
          <button
            onClick={() => setViewMode('domains')}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-all ${
              viewMode === 'domains' 
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30' 
                : 'bg-white/5 text-white/60 hover:bg-white/10'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            By Domain
          </button>
        </div>

        {/* Search */}
        <div className="p-4 border-b border-white/5">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search history..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white placeholder-white/30 focus:border-indigo-500/50 transition-colors"
            />
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex items-center justify-center h-full">
              <div className="w-8 h-8 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : viewMode === 'timeline' ? (
            // Timeline View
            filteredHistory.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-white/30">
                <History className="w-16 h-16 mb-4 opacity-50" />
                <p className="text-lg font-medium">No history found</p>
                <p className="text-sm mt-1">
                  {searchQuery ? 'Try a different search term' : 'Pages you visit will appear here'}
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {Object.entries(groupedHistoryByDate).map(([date, items]) => (
                  <div key={date}>
                    <div className="flex items-center gap-2 mb-3">
                      <Calendar className="w-4 h-4 text-indigo-400" />
                      <h3 className="text-sm font-medium text-white/60">{date}</h3>
                    </div>
                    <div className="space-y-1">
                      {items.map((item) => (
                        <motion.div
                          key={item.id}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          className="group flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 transition-colors"
                        >
                          <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center flex-shrink-0">
                            {item.favicon ? (
                              <img 
                                src={item.favicon} 
                                alt="" 
                                className="w-4 h-4 rounded"
                                onError={(e) => {
                                  (e.target as HTMLImageElement).style.display = 'none';
                                }}
                              />
                            ) : (
                              <Globe className="w-4 h-4 text-white/40" />
                            )}
                          </div>
                          
                          <button
                            onClick={() => onNavigate(item.url)}
                            className="flex-1 min-w-0 text-left"
                          >
                            <p className="text-sm text-white/90 truncate">
                              {item.title || getDomain(item.url)}
                            </p>
                            <p className="text-xs text-white/40 truncate">{item.url}</p>
                          </button>

                          <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                            <span className="flex items-center gap-1 text-xs text-white/30">
                              <Clock className="w-3 h-3" />
                              {formatTime(item.visited_at)}
                            </span>
                            <button
                              onClick={() => onNavigate(item.url)}
                              className="p-1.5 rounded hover:bg-white/10 transition-colors"
                            >
                              <ExternalLink className="w-4 h-4 text-white/40" />
                            </button>
                            <button
                              onClick={() => handleDelete(item.id)}
                              className="p-1.5 rounded hover:bg-red-500/20 transition-colors"
                            >
                              <Trash2 className="w-4 h-4 text-white/40 hover:text-red-400" />
                            </button>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : viewMode === 'grouped' ? (
            // Grouped by Time View
            groupedHistory.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-white/30">
                <Layers className="w-16 h-16 mb-4 opacity-50" />
                <p className="text-lg font-medium">No browsing sessions found</p>
              </div>
            ) : (
              <div className="space-y-2">
                {groupedHistory.map((group, index) => {
                  const groupKey = group.time_group || `group-${index}`;
                  const isExpanded = expandedGroups.has(groupKey);
                  const domains = group.domains?.split(',').filter(Boolean) || [];
                  
                  return (
                    <motion.div
                      key={groupKey}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="rounded-xl bg-white/5 overflow-hidden"
                    >
                      <button
                        onClick={() => toggleGroup(groupKey)}
                        className="w-full flex items-center gap-3 p-4 hover:bg-white/5 transition-colors"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-white/40" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-white/40" />
                        )}
                        <div className="flex-1 text-left">
                          <p className="text-sm text-white/90">
                            {formatTimeGroup(group.time_group || '')}
                          </p>
                          <p className="text-xs text-white/40 mt-0.5">
                            {group.page_count} pages · {domains.length} sites
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Activity className="w-4 h-4 text-indigo-400" />
                          <span className="text-xs text-indigo-300">{group.page_count} visits</span>
                        </div>
                      </button>
                      
                      <AnimatePresence>
                        {isExpanded && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="border-t border-white/5"
                          >
                            <div className="p-4 space-y-2">
                              {domains.slice(0, 10).map((domain, i) => (
                                <div
                                  key={i}
                                  className="flex items-center gap-2 text-sm text-white/60"
                                >
                                  <Globe className="w-3 h-3 text-white/30" />
                                  <span className="truncate">{domain}</span>
                                </div>
                              ))}
                              {domains.length > 10 && (
                                <p className="text-xs text-white/30">+{domains.length - 10} more</p>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  );
                })}
              </div>
            )
          ) : (
            // Domains View
            groupedHistory.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-white/30">
                <BarChart3 className="w-16 h-16 mb-4 opacity-50" />
                <p className="text-lg font-medium">No domains visited</p>
              </div>
            ) : (
              <div className="space-y-2">
                {groupedHistory.map((group, index) => {
                  const maxVisits = Math.max(...groupedHistory.map(g => g.visit_count || 0));
                  const barWidth = maxVisits > 0 ? ((group.visit_count || 0) / maxVisits) * 100 : 0;
                  
                  return (
                    <motion.div
                      key={group.domain || index}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: index * 0.02 }}
                      className="relative rounded-xl bg-white/5 overflow-hidden p-4"
                    >
                      {/* Background bar */}
                      <div 
                        className="absolute inset-y-0 left-0 bg-indigo-500/10"
                        style={{ width: `${barWidth}%` }}
                      />
                      
                      <div className="relative flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center flex-shrink-0">
                          <Globe className="w-4 h-4 text-indigo-400" />
                        </div>
                        
                        <button
                          onClick={() => onNavigate(`https://${group.domain}`)}
                          className="flex-1 min-w-0 text-left"
                        >
                          <p className="text-sm text-white/90 truncate font-medium">
                            {group.domain}
                          </p>
                          <p className="text-xs text-white/40 truncate">
                            Last visited: {formatTime(group.last_visit || '')}
                          </p>
                        </button>
                        
                        <div className="text-right flex-shrink-0">
                          <p className="text-lg font-bold text-indigo-400">{group.visit_count}</p>
                          <p className="text-xs text-white/40">visits</p>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default HistoryModal;

