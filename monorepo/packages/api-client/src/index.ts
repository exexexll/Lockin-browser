import type {
  User,
  AuthTokens,
  AuthSession,
  Tab,
  TabGroup,
  FocusSession,
  DeviceInfo,
  ResearchWorkspace,
  ResearchDelivery,
  ApiResponse,
  PaginatedResponse,
} from '@lockin/shared';

export interface ApiClientConfig {
  baseUrl: string;
  getAccessToken: () => string | null;
  getRefreshToken: () => string | null;
  onTokenRefresh?: (tokens: AuthTokens) => void;
  onAuthError?: () => void;
  deviceId: string;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  timeout?: number;
}

export class ApiClient {
  private config: ApiClientConfig;
  private isRefreshing = false;
  private refreshPromise: Promise<AuthTokens> | null = null;

  constructor(config: ApiClientConfig) {
    this.config = config;
  }

  // ============= HTTP Methods =============

  private async request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const { method = 'GET', body, headers = {}, skipAuth = false, timeout = 30000 } = options;
    
    const url = `${this.config.baseUrl}${endpoint}`;
    
    const requestHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Device-Id': this.config.deviceId,
      ...headers,
    };

    // Add auth header
    if (!skipAuth) {
      const token = this.config.getAccessToken();
      if (token) {
        requestHeaders['Authorization'] = `Bearer ${token}`;
      }
    }

    // Create abort controller for timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(url, {
        method,
        headers: requestHeaders,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      // Handle 401 - try token refresh
      if (response.status === 401 && !skipAuth) {
        try {
          await this.refreshTokens();
          // Retry original request
          return this.request(endpoint, { ...options, skipAuth: false });
        } catch {
          this.config.onAuthError?.();
          throw new Error('Authentication failed');
        }
      }

      const data = await response.json();

      if (!response.ok) {
        throw new ApiError(
          data.error || `Request failed with status ${response.status}`,
          data.code || 'REQUEST_FAILED',
          response.status,
          data.details
        );
      }

      if (data.success === false) {
        throw new ApiError(data.error, data.code, response.status, data.details);
      }

      return data.data ?? data;
    } catch (error: any) {
      clearTimeout(timeoutId);
      
      if (error.name === 'AbortError') {
        throw new ApiError('Request timeout', 'TIMEOUT', 408);
      }
      
      if (error instanceof ApiError) {
        throw error;
      }
      
      throw new ApiError(error.message || 'Network error', 'NETWORK_ERROR', 0);
    }
  }

  private async refreshTokens(): Promise<AuthTokens> {
    if (this.isRefreshing && this.refreshPromise) {
      return this.refreshPromise;
    }

    this.isRefreshing = true;
    this.refreshPromise = (async () => {
      const refreshToken = this.config.getRefreshToken();
      if (!refreshToken) {
        throw new Error('No refresh token available');
      }

      const response = await fetch(`${this.config.baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refresh_token: refreshToken,
          device_id: this.config.deviceId,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Token refresh failed');
      }

      this.config.onTokenRefresh?.(data.data);
      return data.data as AuthTokens;
    })();

    try {
      const tokens = await this.refreshPromise;
      return tokens;
    } finally {
      this.isRefreshing = false;
      this.refreshPromise = null;
    }
  }

  async get<T>(endpoint: string, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'GET' });
  }

  async post<T>(endpoint: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'POST', body });
  }

  async patch<T>(endpoint: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'PATCH', body });
  }

  async delete<T>(endpoint: string, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<T> {
    return this.request<T>(endpoint, { ...options, method: 'DELETE' });
  }

  // ============= Auth API =============

  async login(email: string, password: string, deviceInfo: {
    device_id: string;
    device_name: string;
    device_type: 'desktop' | 'mobile' | 'web';
    platform: string;
  }): Promise<{ user: User; tokens: AuthTokens; session: AuthSession }> {
    return this.post('/api/auth/login', { email, password, device_info: deviceInfo }, { skipAuth: true });
  }

  async register(email: string, password: string, name: string, deviceInfo: {
    device_id: string;
    device_name: string;
    device_type: 'desktop' | 'mobile' | 'web';
    platform: string;
  }): Promise<{ user: User; tokens: AuthTokens; session: AuthSession }> {
    return this.post('/api/auth/register', { email, password, name, device_info: deviceInfo }, { skipAuth: true });
  }

  async logout(): Promise<void> {
    await this.post('/api/auth/logout');
  }

  async getCurrentUser(): Promise<User> {
    return this.get('/api/auth/me');
  }

  async getAuthSessions(): Promise<AuthSession[]> {
    return this.get('/api/auth/sessions');
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.delete(`/api/auth/sessions/${sessionId}`);
  }

  async logoutAllDevices(keepCurrent = false): Promise<void> {
    await this.post('/api/auth/logout-all', { keep_current: keepCurrent });
  }

  // ============= Sync API =============

  async getTabs(options?: { deviceId?: string; limit?: number; offset?: number }): Promise<{
    tabs: Tab[];
    total: number;
    limit: number;
    offset: number;
  }> {
    const params = new URLSearchParams();
    if (options?.deviceId) params.set('device_id', options.deviceId);
    if (options?.limit) params.set('limit', options.limit.toString());
    if (options?.offset) params.set('offset', options.offset.toString());
    
    const query = params.toString();
    return this.get(`/api/sync/tabs${query ? `?${query}` : ''}`);
  }

  async getTabsByDevice(): Promise<Record<string, { device: DeviceInfo; tabs: Tab[] }>> {
    return this.get('/api/sync/tabs/by-device');
  }

  async createTab(tab: Partial<Tab>): Promise<Tab> {
    return this.post('/api/sync/tabs', tab);
  }

  async updateTab(tabId: string, updates: Partial<Tab>): Promise<Tab> {
    return this.patch(`/api/sync/tabs/${tabId}`, updates);
  }

  async deleteTab(tabId: string): Promise<void> {
    await this.delete(`/api/sync/tabs/${tabId}`);
  }

  async getTabGroups(): Promise<TabGroup[]> {
    return this.get('/api/sync/groups');
  }

  async getDevices(): Promise<DeviceInfo[]> {
    return this.get('/api/sync/devices');
  }

  async updateDevice(deviceId: string, updates: { name?: string; push_token?: string }): Promise<DeviceInfo> {
    return this.patch(`/api/sync/devices/${deviceId}`, updates);
  }

  async getSessions(options?: { limit?: number; status?: string }): Promise<FocusSession[]> {
    const params = new URLSearchParams();
    if (options?.limit) params.set('limit', options.limit.toString());
    if (options?.status) params.set('status', options.status);
    
    const query = params.toString();
    return this.get(`/api/sync/sessions${query ? `?${query}` : ''}`);
  }

  async getActiveSession(): Promise<FocusSession | null> {
    return this.get('/api/sync/sessions/active');
  }

  async getSession(sessionId: string): Promise<FocusSession> {
    return this.get(`/api/sync/sessions/${sessionId}`);
  }

  async getFullSync(): Promise<{
    tabs: Tab[];
    tab_groups: TabGroup[];
    sessions: FocusSession[];
    active_session: FocusSession | null;
    devices: DeviceInfo[];
    server_timestamp: number;
  }> {
    return this.get('/api/sync/full');
  }

  async pushChanges(changes: unknown[]): Promise<{
    acknowledged: string[];
    server_timestamp: number;
  }> {
    return this.post('/api/sync/changes', { changes });
  }

  async pullChanges(since: number, tables?: string[]): Promise<{
    changes: unknown[];
    server_timestamp: number;
  }> {
    const params = new URLSearchParams();
    params.set('since', since.toString());
    if (tables) params.set('tables', tables.join(','));
    
    return this.get(`/api/sync/changes?${params.toString()}`);
  }

  // ============= Research API =============

  async createResearch(query: string, options?: {
    max_results?: number;
    target_device_ids?: string[];
    preferred_sources?: string[];
  }): Promise<ResearchWorkspace> {
    return this.post('/api/research', { query, ...options });
  }

  async getResearchWorkspaces(limit = 20): Promise<ResearchWorkspace[]> {
    return this.get(`/api/research?limit=${limit}`);
  }

  async getResearchWorkspace(workspaceId: string): Promise<ResearchWorkspace> {
    return this.get(`/api/research/${workspaceId}`);
  }

  async getResearchResults(workspaceId: string): Promise<unknown[]> {
    return this.get(`/api/research/${workspaceId}/results`);
  }

  async getResearchDelivery(workspaceId: string): Promise<ResearchDelivery> {
    return this.get(`/api/research/${workspaceId}/delivery`);
  }

  async cancelResearch(workspaceId: string): Promise<void> {
    await this.post(`/api/research/${workspaceId}/cancel`);
  }

  // ============= Health =============

  async getHealth(): Promise<{
    status: string;
    timestamp: string;
    version: string;
    services: Record<string, string>;
    connections: Record<string, number>;
  }> {
    return this.get('/health', { skipAuth: true, timeout: 5000 });
  }
}

export class ApiError extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(message: string, code: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }

  isNetworkError(): boolean {
    return this.code === 'NETWORK_ERROR' || this.status === 0;
  }

  isAuthError(): boolean {
    return this.status === 401 || this.code === 'UNAUTHORIZED';
  }

  isNotFound(): boolean {
    return this.status === 404 || this.code === 'NOT_FOUND';
  }

  isRateLimited(): boolean {
    return this.status === 429 || this.code === 'RATE_LIMITED';
  }

  isServerError(): boolean {
    return this.status >= 500;
  }
}

// Export types
export type { User, AuthTokens, AuthSession, Tab, TabGroup, FocusSession, DeviceInfo, ResearchWorkspace, ResearchDelivery };

