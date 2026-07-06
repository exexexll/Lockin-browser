import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Settings,
  Palette,
  Shield,
  Key,
  Trash2,
  Check,
  Eye,
  EyeOff,
  Moon,
  Sun,
  Lock,
  Unlock,
  Globe,
  Copy,
  Loader2,
  Pencil,
  Save,
  Image as ImageIcon,
  Upload,
  Zap,
  Gauge,
  Sparkles,
} from 'lucide-react';
import { usePerformanceMode } from '../hooks/usePerformanceMode';
import { startupAnimationUtils } from './StartupAnimation';
import Toggle from './ui/Toggle';

interface SavedPassword {
  id: string;
  domain: string;
  username: string;
  createdAt: string;
}

interface EditingPassword {
  id: string;
  domain: string;
  username: string;
  password: string;
}

interface Theme {
  accentColor: string;
  transparency: number;
  darkMode: boolean;
  grayscaleLogo?: boolean;
  monochromeMode?: boolean;
  welcomeBackground?: string;
  welcomeBackgroundDim?: number;
}

interface SettingsModalProps {
  onClose: () => void;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}

// Password item component with reveal functionality
const PasswordItem: React.FC<{
  password: SavedPassword;
  isRevealed: boolean;
  copiedId: string | null;
  deletingId: string | null;
  onReveal: () => void;
  onCopy: () => void;
  onEdit: () => void;
  onDelete: () => void;
}> = ({ password, isRevealed, copiedId, deletingId, onReveal, onCopy, onEdit, onDelete }) => {
  const [revealedPassword, setRevealedPassword] = useState<string>('••••••••');
  
  useEffect(() => {
    if (isRevealed) {
      // Fetch the actual password
      (window.lockin as any).getCredentials?.(password.domain).then((creds: any[]) => {
        const cred = creds?.find((c: any) => c.username === password.username);
        setRevealedPassword(cred?.password || '••••••••');
      });
    } else {
      setRevealedPassword('••••••••');
    }
  }, [isRevealed, password.domain, password.username]);

  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="group p-3 rounded-xl bg-white/5 hover:bg-white/10 transition-colors"
    >
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-indigo-500/20 flex items-center justify-center flex-shrink-0">
          <Globe className="w-5 h-5 text-indigo-400" />
        </div>
        
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-white truncate">
            {password.domain}
          </p>
          <p className="text-xs text-white/50 truncate">
            {password.username}
          </p>
        </div>

        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <button
            onClick={onReveal}
            className="p-2 rounded-lg hover:bg-white/10 transition-colors"
            title={isRevealed ? "Hide password" : "Reveal password"}
          >
            {isRevealed ? (
              <EyeOff className="w-4 h-4 text-indigo-400" />
            ) : (
              <Eye className="w-4 h-4 text-white/40" />
            )}
          </button>
          <button
            onClick={onCopy}
            className="p-2 rounded-lg hover:bg-white/10 transition-colors"
            title="Copy username"
          >
            {copiedId === password.id ? (
              <Check className="w-4 h-4 text-emerald-400" />
            ) : (
              <Copy className="w-4 h-4 text-white/40" />
            )}
          </button>
          <button
            onClick={onEdit}
            className="p-2 rounded-lg hover:bg-white/10 transition-colors"
            title="Edit password"
          >
            <Pencil className="w-4 h-4 text-white/40 hover:text-indigo-400" />
          </button>
          <button
            onClick={onDelete}
            disabled={deletingId === password.id}
            className="p-2 rounded-lg hover:bg-red-500/20 transition-colors"
            title="Delete password"
          >
            {deletingId === password.id ? (
              <Loader2 className="w-4 h-4 animate-spin text-white/40" />
            ) : (
              <Trash2 className="w-4 h-4 text-white/40 hover:text-red-400" />
            )}
          </button>
        </div>
      </div>
      
      {/* Revealed password section */}
      <AnimatePresence>
        {isRevealed && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-3 pt-3 border-t border-white/5 flex items-center justify-between">
              <div>
                <p className="text-xs text-white/40 mb-1">Password</p>
                <p className="text-sm font-mono text-white/80 select-all">{revealedPassword}</p>
              </div>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(revealedPassword);
                }}
                className="p-2 rounded-lg hover:bg-white/10 transition-colors"
                title="Copy password"
              >
                <Copy className="w-4 h-4 text-white/40" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

