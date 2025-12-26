import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type { AuthTokens, User, AuthSession, LoginRequest, RegisterRequest } from '@lockin/shared';
import { generateUUID } from '@lockin/shared';

// Get API URL from Expo config (same as sync.ts and api.ts)
const getApiUrl = (): string => {
  // Check for explicit environment variable in Expo config
  const envUrl = Constants.expoConfig?.extra?.apiUrl;
  if (envUrl) return envUrl;
  
  // In development, get the host from Expo's hostUri
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    return `http://${host}:3001`;
  }
  
  // Fallback for simulator
  return 'http://localhost:3001';
};

const API_URL = getApiUrl();
console.log('[AuthService] API URL:', API_URL);

const STORAGE_KEYS = {
  ACCESS_TOKEN: 'lockin_access_token',
  REFRESH_TOKEN: 'lockin_refresh_token',
  DEVICE_ID: 'lockin_device_id',
  USER: 'lockin_user',
};

class AuthService {
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private deviceId: string | null = null;
  private user: User | null = null;
  private initialized = false;

  async initialize(): Promise<{ user: User | null; isAuthenticated: boolean }> {
    if (this.initialized) {
      return { user: this.user, isAuthenticated: !!this.accessToken };
    }

    try {
      // Load stored credentials
      this.accessToken = await SecureStore.getItemAsync(STORAGE_KEYS.ACCESS_TOKEN);
      this.refreshToken = await SecureStore.getItemAsync(STORAGE_KEYS.REFRESH_TOKEN);
      this.deviceId = await SecureStore.getItemAsync(STORAGE_KEYS.DEVICE_ID);
      
      const userJson = await SecureStore.getItemAsync(STORAGE_KEYS.USER);
      if (userJson) {
        try {
          this.user = JSON.parse(userJson);
        } catch {
          this.user = null;
        }
      }

      // Generate device ID if not exists
      if (!this.deviceId) {
        this.deviceId = generateUUID();
        await SecureStore.setItemAsync(STORAGE_KEYS.DEVICE_ID, this.deviceId);
      }

      // Validate token
      if (this.accessToken) {
        try {
          const user = await this.getCurrentUser();
          this.initialized = true;
          return { user, isAuthenticated: true };
        } catch {
          // Token invalid, try refresh
          if (this.refreshToken) {
            try {
              await this.refreshTokens();
              const user = await this.getCurrentUser();
              this.initialized = true;
              return { user, isAuthenticated: true };
            } catch {
              // Refresh failed, clear credentials
              await this.logout();
            }
          } else {
            await this.clearCredentials();
          }
        }
      }

      this.initialized = true;
      return { user: null, isAuthenticated: false };
    } catch (error) {
      console.error('[AuthService] Initialize error:', error);
      this.initialized = true;
      return { user: null, isAuthenticated: false };
    }
  }

