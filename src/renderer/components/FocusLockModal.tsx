import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Shield,
  Lock,
  Unlock,
  Check,
  AlertTriangle,
  Monitor,
  Loader2,
  Smartphone,
  Globe,
  Plus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

interface RunningApp {
  name: string;
  bundleId: string;
  icon?: string;
  isAllowed: boolean;
}

interface MobileApp {
  name: string;
  scheme: string;
  bundleId: string;
  category: string;
  icon?: string;
}

interface FocusLockModalProps {
  isOpen: boolean;
  onClose: () => void;
  sessionId?: string;
  sessionGoal?: string; // Used for AI-based domain checking
  onActivate: (allowedApps: string[], mobileSettings?: MobileFocusSettings) => void;
}

interface MobileFocusSettings {
  enabled: boolean;
  allowedDomains: string[];
  allowedApps: string[];
  sessionGoal?: string; // For AI-based checking on mobile
}

const FocusLockModal: React.FC<FocusLockModalProps> = ({
  isOpen,
  onClose,
  sessionId,
  sessionGoal,
  onActivate,
}) => {
  const [runningApps, setRunningApps] = useState<RunningApp[]>([]);
  const [selectedApps, setSelectedApps] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [step, setStep] = useState<'permission' | 'select' | 'mobile'>('permission');
  const [error, setError] = useState<string | null>(null);
  
  // Mobile focus lock settings
  const [enableMobileLock, setEnableMobileLock] = useState(true);
  const [allowedDomains, setAllowedDomains] = useState<string[]>([]);
  const [newDomain, setNewDomain] = useState('');
  
  // Mobile apps from connected devices
  const [mobileApps, setMobileApps] = useState<MobileApp[]>([]);
  const [selectedMobileApps, setSelectedMobileApps] = useState<Set<string>>(new Set());
  const [loadingMobileApps, setLoadingMobileApps] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setStep('permission');
      setSelectedApps(new Set());
      setError(null);
      setEnableMobileLock(true);
      setAllowedDomains([]);
      setNewDomain('');
      setSelectedMobileApps(new Set());
      loadRunningApps();
      loadMobileApps();
    }
  }, [isOpen]);

  // Load mobile apps from connected devices
  const loadMobileApps = async () => {
    setLoadingMobileApps(true);
    try {
      const apps = await window.lockin?.getMobileInstalledApps?.();
      setMobileApps(apps || []);
    } catch (err) {
      console.error('Failed to load mobile apps:', err);
    } finally {
      setLoadingMobileApps(false);
    }
  };

  // Refresh mobile apps
  const refreshMobileApps = async () => {
    setLoadingMobileApps(true);
    try {
      await window.lockin?.requestMobileAppsRefresh?.();
      // Wait a moment for mobile to respond
      setTimeout(async () => {
        const apps = await window.lockin?.getMobileInstalledApps?.();
        setMobileApps(apps || []);
        setLoadingMobileApps(false);
      }, 2000);
    } catch (err) {
      console.error('Failed to refresh mobile apps:', err);
      setLoadingMobileApps(false);
    }
  };

  const toggleMobileApp = (bundleId: string) => {
    setSelectedMobileApps(prev => {
      const next = new Set(prev);
      if (next.has(bundleId)) {
        next.delete(bundleId);
      } else {
        next.add(bundleId);
      }
      return next;
    });
  };

  // Group mobile apps by category
  const groupedMobileApps = mobileApps.reduce((acc, app) => {
    if (!acc[app.category]) {
      acc[app.category] = [];
    }
    acc[app.category].push(app);
    return acc;
  }, {} as Record<string, MobileApp[]>);

  // Listen for mobile apps updates
  useEffect(() => {
    const unsubscribe = window.lockin?.onMobileAppsUpdated?.((apps: MobileApp[]) => {
      setMobileApps(apps);
    });
    return () => unsubscribe?.();
  }, []);

  // Handle escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    
    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const loadRunningApps = async () => {
    setLoading(true);
    setError(null);
    let isMounted = true;
    
    try {
      const apps = await window.lockin.focusLockGetRunningApps?.();
      if (isMounted) {
        setRunningApps(apps || []);
      }
    } catch (err) {
      console.error('Failed to get running apps:', err);
      if (isMounted) {
        setError('Failed to load running apps. Please try again.');
      }
    } finally {
      if (isMounted) {
        setLoading(false);
      }
    }
    
    return () => { isMounted = false; };
  };

  const toggleApp = (bundleId: string) => {
    setSelectedApps(prev => {
      const next = new Set(prev);
      if (next.has(bundleId)) {
        next.delete(bundleId);
      } else {
        next.add(bundleId);
      }
      return next;
    });
  };

  const addDomain = () => {
    if (newDomain.trim() && !allowedDomains.includes(newDomain.trim())) {
      // Clean domain input (remove protocol if present)
      let domain = newDomain.trim().toLowerCase();
      domain = domain.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      if (!allowedDomains.includes(domain)) {
        setAllowedDomains([...allowedDomains, domain]);
      }
      setNewDomain('');
    }
  };

  const removeDomain = (domain: string) => {
    setAllowedDomains(allowedDomains.filter(d => d !== domain));
  };

  const handleActivate = async () => {
    setActivating(true);
    setError(null);
    
    try {
      const allowedDesktopApps = Array.from(selectedApps);
      const allowedMobileAppIds = Array.from(selectedMobileApps);
      
      // Generate a focus lock ID if no session
      const focusLockId = sessionId || `focus_lock_${Date.now()}`;
      
      // Activate desktop focus lock
      const result = await window.lockin.focusLockActivate?.({
        sessionId: focusLockId,
        allowedApps: allowedDesktopApps,
      });
      
      if (result === false) {
        setError('Failed to activate Focus Lock. Please try again.');
        setActivating(false);
        return;
      }
      
      // Send focus lock to mobile if enabled
      const mobileSettings: MobileFocusSettings | undefined = enableMobileLock ? {
        enabled: true,
        allowedDomains,
        allowedApps: allowedMobileAppIds,
        sessionGoal, // Pass session goal for AI-based checking
      } : undefined;

      if (enableMobileLock) {
        await window.lockin.sendFocusLockToMobile?.({
          enabled: true,
          allowedUrls: [], // AI will handle URL checking
          allowedDomains,
          allowedApps: allowedMobileAppIds,
          sessionId: focusLockId,
          strictMode: true, // Always strict
          durationMinutes: null, // No duration - manual only
          sessionGoal, // For AI-based checking
        });
      }
      
      onActivate(allowedDesktopApps, mobileSettings);
      onClose();
    } catch (err) {
      console.error('Failed to activate Focus Lock:', err);
      setError('An unexpected error occurred. Please try again.');
    } finally {
      setActivating(false);
    }
  };

  if (!isOpen) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="focus-lock-title"
      aria-describedby="focus-lock-description"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.9, y: 20 }}
        className="w-full max-w-lg rounded-2xl overflow-hidden"
        style={{
          background: 'linear-gradient(135deg, rgba(26, 26, 46, 0.98) 0%, rgba(16, 16, 32, 0.98) 100%)',
          border: '1px solid rgba(99, 102, 241, 0.3)',
          boxShadow: '0 25px 100px -20px rgba(99, 102, 241, 0.4)',
        }}
      >
        {/* Header */}
        <div className="relative p-6 pb-4 border-b border-white/10">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-red-500/20 to-orange-500/20 border border-red-500/30 flex items-center justify-center">
              <Shield className="w-7 h-7 text-red-400" />
            </div>
            <div>
              <h2 id="focus-lock-title" className="text-xl font-bold text-white">Focus Lock</h2>
              <p id="focus-lock-description" className="text-sm text-white/50">Block distractions on desktop & mobile</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 hover:bg-white/10 rounded-lg transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5 text-white/60" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          <AnimatePresence mode="wait">
            {step === 'permission' ? (
              <motion.div
                key="permission"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
                className="space-y-6"
              >
                {/* Warning */}
                <div className="p-4 bg-amber-500/10 border border-amber-500/20 rounded-xl">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-400 mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="text-sm text-amber-200 font-medium">Important Notice</p>
                      <p className="text-sm text-amber-200/70 mt-1">
                        Focus Lock will block distractions on your desktop and synced mobile devices.
                        Turn it off manually when you're done focusing.
                      </p>
                    </div>
                  </div>
                </div>

                {/* What happens */}
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-white/70">What happens when enabled:</h3>
                  <div className="space-y-2">
                    {[
                      { icon: Monitor, text: 'All other desktop windows will be hidden' },
                      { icon: Smartphone, text: 'Your iPhone browser will block non-work sites' },
                      { icon: Sparkles, text: 'AI will automatically allow work-related sites' },
                      { icon: Unlock, text: 'Turn off manually from desktop or mobile' },
                    ].map((item, i) => (
                      <div key={i} className="flex items-center gap-3 p-3 bg-white/5 rounded-lg">
                        <item.icon className="w-4 h-4 text-indigo-400" />
                        <span className="text-sm text-white/70">{item.text}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-3 pt-2">
                  <button
                    onClick={onClose}
                    className="flex-1 px-4 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => setStep('select')}
                    className="flex-1 px-4 py-3 bg-gradient-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 text-white font-medium rounded-xl transition-all flex items-center justify-center gap-2"
                  >
                    Continue
                    <Lock className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            ) : step === 'select' ? (
              <motion.div
                key="select"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-4"
              >
                {/* Instructions */}
                <div className="p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-xl">
                  <p className="text-sm text-indigo-200">
                    Select any desktop apps you want to keep accessible (optional).
                  </p>
                </div>

                {/* Error message */}
                {error && (
                  <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                    <p className="text-sm text-red-300">{error}</p>
                  </div>
                )}

                {/* App list */}
                <div className="max-h-[200px] overflow-y-auto space-y-2 pr-2">
                  {loading ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
                    </div>
                  ) : runningApps.length === 0 ? (
                    <div className="text-center py-8">
                      <Monitor className="w-10 h-10 text-white/20 mx-auto mb-2" />
                      <p className="text-sm text-white/40">No other apps running</p>
                    </div>
                  ) : (
                    runningApps.map((app) => (
                      <button
                        key={app.bundleId}
                        onClick={() => toggleApp(app.bundleId)}
                        className={`w-full flex items-center gap-3 p-3 rounded-xl transition-all ${
                          selectedApps.has(app.bundleId)
                            ? 'bg-indigo-500/20 border border-indigo-500/30'
                            : 'bg-white/5 border border-transparent hover:bg-white/10'
                        }`}
                      >
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold ${
                          selectedApps.has(app.bundleId)
                            ? 'bg-indigo-500/30 text-indigo-300'
                            : 'bg-white/10 text-white/50'
                        }`}>
                          {app.name.charAt(0).toUpperCase()}
                        </div>
                        <span className={`flex-1 text-left text-sm ${
                          selectedApps.has(app.bundleId) ? 'text-white' : 'text-white/70'
                        }`}>
                          {app.name}
                        </span>
                        <div className={`w-5 h-5 rounded border-2 flex items-center justify-center ${
                          selectedApps.has(app.bundleId)
                            ? 'bg-indigo-500 border-indigo-500'
                            : 'border-white/30'
                        }`}>
                          {selectedApps.has(app.bundleId) && (
                            <Check className="w-3 h-3 text-white" />
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>

                {/* Actions */}
                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setStep('permission')}
                    className="px-4 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl transition-colors"
                  >
                    Back
                  </button>
                  {mobileApps.length > 0 ? (
                  <button
                    onClick={() => setStep('mobile')}
                    className="flex-1 px-4 py-3 bg-gradient-to-r from-indigo-500 to-purple-500 hover:from-indigo-600 hover:to-purple-600 text-white font-medium rounded-xl transition-all flex items-center justify-center gap-2"
                  >
                    Configure Mobile
                    <Smartphone className="w-4 h-4" />
                  </button>
                  ) : (
                    <button
                      onClick={handleActivate}
                      disabled={activating}
                      className="flex-1 px-4 py-3 bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 text-white font-medium rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {activating ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Activating...
                        </>
                      ) : (
                        <>
                          <Shield className="w-4 h-4" />
                          Activate Focus Lock
                        </>
                      )}
                    </button>
                  )}
                </div>
                {mobileApps.length === 0 && (
                  <p className="text-xs text-white/40 text-center mt-2">
                    No mobile device connected. Focus Lock will only affect your desktop.
                  </p>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="mobile"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-4 max-h-[60vh] overflow-y-auto pr-2"
              >
                {/* Mobile Lock Toggle */}
                <div 
                  className={`p-4 rounded-xl border cursor-pointer transition-all ${
                    enableMobileLock 
                      ? 'bg-cyan-500/10 border-cyan-500/30' 
                      : 'bg-white/5 border-white/10'
                  }`}
                  onClick={() => setEnableMobileLock(!enableMobileLock)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Smartphone className={`w-5 h-5 ${enableMobileLock ? 'text-cyan-400' : 'text-white/40'}`} />
                      <div>
                        <p className={`text-sm font-medium ${enableMobileLock ? 'text-white' : 'text-white/60'}`}>
                          Lock iPhone Browser
                        </p>
                        <p className="text-xs text-white/40">Sync focus mode to your phone</p>
                      </div>
                    </div>
                    <div className={`w-12 h-6 rounded-full p-1 transition-colors ${
                      enableMobileLock ? 'bg-cyan-500' : 'bg-white/20'
                    }`}>
                      <div className={`w-4 h-4 rounded-full bg-white transition-transform ${
                        enableMobileLock ? 'translate-x-6' : 'translate-x-0'
                      }`} />
                    </div>
                  </div>
                </div>

                {enableMobileLock && (
                  <>
                    {/* AI-based checking info */}
                    <div className="p-3 bg-purple-500/10 border border-purple-500/20 rounded-xl">
                      <div className="flex items-start gap-2">
                        <Sparkles className="w-4 h-4 text-purple-400 mt-0.5 flex-shrink-0" />
                        <div>
                          <p className="text-xs text-purple-200 font-medium">AI-Powered Blocking</p>
                          <p className="text-xs text-purple-200/70 mt-0.5">
                            Sites are automatically checked for relevance to your focus.
                            Add manual exceptions below if needed.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Mobile Apps Selection */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-white/60 flex items-center gap-2">
                          <Smartphone className="w-3 h-3" />
                          Allowed Mobile Apps ({selectedMobileApps.size} selected)
                        </label>
                        <button
                          onClick={refreshMobileApps}
                          disabled={loadingMobileApps}
                          className="p-1 hover:bg-white/10 rounded transition-colors"
                          title="Refresh apps list"
                        >
                          <RefreshCw className={`w-3 h-3 text-white/40 ${loadingMobileApps ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                      
                      {loadingMobileApps ? (
                        <div className="flex items-center justify-center py-4">
                          <Loader2 className="w-5 h-5 text-cyan-400 animate-spin" />
                        </div>
                      ) : mobileApps.length === 0 ? (
                        <div className="p-3 bg-white/5 rounded-xl text-center">
                          <p className="text-xs text-white/40">No mobile device connected</p>
                          <p className="text-xs text-white/30 mt-1">Open Lockin on your phone to sync apps</p>
                        </div>
                      ) : (
                        <div className="max-h-32 overflow-y-auto space-y-1">
                          {Object.entries(groupedMobileApps).map(([category, apps]) => (
                            <div key={category}>
                              <p className="text-xs text-white/40 px-1 py-1">{category}</p>
                              <div className="flex flex-wrap gap-1.5">
                                {apps.map((app) => (
                                  <button
                                    key={app.bundleId}
                                    onClick={() => toggleMobileApp(app.bundleId)}
                                    className={`px-2 py-1 rounded-lg text-xs transition-all ${
                                      selectedMobileApps.has(app.bundleId)
                                        ? 'bg-cyan-500/30 text-cyan-300 border border-cyan-500/50'
                                        : 'bg-white/5 text-white/60 hover:bg-white/10 border border-transparent'
                                    }`}
                                  >
                                    {app.name}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Domain Exceptions */}
                    <div className="space-y-2">
                      <label className="text-xs font-medium text-white/60 flex items-center gap-2">
                        <Globe className="w-3 h-3" />
                        Domain Exceptions (always allowed)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={newDomain}
                          onChange={(e) => setNewDomain(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && addDomain()}
                          placeholder="e.g., notion.so, docs.google.com"
                          className="flex-1 px-3 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-white placeholder-white/30 focus:outline-none focus:border-cyan-500/50"
                        />
                        <button
                          onClick={addDomain}
                          className="px-3 py-2 bg-cyan-500/20 border border-cyan-500/30 rounded-lg hover:bg-cyan-500/30 transition-colors"
                        >
                          <Plus className="w-4 h-4 text-cyan-400" />
                        </button>
                      </div>
                      {allowedDomains.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {allowedDomains.map((domain) => (
                            <div
                              key={domain}
                              className="flex items-center gap-1 px-2 py-1 bg-cyan-500/20 border border-cyan-500/30 rounded-lg text-xs text-cyan-300"
                            >
                              <Globe className="w-3 h-3" />
                              {domain}
                              <button
                                onClick={() => removeDomain(domain)}
                                className="ml-1 hover:text-red-400 transition-colors"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* Error message */}
                {error && (
                  <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                    <p className="text-sm text-red-300">{error}</p>
                  </div>
                )}

                {/* Actions */}
                <div className="flex gap-3 pt-2 sticky bottom-0 bg-gradient-to-t from-[#101020] via-[#101020] to-transparent pb-1 pt-4">
                  <button
                    onClick={() => setStep('select')}
                    className="px-4 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl transition-colors"
                  >
                    Back
                  </button>
                  <button
                    onClick={handleActivate}
                    disabled={activating}
                    className="flex-1 px-4 py-3 bg-gradient-to-r from-red-500 to-orange-500 hover:from-red-600 hover:to-orange-600 disabled:opacity-50 text-white font-medium rounded-xl transition-all flex items-center justify-center gap-2"
                  >
                    {activating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Activating...
                      </>
                    ) : (
                      <>
                        <Shield className="w-4 h-4" />
                        Activate Focus Lock
                      </>
                    )}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </motion.div>
  );
};

export default FocusLockModal;
