import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Target,
  FileText,
  Upload,
  Sparkles,
  AlertCircle,
  File,
  Trash2,
  Settings,
  Home,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface SessionSettings {
  showWelcomePageDuringSession: boolean;
}

interface SessionModalProps {
  onClose: () => void;
  onStart: (goal: string, context: string, files: string[], settings: SessionSettings) => void;
  accentColor?: string;
}

const SessionModal: React.FC<SessionModalProps> = ({ onClose, onStart, accentColor = '#6366f1' }) => {
  // Helper to create color variants
  const getColorWithOpacity = (opacity: number) => {
    const hex = accentColor.replace('#', '');
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${opacity})`;
  };
  const [goal, setGoal] = useState('');
  const [context, setContext] = useState('');
  const [files, setFiles] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState<SessionSettings>({
    showWelcomePageDuringSession: true,
  });

  // Load saved settings
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const savedSettings = localStorage.getItem('lockin-session-settings');
        if (savedSettings) {
          setSettings(prev => ({ ...prev, ...JSON.parse(savedSettings) }));
        }
      } catch (e) {
        console.error('Failed to load session settings:', e);
      }
    };
    loadSettings();
  }, []);

  // Save settings when they change
  const updateSettings = useCallback((updates: Partial<SessionSettings>) => {
    setSettings(prev => {
      const newSettings = { ...prev, ...updates };
    localStorage.setItem('lockin-session-settings', JSON.stringify(newSettings));
      return newSettings;
    });
  }, []);

  const handleFileUpload = async () => {
    try {
      const selectedFiles = await window.lockin.openFileDialog();
      if (selectedFiles.length > 0) {
        setFiles(prev => [...prev, ...selectedFiles]);
      }
    } catch (err) {
      console.error('File upload error:', err);
    }
  };

  const removeFile = useCallback((index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
  }, []);

  const handleStart = useCallback(() => {
    if (!goal.trim()) {
      setError('Please describe what you are working on');
      return;
    }
    onStart(goal.trim(), context.trim(), files, settings);
  }, [goal, context, files, settings, onStart]);

  const getFileName = (path: string): string => {
    return path.split('/').pop() || path.split('\\').pop() || path;
  };

  // Hide mini player when modal is open to prevent it from blocking the modal
  useEffect(() => {
    let wasVisibleRef = { current: false };
    let mounted = true;
    
    const hideMiniPlayer = async () => {
      try {
        const isVisible = await window.lockin?.miniPlayerIsVisible?.();
        if (mounted && isVisible) {
          wasVisibleRef.current = true;
          await window.lockin?.miniPlayerHide?.();
        }
      } catch (e) {
        console.error('[SessionModal] Failed to hide mini player:', e);
      }
    };
    
    hideMiniPlayer();
    
    // Restore mini player when modal closes
    return () => {
      mounted = false;
      if (wasVisibleRef.current) {
        window.lockin?.miniPlayerShow?.().catch(() => {});
      }
    };
  }, []);
  
  // Keyboard shortcut to start session
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handleStart();
      }
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleStart, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-xl glass-heavy rounded-2xl overflow-hidden" style={{ animation: 'modalEnter 250ms ease-out forwards' }}>
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-white/5">
          <div className="flex items-center gap-3">
            <div 
              className="w-10 h-10 rounded-xl flex items-center justify-center"
              style={{ backgroundColor: getColorWithOpacity(0.2) }}
            >
              <Target className="w-5 h-5" style={{ color: accentColor }} />
            </div>
            <div>
              <h2 className="text-lg font-display font-semibold text-white">
                Start Focus Session
              </h2>
              <p className="text-sm text-white/50">
                Define your task and let AI help you stay focused
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5 text-white/60" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto">
          {/* Goal input */}
          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-white/70 mb-2">
              <Sparkles className="w-4 h-4" style={{ color: accentColor }} />
              What are you working on?
            </label>
            <input
              type="text"
              value={goal}
              onChange={(e) => {
                setGoal(e.target.value);
                setError('');
              }}
              placeholder="e.g., Completing the quarterly report, Learning React hooks..."
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder-white/30 focus:bg-white/[0.07] transition-all"
              style={{ 
                borderColor: goal ? getColorWithOpacity(0.5) : undefined,
              }}
              autoFocus
            />
            {error && (
              <div className="flex items-center gap-2 mt-2 text-sm text-red-400">
                <AlertCircle className="w-4 h-4" />
                {error}
              </div>
            )}
          </div>

          {/* Context input */}
          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-white/70 mb-2">
              <FileText className="w-4 h-4" style={{ color: accentColor }} />
              Additional context (optional)
            </label>
            <textarea
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="Add any details that might help the AI understand your task better..."
              rows={3}
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder-white/30 focus:bg-white/[0.07] transition-all resize-none"
              style={{ 
                borderColor: context ? getColorWithOpacity(0.5) : undefined,
              }}
            />
          </div>

          {/* File upload */}
          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-white/70 mb-2">
              <Upload className="w-4 h-4" style={{ color: accentColor }} />
              Reference files (optional)
            </label>
            <button
              onClick={handleFileUpload}
              className="w-full p-4 rounded-xl border-2 border-dashed border-white/10 hover:bg-white/[0.02] transition-all flex items-center justify-center gap-2 text-white/40 hover:text-white/60"
              style={{ 
                ['--hover-border' as string]: getColorWithOpacity(0.3),
              }}
              onMouseEnter={(e) => e.currentTarget.style.borderColor = getColorWithOpacity(0.3)}
              onMouseLeave={(e) => e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'}
            >
              <Upload className="w-5 h-5" />
              <span className="text-sm">Click to upload documents or images</span>
            </button>

            {/* Uploaded files */}
            {files.length > 0 && (
              <div className="mt-3 space-y-2">
                {files.map((file, index) => (
                  <div
                    key={index}
                    className="flex items-center justify-between p-2 px-3 rounded-lg bg-white/5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <File className="w-4 h-4 flex-shrink-0" style={{ color: accentColor }} />
                      <span className="text-sm text-white/70 truncate">
                        {getFileName(file)}
                      </span>
                    </div>
                    <button
                      onClick={() => removeFile(index)}
                      className="p-1 rounded hover:bg-white/10 transition-colors"
                    >
                      <Trash2 className="w-4 h-4 text-white/40 hover:text-red-400" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Session Settings */}
          <div className="border-t border-white/5 pt-5">
            <button
              type="button"
              onClick={() => setShowSettings(!showSettings)}
              className="flex items-center justify-between w-full text-left"
            >
              <div className="flex items-center gap-2 text-sm font-medium text-white/70">
                <Settings className="w-4 h-4" style={{ color: accentColor }} />
                Session Settings
              </div>
              {showSettings ? (
                <ChevronUp className="w-4 h-4 text-white/40" />
              ) : (
                <ChevronDown className="w-4 h-4 text-white/40" />
              )}
            </button>
            
            {showSettings && (
              <div className="mt-4 space-y-3">
                {/* Welcome Page Toggle */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.02] border border-white/5">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center">
                      <Home className="w-4 h-4 text-white/50" />
                    </div>
                    <div>
                      <p className="text-sm text-white/80">Welcome Page</p>
                      <p className="text-xs text-white/40">Show default page on new tabs</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateSettings({ showWelcomePageDuringSession: !settings.showWelcomePageDuringSession })}
                    className="relative w-11 h-6 rounded-full transition-colors"
                    style={{ 
                      backgroundColor: settings.showWelcomePageDuringSession ? accentColor : 'rgba(255,255,255,0.1)'
                    }}
                  >
                    <div className={`absolute top-1 w-4 h-4 rounded-full bg-white transition-all ${
                      settings.showWelcomePageDuringSession ? 'left-6' : 'left-1'
                    }`} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-5 border-t border-white/5 bg-black/20">
          <span className="text-xs text-white/30">
            ⌘+Enter to start
          </span>
          <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-white/60 hover:text-white hover:bg-white/5 transition-colors"
          >
            Cancel
          </button>
            <button
            onClick={handleStart}
              className="px-6 py-2.5 rounded-xl text-white font-medium shadow-lg transition-all hover:scale-[1.02] active:scale-[0.98] flex items-center gap-2"
              style={{ 
                background: accentColor,
                boxShadow: `0 10px 15px -3px ${getColorWithOpacity(0.25)}, 0 4px 6px -4px ${getColorWithOpacity(0.25)}`
              }}
              onMouseEnter={(e) => e.currentTarget.style.boxShadow = `0 10px 15px -3px ${getColorWithOpacity(0.4)}, 0 4px 6px -4px ${getColorWithOpacity(0.4)}`}
              onMouseLeave={(e) => e.currentTarget.style.boxShadow = `0 10px 15px -3px ${getColorWithOpacity(0.25)}, 0 4px 6px -4px ${getColorWithOpacity(0.25)}`}
          >
            <Target className="w-4 h-4" />
            Start Session
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SessionModal;
