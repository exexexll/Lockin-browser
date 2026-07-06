import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Plus,
  Settings,
  Power,
  Trash2,
  Code,
  ChevronRight,
  ArrowLeft,
  Sparkles,
  AlertCircle,
  Globe,
  Package,
  Search,
  Download,
  ExternalLink,
  Star,
  Users,
  Loader2,
  FolderOpen,
  Zap,
  RefreshCw,
  Shield,
  Check,
  AlertTriangle,
} from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

// Built-in extension interface
interface BuiltInExtension {
  id: string;
  name: string;
  description: string;
  version: string;
  icon: string;
  author: string;
  type: 'builtin' | 'user';
  enabled: boolean;
  config: Record<string, any>;
}

// Chrome extension interface
interface ChromeExtension {
  id: string;
  webStoreId?: string;
  name: string;
  version: string;
  description: string;
  author: string;
  iconPath?: string;
  iconBase64?: string;
  manifestVersion: 2 | 3;
  source: 'webstore' | 'local' | 'url';
  installedAt: string;
  updatedAt: string;
  localPath: string;
  enabled: boolean;
  loaded: boolean;
  quickToggle: boolean;
  permissions: string[];
  hostPermissions: string[];
  permissionsGranted: boolean;
  webStoreUrl?: string;
  rating?: number;
  userCount?: string;
  hasPopup: boolean;
  hasOptions: boolean;
  hasBackground: boolean;
  hasContentScripts: boolean;
}

interface WebStoreExtension {
  id: string;
  name: string;
  description: string;
  version: string;
  author: string;
  iconUrl: string;
  rating: number;
  ratingCount: number;
  userCount: string;
  userCountNumber: number;
  category: string;
  categorySlug: string;
  lastUpdated?: string;
  webStoreUrl: string;
}

interface WebStoreCategory {
  name: string;
  slug: string;
}

interface InstallProgress {
  phase: 'downloading' | 'extracting' | 'verifying' | 'complete' | 'error';
  progress: number;
  message: string;
}

interface ExtensionPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

type MainTab = 'builtin' | 'chrome';
type ChromeView = 'installed' | 'webstore' | 'details';

