import { eq, and } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import { nanoid } from 'nanoid';
import type { FastifyInstance } from 'fastify';
import { getDatabase } from '../../config/database.js';
import { users, authSessions, devices } from '../../database/schema.js';
import { env } from '../../config/env.js';
import { nowISO, addDays, isExpired } from '@lockin/shared';
import type { 
  User, 
  AuthTokens, 
  AuthSession,
  LoginRequest,
  RegisterRequest 
} from '@lockin/shared';

const SALT_ROUNDS = 12;
const ACCESS_TOKEN_EXPIRY_MINUTES = 15;
const REFRESH_TOKEN_EXPIRY_DAYS = 30;

export class AuthService {
  private fastify: FastifyInstance;

  constructor(fastify: FastifyInstance) {
    this.fastify = fastify;
  }

  async register(request: RegisterRequest): Promise<{ user: User; tokens: AuthTokens; session: AuthSession }> {
    const db = getDatabase();
    
    // Check if email already exists
    const existing = await db.query.users.findFirst({
      where: eq(users.email, request.email.toLowerCase()),
    });

    if (existing) {
      throw new Error('EMAIL_EXISTS');
    }

    // Hash password
    const passwordHash = await bcrypt.hash(request.password, SALT_ROUNDS);

    // Create user
    const userId = nanoid();
    const now = nowISO();

    await db.insert(users).values({
      id: userId,
      email: request.email.toLowerCase(),
      password_hash: passwordHash,
      name: request.name,
      created_at: now,
      updated_at: now,
    });

    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    if (!user) {
      throw new Error('USER_CREATION_FAILED');
    }

    // Create device if not exists
    await this.ensureDevice(userId, request.device_info);

    // Create auth session and tokens
    const { tokens, session } = await this.createSession(userId, request.device_info);

    return {
      user: this.sanitizeUser(user),
      tokens,
      session,
    };
  }

  async login(request: LoginRequest): Promise<{ user: User; tokens: AuthTokens; session: AuthSession }> {
    const db = getDatabase();

    // Find user by email
    const user = await db.query.users.findFirst({
      where: eq(users.email, request.email.toLowerCase()),
    });

    if (!user || !user.password_hash) {
      throw new Error('INVALID_CREDENTIALS');
    }

    // Verify password
    const isValid = await bcrypt.compare(request.password, user.password_hash);
    if (!isValid) {
      throw new Error('INVALID_CREDENTIALS');
    }

    // Update last login
    await db.update(users)
      .set({ updated_at: nowISO() })
      .where(eq(users.id, user.id));

    // Create device if not exists
    await this.ensureDevice(user.id, request.device_info);

    // Create auth session and tokens
    const { tokens, session } = await this.createSession(user.id, request.device_info);

    return {
      user: this.sanitizeUser(user),
      tokens,
      session,
    };
  }

  async refreshTokens(refreshToken: string, deviceId: string): Promise<AuthTokens> {
    const db = getDatabase();

    // Find the session
    const session = await db.query.authSessions.findFirst({
      where: and(
        eq(authSessions.device_id, deviceId),
      ),
    });

    if (!session) {
      throw new Error('SESSION_NOT_FOUND');
    }

    // Verify refresh token
    if (!session.refresh_token_hash) {
      throw new Error('INVALID_REFRESH_TOKEN');
    }

    const isValidToken = await bcrypt.compare(refreshToken, session.refresh_token_hash);
    if (!isValidToken) {
      throw new Error('INVALID_REFRESH_TOKEN');
    }

    // Check if session is expired
    if (isExpired(session.expires_at)) {
      await db.delete(authSessions).where(eq(authSessions.id, session.id));
      throw new Error('SESSION_EXPIRED');
    }

    // Generate new tokens
    const tokens = await this.generateTokens(session.user_id, deviceId);

    // Update session with new refresh token
    const newRefreshTokenHash = await bcrypt.hash(tokens.refresh_token, 10);
    await db.update(authSessions)
      .set({
        refresh_token_hash: newRefreshTokenHash,
        last_active_at: nowISO(),
        expires_at: addDays(new Date(), REFRESH_TOKEN_EXPIRY_DAYS).toISOString(),
      })
      .where(eq(authSessions.id, session.id));

    return tokens;
  }

  async logout(userId: string, deviceId: string): Promise<void> {
    const db = getDatabase();

    await db.delete(authSessions)
      .where(and(
        eq(authSessions.user_id, userId),
        eq(authSessions.device_id, deviceId),
      ));

    // Mark device as offline
    await db.update(devices)
      .set({ is_online: false, last_seen_at: nowISO() })
      .where(and(
        eq(devices.user_id, userId),
        eq(devices.id, deviceId),
      ));
  }

  async logoutAllDevices(userId: string, exceptDeviceId?: string): Promise<void> {
    const db = getDatabase();

    if (exceptDeviceId) {
      // Keep current device, logout others
      const allSessions = await db.query.authSessions.findMany({
        where: eq(authSessions.user_id, userId),
      });

      for (const session of allSessions) {
        if (session.device_id !== exceptDeviceId) {
          await db.delete(authSessions).where(eq(authSessions.id, session.id));
        }
      }
    } else {
      await db.delete(authSessions).where(eq(authSessions.user_id, userId));
    }

    // Mark all devices as offline
    await db.update(devices)
      .set({ is_online: false, last_seen_at: nowISO() })
      .where(eq(devices.user_id, userId));
  }

