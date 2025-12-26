import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { authService } from '../services/auth';
import { syncService } from '../services/sync';
import { refreshApiClientDeviceId } from '../services/api';
import type { User } from '@lockin/shared';

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
}

interface AuthContextType extends AuthState {
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (email: string, password: string, name: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  clearError: () => void;
  devBypass: () => void; // DEV ONLY - Remove before production
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    isAuthenticated: false,
    isLoading: true,
    error: null,
  });

  useEffect(() => {
    // Initialize auth state
    authService.initialize().then(async ({ user, isAuthenticated }) => {
      console.log('[AuthProvider] Initialized, isAuthenticated:', isAuthenticated);
      
      // Always refresh API client device ID after init
      refreshApiClientDeviceId();
      
      setState({
        user,
        isAuthenticated,
        isLoading: false,
        error: null,
      });

      // Connect to sync service if authenticated AND not already connected
      if (isAuthenticated && user && !syncService.isOnline()) {
        try {
          const accessToken = authService.getAccessToken();
          const refreshToken = authService.getRefreshToken();
          
          if (accessToken && refreshToken) {
            console.log('[AuthProvider] Initializing sync service connection...');
            await syncService.setTokensFromAuth(accessToken, refreshToken, user);
            await syncService.connect();
            console.log('[AuthProvider] Sync service initialized');
          }
        } catch (error) {
          console.error('[AuthProvider] Failed to connect sync service:', error);
        }
      }
    }).catch((error) => {
      console.error('[AuthProvider] Initialize error:', error);
      setState({
        user: null,
        isAuthenticated: false,
        isLoading: false,
        error: error.message,
      });
    });
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setState(prev => ({ ...prev, isLoading: true, error: null }));

    try {
      const { user, tokens } = await authService.login(email, password);
      console.log('[AuthProvider] Login successful for:', email);
      
      // Refresh API client with new device ID
      refreshApiClientDeviceId();
      
      // Disconnect any existing connection first
      if (syncService.isOnline()) {
        syncService.disconnect();
      }
      
      // Pass tokens to sync service so it can connect
      await syncService.setTokensFromAuth(
        tokens.access_token,
        tokens.refresh_token,
        user
      );
      
      // Now connect to sync service
      await syncService.connect();

      setState({
        user,
        isAuthenticated: true,
        isLoading: false,
        error: null,
      });

      return { success: true };
    } catch (error: any) {
      console.error('[AuthProvider] Login error:', error);
      setState(prev => ({
        ...prev,
        isLoading: false,
        error: error.message || 'Login failed',
      }));
      return { success: false, error: error.message };
    }
  }, []);

  const register = useCallback(async (email: string, password: string, name: string) => {
    console.log('[AuthProvider] Starting registration for:', email);
    setState(prev => ({ ...prev, isLoading: true, error: null }));

    try {
      const { user, tokens } = await authService.register(email, password, name);
      console.log('[AuthProvider] Registration successful, user:', user.email);

      // Refresh API client with new device ID
      refreshApiClientDeviceId();

      // Disconnect any existing connection first
      if (syncService.isOnline()) {
        syncService.disconnect();
      }

      // Pass tokens to sync service so it can connect
      await syncService.setTokensFromAuth(
        tokens.access_token,
        tokens.refresh_token,
        user
      );
      
      // Now connect to sync service
      await syncService.connect();
      console.log('[AuthProvider] Sync service connected');

      setState({
        user,
        isAuthenticated: true,
        isLoading: false,
        error: null,
      });

      return { success: true };
    } catch (error: any) {
      console.error('[AuthProvider] Register error:', error.message);
      setState(prev => ({
        ...prev,
        isLoading: false,
        error: error.message || 'Registration failed',
      }));
      return { success: false, error: error.message };
    }
  }, []);

  const logout = useCallback(async () => {
    setState(prev => ({ ...prev, isLoading: true }));

    try {
      // Disconnect sync first
      syncService.disconnect();
      
      // Then logout
      await authService.logout();

      setState({
        user: null,
        isAuthenticated: false,
        isLoading: false,
        error: null,
      });
    } catch (error: any) {
      setState(prev => ({
        ...prev,
        isLoading: false,
        error: error.message,
      }));
    }
  }, []);

  const clearError = useCallback(() => {
    setState(prev => ({ ...prev, error: null }));
  }, []);

  // DEV ONLY - Bypass authentication for testing
  const devBypass = useCallback(() => {
    const mockUser: User = {
      id: 'dev-mobile-user',
      email: 'dev-mobile@test.com',
      name: 'Dev Mobile User',
      avatar_url: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      email_verified: true,
      subscription_tier: 'free',
    };
    setState({
      user: mockUser,
      isAuthenticated: true,
      isLoading: false,
      error: null,
    });
    console.log('[AuthProvider] DEV BYPASS - Auth bypassed for testing');
  }, []);

  return (
    <AuthContext.Provider value={{ ...state, login, register, logout, clearError, devBypass }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

