import { z } from 'zod';

export const searchSourceSchema = z.enum([
  'google',
  'bing',
  'duckduckgo',
  'youtube',
  'reddit',
  'twitter',
  'news',
  'scholar',
  'specialized',
]);

export const queryFiltersSchema = z.object({
  max_price: z.number().positive().nullable().optional(),
  min_price: z.number().nonnegative().nullable().optional(),
  location: z.string().max(200).nullable().optional(),
  date_range: z.object({
    start: z.string().datetime(),
    end: z.string().datetime(),
  }).nullable().optional(),
  content_type: z.array(z.string()).default([]),
  exclude_domains: z.array(z.string()).default([]),
  language: z.string().length(2).default('en'),
});

export const createResearchRequestSchema = z.object({
  query: z.string()
    .min(3, 'Query must be at least 3 characters')
    .max(500, 'Query must not exceed 500 characters'),
  max_results: z.number().int().min(5).max(50).default(20),
  target_device_ids: z.array(z.string().uuid()).optional(),
  preferred_sources: z.array(searchSourceSchema).optional(),
  filters: queryFiltersSchema.optional(),
});

export const researchResultSchema = z.object({
  id: z.string().uuid(),
  workspace_id: z.string().uuid(),
  url: z.string().url(),
  title: z.string().max(500),
  snippet: z.string().max(1000),
  full_content: z.string().nullable(),
  source: searchSourceSchema,
  source_position: z.number().int().nonnegative(),
  relevance_score: z.number().min(0).max(1),
  quality_score: z.number().min(0).max(1),
  freshness_score: z.number().min(0).max(1),
  final_score: z.number().min(0).max(1),
  category: z.string().max(100),
  subcategory: z.string().max(100).nullable(),
  favicon: z.string().url().nullable(),
  og_image: z.string().url().nullable(),
  published_at: z.string().datetime().nullable(),
  author: z.string().max(200).nullable(),
  domain: z.string().max(255),
  word_count: z.number().int().nonnegative().nullable(),
  reading_time_minutes: z.number().int().nonnegative().nullable(),
  is_kept: z.boolean(),
  rejection_reason: z.string().max(500).nullable(),
});

export const preparedTabSchema = z.object({
  url: z.string().url(),
  title: z.string().max(500),
  favicon: z.string().url().nullable(),
  group_name: z.string().max(100),
  group_color: z.string(),
  position: z.number().int().nonnegative(),
  preview_image: z.string().url().nullable(),
  snippet: z.string().max(500),
  relevance_score: z.number().min(0).max(1),
});

export const researchCategorySchema = z.object({
  name: z.string().max(100),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  result_count: z.number().int().nonnegative(),
  description: z.string().max(500),
});

export type CreateResearchRequest = z.infer<typeof createResearchRequestSchema>;
export type ResearchResult = z.infer<typeof researchResultSchema>;
export type PreparedTab = z.infer<typeof preparedTabSchema>;
export type ResearchCategory = z.infer<typeof researchCategorySchema>;
export type QueryFilters = z.infer<typeof queryFiltersSchema>;
export type SearchSource = z.infer<typeof searchSourceSchema>;

