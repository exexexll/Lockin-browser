import { ApiClient, ApiError } from '@lockin/api-client';
import * as SecureStore from 'expo-secure-store';
import { authService } from './auth';
import Constants from 'expo-constants';

// Get the local machine's IP for development
// In Expo Go, localhost won't work - need actual IP
const getApiUrl = () => {
  // Check for explicit environment variable in Expo config
  const envUrl = Constants.expoConfig?.extra?.apiUrl;
  if (envUrl) return envUrl;
  
  // In development, try to get the host from Expo
  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    return `http://${host}:3001`;
  }
  
  // Fallback
  return 'http://localhost:3001';
};

const API_URL = getApiUrl();
console.log('[ApiClient] API URL:', API_URL);

// Device ID that updates dynamically - use a Proxy to ensure fresh value
let cachedDeviceId = 'unknown';

// Update deviceId when auth service has it
const updateDeviceId = () => {
  const id = authService.getDeviceId();
  if (id) cachedDeviceId = id;
  return cachedDeviceId;
};

// Create API client instance with dynamic getters
export const apiClient = new ApiClient({
  baseUrl: API_URL,
  getAccessToken: () => {
    const token = authService.getAccessToken();
    // console.log('[ApiClient] getAccessToken called, hasToken:', !!token);
    return token;
  },
  getRefreshToken: () => authService.getRefreshToken(),
  onTokenRefresh: async (tokens) => {
    // Save new tokens
    await SecureStore.setItemAsync('lockin_access_token', tokens.access_token);
    await SecureStore.setItemAsync('lockin_refresh_token', tokens.refresh_token);
  },
  onAuthError: () => {
    // Handle auth error - redirect to login
    console.log('[API] Authentication error, need to re-login');
  },
  // Device ID - use a string that we keep updated
  deviceId: updateDeviceId(),
});

// Function to reinitialize API client with correct device ID after auth
export const refreshApiClientDeviceId = () => {
  const id = authService.getDeviceId();
  if (id) {
    cachedDeviceId = id;
    // Note: ApiClient stores deviceId in config, so we update the config directly
    (apiClient as any).config.deviceId = id;
    console.log('[ApiClient] Device ID updated:', id);
  }
};

// Export for convenience
export { ApiError };
export type { ApiClient };

