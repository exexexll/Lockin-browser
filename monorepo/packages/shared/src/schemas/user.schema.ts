import { z } from 'zod';

export const userPreferencesSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).default('system'),
  accent_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#6366f1'),
  notifications_enabled: z.boolean().default(true),
  sync_enabled: z.boolean().default(true),
  auto_sync_tabs: z.boolean().default(true),
  auto_sync_sessions: z.boolean().default(true),
  default_search_engine: z.string().default('google'),
  focus_mode_defaults: z.object({
    block_social_media: z.boolean().default(true),
    block_entertainment: z.boolean().default(true),
    block_news: z.boolean().default(false),
    custom_blocked_domains: z.array(z.string()).default([]),
    custom_allowed_domains: z.array(z.string()).default([]),
    pomodoro_duration: z.number().min(1).max(120).default(25),
    break_duration: z.number().min(1).max(60).default(5),
  }).default({}),
});

export const loginRequestSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  device_info: z.object({
    device_id: z.string().uuid(),
    device_name: z.string().min(1).max(100),
    device_type: z.enum(['desktop', 'mobile', 'web']),
    platform: z.string().min(1).max(50),
  }),
});

export const registerRequestSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  name: z.string().min(2, 'Name must be at least 2 characters').max(100),
  device_info: z.object({
    device_id: z.string().uuid(),
    device_name: z.string().min(1).max(100),
    device_type: z.enum(['desktop', 'mobile', 'web']),
    platform: z.string().min(1).max(50),
  }),
});

export const oauthRequestSchema = z.object({
  provider: z.enum(['google', 'apple']),
  id_token: z.string().min(1),
  device_info: z.object({
    device_id: z.string().uuid(),
    device_name: z.string().min(1).max(100),
    device_type: z.enum(['desktop', 'mobile', 'web']),
    platform: z.string().min(1).max(50),
  }),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().email('Invalid email address'),
});

export const passwordResetConfirmSchema = z.object({
  token: z.string().min(1),
  new_password: z.string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
});

export const updateProfileSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  avatar_url: z.string().url().nullable().optional(),
  preferences: userPreferencesSchema.partial().optional(),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type OAuthRequest = z.infer<typeof oauthRequestSchema>;
export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;
export type PasswordResetConfirm = z.infer<typeof passwordResetConfirmSchema>;
export type UpdateProfile = z.infer<typeof updateProfileSchema>;
export type UserPreferences = z.infer<typeof userPreferencesSchema>;