const ExtensionPanel: React.FC<ExtensionPanelProps> = ({ isOpen, onClose }) => {
  const { accentColor } = useTheme();
  
  // Main tab state
  const [mainTab, setMainTab] = useState<MainTab>('chrome');
  
  // Built-in extension state
  const [builtInExtensions, setBuiltInExtensions] = useState<BuiltInExtension[]>([]);
  const [selectedBuiltIn, setSelectedBuiltIn] = useState<BuiltInExtension | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [builtInLoading, setBuiltInLoading] = useState(false);
  
  // New extension form
  const [newExtName, setNewExtName] = useState('');
  const [newExtDesc, setNewExtDesc] = useState('');
  const [newExtCode, setNewExtCode] = useState('');
  const [newExtPatterns, setNewExtPatterns] = useState('*://*/*');

  // Chrome extension state
  const [chromeView, setChromeView] = useState<ChromeView>('installed');
  const [chromeExtensions, setChromeExtensions] = useState<ChromeExtension[]>([]);
  const [selectedChrome, setSelectedChrome] = useState<ChromeExtension | null>(null);
  const [popularExtensions, setPopularExtensions] = useState<WebStoreExtension[]>([]);
  const [searchResults, setSearchResults] = useState<WebStoreExtension[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [categories, setCategories] = useState<WebStoreCategory[]>([]);
  const [chromeLoading, setChromeLoading] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [installProgress, setInstallProgress] = useState<Record<string, InstallProgress>>({});
  
  // Permission dialog
  const [pendingPermissionExt, setPendingPermissionExt] = useState<{
    extension: ChromeExtension;
    permissions: string[];
    descriptions: Array<{ permission: string; description: string }>;
  } | null>(null);

  // ==================== BUILT-IN EXTENSION HANDLERS ====================
  
  const loadBuiltInExtensions = useCallback(async () => {
    try {
      setBuiltInLoading(true);
      const exts = await window.lockin.getExtensions?.();
      setBuiltInExtensions(exts || []);
    } catch (error) {
      console.error('Failed to load built-in extensions:', error);
    } finally {
      setBuiltInLoading(false);
    }
  }, []);

  const handleBuiltInToggle = async (id: string) => {
    try {
      await window.lockin.toggleExtension?.(id);
      const exts = await window.lockin.getExtensions?.();
      setBuiltInExtensions(exts || []);
      
      if (selectedBuiltIn?.id === id) {
        const updated = exts?.find((e: BuiltInExtension) => e.id === id);
        if (updated) setSelectedBuiltIn(updated);
      }
    } catch (error) {
      console.error('Failed to toggle extension:', error);
    }
  };

  const handleBuiltInDelete = async (id: string) => {
    if (!confirm('Delete this extension?')) return;
    try {
      await window.lockin.deleteExtension?.(id);
      setSelectedBuiltIn(null);
      loadBuiltInExtensions();
    } catch (error) {
      console.error('Failed to delete extension:', error);
    }
  };

  const handleAddExtension = async () => {
    if (!newExtName.trim() || !newExtCode.trim()) return;
    
    try {
      await window.lockin.addUserExtension?.({
        name: newExtName,
        description: newExtDesc,
        code: newExtCode,
        matchPatterns: newExtPatterns.split('\n').filter(p => p.trim()),
      });
      
      setNewExtName('');
      setNewExtDesc('');
      setNewExtCode('');
      setNewExtPatterns('*://*/*');
      setShowAddModal(false);
      loadBuiltInExtensions();
    } catch (error) {
      console.error('Failed to add extension:', error);
    }
  };

  const handleConfigChange = async (key: string, value: any) => {
    if (!selectedBuiltIn) return;
    
    const newConfig = { ...selectedBuiltIn.config, [key]: value };
    try {
      await window.lockin.updateExtensionConfig?.(selectedBuiltIn.id, newConfig);
      setSelectedBuiltIn({ ...selectedBuiltIn, config: newConfig });
      setBuiltInExtensions(prev => prev.map(ext => 
        ext.id === selectedBuiltIn.id 
          ? { ...ext, config: newConfig }
          : ext
      ));
      
      if (selectedBuiltIn.enabled) {
        await window.lockin.reinjectExtension?.(selectedBuiltIn.id);
      }
    } catch (error) {
      console.error('Failed to update config:', error);
    }
  };

  // ==================== CHROME EXTENSION HANDLERS ====================
  
  const loadChromeExtensions = useCallback(async () => {
    try {
      setChromeLoading(true);
      const exts = await window.lockin.chromeExt?.getAll();
      setChromeExtensions(exts || []);
    } catch (error) {
      console.error('Failed to load chrome extensions:', error);
    } finally {
      setChromeLoading(false);
    }
  }, []);

  const loadPopularExtensions = useCallback(async () => {
    try {
      const popular = await window.lockin.chromeExt?.getPopular();
      setPopularExtensions(popular || []);
    } catch (error) {
      console.error('Failed to load popular extensions:', error);
    }
  }, []);

  const loadCategories = useCallback(async () => {
    try {
      const cats = await window.lockin.chromeExt?.getCategories();
      setCategories(cats || []);
    } catch (error) {
      console.error('Failed to load categories:', error);
    }
  }, []);

  const searchWebStore = useCallback(async (query: string) => {
    if (!query.trim()) {
      setSearchResults([]);
      return;
    }
    try {
      setSearchLoading(true);
      const result = await window.lockin.chromeExt?.searchWebStore(query);
      // Result is an array directly, not { extensions: [...] }
      setSearchResults(Array.isArray(result) ? result : []);
    } catch (error) {
      console.error('Search failed:', error);
    } finally {
      setSearchLoading(false);
    }
  }, []);

  const handleChromeInstall = async (extensionId: string) => {
    try {
      setInstallProgress(prev => ({
        ...prev,
        [extensionId]: { phase: 'downloading', progress: 0, message: 'Starting download...' }
      }));

      const result = await window.lockin.chromeExt?.install(extensionId);
      
      if (!result?.success) {
        console.error('Installation failed:', result?.error);
        setInstallProgress(prev => ({
          ...prev,
          [extensionId]: { phase: 'error', progress: 0, message: result?.error || 'Installation failed' }
        }));
      } else if (result.requiresPermission && result.extension) {
        // Extension needs permission approval - show permission dialog
        setInstallProgress(prev => ({
          ...prev,
          [extensionId]: { phase: 'complete', progress: 100, message: 'Awaiting permissions...' }
        }));
        
        // Get permission descriptions from backend
        const permissions = result.permissions || [];
        const descriptionsResult = await window.lockin.chromeExt?.getPermissionDescriptions(permissions);
        const descriptions = descriptionsResult || permissions.map((p: string) => ({ permission: p, description: p }));
        
        // Show permission dialog
        setPendingPermissionExt({
          extension: result.extension as ChromeExtension,
          permissions,
          descriptions,
        });
        
        // Refresh list to show the new extension
        loadChromeExtensions();
        
        setTimeout(() => {
          setInstallProgress(prev => {
            const next = { ...prev };
            delete next[extensionId];
            return next;
          });
        }, 2000);
      } else {
        setInstallProgress(prev => ({
          ...prev,
          [extensionId]: { phase: 'complete', progress: 100, message: 'Installed!' }
        }));
        loadChromeExtensions();
        setTimeout(() => {
          setInstallProgress(prev => {
            const next = { ...prev };
            delete next[extensionId];
            return next;
          });
        }, 2000);
      }
    } catch (error: any) {
      console.error('Install error:', error);
      setInstallProgress(prev => ({
        ...prev,
        [extensionId]: { phase: 'error', progress: 0, message: error.message }
      }));
    }
  };

  // Track extensions being toggled to prevent rapid toggling
  const [togglingExtensions, setTogglingExtensions] = useState<Set<string>>(new Set());
  
  const handleChromeToggle = async (ext: ChromeExtension) => {
    // Prevent rapid toggling
    if (togglingExtensions.has(ext.id)) {
      console.log('[ExtensionPanel] Toggle already in progress for:', ext.id);
      return;
    }
    
    try {
      setTogglingExtensions(prev => new Set(prev).add(ext.id));
      await window.lockin.chromeExt?.toggle(ext.id);
      // Wait a moment before refreshing to let the backend finish
      await new Promise(resolve => setTimeout(resolve, 500));
      loadChromeExtensions();
    } catch (error) {
      console.error('Toggle failed:', error);
    } finally {
      // Remove from toggling set after a delay to prevent rapid re-toggling
      setTimeout(() => {
        setTogglingExtensions(prev => {
          const next = new Set(prev);
          next.delete(ext.id);
          return next;
        });
      }, 1000);
    }
  };

  const handleChromeUninstall = async (ext: ChromeExtension) => {
    if (!confirm(`Uninstall "${ext.name}"?`)) return;
    try {
      await window.lockin.chromeExt?.uninstall(ext.id);
      setSelectedChrome(null);
      setChromeView('installed');
      loadChromeExtensions();
    } catch (error) {
      console.error('Uninstall failed:', error);
    }
  };

  const handleQuickToggle = async (ext: ChromeExtension) => {
    try {
      await window.lockin.chromeExt?.setQuickToggle(ext.id, !ext.quickToggle);
      loadChromeExtensions();
      if (selectedChrome?.id === ext.id) {
        setSelectedChrome({ ...ext, quickToggle: !ext.quickToggle });
      }
    } catch (error) {
      console.error('Quick toggle failed:', error);
    }
  };

  const handleLoadUnpacked = async () => {
    try {
      // installLocal() opens the dialog and installs in one step
      const result = await window.lockin.chromeExt?.installLocal();
      if (result?.success) {
        loadChromeExtensions();
      }
    } catch (error) {
      console.error('Load unpacked failed:', error);
    }
  };

  // ==================== EFFECTS ====================
  
  useEffect(() => {
    if (isOpen) {
      loadBuiltInExtensions();
      loadChromeExtensions();
      loadPopularExtensions();
      loadCategories();
    }
  }, [isOpen, loadBuiltInExtensions, loadChromeExtensions, loadPopularExtensions, loadCategories]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchQuery) {
        searchWebStore(searchQuery);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, searchWebStore]);

  // Listen for extension state changes
  useEffect(() => {
    const unsub = window.lockin.chromeExt?.onExtensionUpdated?.((ext: ChromeExtension) => {
      setChromeExtensions(prev => prev.map(e => e.id === ext.id ? ext : e));
      if (selectedChrome?.id === ext.id) {
        setSelectedChrome(ext);
      }
    });
    return () => unsub?.();
  }, [selectedChrome?.id]);

  // Listen for install progress
  useEffect(() => {
    const unsub = window.lockin.chromeExt?.onInstallProgress?.((data: { extensionId: string; phase: string; progress: number; message: string }) => {
      setInstallProgress(prev => ({
        ...prev,
        [data.extensionId]: {
          phase: data.phase as InstallProgress['phase'],
          progress: data.progress,
          message: data.message,
        }
      }));

      // On completion or error, refresh the list
      if (data.phase === 'complete') {
        setTimeout(() => {
          loadChromeExtensions();
          setInstallProgress(prev => {
            const next = { ...prev };
            delete next[data.extensionId];
            return next;
          });
        }, 1500);
      } else if (data.phase === 'error') {
        setTimeout(() => {
          setInstallProgress(prev => {
            const next = { ...prev };
            delete next[data.extensionId];
            return next;
          });
        }, 3000);
      }
    });
    return () => unsub?.();
  }, [loadChromeExtensions]);

  if (!isOpen) return null;

  // ==================== RENDER HELPERS ====================

  const getShortcut = (name: string): string | null => {
    switch (name) {
      case 'Reading Mode': return '⌥+R';
      case 'Note Overlay': return '⌥+N';
      case 'Ghost Autocomplete': return 'Tab';
      default: return null;
    }
  };

  const renderExtensionIcon = (ext: ChromeExtension | WebStoreExtension) => {
    const iconUrl = 'iconBase64' in ext && ext.iconBase64 
      ? `data:image/png;base64,${ext.iconBase64}`
      : 'iconUrl' in ext ? ext.iconUrl : null;
    
    if (iconUrl) {
      return <img src={iconUrl} alt="" className="w-full h-full object-contain rounded-lg" />;
    }
    return <Package className="w-6 h-6 text-indigo-400" />;
  };

  // ==================== BUILT-IN TAB CONTENT ====================
  
  const renderBuiltInTab = () => {
    if (selectedBuiltIn) {
      return (
            <div className="space-y-6">
              <div className="flex items-start gap-4 p-4 bg-white/5 rounded-xl">
                <div className="w-16 h-16 rounded-2xl bg-indigo-500/20 flex items-center justify-center text-xl font-bold text-indigo-400">
              {selectedBuiltIn.icon}
                </div>
                <div className="flex-1">
              <h3 className="text-lg font-semibold text-white">{selectedBuiltIn.name}</h3>
              <p className="text-sm text-white/50">{selectedBuiltIn.description}</p>
                  <div className="flex items-center gap-4 mt-2">
                <span className="text-xs text-white/30">v{selectedBuiltIn.version}</span>
                <span className="text-xs text-white/30">by {selectedBuiltIn.author}</span>
                    <span className={`px-2 py-0.5 text-xs rounded ${
                  selectedBuiltIn.type === 'builtin' 
                        ? 'bg-indigo-500/20 text-indigo-300' 
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}>
                  {selectedBuiltIn.type === 'builtin' ? 'Built-in' : 'User'}
                    </span>
                  </div>
                </div>
                <button
              onClick={() => handleBuiltInToggle(selectedBuiltIn.id)}
                  className={`px-4 py-2 rounded-lg flex items-center gap-2 transition-colors ${
                selectedBuiltIn.enabled
                      ? 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30'
                      : 'bg-white/10 text-white/50 hover:bg-white/20'
                  }`}
                >
                  <Power className="w-4 h-4" />
              {selectedBuiltIn.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>

              {/* Settings */}
          {selectedBuiltIn.enabled && Object.keys(selectedBuiltIn.config).length > 0 && (
                <div>
                  <h4 className="text-sm font-semibold text-white/70 mb-3 flex items-center gap-2">
                    <Settings className="w-4 h-4" />
                    Settings
                  </h4>
                  <div className="space-y-3">
                {Object.entries(selectedBuiltIn.config).map(([key, value]) => (
                      <div key={key} className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
                        <span className="text-sm text-white/70 capitalize">
                          {key.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase())}
                        </span>
                        {typeof value === 'boolean' ? (
                          <button
                            onClick={() => handleConfigChange(key, !value)}
                            className={`w-12 h-6 rounded-full transition-colors ${
                              value ? 'bg-indigo-500' : 'bg-white/20'
                            }`}
                          >
                            <div className={`w-5 h-5 bg-white rounded-full transition-transform ${
                              value ? 'translate-x-6' : 'translate-x-0.5'
                            }`} />
                          </button>
                        ) : typeof value === 'number' ? (
                          <input
                            type="number"
                            value={value}
                            onChange={(e) => handleConfigChange(key, parseInt(e.target.value) || 0)}
                            className="w-24 px-3 py-1.5 bg-white/10 border border-white/10 rounded text-white text-right"
                          />
                        ) : (
                          <input
                            type="text"
                        value={value as string}
                            onChange={(e) => handleConfigChange(key, e.target.value)}
                            className="w-40 px-3 py-1.5 bg-white/10 border border-white/10 rounded text-white"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Extension specific info */}
          {selectedBuiltIn.name === 'Ghost Autocomplete' && selectedBuiltIn.enabled && (
                <div className="p-4 bg-indigo-500/10 rounded-xl border border-indigo-500/20">
                  <div className="flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-indigo-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-indigo-300 font-medium">How to use</p>
                      <p className="text-sm text-white/60 mt-1">
                    Open Google Docs and start typing. When you pause for {(selectedBuiltIn.config.delayMs || 3000) / 1000} seconds, 
                        a ghost suggestion will appear. Press <kbd className="px-1.5 py-0.5 bg-white/10 rounded text-xs">Tab</kbd> to accept 
                    or keep typing to dismiss.
                      </p>
                    </div>
                  </div>
                </div>
              )}
              
          {selectedBuiltIn.name === 'Reading Mode' && selectedBuiltIn.enabled && (
                <div className="p-4 bg-indigo-500/10 rounded-xl border border-indigo-500/20">
                  <div className="flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-indigo-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-indigo-300 font-medium">How to use</p>
                      <p className="text-sm text-white/60 mt-1">
                        Press <kbd className="px-1.5 py-0.5 bg-white/10 rounded text-xs mx-1">⌥ Option</kbd>+
                        <kbd className="px-1.5 py-0.5 bg-white/10 rounded text-xs">R</kbd> to toggle reading mode. 
                      </p>
                    </div>
                  </div>
                </div>
              )}
              
          {selectedBuiltIn.name === 'Note Overlay' && selectedBuiltIn.enabled && (
                <div className="p-4 bg-indigo-500/10 rounded-xl border border-indigo-500/20">
                  <div className="flex items-start gap-3">
                    <Sparkles className="w-5 h-5 text-indigo-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-indigo-300 font-medium">How to use</p>
                      <p className="text-sm text-white/60 mt-1">
                        Press <kbd className="px-1.5 py-0.5 bg-white/10 rounded text-xs mx-1">⌥ Option</kbd>+
                    <kbd className="px-1.5 py-0.5 bg-white/10 rounded text-xs">N</kbd> to toggle notes panel.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Delete button for user extensions */}
          {selectedBuiltIn.type === 'user' && (
                <button
              onClick={() => handleBuiltInDelete(selectedBuiltIn.id)}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete Extension
                </button>
              )}
            </div>
      );
    }

    return (
            <div className="space-y-3">
        {builtInLoading ? (
                <div className="flex items-center justify-center py-12">
            <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
                </div>
        ) : builtInExtensions.length === 0 ? (
                <div className="text-center py-12">
                  <div className="text-6xl mb-4">🧩</div>
            <p className="text-white/60 mb-2">No built-in extensions</p>
            <p className="text-white/40 text-sm">Add custom scripts to enhance your browsing</p>
                </div>
              ) : (
                <>
                  <div className="text-xs text-white/40 uppercase tracking-wider mb-2">Built-in Extensions</div>
            {builtInExtensions.filter(e => e.type === 'builtin').map((ext) => (
              <motion.div
                      key={ext.id}
                whileHover={{ scale: 1.01 }}
                className="flex items-center gap-4 p-4 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 cursor-pointer transition-colors"
                onClick={() => setSelectedBuiltIn(ext)}
              >
                <div className="w-12 h-12 rounded-xl bg-indigo-500/20 flex items-center justify-center text-sm font-bold text-indigo-400">
                  {ext.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-medium text-white">{ext.name}</h3>
                    {getShortcut(ext.name) && (
                      <span className="px-1.5 py-0.5 text-[10px] bg-white/10 rounded text-white/50 font-mono">
                        {getShortcut(ext.name)}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-white/50 truncate">{ext.description}</p>
                </div>
                <button
                  onClick={(e) => { e.stopPropagation(); handleBuiltInToggle(ext.id); }}
                  className={`w-12 h-6 rounded-full transition-colors flex-shrink-0 ${
                    ext.enabled ? 'bg-emerald-500' : 'bg-white/20'
                  }`}
                >
                  <div className={`w-5 h-5 bg-white rounded-full transition-transform ${
                    ext.enabled ? 'translate-x-6' : 'translate-x-0.5'
                  }`} />
                </button>
                <ChevronRight className="w-5 h-5 text-white/30" />
              </motion.div>
            ))}
            
            {builtInExtensions.some(e => e.type === 'user') && (
              <>
                <div className="text-xs text-white/40 uppercase tracking-wider mt-6 mb-2">User Scripts</div>
                {builtInExtensions.filter(e => e.type === 'user').map((ext) => (
                  <motion.div
                          key={ext.id}
                    whileHover={{ scale: 1.01 }}
                    className="flex items-center gap-4 p-4 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 cursor-pointer transition-colors"
                    onClick={() => setSelectedBuiltIn(ext)}
                  >
                    <div className="w-12 h-12 rounded-xl bg-emerald-500/20 flex items-center justify-center text-sm font-bold text-emerald-400">
                      {ext.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-medium text-white">{ext.name}</h3>
                      <p className="text-sm text-white/50 truncate">{ext.description}</p>
                    </div>
                    <button
                      onClick={(e) => { e.stopPropagation(); handleBuiltInToggle(ext.id); }}
                      className={`w-12 h-6 rounded-full transition-colors flex-shrink-0 ${
                        ext.enabled ? 'bg-emerald-500' : 'bg-white/20'
                      }`}
                    >
                      <div className={`w-5 h-5 bg-white rounded-full transition-transform ${
                        ext.enabled ? 'translate-x-6' : 'translate-x-0.5'
                      }`} />
                    </button>
                    <ChevronRight className="w-5 h-5 text-white/30" />
                  </motion.div>
                ))}
              </>
            )}
          </>
        )}
      </div>
    );
  };

  // ==================== CHROME TAB CONTENT ====================
  
  const renderChromeTab = () => {
    // Details view
    if (chromeView === 'details' && selectedChrome) {
      return (
        <div className="space-y-6">
          <div className="flex items-start gap-4 p-4 bg-white/5 rounded-xl">
            <div className="w-16 h-16 rounded-2xl bg-indigo-500/20 flex items-center justify-center">
              {renderExtensionIcon(selectedChrome)}
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-semibold text-white">{selectedChrome.name}</h3>
                {selectedChrome.quickToggle && (
                  <Zap className="w-4 h-4 text-amber-400" />
                )}
              </div>
              <p className="text-sm text-white/50 mt-1">{selectedChrome.description}</p>
              <div className="flex items-center gap-4 mt-2">
                <span className="text-xs text-white/30">v{selectedChrome.version}</span>
                <span className="text-xs text-white/30">by {selectedChrome.author}</span>
                {selectedChrome.rating && (
                  <span className="flex items-center gap-1 text-xs text-amber-400">
                    <Star className="w-3 h-3 fill-current" />
                    {selectedChrome.rating.toFixed(1)}
                  </span>
                )}
                {selectedChrome.userCount && (
                  <span className="flex items-center gap-1 text-xs text-white/30">
                    <Users className="w-3 h-3" />
                    {selectedChrome.userCount}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Permissions Required Banner */}
          {!selectedChrome.permissionsGranted && (
            <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/20">
              <div className="flex items-start gap-3">
                <Shield className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <h4 className="font-medium text-amber-400">Permissions Required</h4>
                  <p className="text-sm text-white/60 mt-1">
                    This extension needs your permission to access certain features.
                  </p>
                  <button
                    onClick={async () => {
                      // Show permission dialog
                      const permissions = [...selectedChrome.permissions, ...selectedChrome.hostPermissions];
                      const descriptionsResult = await window.lockin.chromeExt?.getPermissionDescriptions(permissions);
                      const descriptions = descriptionsResult || permissions.map((p: string) => ({ permission: p, description: p }));
                      
                      setPendingPermissionExt({
                        extension: selectedChrome,
                        permissions,
                        descriptions,
                      });
                    }}
                    className="mt-3 px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-sm rounded-lg transition-colors"
                  >
                    Grant Permissions
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="grid grid-cols-3 gap-3">
            <button
              onClick={async () => {
                if (!selectedChrome.permissionsGranted) {
                  // Show permission dialog first
                  const permissions = [...selectedChrome.permissions, ...selectedChrome.hostPermissions];
                  const descriptionsResult = await window.lockin.chromeExt?.getPermissionDescriptions(permissions);
                  const descriptions = descriptionsResult || permissions.map((p: string) => ({ permission: p, description: p }));
                  
                  setPendingPermissionExt({
                    extension: selectedChrome,
                    permissions,
                    descriptions,
                  });
                } else {
                  handleChromeToggle(selectedChrome);
                }
              }}
              className={`p-3 rounded-xl flex flex-col items-center gap-2 transition-colors ${
                !selectedChrome.permissionsGranted
                  ? 'bg-amber-500/10 border border-amber-500/20 text-amber-400'
                  : selectedChrome.enabled
                    ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400'
                    : 'bg-white/[0.03] border border-white/10 text-white/60 hover:bg-white/[0.06]'
              }`}
            >
              {!selectedChrome.permissionsGranted ? <Shield className="w-5 h-5" /> : <Power className="w-5 h-5" />}
              <span className="text-xs">
                {!selectedChrome.permissionsGranted 
                  ? 'Grant Access' 
                  : selectedChrome.enabled ? 'Enabled' : 'Disabled'}
              </span>
            </button>
            
            <button
              onClick={() => handleQuickToggle(selectedChrome)}
              className={`p-3 rounded-xl flex flex-col items-center gap-2 transition-colors ${
                selectedChrome.quickToggle
                  ? 'bg-amber-500/10 border border-amber-500/20 text-amber-400'
                  : 'bg-white/[0.03] border border-white/10 text-white/60 hover:bg-white/[0.06]'
              }`}
            >
              <Zap className="w-5 h-5" />
              <span className="text-xs">Quick Toggle</span>
            </button>
            
            {selectedChrome.hasOptions && selectedChrome.permissionsGranted && selectedChrome.enabled && (
              <button
                onClick={() => window.lockin.chromeExt?.openOptions(selectedChrome.id)}
                className="p-3 rounded-xl flex flex-col items-center gap-2 bg-white/[0.03] border border-white/10 text-white/60 hover:bg-white/[0.06] transition-colors"
              >
                <Settings className="w-5 h-5" />
                <span className="text-xs">Options</span>
              </button>
            )}
          </div>

          {/* Permissions */}
          {(selectedChrome.permissions.length > 0 || selectedChrome.hostPermissions.length > 0) && (
            <div>
              <h4 className="text-sm font-semibold text-white/70 mb-3 flex items-center gap-2">
                <Shield className="w-4 h-4" />
                Permissions
              </h4>
              <div className="space-y-2">
                {selectedChrome.permissions.slice(0, 5).map((perm) => (
                  <div key={perm} className="flex items-center gap-2 text-sm text-white/50">
                    <Check className="w-3 h-3 text-emerald-400" />
                    {perm}
                  </div>
                ))}
                {selectedChrome.permissions.length > 5 && (
                  <div className="text-xs text-white/30">
                    +{selectedChrome.permissions.length - 5} more permissions
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Uninstall */}
          <button
            onClick={() => handleChromeUninstall(selectedChrome)}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            Uninstall Extension
          </button>
        </div>
      );
    }

    // Web Store view
    if (chromeView === 'webstore') {
      const isSearching = searchQuery.trim().length > 0;
      const displayExtensions = isSearching ? searchResults : popularExtensions;
      const isLoading = isSearching ? searchLoading : popularExtensions.length === 0;
      
      return (
        <div className="space-y-4">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Chrome Web Store..."
              className="w-full pl-10 pr-10 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50"
            />
            {/* Fixed position icon container to prevent layout shifts */}
            <div className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 flex items-center justify-center">
              {searchLoading ? (
                <Loader2 className="w-4 h-4 text-indigo-400 animate-spin" />
              ) : searchQuery ? (
                <button
                  onClick={() => setSearchQuery('')}
                  className="w-4 h-4 text-white/30 hover:text-white/60 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : null}
            </div>
          </div>

          {/* Section Title */}
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-medium text-white/60">
              {isSearching 
                ? `Search Results${searchResults.length > 0 ? ` (${searchResults.length})` : ''}`
                : 'Popular Extensions'
              }
            </h3>
            {!isSearching && (
              <button
                onClick={() => loadPopularExtensions()}
                className="p-1.5 hover:bg-white/10 rounded-lg transition-colors"
                title="Refresh"
              >
                <RefreshCw className="w-4 h-4 text-white/40" />
              </button>
            )}
          </div>

          {/* Extensions list */}
          <div className="space-y-2">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center py-12">
                <Loader2 className="w-8 h-8 text-indigo-500 animate-spin mb-3" />
                <p className="text-sm text-white/40">
                  {isSearching ? 'Searching...' : 'Loading popular extensions...'}
                </p>
              </div>
            ) : displayExtensions.length === 0 ? (
              <div className="text-center py-12">
                <Search className="w-12 h-12 text-white/20 mx-auto mb-3" />
                <p className="text-white/50">
                  {isSearching ? 'No extensions found for "' + searchQuery + '"' : 'No extensions available'}
                </p>
                {isSearching && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="mt-3 text-sm text-indigo-400 hover:text-indigo-300"
                  >
                    Clear search
                  </button>
                )}
              </div>
            ) : (
              displayExtensions.map((ext) => {
                const isInstalled = chromeExtensions.some(e => e.webStoreId === ext.id);
                const progress = installProgress[ext.id];
                
                return (
                  <motion.div
                    key={ext.id}
                    whileHover={{ scale: 1.005 }}
                    className="flex items-center gap-4 p-3 bg-white/[0.03] hover:bg-white/[0.06] rounded-xl border border-white/5 cursor-pointer transition-all"
                  >
                    <div className="w-10 h-10 rounded-lg bg-white/5 flex items-center justify-center overflow-hidden flex-shrink-0">
                      {renderExtensionIcon(ext)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-medium text-white text-sm truncate">{ext.name}</h3>
                      <p className="text-xs text-white/40 truncate">{ext.description}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        {ext.rating > 0 && (
                          <span className="flex items-center gap-0.5 text-[10px] text-amber-400">
                            <Star className="w-2.5 h-2.5 fill-current" />
                            {ext.rating.toFixed(1)}
                          </span>
                        )}
                        {ext.userCount && (
                          <span className="text-[10px] text-white/30">{ext.userCount}</span>
                        )}
                      </div>
                    </div>
                    
                    {isInstalled ? (
                      <span className="px-2 py-1 text-[10px] bg-emerald-500/20 text-emerald-400 rounded-md flex items-center gap-1 flex-shrink-0">
                        <Check className="w-3 h-3" />
                        Added
                      </span>
                    ) : progress ? (
                      <div className="flex items-center gap-2 flex-shrink-0">
                        {progress.phase === 'error' ? (
                          <span className="text-[10px] text-red-400 px-2 py-1 bg-red-500/10 rounded-md">Failed</span>
                        ) : progress.phase === 'complete' ? (
                          <span className="text-[10px] text-emerald-400 px-2 py-1 bg-emerald-500/10 rounded-md">Done!</span>
                        ) : (
                          <div className="flex items-center gap-1.5 px-2 py-1 bg-indigo-500/10 rounded-md">
                            <Loader2 className="w-3 h-3 text-indigo-400 animate-spin" />
                            <span className="text-[10px] text-indigo-300">{Math.round(progress.progress)}%</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleChromeInstall(ext.id);
                        }}
                        className="px-3 py-1.5 text-xs text-white rounded-lg flex items-center gap-1.5 transition-colors flex-shrink-0 hover:opacity-90"
                        style={{ backgroundColor: accentColor }}
                      >
                        <Download className="w-3 h-3" />
                        Add
                      </button>
                    )}
                  </motion.div>
                );
              })
            )}
          </div>
        </div>
      );
    }

    // Installed view (default)
    return (
      <div className="space-y-4">
        {/* Quick Toggle Bar */}
        {chromeExtensions.filter(e => e.quickToggle && e.enabled).length > 0 && (
          <div className="p-3 bg-white/[0.02] rounded-xl border border-white/5">
            <div className="flex items-center gap-2 mb-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <span className="text-xs text-white/50 uppercase tracking-wider">Quick Toggle</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {chromeExtensions.filter(e => e.quickToggle).map(ext => (
                <button
                  key={ext.id}
                  onClick={() => handleChromeToggle(ext)}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm transition-colors ${
                    ext.enabled
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : 'bg-white/10 text-white/50'
                  }`}
                >
                  <div className="w-5 h-5 rounded overflow-hidden">
                    {renderExtensionIcon(ext)}
                  </div>
                  {ext.name.split(' ')[0]}
                </button>
              ))}
            </div>
          </div>
        )}

        {chromeLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
          </div>
        ) : chromeExtensions.length === 0 ? (
          <div className="text-center py-12">
            <Globe className="w-16 h-16 text-white/20 mx-auto mb-4" />
            <p className="text-white/60 mb-2">No Chrome extensions installed</p>
            <p className="text-white/40 text-sm mb-4">Browse the Web Store to find extensions</p>
            <button
              onClick={() => setChromeView('webstore')}
              className="px-4 py-2 text-white rounded-lg transition-colors hover:opacity-90"
              style={{ backgroundColor: accentColor }}
            >
              Browse Web Store
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {chromeExtensions.map((ext) => (
              <motion.div
                key={ext.id}
                whileHover={{ scale: 1.01 }}
                className="flex items-center gap-4 p-4 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 cursor-pointer transition-colors"
                onClick={() => {
                  setSelectedChrome(ext);
                  setChromeView('details');
                }}
              >
                <div className="w-12 h-12 rounded-xl bg-indigo-500/10 flex items-center justify-center overflow-hidden">
                  {renderExtensionIcon(ext)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-medium text-white truncate">{ext.name}</h3>
                    {ext.quickToggle && (
                      <Zap className="w-3 h-3 text-amber-400 flex-shrink-0" />
                    )}
                  </div>
                  <p className="text-sm text-white/50 truncate">{ext.description}</p>
                </div>
                {!ext.permissionsGranted ? (
                  <span className="px-2 py-1 text-xs bg-amber-500/20 text-amber-400 rounded-lg flex-shrink-0">
                    Needs Permissions
                  </span>
                ) : (
                  <button
                    onClick={(e) => { e.stopPropagation(); handleChromeToggle(ext); }}
                    className={`w-12 h-6 rounded-full transition-colors flex-shrink-0 ${
                      ext.enabled ? 'bg-emerald-500' : 'bg-white/20'
                    }`}
                  >
                    <div className={`w-5 h-5 bg-white rounded-full transition-transform ${
                      ext.enabled ? 'translate-x-6' : 'translate-x-0.5'
                    }`} />
                  </button>
                )}
                <ChevronRight className="w-5 h-5 text-white/30" />
              </motion.div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // ==================== MAIN RENDER ====================
  
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="w-full max-w-3xl h-[75vh] rounded-2xl overflow-hidden flex flex-col"
        style={{
          background: 'linear-gradient(135deg, rgba(26, 26, 46, 0.98) 0%, rgba(16, 16, 32, 0.98) 100%)',
          border: '1px solid rgba(99, 102, 241, 0.2)',
          boxShadow: '0 25px 100px -20px rgba(99, 102, 241, 0.3)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            {(selectedBuiltIn || chromeView === 'details') && (
              <button
                onClick={() => {
                  if (selectedBuiltIn) setSelectedBuiltIn(null);
                  if (chromeView === 'details') {
                    setSelectedChrome(null);
                    setChromeView('installed');
                  }
                }}
                className="p-2 hover:bg-white/10 rounded-lg transition-colors"
              >
                <ArrowLeft className="w-5 h-5 text-white/60" />
              </button>
            )}
            <h2 className="text-xl font-semibold text-white">
              {selectedBuiltIn ? selectedBuiltIn.name : 
               selectedChrome ? selectedChrome.name : 
               'Extensions'}
            </h2>
          </div>
          
          <div className="flex items-center gap-2">
            {/* Chrome tab actions */}
            {mainTab === 'chrome' && !selectedChrome && (
              <>
                {chromeView === 'installed' && (
                  <>
                    <button
                      onClick={handleLoadUnpacked}
                      className="flex items-center gap-2 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-white/70 rounded-lg transition-colors text-sm"
                    >
                      <FolderOpen className="w-4 h-4" />
                      Load Unpacked
                    </button>
                    <button
                      onClick={() => setChromeView('webstore')}
                      className="flex items-center gap-2 px-4 py-2 text-white rounded-lg transition-colors hover:opacity-90"
                      style={{ backgroundColor: accentColor }}
                    >
                      <Globe className="w-4 h-4" />
                      Web Store
                    </button>
                    </>
                  )}
                {chromeView === 'webstore' && (
                  <button
                    onClick={() => setChromeView('installed')}
                    className="flex items-center gap-2 px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors"
                  >
                    <Package className="w-4 h-4" />
                    Installed
                  </button>
                  )}
                </>
              )}
            
            {/* Built-in tab actions */}
            {mainTab === 'builtin' && !selectedBuiltIn && (
              <button
                onClick={() => setShowAddModal(true)}
                className="flex items-center gap-2 px-4 py-2 text-white rounded-lg transition-colors hover:opacity-90"
                style={{ backgroundColor: accentColor }}
              >
                <Plus className="w-4 h-4" />
                Add Script
              </button>
            )}
            
            <button
              onClick={onClose}
              className="p-2 hover:bg-white/10 rounded-lg transition-colors"
            >
              <X className="w-5 h-5 text-white/60" />
            </button>
          </div>
        </div>

        {/* Tab Switcher */}
        {!selectedBuiltIn && chromeView !== 'details' && (
          <div className="flex border-b border-white/10">
            <button
              onClick={() => setMainTab('chrome')}
              className={`flex-1 py-3 text-sm font-medium transition-colors ${
                mainTab === 'chrome'
                  ? 'text-indigo-400 border-b-2 border-indigo-400'
                  : 'text-white/50 hover:text-white/70'
              }`}
            >
              <div className="flex items-center justify-center gap-2">
                <Globe className="w-4 h-4" />
                Chrome Extensions
              </div>
            </button>
            <button
              onClick={() => setMainTab('builtin')}
              className={`flex-1 py-3 text-sm font-medium transition-colors ${
                mainTab === 'builtin'
                  ? 'text-indigo-400 border-b-2 border-indigo-400'
                  : 'text-white/50 hover:text-white/70'
              }`}
            >
              <div className="flex items-center justify-center gap-2">
                <Code className="w-4 h-4" />
                Built-in Scripts
              </div>
            </button>
            </div>
          )}

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {mainTab === 'builtin' ? renderBuiltInTab() : renderChromeTab()}
        </div>
      </motion.div>

      {/* Add Extension Modal */}
      <AnimatePresence>
        {showAddModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/50"
            onClick={(e) => e.target === e.currentTarget && setShowAddModal(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="w-full max-w-lg max-h-[80vh] overflow-y-auto p-6 rounded-2xl"
              style={{
                background: 'linear-gradient(135deg, rgba(30, 30, 50, 0.98) 0%, rgba(20, 20, 40, 0.98) 100%)',
                border: '1px solid rgba(99, 102, 241, 0.3)',
              }}
            >
              <h3 className="text-xl font-semibold text-white mb-6 flex items-center gap-2">
                <Code className="w-5 h-5 text-indigo-400" />
                Add Custom Script
              </h3>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-white/60 mb-2">Script Name</label>
                  <input
                    type="text"
                    value={newExtName}
                    onChange={(e) => setNewExtName(e.target.value)}
                    placeholder="My Script"
                    className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50"
                  />
                </div>
                
                <div>
                  <label className="block text-sm text-white/60 mb-2">Description</label>
                  <input
                    type="text"
                    value={newExtDesc}
                    onChange={(e) => setNewExtDesc(e.target.value)}
                    placeholder="What does this script do?"
                    className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50"
                  />
                </div>
                
                <div>
                  <label className="block text-sm text-white/60 mb-2">URL Match Patterns</label>
                  <textarea
                    value={newExtPatterns}
                    onChange={(e) => setNewExtPatterns(e.target.value)}
                    placeholder="*://*/*"
                    rows={2}
                    className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50 resize-none font-mono text-sm"
                  />
                  <p className="text-xs text-white/30 mt-1">One pattern per line. Use *://*/* for all URLs.</p>
                </div>
                
                <div>
                  <label className="block text-sm text-white/60 mb-2">JavaScript Code</label>
                  <textarea
                    value={newExtCode}
                    onChange={(e) => setNewExtCode(e.target.value)}
                    placeholder="(function() {&#10;  // Your code here&#10;  console.log('Script loaded');&#10;})();"
                    rows={10}
                    className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-xl text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50 resize-none font-mono text-sm"
                  />
                </div>
                
                <div className="flex items-start gap-3 p-3 bg-amber-500/10 rounded-xl border border-amber-500/20">
                  <AlertCircle className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-amber-200/70">
                    Custom scripts run with full page access. Only add code you trust.
                  </p>
                </div>
              </div>
              
              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 px-4 py-3 bg-white/5 hover:bg-white/10 text-white rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAddExtension}
                  disabled={!newExtName.trim() || !newExtCode.trim()}
                  className="flex-1 px-4 py-3 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl transition-colors hover:opacity-90"
                  style={{ backgroundColor: accentColor }}
                >
                  Add Script
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Permission Dialog */}
      <AnimatePresence>
        {pendingPermissionExt && (
    <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10000] flex items-center justify-center p-4 bg-black/60"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md p-6 rounded-2xl bg-[#1a1a2e] border border-white/10"
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-xl bg-amber-500/20 flex items-center justify-center">
                  <AlertTriangle className="w-6 h-6 text-amber-400" />
      </div>
                <div>
                  <h3 className="text-lg font-semibold text-white">Permission Required</h3>
                  <p className="text-sm text-white/50">{pendingPermissionExt.extension.name}</p>
        </div>
      </div>

              <p className="text-sm text-white/70 mb-4">
                This extension requires the following permissions:
              </p>

              <div className="space-y-2 mb-6 max-h-48 overflow-y-auto">
                {pendingPermissionExt.descriptions.map(({ permission, description }) => (
                  <div key={permission} className="flex items-start gap-2 p-2 bg-white/5 rounded-lg">
                    <Shield className="w-4 h-4 text-indigo-400 mt-0.5 flex-shrink-0" />
                    <div>
                      <div className="text-sm text-white">{permission}</div>
                      <div className="text-xs text-white/50">{description}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex gap-3">
      <button
                  onClick={handleDenyPermissions}
                  className="flex-1 px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors"
                >
                  Deny
      </button>
                <button
                  onClick={handleGrantPermissions}
                  className="flex-1 px-4 py-2 text-white rounded-lg transition-colors hover:opacity-90"
                  style={{ backgroundColor: accentColor }}
                >
                  Allow
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
  
  // Helper function for permission deny
  async function handleDenyPermissions() {
    if (!pendingPermissionExt) return;
    const extId = pendingPermissionExt.extension.id;
    
    // Close dialog first
    setPendingPermissionExt(null);
    
    try {
      await window.lockin.chromeExt?.denyPermissions(extId);
      loadChromeExtensions();
    } catch (error) {
      console.error('Failed to deny permissions:', error);
    }
  }

  // Helper function for permission grant
  async function handleGrantPermissions() {
    if (!pendingPermissionExt) return;
    const extId = pendingPermissionExt.extension.id;
    
    // Close dialog first
    setPendingPermissionExt(null);
    
    try {
      // Grant permissions first
      const granted = await window.lockin.chromeExt?.grantPermissions(extId);
      console.log('[ExtensionPanel] Permission granted:', granted);
      
      // Then enable the extension
      const enabled = await window.lockin.chromeExt?.enable(extId);
      console.log('[ExtensionPanel] Extension enabled:', enabled);
      
      // Refresh the list
      loadChromeExtensions();
    } catch (error) {
      console.error('Failed to grant permissions:', error);
    }
  }
};

export default ExtensionPanel;
