// User types
export interface User {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
  email_verified: boolean;
  subscription_tier: 'free' | 'pro' | 'team';
  subscription_expires_at?: string | null;
  created_at: string;
  updated_at: string;
}

// Device info
export interface DeviceInfo {
  id: string;
  user_id: string;
  name: string;
  type: 'desktop' | 'mobile' | 'web';
  platform: string;
  app_version?: string;
  push_token?: string;
  last_seen_at: string;
  is_online: boolean;
  created_at: string;
}

// Auth session (for managing logged in devices)
export interface AuthSession {
  id: string;
  user_id: string;
  device_id: string;
  device_name: string;
  device_type: 'desktop' | 'mobile' | 'web';
  platform: string;
  ip_address: string;
  user_agent: string;
  last_active_at: string;
  created_at: string;
  expires_at: string;
  is_current?: boolean;
}

// Auth tokens
export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: 'Bearer';
}

// Login request
export interface LoginRequest {
  email: string;
  password: string;
  device_info: {
    device_id: string;
    device_name: string;
    device_type: 'desktop' | 'mobile' | 'web';
    platform: string;
  };
}

// Register request
export interface RegisterRequest extends LoginRequest {
  name: string;
}
