import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  User,
  Mail,
  Lock,
  LogIn,
  UserPlus,
  LogOut,
  Check,
  AlertCircle,
  ChevronRight,
} from 'lucide-react';

interface Profile {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
}

interface ProfileModalProps {
  onClose: () => void;
  currentProfile: Profile | null;
  profiles: Profile[];
  onLogin: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  onLogout: () => Promise<void>;
  onCreateProfile: (name: string, email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  onSwitchProfile: (profileId: string) => Promise<void>;
}

const ProfileModal: React.FC<ProfileModalProps> = ({
  onClose,
  currentProfile,
  profiles,
  onLogin,
  onLogout,
  onCreateProfile,
  onSwitchProfile,
}) => {
  const [mode, setMode] = useState<'view' | 'login' | 'register'>('view');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!email || !password) {
      setError('Please fill in all fields');
      return;
    }

    setLoading(true);
    setError('');

    const result = await onLogin(email, password);
    
    setLoading(false);
    if (result.success) {
      onClose();
    } else {
      setError(result.error || 'Login failed');
    }
  };

  const handleRegister = async () => {
    if (!name || !email || !password) {
      setError('Please fill in all fields');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }

    setLoading(true);
    setError('');

    const result = await onCreateProfile(name, email, password);
    
    setLoading(false);
    if (result.success) {
      onClose();
    } else {
      setError(result.error || 'Registration failed');
    }
  };

  const handleLogout = async () => {
    await onLogout();
    setMode('view');
  };

  const resetForm = () => {
    setName('');
    setEmail('');
    setPassword('');
    setError('');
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
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="w-full max-w-md glass-heavy rounded-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-white/5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center">
              <User className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-lg font-display font-semibold text-white">
                {mode === 'view' ? 'Profile' : mode === 'login' ? 'Sign In' : 'Create Account'}
              </h2>
              <p className="text-sm text-white/50">
                {currentProfile ? currentProfile.email : 'Manage your profiles'}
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
        <div className="p-5">
          <AnimatePresence mode="wait">
            {mode === 'view' && (
              <motion.div
                key="view"
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 20 }}
              >
                {currentProfile ? (
                  <div className="space-y-4">
                    {/* Current profile */}
                    <div className="p-4 rounded-xl bg-white/5">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-12 h-12 rounded-full bg-gradient-to-br from-indigo-500 to-purple-500 flex items-center justify-center">
                          <span className="text-lg font-semibold text-white">
                            {currentProfile.name.charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <div>
                          <p className="font-medium text-white">{currentProfile.name}</p>
                          <p className="text-sm text-white/50">{currentProfile.email}</p>
                        </div>
                        <Check className="w-5 h-5 text-emerald-400 ml-auto" />
                      </div>
                    </div>

                    {/* Other profiles */}
                    {profiles.filter(p => p.id !== currentProfile.id).length > 0 && (
                      <div>
                        <p className="text-xs font-medium text-white/40 uppercase tracking-wider mb-2">
                          Other Profiles
                        </p>
                        <div className="space-y-2">
                          {profiles.filter(p => p.id !== currentProfile.id).map((profile) => (
                            <button
                              key={profile.id}
                              onClick={() => onSwitchProfile(profile.id)}
                              className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-white/5 transition-colors"
                            >
                              <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center">
                                <span className="text-sm font-medium text-white/70">
                                  {profile.name.charAt(0).toUpperCase()}
                                </span>
                              </div>
                              <div className="text-left">
                                <p className="text-sm font-medium text-white/80">{profile.name}</p>
                                <p className="text-xs text-white/40">{profile.email}</p>
                              </div>
                              <ChevronRight className="w-4 h-4 text-white/30 ml-auto" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Actions */}
                    <div className="flex gap-2 pt-4">
                      <button
                        onClick={() => { resetForm(); setMode('register'); }}
                        className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-white/70 text-sm font-medium transition-colors"
                      >
                        <UserPlus className="w-4 h-4" />
                        Add Profile
                      </button>
                      <button
                        onClick={handleLogout}
                        className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-sm font-medium transition-colors"
                      >
                        <LogOut className="w-4 h-4" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="text-center py-6">
                      <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center mx-auto mb-4">
                        <User className="w-8 h-8 text-white/30" />
                      </div>
                      <p className="text-white/70 mb-1">You're browsing as a guest</p>
                      <p className="text-sm text-white/40">Sign in to sync your sessions across devices</p>
                    </div>

                    <div className="flex gap-2">
                      <button
                        onClick={() => { resetForm(); setMode('login'); }}
                        className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-medium transition-colors"
                      >
                        <LogIn className="w-4 h-4" />
                        Sign In
                      </button>
                      <button
                        onClick={() => { resetForm(); setMode('register'); }}
                        className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-white/70 font-medium transition-colors"
                      >
                        <UserPlus className="w-4 h-4" />
                        Create Account
                      </button>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {(mode === 'login' || mode === 'register') && (
              <motion.div
                key={mode}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="space-y-4"
              >
                {mode === 'register' && (
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-white/70 mb-2">
                      <User className="w-4 h-4" />
                      Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder-white/30 focus:border-indigo-500/50 transition-colors"
                    />
                  </div>
                )}

                <div>
                  <label className="flex items-center gap-2 text-sm font-medium text-white/70 mb-2">
                    <Mail className="w-4 h-4" />
                    Email
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="your@email.com"
                    className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder-white/30 focus:border-indigo-500/50 transition-colors"
                  />
                </div>

                <div>
                  <label className="flex items-center gap-2 text-sm font-medium text-white/70 mb-2">
                    <Lock className="w-4 h-4" />
                    Password
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white placeholder-white/30 focus:border-indigo-500/50 transition-colors"
                  />
                </div>

                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-center gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm"
                  >
                    <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    {error}
                  </motion.div>
                )}

                <div className="flex gap-2 pt-2">
                  <button
                    onClick={() => { resetForm(); setMode('view'); }}
                    className="px-4 py-2.5 rounded-xl text-white/60 hover:text-white hover:bg-white/5 transition-colors"
                  >
                    Back
                  </button>
                  <button
                    onClick={mode === 'login' ? handleLogin : handleRegister}
                    disabled={loading}
                    className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white font-medium transition-colors disabled:opacity-50"
                  >
                    {loading ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full loading-spinner" />
                    ) : mode === 'login' ? (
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
                </div>

                <p className="text-center text-sm text-white/40">
                  {mode === 'login' ? (
                    <>
                      Don't have an account?{' '}
                      <button
                        onClick={() => { resetForm(); setMode('register'); }}
                        className="text-indigo-400 hover:underline"
                      >
                        Create one
                      </button>
                    </>
                  ) : (
                    <>
                      Already have an account?{' '}
                      <button
                        onClick={() => { resetForm(); setMode('login'); }}
                        className="text-indigo-400 hover:underline"
                      >
                        Sign in
                      </button>
                    </>
                  )}
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </motion.div>
  );
};

export default ProfileModal;