const ACCENT_COLORS = [
  { name: 'Indigo', value: '#6366f1' },
  { name: 'Purple', value: '#a855f7' },
  { name: 'Pink', value: '#ec4899' },
  { name: 'Rose', value: '#f43f5e' },
  { name: 'Orange', value: '#f97316' },
  { name: 'Amber', value: '#f59e0b' },
  { name: 'Emerald', value: '#10b981' },
  { name: 'Teal', value: '#14b8a6' },
  { name: 'Cyan', value: '#06b6d4' },
  { name: 'Blue', value: '#3b82f6' },
];

// Keyword Whitelist Manager Component
const KeywordWhitelistManager: React.FC = () => {
  const [keywords, setKeywords] = useState<string[]>([]);
  const [newKeyword, setNewKeyword] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadKeywords();
  }, []);

  const loadKeywords = async () => {
    try {
      const list = await window.lockin?.getKeywordWhitelist?.() || [];
      setKeywords(list);
    } catch (e) {
      console.error('Failed to load keyword whitelist:', e);
    }
    setLoading(false);
  };

  const addKeyword = async () => {
    const keyword = newKeyword.trim().toLowerCase();
    if (!keyword || keyword.length < 2 || keywords.includes(keyword)) return;
    
    try {
      await window.lockin?.addKeywordToWhitelist?.(keyword);
      setKeywords([...keywords, keyword].sort());
      setNewKeyword('');
    } catch (e) {
      console.error('Failed to add keyword:', e);
    }
  };

  const removeKeyword = async (keyword: string) => {
    try {
      await window.lockin?.removeKeywordFromWhitelist?.(keyword);
      setKeywords(keywords.filter(k => k !== keyword));
    } catch (e) {
      console.error('Failed to remove keyword:', e);
    }
  };

  if (loading) {
    return <div className="text-white/40 text-sm">Loading...</div>;
  }

  return (
    <div className="space-y-3">
      {/* Add new keyword */}
      <div className="flex gap-2">
        <input
          type="text"
          value={newKeyword}
          onChange={(e) => setNewKeyword(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addKeyword()}
          placeholder="Enter keyword (e.g., economics)"
          className="flex-1 px-3 py-2 rounded-lg bg-black/30 border border-white/10 text-sm text-white placeholder-white/30 focus:border-green-500/50 transition-colors"
        />
        <button
          onClick={addKeyword}
          disabled={!newKeyword.trim() || newKeyword.trim().length < 2}
          className="px-4 py-2 rounded-lg bg-green-500/20 hover:bg-green-500/30 text-green-400 text-sm font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Add
        </button>
      </div>
      
      {/* Keyword items */}
      <div className="max-h-32 overflow-y-auto space-y-1">
        {keywords.length === 0 ? (
          <p className="text-white/30 text-xs py-2">No keywords whitelisted yet</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {keywords.map((keyword) => (
              <div
                key={keyword}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-500/10 border border-green-500/20 group"
              >
                <span className="text-xs text-green-400">{keyword}</span>
                <button
                  onClick={() => removeKeyword(keyword)}
                  className="p-0.5 rounded-full hover:bg-red-500/20 text-green-400/60 hover:text-red-400 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// Whitelist Manager Component
const WhitelistManager: React.FC = () => {
  const [whitelist, setWhitelist] = useState<string[]>([]);
  const [newDomain, setNewDomain] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadWhitelist();
    
    // Listen for whitelist updates from main process (e.g., when user clicks "Always allow" in BrowserView)
    const unsubscribe = window.lockin?.onWhitelistUpdated?.((list: string[]) => {
      console.log('[WhitelistManager] Received whitelist update:', list);
      setWhitelist(list.sort());
    });
    
    return () => {
      unsubscribe?.();
    };
  }, []);

  const loadWhitelist = async () => {
    try {
      const list = await window.lockin?.getContentWhitelist?.() || [];
      setWhitelist(list);
    } catch (e) {
      console.error('Failed to load whitelist:', e);
    }
    setLoading(false);
  };

  const addDomain = async () => {
    const domain = newDomain.trim().toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, '').replace(/\/.*$/, '');
    if (!domain || whitelist.includes(domain)) return;
    
    try {
      await window.lockin?.addToContentWhitelist?.(domain);
      setWhitelist([...whitelist, domain].sort());
      setNewDomain('');
    } catch (e) {
      console.error('Failed to add domain:', e);
    }
  };

  const removeDomain = async (domain: string) => {
    try {
      await window.lockin?.removeFromContentWhitelist?.(domain);
      setWhitelist(whitelist.filter(d => d !== domain));
    } catch (e) {
      console.error('Failed to remove domain:', e);
    }
  };

  if (loading) {
    return <div className="text-white/40 text-sm">Loading...</div>;
  }

  return (
    <div className="space-y-3">
      {/* Add new domain */}
      <div className="flex gap-2">
        <input
          type="text"
          value={newDomain}
          onChange={(e) => setNewDomain(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addDomain()}
          placeholder="Enter domain (e.g., example.com)"
          className="flex-1 px-3 py-2 rounded-lg bg-black/30 border border-white/10 text-sm text-white placeholder-white/30 focus:border-indigo-500/50 transition-colors"
        />
        <button
          onClick={addDomain}
          disabled={!newDomain.trim()}
          className="px-4 py-2 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-400 text-sm font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Add
        </button>
      </div>
      
      {/* Whitelist items */}
      <div className="max-h-40 overflow-y-auto space-y-1">
        {whitelist.length === 0 ? (
          <p className="text-white/30 text-xs py-2">No sites whitelisted yet</p>
        ) : (
          whitelist.map((domain) => (
            <div
              key={domain}
              className="flex items-center justify-between px-3 py-2 rounded-lg bg-white/5 group"
            >
              <div className="flex items-center gap-2">
                <Globe className="w-3.5 h-3.5 text-white/40" />
                <span className="text-sm text-white/80">{domain}</span>
              </div>
              <button
                onClick={() => removeDomain(domain)}
                className="p-1 rounded hover:bg-red-500/20 text-white/40 hover:text-red-400 transition-colors opacity-0 group-hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

const SettingsModal: React.FC<SettingsModalProps> = ({
  onClose,
  theme,
  onThemeChange,
}) => {
  const [activeTab, setActiveTab] = useState<'appearance' | 'performance' | 'privacy' | 'passwords' | 'ai'>('appearance');
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeySaved, setApiKeySaved] = useState(false);
  const [privacySettings, setPrivacySettings] = useState({
    blockTrackers: true,
    blockAds: true,
    doNotTrack: true,
    clearOnExit: false,
    httpsOnly: true,
  });
  const [savedPasswords, setSavedPasswords] = useState<SavedPassword[]>([]);
  const [loadingPasswords, setLoadingPasswords] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingPassword, setEditingPassword] = useState<EditingPassword | null>(null);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [revealedPasswords, setRevealedPasswords] = useState<Set<string>>(new Set());
  const [showStartupAnimation, setShowStartupAnimation] = useState(() => startupAnimationUtils.getAlwaysShow());

  useEffect(() => {
    // Load API key
    window.lockin.getOpenAIKey().then(setApiKey);
    // Load privacy settings
    window.lockin.getPrivacySettings().then(setPrivacySettings);
  }, []);

  useEffect(() => {
    if (activeTab === 'passwords') {
      loadPasswords();
    }
  }, [activeTab]);

  const loadPasswords = async () => {
    setLoadingPasswords(true);
    try {
      const passwords = await (window.lockin as any).getAllPasswords?.();
      setSavedPasswords(passwords || []);
    } catch (error) {
      console.error('Failed to load passwords:', error);
    }
    setLoadingPasswords(false);
  };

  const handleDeletePassword = async (id: string) => {
    setDeletingId(id);
    try {
      await (window.lockin as any).deletePassword?.(id);
      setSavedPasswords(prev => prev.filter(p => p.id !== id));
    } catch (error) {
      console.error('Failed to delete password:', error);
    }
    setDeletingId(null);
  };

  const handleCopyUsername = (username: string, id: string) => {
    navigator.clipboard.writeText(username);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleEditPassword = async (password: SavedPassword) => {
    try {
      // Get the actual password from backend
      const credentials = await (window.lockin as any).getCredentials?.(password.domain);
      const cred = credentials?.find((c: any) => c.username === password.username);
      
      setEditingPassword({
        id: password.id,
        domain: password.domain,
        username: password.username,
        password: cred?.password || '',
      });
      setShowEditPassword(false);
    } catch (error) {
      console.error('Failed to get password for editing:', error);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingPassword) return;
    
    setSavingEdit(true);
    try {
      // Save updated credentials
      await (window.lockin as any).saveCredentials?.({
        domain: editingPassword.domain,
        username: editingPassword.username,
        password: editingPassword.password,
      });
      
      setEditingPassword(null);
      loadPasswords(); // Refresh list
    } catch (error) {
      console.error('Failed to save password:', error);
    }
    setSavingEdit(false);
  };

  const handleRevealPassword = async (password: SavedPassword) => {
    if (revealedPasswords.has(password.id)) {
      // Hide password
      setRevealedPasswords(prev => {
        const next = new Set(prev);
        next.delete(password.id);
        return next;
      });
    } else {
      // Reveal password
      setRevealedPasswords(prev => new Set(prev).add(password.id));
      // Auto-hide after 10 seconds
      setTimeout(() => {
        setRevealedPasswords(prev => {
          const next = new Set(prev);
          next.delete(password.id);
          return next;
        });
      }, 10000);
    }
  };

  const getRevealedPassword = async (domain: string, username: string): Promise<string> => {
    try {
      const credentials = await (window.lockin as any).getCredentials?.(domain);
      const cred = credentials?.find((c: any) => c.username === username);
      return cred?.password || '••••••••';
    } catch {
      return '••••••••';
    }
  };

  const handleSaveApiKey = async () => {
    await window.lockin.setOpenAIKey(apiKey);
    setApiKeySaved(true);
    setTimeout(() => setApiKeySaved(false), 2000);
  };

  const handlePrivacyChange = async (key: string, value: boolean) => {
    const newSettings = { ...privacySettings, [key]: value };
    setPrivacySettings(newSettings);
    await window.lockin.updatePrivacySettings(newSettings);
  };

  const [clearingData, setClearingData] = useState<string | null>(null);
  
  const handleClearData = async (type: string) => {
    setClearingData(type);
    try {
    const options: Record<string, boolean> = {
      history: type === 'history' || type === 'all',
      cookies: type === 'cookies' || type === 'all',
      cache: type === 'cache' || type === 'all',
      localStorage: type === 'all',
      sessionStorage: type === 'all',
      formData: type === 'all',
      passwords: false,
    };
      const result = await window.lockin.clearBrowsingData(options);
      if (result?.success) {
        alert(`Successfully cleared ${type === 'all' ? 'all browsing data' : type}!`);
      } else {
        alert(`Failed to clear ${type}. Please try again.`);
      }
    } catch (error) {
      console.error('Error clearing data:', error);
      alert(`Error clearing ${type}: ${error}`);
    } finally {
      setClearingData(null);
    }
  };

  const tabs = [
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'performance', label: 'Performance', icon: Gauge },
    { id: 'privacy', label: 'Privacy', icon: Shield },
    { id: 'passwords', label: 'Passwords', icon: Lock },
    { id: 'ai', label: 'AI Settings', icon: Key },
  ];
  
  // Performance mode hook
  const { settings: perfSettings, updateSettings: updatePerfSettings, isPerformanceMode, enablePerformanceMode, disablePerformanceMode } = usePerformanceMode();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="w-full max-w-2xl h-[500px] glass-heavy rounded-2xl overflow-hidden flex"
      >
        {/* Sidebar */}
        <div className="w-48 border-r border-white/5 p-4 flex flex-col">
          <div className="flex items-center gap-2 mb-6">
            <Settings className="w-5 h-5 text-indigo-400" />
            <span className="font-display font-semibold text-white">Settings</span>
          </div>

          <nav className="space-y-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors ${
                  activeTab === tab.id
                    ? 'bg-indigo-500/20 text-indigo-400'
                    : 'text-white/60 hover:text-white hover:bg-white/5'
                }`}
              >
                <tab.icon className="w-4 h-4" />
                {tab.label}
              </button>
            ))}
          </nav>

          <button
            onClick={onClose}
            className="mt-auto flex items-center gap-2 px-3 py-2 rounded-lg text-white/40 hover:text-white hover:bg-white/5 transition-colors text-sm"
          >
            <X className="w-4 h-4" />
            Close
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 p-6 overflow-y-auto">
          {activeTab === 'appearance' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-display font-semibold text-white mb-4">
                  Appearance
                </h3>

                {/* Theme toggle */}
                <div className="flex items-center justify-between p-4 rounded-xl bg-white/5 mb-4">
                  <div className="flex items-center gap-3">
                    {theme.darkMode ? (
                      <Moon className="w-5 h-5 text-indigo-400" />
                    ) : (
                      <Sun className="w-5 h-5 text-amber-400" />
                    )}
                    <div>
                      <p className="text-sm font-medium text-white">Theme</p>
                      <p className="text-xs text-white/50">
                        {theme.darkMode ? 'Dark mode' : 'Light mode'}
                      </p>
                    </div>
                  </div>
                  <Toggle
                    enabled={theme.darkMode}
                    onChange={(enabled) => onThemeChange({ ...theme, darkMode: enabled })}
                    />
                </div>

                {/* Accent color */}
                <div className="p-4 rounded-xl bg-white/5">
                  <p className="text-sm font-medium text-white mb-3">Accent Color</p>
                  <div className="flex flex-wrap gap-2">
                    {ACCENT_COLORS.map((color) => (
                      <button
                        key={color.value}
                        onClick={() => onThemeChange({ ...theme, accentColor: color.value })}
                        className={`w-8 h-8 rounded-full transition-transform hover:scale-110 ${
                          theme.accentColor === color.value ? 'ring-2 ring-white ring-offset-2 ring-offset-black' : ''
                        }`}
                        style={{ backgroundColor: color.value }}
                        title={color.name}
                      />
                    ))}
                  </div>
                </div>

                {/* Transparency */}
                <div className="p-4 rounded-xl bg-white/5 mt-4">
                  <p className="text-sm font-medium text-white mb-3">
                    Border Transparency: {Math.round(theme.transparency * 100)}%
                  </p>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={theme.transparency * 100}
                    onChange={(e) => onThemeChange({ ...theme, transparency: parseInt(e.target.value) / 100 })}
                    className="w-full accent-indigo-500"
                  />
                </div>

                {/* Logo Style */}
                <div className="flex items-center justify-between p-4 rounded-xl bg-white/5 mt-4">
                  <div className="flex items-center gap-3">
                    <Palette className="w-5 h-5 text-indigo-400" />
                    <div>
                      <p className="text-sm font-medium text-white">Logo Style</p>
                      <p className="text-xs text-white/50">
                        {theme.grayscaleLogo ? 'Black & White' : 'Color'}
                      </p>
                    </div>
                  </div>
                  <Toggle
                    enabled={!theme.grayscaleLogo}
                    onChange={(enabled) => onThemeChange({ ...theme, grayscaleLogo: !enabled })}
                    />
                </div>

                {/* Monochrome Mode - Full UI Black & White */}
                <div className="flex items-center justify-between p-4 rounded-xl bg-white/5 mt-4">
                  <div className="flex items-center gap-3">
                    <Eye className="w-5 h-5 text-white/60" />
                    <div>
                      <p className="text-sm font-medium text-white">Monochrome Mode</p>
                      <p className="text-xs text-white/50">
                        {theme.monochromeMode ? 'Entire UI in black & white' : 'Full color UI'}
                      </p>
                    </div>
                  </div>
                  <Toggle
                    enabled={!theme.monochromeMode}
                    onChange={(enabled) => onThemeChange({ ...theme, monochromeMode: !enabled })}
                  />
                </div>

                {/* Startup Animation */}
                <div className="flex items-center justify-between p-4 rounded-xl bg-white/5 mt-4">
                  <div className="flex items-center gap-3">
                    <Sparkles className="w-5 h-5 text-indigo-400" />
                    <div>
                      <p className="text-sm font-medium text-white">Startup Animation</p>
                      <p className="text-xs text-white/50">
                        Show elegant animation when browser opens
                      </p>
                    </div>
                  </div>
                  <Toggle
                    enabled={showStartupAnimation}
                    onChange={(enabled) => {
                      setShowStartupAnimation(enabled);
                      startupAnimationUtils.setAlwaysShow(enabled);
                    }}
                  />
                </div>

                {/* Preview/Test Startup Animation Button */}
                  <button
                  onClick={() => {
                    // Reset the "seen" flag so animation shows on next reload
                    startupAnimationUtils.resetForTesting();
                    // Hide web content before reload to prevent flash
                    window.lockin?.hideWebContent?.();
                    // Reload to see the animation
                    window.location.reload();
                  }}
                  className="w-full mt-2 px-4 py-2 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 text-sm transition-colors flex items-center justify-center gap-2"
                >
                  <Sparkles className="w-4 h-4" />
                  Preview Startup Animation
                  </button>

                {/* Custom Welcome Background */}
                <div className="p-4 rounded-xl bg-white/5 mt-4">
                  <div className="flex items-center gap-3 mb-3">
                    <ImageIcon className="w-5 h-5 text-indigo-400" />
                    <div>
                      <p className="text-sm font-medium text-white">Welcome Screen Background</p>
                      <p className="text-xs text-white/50">Add a custom background image</p>
                    </div>
                  </div>
                  
                  {/* Preview */}
                  {theme.welcomeBackground && (
                    <div className="relative mb-3 rounded-lg overflow-hidden h-32">
                      <img 
                        src={theme.welcomeBackground} 
                        alt="Background preview" 
                        className="w-full h-full object-cover"
                      />
                      <div 
                        className="absolute inset-0 bg-black" 
                        style={{ opacity: theme.welcomeBackgroundDim ?? 0.7 }}
                      />
                      <button
                        onClick={() => onThemeChange({ ...theme, welcomeBackground: undefined })}
                        className="absolute top-2 right-2 p-1 rounded-full bg-black/50 hover:bg-black/70 text-white/70 hover:text-white transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                      <span className="absolute bottom-2 left-2 text-[10px] text-white/50 bg-black/30 px-1.5 py-0.5 rounded">
                        Full resolution preserved
                      </span>
                    </div>
                  )}
                  
                  {/* Upload Button */}
                  <div className="flex gap-2">
                    <label className="flex-1 flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white/70 hover:text-white cursor-pointer transition-colors text-sm">
                      <Upload className="w-4 h-4" />
                      {theme.welcomeBackground ? 'Change Image' : 'Choose Image'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = (event) => {
                              const dataUrl = event.target?.result as string;
                              onThemeChange({ 
                                ...theme, 
                                welcomeBackground: dataUrl,
                                welcomeBackgroundDim: theme.welcomeBackgroundDim ?? 0.7
                              });
                            };
                            reader.readAsDataURL(file);
                          }
                        }}
                      />
                    </label>
                  </div>
                  
                  {/* Dim Slider */}
                  {theme.welcomeBackground && (
                    <div className="mt-4">
                      <p className="text-xs text-white/50 mb-2">
                        Background Dim: {Math.round((theme.welcomeBackgroundDim ?? 0.7) * 100)}%
                      </p>
                      <input
                        type="range"
                        min="0"
                        max="90"
                        value={(theme.welcomeBackgroundDim ?? 0.7) * 100}
                        onChange={(e) => onThemeChange({ 
                          ...theme, 
                          welcomeBackgroundDim: parseInt(e.target.value) / 100 
                        })}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'performance' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-display font-semibold text-white mb-2">
                  Performance
                </h3>
                <p className="text-sm text-white/50 mb-4">
                  Optimize browser performance for smoother experience on any device
                </p>

                {/* Quick Performance Mode Toggle */}
                <div className="flex items-center justify-between p-4 rounded-xl bg-gradient-to-r from-indigo-500/20 to-purple-500/20 border border-indigo-500/30 mb-6">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-indigo-500/20">
                      <Zap className="w-5 h-5 text-indigo-400" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-white">Performance Mode</p>
                      <p className="text-xs text-white/50">
                        Enable all optimizations for maximum speed
                      </p>
                    </div>
                  </div>
                  <Toggle
                    enabled={isPerformanceMode}
                    onChange={(enabled) => enabled ? enablePerformanceMode() : disablePerformanceMode()}
                  />
                </div>

                {/* Individual Settings */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between p-4 rounded-xl bg-white/5">
                    <div>
                      <p className="text-sm font-medium text-white">Reduced Motion</p>
                      <p className="text-xs text-white/50">
                        Disable animations for faster rendering
                      </p>
                    </div>
                    <Toggle
                      enabled={perfSettings.reducedMotion}
                      onChange={(enabled) => updatePerfSettings({ reducedMotion: enabled })}
                    />
                  </div>

                  <div className="flex items-center justify-between p-4 rounded-xl bg-white/5">
                    <div>
                      <p className="text-sm font-medium text-white">Reduced Blur Effects</p>
                      <p className="text-xs text-white/50">
                        Replace glass effects with solid backgrounds
                      </p>
                    </div>
                    <Toggle
                      enabled={perfSettings.reducedBlur}
                      onChange={(enabled) => updatePerfSettings({ reducedBlur: enabled })}
                    />
                  </div>

                  <div className="flex items-center justify-between p-4 rounded-xl bg-white/5">
                    <div>
                      <p className="text-sm font-medium text-white">Reduced Visual Effects</p>
                      <p className="text-xs text-white/50">
                        Disable shadows, glows, and gradients
                      </p>
                    </div>
                    <Toggle
                      enabled={perfSettings.reducedEffects}
                      onChange={(enabled) => updatePerfSettings({ reducedEffects: enabled })}
                    />
                  </div>
                </div>

                {/* Performance Tips */}
                <div className="mt-6 p-4 rounded-xl bg-amber-500/10 border border-amber-500/20">
                  <p className="text-sm font-medium text-amber-400 mb-2">💡 Performance Tips</p>
                  <ul className="text-xs text-white/60 space-y-1">
                    <li>• Close unused tabs to free up memory</li>
                    <li>• Disable extensions you don't need</li>
                    <li>• Enable Performance Mode on older devices</li>
                    <li>• Clear browsing data periodically</li>
                  </ul>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-6">
              <h3 className="text-lg font-display font-semibold text-white mb-4">
                Privacy & Security
              </h3>

              <div className="space-y-3">
                {[
                  { key: 'blockTrackers', label: 'Block Trackers', desc: 'Prevent tracking scripts from monitoring your activity' },
                  { key: 'blockAds', label: 'Block Ads', desc: 'Hide advertisements and ad-related content' },
                  { key: 'doNotTrack', label: 'Send Do Not Track', desc: 'Request websites not to track you' },
                  { key: 'httpsOnly', label: 'HTTPS Only', desc: 'Automatically upgrade connections to HTTPS' },
                  { key: 'clearOnExit', label: 'Clear on Exit', desc: 'Delete browsing data when closing the browser' },
                ].map((setting) => (
                  <div
                    key={setting.key}
                    className="flex items-center justify-between p-4 rounded-xl bg-white/5"
                  >
                    <div>
                      <p className="text-sm font-medium text-white">{setting.label}</p>
                      <p className="text-xs text-white/50">{setting.desc}</p>
                    </div>
                    <Toggle
                      enabled={(privacySettings as any)[setting.key]}
                      onChange={(enabled) => handlePrivacyChange(setting.key, enabled)}
                    />
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-white/5">
                <p className="text-sm font-medium text-white mb-3">Clear Browsing Data</p>
                <div className="flex flex-wrap gap-2">
                  {['history', 'cookies', 'cache', 'all'].map((type) => (
                    <button
                      key={type}
                      onClick={() => handleClearData(type)}
                      disabled={clearingData !== null}
                      className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm transition-colors ${
                        clearingData === type 
                          ? 'bg-red-500/30 text-red-300 cursor-wait' 
                          : clearingData !== null
                            ? 'bg-red-500/5 text-red-400/50 cursor-not-allowed'
                            : 'bg-red-500/10 hover:bg-red-500/20 text-red-400'
                      }`}
                    >
                      <Trash2 className={`w-4 h-4 ${clearingData === type ? 'animate-pulse' : ''}`} />
                      {clearingData === type ? 'Clearing...' : `Clear ${type.charAt(0).toUpperCase() + type.slice(1)}`}
                    </button>
                  ))}
                </div>
              </div>
              
              {/* Focus Lock Emergency Reset */}
              <div className="pt-4 border-t border-white/5">
                <p className="text-sm font-medium text-white mb-2">Focus Lock Reset</p>
                <p className="text-xs text-white/40 mb-3">
                  If Focus Lock is stuck or blocking apps after your session ended, use this to force reset it.
                </p>
                <button
                  onClick={async () => {
                    try {
                      await window.lockin?.focusLockForceUnlock?.();
                      alert('Focus Lock has been reset. You can now access other apps.');
                    } catch {
                      alert('Failed to reset Focus Lock. Please try again.');
                    }
                  }}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg bg-orange-500/10 hover:bg-orange-500/20 text-orange-400 text-sm transition-colors"
                >
                  <Unlock className="w-4 h-4" />
                  Force Unlock Focus Lock
                </button>
              </div>
              
              {/* Content Filter Whitelist */}
              <div className="pt-4 border-t border-white/5">
                <p className="text-sm font-medium text-white mb-2">Always Allowed Sites</p>
                <p className="text-xs text-white/40 mb-3">
                  Sites on this list will never be blocked, regardless of your focus session goals.
                </p>
                <WhitelistManager />
              </div>
              
              {/* Keyword Whitelist */}
              <div className="pt-4 border-t border-white/5">
                <p className="text-sm font-medium text-white mb-2">Always Allowed Keywords</p>
                <p className="text-xs text-white/40 mb-3">
                  Search queries or URLs containing these keywords will never be blocked. Useful for research topics.
                </p>
                <KeywordWhitelistManager />
              </div>
            </div>
          )}

          {activeTab === 'passwords' && (
            <div className="space-y-6">
              {/* Edit Modal */}
              <AnimatePresence>
                {editingPassword && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
                    onClick={(e) => e.target === e.currentTarget && setEditingPassword(null)}
                  >
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className="w-full max-w-md p-6 rounded-2xl bg-[#1a1a2e] border border-white/10"
                    >
                      <h3 className="text-lg font-semibold text-white mb-4">Edit Password</h3>
                      
                      <div className="space-y-4">
                        <div>
                          <label className="block text-sm text-white/60 mb-1">Domain</label>
                          <input
                            type="text"
                            value={editingPassword.domain}
                            onChange={(e) => setEditingPassword({ ...editingPassword, domain: e.target.value })}
                            className="w-full px-4 py-2.5 rounded-xl bg-black/30 border border-white/10 text-white placeholder-white/30 focus:border-indigo-500/50 transition-colors"
                          />
                        </div>
                        
                        <div>
                          <label className="block text-sm text-white/60 mb-1">Username / Email</label>
                          <input
                            type="text"
                            value={editingPassword.username}
                            onChange={(e) => setEditingPassword({ ...editingPassword, username: e.target.value })}
                            className="w-full px-4 py-2.5 rounded-xl bg-black/30 border border-white/10 text-white placeholder-white/30 focus:border-indigo-500/50 transition-colors"
                          />
                        </div>
                        
                        <div>
                          <label className="block text-sm text-white/60 mb-1">Password</label>
                          <div className="relative">
                            <input
                              type={showEditPassword ? 'text' : 'password'}
                              value={editingPassword.password}
                              onChange={(e) => setEditingPassword({ ...editingPassword, password: e.target.value })}
                              className="w-full px-4 py-2.5 pr-12 rounded-xl bg-black/30 border border-white/10 text-white placeholder-white/30 focus:border-indigo-500/50 transition-colors font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => setShowEditPassword(!showEditPassword)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-white/10 transition-colors"
                            >
                              {showEditPassword ? (
                                <EyeOff className="w-4 h-4 text-white/40" />
                              ) : (
                                <Eye className="w-4 h-4 text-white/40" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                      
                      <div className="flex gap-3 mt-6">
                        <button
                          onClick={() => setEditingPassword(null)}
                          className="flex-1 px-4 py-2.5 rounded-xl bg-white/5 text-white/70 hover:bg-white/10 transition-colors"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={handleSaveEdit}
                          disabled={savingEdit}
                          className="flex-1 px-4 py-2.5 rounded-xl bg-indigo-500 text-white hover:bg-indigo-600 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {savingEdit ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <>
                              <Save className="w-4 h-4" />
                              Save Changes
                            </>
                          )}
                        </button>
                      </div>
                    </motion.div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-display font-semibold text-white">
                  Saved Passwords
                </h3>
                <button
                  onClick={loadPasswords}
                  className="text-sm text-indigo-400 hover:text-indigo-300"
                >
                  Refresh
                </button>
              </div>

              {loadingPasswords ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                </div>
              ) : savedPasswords.length === 0 ? (
                <div className="text-center py-12">
                  <Lock className="w-12 h-12 mx-auto mb-3 text-white/20" />
                  <p className="text-white/50">No saved passwords</p>
                  <p className="text-sm text-white/30 mt-1">
                    Passwords will appear here when you save them from login forms
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2">
                  <AnimatePresence>
                    {savedPasswords.map((password) => (
                      <PasswordItem
                        key={password.id}
                        password={password}
                        isRevealed={revealedPasswords.has(password.id)}
                        copiedId={copiedId}
                        deletingId={deletingId}
                        onReveal={() => handleRevealPassword(password)}
                        onCopy={() => handleCopyUsername(password.username, password.id)}
                        onEdit={() => handleEditPassword(password)}
                        onDelete={() => handleDeletePassword(password.id)}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              )}

              <div className="pt-4 border-t border-white/5">
                <p className="text-xs text-white/40">
                  Passwords are encrypted using your system's secure storage and never sent to any server.
                  Click the eye icon to reveal a password (auto-hides after 10 seconds).
                </p>
              </div>
            </div>
          )}

          {activeTab === 'ai' && (
            <div className="space-y-6">
              <h3 className="text-lg font-display font-semibold text-white mb-4">
                AI Configuration
              </h3>

              <div className="p-4 rounded-xl bg-white/5">
                <label className="block text-sm font-medium text-white mb-2">
                  OpenAI API Key
                </label>
                <p className="text-xs text-white/50 mb-3">
                  Enter your OpenAI API key to enable AI-powered focus detection and session summaries.
                </p>
                <div className="relative">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="sk-..."
                    className="w-full px-4 py-3 pr-20 rounded-xl bg-black/30 border border-white/10 text-white placeholder-white/30 font-mono text-sm focus:border-indigo-500/50 transition-colors"
                  />
                  <button
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="absolute right-12 top-1/2 -translate-y-1/2 p-1.5 rounded hover:bg-white/10 transition-colors"
                  >
                    {showApiKey ? (
                      <EyeOff className="w-4 h-4 text-white/40" />
                    ) : (
                      <Eye className="w-4 h-4 text-white/40" />
                    )}
                  </button>
                  <button
                    onClick={handleSaveApiKey}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded bg-indigo-500/20 hover:bg-indigo-500/30 transition-colors"
                  >
                    {apiKeySaved ? (
                      <Check className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Check className="w-4 h-4 text-indigo-400" />
                    )}
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/20">
                <p className="text-sm text-indigo-300">
                  <strong>Note:</strong> Without an API key, the browser will use basic pattern matching for distraction detection. 
                  With an API key, you'll get intelligent, context-aware focus assistance powered by GPT-4.
                </p>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default SettingsModal;