  async register(email: string, password: string, name: string): Promise<{ user: User; tokens: AuthTokens }> {
    console.log('[AuthService] Registering user:', email);
    
    const deviceInfo = await this.getDeviceInfo();
    console.log('[AuthService] Device info:', JSON.stringify(deviceInfo));
    
    const requestBody = {
      email,
      password,
      name,
      device_info: deviceInfo,
    };
    
    console.log('[AuthService] Register request to:', `${API_URL}/api/auth/register`);
    
    const response = await fetch(`${API_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody as RegisterRequest),
    });

    const data = await response.json();
    console.log('[AuthService] Register response status:', response.status);
    console.log('[AuthService] Register response:', JSON.stringify(data));
    
    if (!response.ok || !data.success) {
      const errorMsg = data.error || data.details?.[0]?.message || 'Registration failed';
      console.error('[AuthService] Register error:', errorMsg);
      throw new Error(errorMsg);
    }

    await this.saveCredentials(data.data.tokens, data.data.user);
    console.log('[AuthService] Registration successful, tokens saved');
    
    return { user: data.data.user, tokens: data.data.tokens };
  }

  async login(email: string, password: string): Promise<{ user: User; tokens: AuthTokens }> {
    console.log('[AuthService] Logging in user:', email);
    
    const deviceInfo = await this.getDeviceInfo();
    console.log('[AuthService] Device info:', JSON.stringify(deviceInfo));
    
    console.log('[AuthService] Login request to:', `${API_URL}/api/auth/login`);
    
    const response = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        device_info: deviceInfo,
      } as LoginRequest),
    });

    const data = await response.json();
    console.log('[AuthService] Login response status:', response.status);
    
    if (!response.ok || !data.success) {
      const errorMsg = data.error || 'Login failed';
      console.error('[AuthService] Login error:', errorMsg);
      throw new Error(errorMsg);
    }

    await this.saveCredentials(data.data.tokens, data.data.user);
    console.log('[AuthService] Login successful, tokens saved');
    
    return { user: data.data.user, tokens: data.data.tokens };
  }

  async logout(): Promise<void> {
    if (this.accessToken) {
      try {
        await fetch(`${API_URL}/api/auth/logout`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.accessToken}`,
          },
        });
      } catch {
        // Ignore logout API errors
      }
    }

    await this.clearCredentials();
  }

  async getCurrentUser(): Promise<User> {
    const response = await this.authenticatedFetch(`${API_URL}/api/auth/me`);
    const data = await response.json();
    
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to get user');
    }

    this.user = data.data;
    await SecureStore.setItemAsync(STORAGE_KEYS.USER, JSON.stringify(this.user));
    
    return data.data;
  }

  async getSessions(): Promise<AuthSession[]> {
    const response = await this.authenticatedFetch(`${API_URL}/api/auth/sessions`);
    const data = await response.json();
    
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to get sessions');
    }
    
    return data.data;
  }

  async revokeSession(sessionId: string): Promise<void> {
    const response = await this.authenticatedFetch(`${API_URL}/api/auth/sessions/${sessionId}`, {
      method: 'DELETE',
    });
    
    const data = await response.json();
    
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to revoke session');
    }
  }

  async authenticatedFetch(url: string, options: RequestInit = {}): Promise<Response> {
    if (!this.accessToken) {
      throw new Error('Not authenticated');
    }

    let response = await fetch(url, {
      ...options,
      headers: {
        ...options.headers,
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.accessToken}`,
        'X-Device-Id': this.deviceId || '',
      },
    });

    // Handle token expiration
    if (response.status === 401) {
      if (this.refreshToken) {
        try {
          await this.refreshTokens();
          // Retry with new token
          response = await fetch(url, {
            ...options,
            headers: {
              ...options.headers,
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${this.accessToken}`,
              'X-Device-Id': this.deviceId || '',
            },
          });
        } catch {
          throw new Error('Session expired');
        }
      } else {
        throw new Error('Session expired');
      }
    }

    return response;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  getRefreshToken(): string | null {
    return this.refreshToken;
  }

  getDeviceId(): string | null {
    return this.deviceId;
  }

  getUser(): User | null {
    return this.user;
  }

  isAuthenticated(): boolean {
    return !!this.accessToken && !!this.user;
  }

  private async refreshTokens(): Promise<void> {
    if (!this.refreshToken || !this.deviceId) {
      throw new Error('No refresh token available');
    }

    const response = await fetch(`${API_URL}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refresh_token: this.refreshToken,
        device_id: this.deviceId,
      }),
    });

    const data = await response.json();
    
    if (!response.ok || !data.success) {
      await this.clearCredentials();
      throw new Error(data.error || 'Token refresh failed');
    }

    this.accessToken = data.data.access_token;
    this.refreshToken = data.data.refresh_token;
    
    await SecureStore.setItemAsync(STORAGE_KEYS.ACCESS_TOKEN, data.data.access_token);
    await SecureStore.setItemAsync(STORAGE_KEYS.REFRESH_TOKEN, data.data.refresh_token);
  }

  private async saveCredentials(tokens: AuthTokens, user: User): Promise<void> {
    this.accessToken = tokens.access_token;
    this.refreshToken = tokens.refresh_token;
    this.user = user;

    await Promise.all([
      SecureStore.setItemAsync(STORAGE_KEYS.ACCESS_TOKEN, tokens.access_token),
      SecureStore.setItemAsync(STORAGE_KEYS.REFRESH_TOKEN, tokens.refresh_token),
      SecureStore.setItemAsync(STORAGE_KEYS.USER, JSON.stringify(user)),
    ]);
  }

  private async clearCredentials(): Promise<void> {
    this.accessToken = null;
    this.refreshToken = null;
    this.user = null;

    await Promise.all([
      SecureStore.deleteItemAsync(STORAGE_KEYS.ACCESS_TOKEN),
      SecureStore.deleteItemAsync(STORAGE_KEYS.REFRESH_TOKEN),
      SecureStore.deleteItemAsync(STORAGE_KEYS.USER),
    ]);
  }

  private async getDeviceInfo(): Promise<{
    device_id: string;
    device_name: string;
    device_type: 'mobile';
    platform: string;
  }> {
    const deviceName = Device.deviceName || 
      (Platform.OS === 'ios' ? 'iPhone' : 'Android Device');
    
    return {
      device_id: this.deviceId!,
      device_name: deviceName,
      device_type: 'mobile',
      platform: Platform.OS,
    };
  }
}

export const authService = new AuthService();
