import type { BaseEntity } from './base';

// Research status
export type ResearchStatus = 
  | 'pending'
  | 'understanding_query'
  | 'searching'
  | 'scraping'
  | 'analyzing'
  | 'ranking'
  | 'preparing_tabs'
  | 'ready'
  | 'delivered'
  | 'failed';

// Research workspace
export interface ResearchWorkspace extends BaseEntity {
  user_id: string;
  query: string;
  refined_query?: string | null;
  status: ResearchStatus;
  progress: number;
  error_message?: string | null;
  started_at: string;
  completed_at?: string | null;
  total_sources_searched: number;
  total_results_found: number;
  total_results_kept: number;
  ai_summary?: string | null;
  categories?: ResearchCategory[];
  prepared_tabs?: PreparedTab[];
  source_device_id: string;
  target_device_ids?: string[];
}

// Research result
export interface ResearchResult {
  id: string;
  workspace_id: string;
  url: string;
  title: string;
  snippet: string;
  full_content?: string | null;
  source: string;
  source_position: number;
  relevance_score: number;
  quality_score: number;
  freshness_score: number;
  final_score: number;
  category: string;
  subcategory?: string | null;
  favicon?: string | null;
  og_image?: string | null;
  published_at?: string | null;
  author?: string | null;
  domain: string;
  word_count?: number | null;
  reading_time_minutes?: number | null;
  is_kept: boolean;
  rejection_reason?: string | null;
  created_at: string;
}

// Research category
export interface ResearchCategory {
  name: string;
  color: string;
  result_count: number;
  description: string;
}

// Prepared tab for delivery
export interface PreparedTab {
  url: string;
  title: string;
  favicon?: string;
  category: string;
  relevance_score: number;
  reading_time_minutes?: number;
  suggested_reading_order: number;
}

// Research delivery
export interface ResearchDelivery {
  workspace_id: string;
  ai_summary: string;
  categories: ResearchCategory[];
  prepared_tabs: PreparedTab[];
  total_sources_searched: number;
  total_results_found: number;
  total_results_kept: number;
  estimated_reading_time_minutes: number;
}

// Create research request
export interface CreateResearchRequest {
  query: string;
  max_results?: number;
  target_device_ids?: string[];
  preferred_sources?: string[];
}
