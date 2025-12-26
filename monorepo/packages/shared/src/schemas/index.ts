import { z } from 'zod';

// User schemas
export const userSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string().min(1),
  avatar_url: z.string().nullable(),
  email_verified: z.boolean(),
  subscription_tier: z.enum(['free', 'pro', 'team']),
  subscription_expires_at: z.string().nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  device_info: z.object({
    device_id: z.string(),
    device_name: z.string(),
    device_type: z.enum(['desktop', 'mobile', 'web']),
    platform: z.string(),
  }),
});

export const registerSchema = loginSchema.extend({
  name: z.string().min(1),
});

// Tab schemas
export const tabSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  device_id: z.string(),
  url: z.string().url(),
  title: z.string(),
  favicon: z.string().nullable().optional(),
  position: z.number().int().min(0),
  group_id: z.string().nullable().optional(),
  is_pinned: z.boolean(),
  is_active: z.boolean(),
  is_muted: z.boolean(),
});

export const createTabSchema = z.object({
  url: z.string().url(),
  title: z.string().optional(),
  favicon: z.string().optional(),
  position: z.number().int().min(0).optional(),
  group_id: z.string().optional(),
  is_pinned: z.boolean().optional(),
});

// Session schemas
export const sessionSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  device_id: z.string(),
  goal: z.string().min(1),
  context: z.string().optional(),
  tags: z.array(z.string()).optional(),
  status: z.enum(['active', 'paused', 'completed', 'abandoned']),
});

export const startSessionSchema = z.object({
  goal: z.string().min(1).max(500),
  context: z.string().max(2000).optional(),
  tags: z.array(z.string()).optional(),
});

// Research schemas
export const createResearchSchema = z.object({
  query: z.string().min(3).max(500),
  max_results: z.number().min(5).max(50).default(20),
  target_device_ids: z.array(z.string()).optional(),
  preferred_sources: z.array(z.string()).optional(),
});

// Export types derived from schemas
export type UserInput = z.infer<typeof userSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type CreateTabInput = z.infer<typeof createTabSchema>;
export type StartSessionInput = z.infer<typeof startSessionSchema>;
export type CreateResearchInput = z.infer<typeof createResearchSchema>;