  async getSessions(userId: string): Promise<AuthSession[]> {
    const db = getDatabase();

    const sessions = await db.query.authSessions.findMany({
      where: eq(authSessions.user_id, userId),
    });

    return sessions.map((s: typeof authSessions.$inferSelect) => ({
      id: s.id,
      user_id: s.user_id,
      device_id: s.device_id,
      device_name: s.device_name,
      device_type: s.device_type as 'desktop' | 'mobile' | 'web',
      platform: s.platform,
      ip_address: s.ip_address || '',
      user_agent: s.user_agent || '',
      last_active_at: s.last_active_at,
      created_at: s.created_at,
      expires_at: s.expires_at,
      is_current: false, // Will be set by controller
    }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<void> {
    const db = getDatabase();

    await db.delete(authSessions)
      .where(and(
        eq(authSessions.user_id, userId),
        eq(authSessions.id, sessionId),
      ));
  }

  async getUserById(userId: string): Promise<User | null> {
    const db = getDatabase();

    const user = await db.query.users.findFirst({
      where: eq(users.id, userId),
    });

    return user ? this.sanitizeUser(user) : null;
  }

  async verifyAccessToken(token: string): Promise<{ userId: string; deviceId: string }> {
    try {
      const decoded = await this.fastify.jwt.verify<{ userId: string; deviceId: string }>(token);
      return decoded;
    } catch {
      throw new Error('INVALID_TOKEN');
    }
  }

  // Private methods

  private async createSession(
    userId: string, 
    deviceInfo: { device_id: string; device_name: string; device_type: string; platform: string }
  ): Promise<{ tokens: AuthTokens; session: AuthSession }> {
    const db = getDatabase();

    // Generate tokens
    const tokens = await this.generateTokens(userId, deviceInfo.device_id);

    // Hash refresh token for storage
    const refreshTokenHash = await bcrypt.hash(tokens.refresh_token, 10);

    // Create or update auth session
    const sessionId = nanoid();
    const now = nowISO();
    const expiresAt = addDays(new Date(), REFRESH_TOKEN_EXPIRY_DAYS).toISOString();

    // Delete existing session for this device
    await db.delete(authSessions)
      .where(and(
        eq(authSessions.user_id, userId),
        eq(authSessions.device_id, deviceInfo.device_id),
      ));

    // Create new session
    await db.insert(authSessions).values({
      id: sessionId,
      user_id: userId,
      device_id: deviceInfo.device_id,
      device_name: deviceInfo.device_name,
      device_type: deviceInfo.device_type as 'desktop' | 'mobile' | 'web',
      platform: deviceInfo.platform,
      refresh_token_hash: refreshTokenHash,
      last_active_at: now,
      created_at: now,
      expires_at: expiresAt,
    });

    const session: AuthSession = {
      id: sessionId,
      user_id: userId,
      device_id: deviceInfo.device_id,
      device_name: deviceInfo.device_name,
      device_type: deviceInfo.device_type as 'desktop' | 'mobile' | 'web',
      platform: deviceInfo.platform,
      ip_address: '',
      user_agent: '',
      last_active_at: now,
      created_at: now,
      expires_at: expiresAt,
      is_current: true,
    };

    return { tokens, session };
  }

  private async generateTokens(userId: string, deviceId: string): Promise<AuthTokens> {
    const accessToken = await this.fastify.jwt.sign(
      { userId, deviceId },
      { expiresIn: env.JWT_EXPIRES_IN }
    );

    const refreshToken = nanoid(64);

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: ACCESS_TOKEN_EXPIRY_MINUTES * 60,
      token_type: 'Bearer',
    };
  }

  private async ensureDevice(
    userId: string, 
    deviceInfo: { device_id: string; device_name: string; device_type: string; platform: string }
  ): Promise<void> {
    const db = getDatabase();

    const existing = await db.query.devices.findFirst({
      where: and(
        eq(devices.user_id, userId),
        eq(devices.id, deviceInfo.device_id),
      ),
    });

    const now = nowISO();

    if (existing) {
      await db.update(devices)
        .set({
          name: deviceInfo.device_name,
          platform: deviceInfo.platform,
          is_online: true,
          last_seen_at: now,
        })
        .where(eq(devices.id, deviceInfo.device_id));
    } else {
      await db.insert(devices).values({
        id: deviceInfo.device_id,
        user_id: userId,
        name: deviceInfo.device_name,
        type: deviceInfo.device_type as 'desktop' | 'mobile' | 'web',
        platform: deviceInfo.platform,
        is_online: true,
        last_seen_at: now,
        created_at: now,
      });
    }
  }

  private sanitizeUser(user: typeof users.$inferSelect): User {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      avatar_url: user.avatar_url,
      created_at: user.created_at,
      updated_at: user.updated_at,
      email_verified: user.email_verified || false,
      subscription_tier: (user.subscription_tier as 'free' | 'pro' | 'team') || 'free',
      subscription_expires_at: user.subscription_expires_at,
    };
  }
}

