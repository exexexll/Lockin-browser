import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  X, 
  Target, 
  Clock, 
  CheckCircle,
  Globe,
  AlertTriangle,
  Loader2,
  Sparkles,
  TrendingUp,
  Award,
  Lightbulb,
  Zap,
  Brain,
} from 'lucide-react';

interface SessionDetailsData {
  id: string;
  goal: string;
  context: string;
  startedAt: Date;
  endedAt: Date | null;
  summary: string | null;
  focusScore: number | null;
  totalPages: number;
  focusedPages: number;
  distractions: number;
  keyInsights: string[];
  improvements: string[];
  visits: {
    id: number;
    url: string;
    title: string;
    visitedAt: Date;
    isFocused: boolean;
    duration: number;
  }[];
  distractionsList: {
    id: number;
    url: string;
    reason: string;
    detectedAt: Date;
  }[];
  topDomains: {
    domain: string;
    visits: number;
    focused: number;
  }[];
}

interface SessionDetailsProps {
  sessionId: string;
  onClose: () => void;
}

const SessionDetails: React.FC<SessionDetailsProps> = ({ sessionId, onClose }) => {
  const [session, setSession] = useState<SessionDetailsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSession();
  }, [sessionId]);

  const loadSession = async () => {
    setLoading(true);
    const data = await window.lockin.getSessionDetails(sessionId);
    setSession(data);
    setLoading(false);
  };

  const formatDuration = (start: Date, end: Date | null): string => {
    const endTime = end ? new Date(end).getTime() : Date.now();
    const diffMs = endTime - new Date(start).getTime();
    const mins = Math.floor(diffMs / 60000);
    const hours = Math.floor(mins / 60);
    if (hours > 0) return `${hours}h ${mins % 60}m`;
    return `${mins}m`;
  };

  const getScoreColor = (score: number): string => {
    if (score >= 80) return 'text-green-400';
    if (score >= 60) return 'text-yellow-400';
    return 'text-red-400';
  };

  const getDomain = (url: string): string => {
    try { return new URL(url).hostname.replace('www.', ''); } 
    catch { return url; }
  };

  if (loading) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
      >
        <Loader2 className="w-8 h-8 text-white/60 animate-spin" />
      </motion.div>
    );
  }

  if (!session) return null;

  const focusScore = session.focusScore || 
    (session.totalPages > 0 
      ? Math.round((session.focusedPages / session.totalPages) * 100)
      : 100);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="w-full max-w-md bg-[#0f0f14] rounded-xl border border-white/10 overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Target className="w-5 h-5 text-indigo-400" />
            <h2 className="font-medium text-white">Session Review</h2>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-white/10 rounded">
            <X className="w-4 h-4 text-white/60" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 max-h-[70vh] overflow-y-auto space-y-4">
          {/* Goal */}
          <div>
            <p className="text-xs text-white/40 mb-1">Goal</p>
            <p className="text-white font-medium">{session.goal}</p>
          </div>

          {/* Stats Row */}
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 bg-white/5 rounded-lg text-center">
              <p className={`text-2xl font-bold ${getScoreColor(focusScore)}`}>{focusScore}%</p>
              <p className="text-xs text-white/40">Focus</p>
            </div>
            <div className="p-3 bg-white/5 rounded-lg text-center">
              <p className="text-2xl font-bold text-white">{formatDuration(session.startedAt, session.endedAt)}</p>
              <p className="text-xs text-white/40">Duration</p>
            </div>
            <div className="p-3 bg-white/5 rounded-lg text-center">
              <p className="text-2xl font-bold text-white">{session.totalPages}</p>
              <p className="text-xs text-white/40">Pages</p>
            </div>
          </div>

          {/* Focus Bar */}
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-white/40">Focus Breakdown</span>
              <span className="text-green-400">{session.focusedPages} focused</span>
            </div>
            <div className="h-2 bg-white/10 rounded-full overflow-hidden">
              <div 
                className="h-full bg-gradient-to-r from-green-500 to-emerald-400 rounded-full transition-all"
                style={{ width: `${session.totalPages > 0 ? (session.focusedPages / session.totalPages) * 100 : 100}%` }}
              />
            </div>
            {session.distractions > 0 && (
              <p className="text-xs text-red-400 mt-1">{session.distractions} distraction{session.distractions !== 1 ? 's' : ''} blocked</p>
            )}
          </div>

          {/* AI-Generated Summary */}
          {session.summary && (
            <div className="p-4 bg-gradient-to-br from-indigo-500/15 to-purple-500/10 border border-indigo-500/20 rounded-xl">
              <div className="flex items-center gap-2 mb-2">
                <div className="p-1.5 bg-indigo-500/20 rounded-lg">
                  <Brain className="w-4 h-4 text-indigo-400" />
                </div>
                <span className="text-xs font-medium text-indigo-300">AI Session Analysis</span>
              </div>
              <p className="text-sm text-white/90 leading-relaxed">{session.summary}</p>
            </div>
          )}

          {/* Key Sites */}
          {session.topDomains && session.topDomains.length > 0 && (
            <div>
              <p className="text-xs text-white/40 mb-2">Top Sites</p>
              <div className="space-y-1">
                {session.topDomains.slice(0, 5).map(d => (
                  <div key={d.domain} className="flex items-center gap-2 p-2 bg-white/5 rounded-lg">
                    <Globe className="w-3.5 h-3.5 text-white/40" />
                    <span className="text-xs text-white/70 flex-1 truncate">{d.domain}</span>
                    <span className="text-xs text-white/40">{d.visits}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Key Insights - AI Generated */}
          {session.keyInsights && session.keyInsights.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Sparkles className="w-3.5 h-3.5 text-yellow-400" />
                <p className="text-xs font-medium text-white/60">Key Insights</p>
              </div>
              <div className="space-y-2">
                {session.keyInsights.slice(0, 4).map((insight, i) => {
                  // Check if insight has emoji prefix
                  const hasEmoji = /^[💡🎯⚡✨🔥📈]/.test(insight);
                  const isProductivityTip = insight.includes('💡');
                  
                  return (
                    <motion.div 
                      key={i} 
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: i * 0.1 }}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg ${
                        isProductivityTip 
                          ? 'bg-gradient-to-r from-amber-500/10 to-orange-500/5 border border-amber-500/20' 
                          : 'bg-white/[0.04] border border-white/5'
                      }`}
                    >
                      {!hasEmoji && (
                        <div className="p-1 bg-green-500/20 rounded">
                          <Zap className="w-3 h-3 text-green-400" />
                        </div>
                      )}
                      <span className="text-xs text-white/80 leading-relaxed">{insight}</span>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Achievement Badge */}
          {focusScore >= 80 && (
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="flex items-center gap-3 p-3 bg-gradient-to-r from-yellow-500/10 to-amber-500/5 border border-yellow-500/20 rounded-xl"
            >
              <div className="p-2 bg-yellow-500/20 rounded-xl">
                <Award className="w-5 h-5 text-yellow-400" />
              </div>
              <div>
                <p className="text-sm font-medium text-yellow-300">
                  {focusScore >= 95 ? '🏆 Focus Champion!' : 
                   focusScore >= 90 ? '⭐ Deep Work Master' : 
                   '✨ Great Focus Session'}
                </p>
                <p className="text-xs text-white/50">
                  {focusScore >= 95 ? 'Outstanding concentration maintained throughout' :
                   focusScore >= 90 ? 'Excellent focus with minimal distractions' :
                   'Solid session with good focus habits'}
                </p>
              </div>
            </motion.div>
          )}

          {/* Improvements - AI Generated */}
          {session.improvements && session.improvements.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <Lightbulb className="w-3.5 h-3.5 text-blue-400" />
                <p className="text-xs font-medium text-white/60">Tips for Next Time</p>
              </div>
              <div className="space-y-2">
                {session.improvements.slice(0, 3).map((imp, i) => {
                  const isNextSessionTip = imp.includes('🎯');
                  
                  return (
                    <motion.div 
                      key={i}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.3 + i * 0.1 }}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg ${
                        isNextSessionTip
                          ? 'bg-gradient-to-r from-blue-500/10 to-cyan-500/5 border border-blue-500/20'
                          : 'bg-amber-500/10 border border-amber-500/10'
                      }`}
                    >
                      {!isNextSessionTip && (
                        <div className="p-1 bg-amber-500/20 rounded">
                          <TrendingUp className="w-3 h-3 text-amber-400" />
                        </div>
                      )}
                      <span className="text-xs text-white/80 leading-relaxed">{imp}</span>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-white/5">
          <p className="text-[10px] text-white/30 text-center">
            {new Date(session.startedAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
            {' • '}
            {new Date(session.startedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
};

export default SessionDetails;
