import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, Clock, Sparkles, Search, ChevronRight, 
  Trash2, RefreshCw, Calendar, Globe, Folder
} from 'lucide-react';

interface ResearchHistoryItem {
  id: string;
  query: string;
  refinedQuery?: string;
  summary: string;
  totalResults: number;
  albumsCreated: string[];
  createdAt: string;
  deviceType: string;
  chatHistory: any[];
}

interface ResearchHistoryPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectResearch: (query: string) => void;
}

const ResearchHistoryPanel: React.FC<ResearchHistoryPanelProps> = ({
  isOpen,
  onClose,
  onSelectResearch,
}) => {
  const [history, setHistory] = useState<ResearchHistoryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedItem, setSelectedItem] = useState<ResearchHistoryItem | null>(null);

  useEffect(() => {
    if (isOpen) {
      loadHistory();
    }
  }, [isOpen]);

  const loadHistory = async () => {
    setLoading(true);
    try {
      const data = await window.lockin?.getResearchHistory?.(50) || [];
      setHistory(data);
    } catch (e) {
      console.error('Failed to load research history:', e);
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };

  const formatFullDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  const filteredHistory = history.filter(item =>
    item.query.toLowerCase().includes(searchQuery.toLowerCase()) ||
    item.summary?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Group by date
  const groupedHistory = filteredHistory.reduce((groups, item) => {
    const date = new Date(item.createdAt);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    let key: string;
    if (date.toDateString() === today.toDateString()) {
      key = 'Today';
    } else if (date.toDateString() === yesterday.toDateString()) {
      key = 'Yesterday';
    } else if (date > new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000)) {
      key = 'This Week';
    } else {
      key = 'Earlier';
    }

    if (!groups[key]) groups[key] = [];
    groups[key].push(item);
    return groups;
  }, {} as Record<string, ResearchHistoryItem[]>);

  if (!isOpen) return null;

  return (
    <AnimatePresence>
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
          transition={{ duration: 0.2 }}
          className="w-full max-w-3xl h-[80vh] bg-[#0d0d12] border border-white/10 rounded-2xl overflow-hidden flex flex-col"
        >
          {/* Header */}
          <div className="flex items-center justify-between p-5 border-b border-white/5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500/20 to-purple-500/20 flex items-center justify-center">
                <Sparkles className="w-5 h-5 text-indigo-400" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-white">Research History</h2>
                <p className="text-xs text-white/40">{history.length} research sessions</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={loadHistory}
                className="p-2 rounded-lg hover:bg-white/5 text-white/40 hover:text-white/60 transition-colors"
                title="Refresh"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                onClick={onClose}
                className="p-2 rounded-lg hover:bg-white/5 text-white/40 hover:text-white/60 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="p-4 border-b border-white/5">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search research history..."
                className="w-full py-3 pl-11 pr-4 bg-white/5 border border-white/10 rounded-xl text-white text-sm placeholder-white/30 focus:outline-none focus:border-indigo-500/50 transition-colors"
              />
            </div>
          </div>

          {/* Content */}
          <div className="flex-1 flex overflow-hidden">
            {/* History list */}
            <div className={`${selectedItem ? 'w-1/2 border-r border-white/5' : 'w-full'} overflow-y-auto transition-all`}>
              {loading ? (
                <div className="flex items-center justify-center h-full">
                  <div className="flex flex-col items-center gap-3">
                    <RefreshCw className="w-6 h-6 text-indigo-400 animate-spin" />
                    <span className="text-sm text-white/40">Loading history...</span>
                  </div>
                </div>
              ) : filteredHistory.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full p-8">
                  <div className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center mb-4">
                    <Clock className="w-8 h-8 text-white/20" />
                  </div>
                  <h3 className="text-white/60 font-medium mb-1">No research history</h3>
                  <p className="text-sm text-white/30 text-center">
                    Type <code className="bg-white/10 px-1.5 py-0.5 rounded text-indigo-300">/</code> in the search box to start researching
                  </p>
                </div>
              ) : (
                <div className="p-4 space-y-6">
                  {Object.entries(groupedHistory).map(([group, items]) => (
                    <div key={group}>
                      <div className="flex items-center gap-2 mb-3 px-1">
                        <Calendar className="w-3.5 h-3.5 text-white/30" />
                        <span className="text-xs font-medium text-white/40 uppercase tracking-wider">{group}</span>
                      </div>
                      <div className="space-y-2">
                        {items.map((item) => (
                          <button
                            key={item.id}
                            onClick={() => setSelectedItem(item)}
                            className={`w-full text-left p-4 rounded-xl border transition-all group ${
                              selectedItem?.id === item.id
                                ? 'bg-indigo-500/10 border-indigo-500/30'
                                : 'bg-white/[0.02] border-white/5 hover:bg-white/[0.04] hover:border-white/10'
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                                selectedItem?.id === item.id ? 'bg-indigo-500/20' : 'bg-white/5'
                              }`}>
                                <Sparkles className={`w-4 h-4 ${
                                  selectedItem?.id === item.id ? 'text-indigo-400' : 'text-white/40'
                                }`} />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-sm text-white/90 font-medium truncate mb-1">
                                  {item.query}
                                </p>
                                <div className="flex items-center gap-3 text-xs text-white/40">
                                  <span className="flex items-center gap-1">
                                    <Globe className="w-3 h-3" />
                                    {item.totalResults} sources
                                  </span>
                                  {item.albumsCreated.length > 0 && (
                                    <span className="flex items-center gap-1">
                                      <Folder className="w-3 h-3" />
                                      {item.albumsCreated.length} albums
                                    </span>
                                  )}
                                  <span>{formatDate(item.createdAt)}</span>
                                </div>
                              </div>
                              <ChevronRight className={`w-4 h-4 flex-shrink-0 transition-colors ${
                                selectedItem?.id === item.id ? 'text-indigo-400' : 'text-white/20 group-hover:text-white/40'
                              }`} />
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Detail panel */}
            <AnimatePresence>
              {selectedItem && (
                <motion.div
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  className="w-1/2 flex flex-col overflow-hidden"
                >
                  <div className="flex-1 overflow-y-auto p-5 space-y-6">
                    {/* Query */}
                    <div>
                      <h3 className="text-lg font-semibold text-white mb-2">{selectedItem.query}</h3>
                      <p className="text-xs text-white/40">{formatFullDate(selectedItem.createdAt)}</p>
                    </div>

                    {/* Summary */}
                    {selectedItem.summary && (
                      <div>
                        <h4 className="text-xs font-medium text-white/40 uppercase tracking-wider mb-2">Summary</h4>
                        <p className="text-sm text-white/70 leading-relaxed">{selectedItem.summary}</p>
                      </div>
                    )}

                    {/* Stats */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="p-3 bg-white/[0.03] rounded-xl border border-white/5">
                        <div className="text-2xl font-light text-white mb-1">{selectedItem.totalResults}</div>
                        <div className="text-xs text-white/40">Sources Found</div>
                      </div>
                      <div className="p-3 bg-white/[0.03] rounded-xl border border-white/5">
                        <div className="text-2xl font-light text-white mb-1">{selectedItem.albumsCreated.length}</div>
                        <div className="text-xs text-white/40">Albums Created</div>
                      </div>
                    </div>

                    {/* Albums created */}
                    {selectedItem.albumsCreated.length > 0 && (
                      <div>
                        <h4 className="text-xs font-medium text-white/40 uppercase tracking-wider mb-2">Albums Created</h4>
                        <div className="space-y-2">
                          {selectedItem.albumsCreated.map((album, i) => (
                            <div key={i} className="flex items-center gap-2 p-2 bg-white/[0.03] rounded-lg">
                              <Folder className="w-4 h-4 text-indigo-400" />
                              <span className="text-sm text-white/70">{album}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Chat history preview */}
                    {selectedItem.chatHistory && selectedItem.chatHistory.length > 0 && (
                      <div>
                        <h4 className="text-xs font-medium text-white/40 uppercase tracking-wider mb-2">Conversation</h4>
                        <div className="space-y-2 max-h-48 overflow-y-auto">
                          {selectedItem.chatHistory.map((msg: any, i: number) => (
                            <div 
                              key={i} 
                              className={`p-2 rounded-lg text-xs ${
                                msg.role === 'user' 
                                  ? 'bg-indigo-500/10 text-indigo-300 ml-8' 
                                  : 'bg-white/[0.03] text-white/60 mr-8'
                              }`}
                            >
                              {msg.content?.substring(0, 150)}
                              {msg.content?.length > 150 && '...'}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="p-4 border-t border-white/5 flex gap-3">
                    <button
                      onClick={() => {
                        onSelectResearch(selectedItem.query);
                        onClose();
                      }}
                      className="flex-1 py-3 px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition-colors flex items-center justify-center gap-2"
                    >
                      <Sparkles className="w-4 h-4" />
                      Research Again
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

export default ResearchHistoryPanel;

