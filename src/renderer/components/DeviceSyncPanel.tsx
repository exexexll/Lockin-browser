import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  X,
  Laptop,
  Smartphone,
  Monitor,
  RefreshCw,
  Send,
  Clock,
  Cloud,
  CloudOff,
  LogIn,
  UserPlus,
  Mail,
  Lock,
  User,
  LogOut,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

interface Device {
  id: string;
  name: string;
  type: 'desktop' | 'mobile' | 'web';
  platform: string;
  isOnline: boolean;
  lastSeenAt: string;
  tabCount: number;
}

interface AuthUser {
  id: string;
  email: string;
  name: string;
}

interface DeviceSyncPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onSendTab: (deviceId: string, url: string, title: string) => void;
}

const DeviceIcon: React.FC<{ type: Device['type'] }> = ({ type }) => {
  const cls = "w-5 h-5";
  switch (type) {
    case 'mobile': return <Smartphone className={cls} />;
    case 'web': return <Monitor className={cls} />;
    default: return <Laptop className={cls} />;
  }
};

const formatTime = (dateStr: string): string => {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

export const DeviceSyncPanel: React.FC<DeviceSyncPanelProps> = ({
  isOpen,
  onClose,
  onSendTab,
}) => {
  const { accentColor } = useTheme();
  
  // Auth state
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Sync state
  const [devices, setDevices] = useState<Device[]>([]);
  const [currentDeviceId, setCurrentDeviceId] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  // Check auth status on mount
  useEffect(() => {
    if (!isOpen) return;

    const checkAuth = async () => {
      setIsLoading(true);
      try {
        // First check cloud sync status
        const status = await window.lockin?.getAuthStatus?.();
        if (status?.isAuthenticated && status.user) {
          setIsAuthenticated(true);
          setUser(status.user);
          setIsConnected(status.isConnected);
          await loadDevices();
        } else {
          // Not cloud authenticated - check if we have a local profile
          // and pre-fill the email
          const currentProfile = await window.lockin?.getCurrentProfile?.();
          if (currentProfile) {
            setEmail(currentProfile.email || '');
          }
          setIsAuthenticated(false);
          setUser(null);
        }
      } catch (error) {
        console.error('Auth check failed:', error);
      } finally {
        setIsLoading(false);
      }
    };

    checkAuth();

    // Listen for sync status changes
    const unsubscribe = window.lockin?.onSyncStatusChanged?.((status: { isConnected: boolean }) => {
      setIsConnected(status.isConnected);
    });

    return () => {
      unsubscribe?.();
    };
  }, [isOpen]);

  const loadDevices = useCallback(async () => {
    try {
      const result = await window.lockin?.getDevices?.();
      if (result) {
        setDevices(result.devices || []);
        setCurrentDeviceId(result.currentDeviceId);
        setIsConnected(result.isConnected);
      }
    } catch (error) {
      console.error('Failed to load devices:', error);
    }
  }, []);

  const handleLogin = async () => {
    console.log('[DeviceSyncPanel] handleLogin called, email:', email, 'password length:', password?.length);
    console.log('[DeviceSyncPanel] window.lockin exists:', !!window.lockin);
    console.log('[DeviceSyncPanel] window.lockin.authLogin exists:', typeof window.lockin?.authLogin);
    
    if (!email || !password) {
      setAuthError('Please enter email and password');
      return;
    }

    setAuthLoading(true);
    setAuthError('');

    try {
      console.log('[DeviceSyncPanel] Calling authLogin with email:', email);
      
      if (!window.lockin?.authLogin) {
        console.error('[DeviceSyncPanel] authLogin is not defined on window.lockin!');
        setAuthError('Authentication service not available');
        setAuthLoading(false);
        return;
      }
      
      const result = await window.lockin.authLogin(email, password);
      console.log('[DeviceSyncPanel] authLogin result:', result);
      
      if (result?.success) {
        setIsAuthenticated(true);
        setUser(result.user);
        setEmail('');
        setPassword('');
        await loadDevices();
      } else {
        setAuthError(result?.error || 'Login failed');
      }
    } catch (error: any) {
      console.error('[DeviceSyncPanel] Login error:', error);
      setAuthError(error.message || 'Login failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!email || !password || !name) {
      setAuthError('Please fill all fields');
      return;
    }

    setAuthLoading(true);
    setAuthError('');

    try {
      const result = await window.lockin?.authRegister?.(email, password, name);
      if (result?.success) {
        setIsAuthenticated(true);
        setUser(result.user);
        setEmail('');
        setPassword('');
        setName('');
        await loadDevices();
      } else {
        setAuthError(result?.error || 'Registration failed');
      }
    } catch (error: any) {
      setAuthError(error.message || 'Registration failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await window.lockin?.authLogout?.();
      setIsAuthenticated(false);
      setUser(null);
      setDevices([]);
      setIsConnected(false);
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await window.lockin?.syncNow?.();
      await loadDevices();
    } finally {
      setIsSyncing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="w-full max-w-sm bg-[#0f0f14] rounded-xl shadow-2xl border border-white/10 overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {isConnected ? (
              <Cloud className="w-5 h-5 text-green-400" />
            ) : (
              <CloudOff className="w-5 h-5 text-white/40" />
            )}
            <h2 className="font-medium text-white">Device Sync</h2>
          </div>
          <div className="flex items-center gap-2">
            {isAuthenticated && (
              <button
                onClick={handleSync}
                disabled={isSyncing || !isConnected}
                className="p-1.5 hover:bg-white/10 rounded disabled:opacity-50"
                title="Sync now"
              >
                <RefreshCw className={`w-4 h-4 text-white/60 ${isSyncing ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button onClick={onClose} className="p-1 hover:bg-white/10 rounded">
              <X className="w-4 h-4 text-white/60" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-4">
          {isLoading ? (
            <div className="py-8 text-center">
              <RefreshCw className="w-6 h-6 text-white/40 animate-spin mx-auto" />
            </div>
          ) : !isAuthenticated ? (
            // Auth Form
            <div className="space-y-4">
              <div className="text-center mb-4">
                <div className="w-12 h-12 rounded-full bg-indigo-500/20 flex items-center justify-center mx-auto mb-3">
                  <Cloud className="w-6 h-6 text-indigo-400" />
                </div>
                <h3 className="text-white font-medium">
                  {authMode === 'login' ? 'Enable Cloud Sync' : 'Enable Cloud Sync'}
                </h3>
                <p className="text-white/40 text-sm mt-1">
                  {email 
                    ? 'Enter your password to enable sync' 
                    : authMode === 'login' 
                      ? 'Sign in to sync across devices' 
                      : 'Create an account to get started'}
                </p>
              </div>

              {authError && (
                <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-lg text-red-400 text-sm">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  {authError}
                </div>
              )}

              {authMode === 'register' && (
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full Name"
                    className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-lg text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50"
                  />
                </div>
              )}

              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-lg text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50"
                />
              </div>

              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  onKeyDown={(e) => e.key === 'Enter' && (authMode === 'login' ? handleLogin() : handleRegister())}
                  className="w-full pl-10 pr-4 py-2.5 bg-white/5 border border-white/10 rounded-lg text-white placeholder-white/30 focus:outline-none focus:border-indigo-500/50"
                />
              </div>

              <button
                onClick={authMode === 'login' ? handleLogin : handleRegister}
                disabled={authLoading}
                className="w-full py-2.5 disabled:opacity-50 text-white rounded-lg font-medium flex items-center justify-center gap-2 transition-colors hover:opacity-90"
                style={{ backgroundColor: accentColor }}
              >
                {authLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : email ? (
                  <>
                    <Cloud className="w-4 h-4" />
                    Enable Cloud Sync
                  </>
                ) : authMode === 'login' ? (
                  <>
                    <LogIn className="w-4 h-4" />
                    Sign In
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    Create Account
                  </>
                )}
              </button>

              {!email && (
                <button
                  onClick={() => {
                    setAuthMode(authMode === 'login' ? 'register' : 'login');
                    setAuthError('');
                  }}
                  className="w-full py-2 text-white/50 hover:text-white/70 text-sm transition-colors"
                >
                  {authMode === 'login' 
                    ? "Don't have an account? Sign up" 
                    : 'Already have an account? Sign in'}
                </button>
              )}

              {/* DEV BYPASS - Remove before production */}
              <button
                onClick={async () => {
                  setAuthLoading(true);
                  setAuthError('');
                  try {
                    const result = await window.lockin?.devBypassAuth?.();
                    if (result?.success) {
                      setIsAuthenticated(true);
                      setUser(result.user);
                      await loadDevices();
                    } else {
                      setAuthError(result?.error || 'DEV BYPASS failed - make sure backend is running');
                    }
                  } catch (error: any) {
                    setAuthError(error.message || 'DEV BYPASS failed');
                  } finally {
                    setAuthLoading(false);
                  }
                }}
                disabled={authLoading}
                className="w-full py-2 mt-2 bg-yellow-600/20 hover:bg-yellow-600/30 text-yellow-400 text-xs rounded-lg border border-yellow-600/30 disabled:opacity-50"
              >
                {authLoading ? '⏳ Connecting...' : '🔧 DEV BYPASS (test@test.com)'}
              </button>
            </div>
          ) : (
            // Devices List
            <div className="space-y-4">
              {/* User info */}
              <div className="flex items-center justify-between p-3 bg-white/5 rounded-lg">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-indigo-500/20 flex items-center justify-center">
                    <span className="text-indigo-400 font-medium text-sm">
                      {user?.name?.charAt(0).toUpperCase()}
                    </span>
                  </div>
                  <div>
                    <p className="text-sm font-medium text-white">{user?.name}</p>
                    <p className="text-xs text-white/40">{user?.email}</p>
                  </div>
                </div>
                <button
                  onClick={handleLogout}
                  className="p-2 hover:bg-white/10 rounded-lg text-white/50 hover:text-white/70 transition-colors"
                  title="Sign out"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>

              {/* Connection status */}
              <div className={`flex items-center gap-2 px-3 py-2 rounded-lg ${
                isConnected ? 'bg-green-500/10 text-green-400' : 'bg-yellow-500/10 text-yellow-400'
              }`}>
                {isConnected ? (
                  <>
                    <CheckCircle className="w-4 h-4" />
                    <span className="text-sm">Connected to sync server</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4" />
                    <span className="text-sm">Connecting...</span>
                  </>
                )}
              </div>

              {/* Devices */}
              <div className="max-h-60 overflow-y-auto">
                {devices.length === 0 ? (
                  <div className="py-6 text-center">
                    <Monitor className="w-8 h-8 text-white/20 mx-auto mb-2" />
                    <p className="text-sm text-white/40">No other devices</p>
                    <p className="text-xs text-white/30 mt-1">Sign in on other devices to sync</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {devices.map(device => (
                      <div
                        key={device.id}
                        className={`p-3 rounded-lg border transition-colors ${
                          device.isOnline
                            ? 'bg-white/5 border-white/10'
                            : 'bg-white/2 border-white/5 opacity-60'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className={`p-2 rounded-lg ${
                            device.isOnline ? 'bg-green-500/10 text-green-400' : 'bg-white/5 text-white/40'
                          }`}>
                            <DeviceIcon type={device.type} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-medium text-white truncate">{device.name}</p>
                              {device.id === currentDeviceId && (
                                <span className="text-[10px] px-1.5 py-0.5 bg-indigo-500/20 text-indigo-400 rounded">
                                  This device
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-xs text-white/40 mt-0.5">
                              {device.isOnline ? (
                                <span className="text-green-400">Online</span>
                              ) : (
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {formatTime(device.lastSeenAt)}
                                </span>
                              )}
                              <span>• {device.tabCount} tabs</span>
                            </div>
                          </div>
                          {device.isOnline && device.id !== currentDeviceId && (
                            <button
                              onClick={() => onSendTab(device.id, '', '')}
                              className="p-2 hover:bg-white/10 rounded-lg transition-colors"
                              title="Send current tab"
                            >
                              <Send className="w-4 h-4 text-white/50" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};

export default DeviceSyncPanel;
