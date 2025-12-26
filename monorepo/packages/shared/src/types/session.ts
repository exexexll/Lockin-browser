import type { BaseEntity } from './base';

// Focus session status
export type FocusSessionStatus = 'active' | 'paused' | 'completed' | 'abandoned';

// Focus session entity
export interface FocusSession extends BaseEntity {
  user_id: string;
  device_id: string;
  goal: string;
  context?: string | null;
  tags?: string[];
  started_at: string;
  ended_at?: string | null;
  paused_at?: string | null;
  total_paused_duration_seconds: number;
  status: FocusSessionStatus;
  focus_score?: number | null;
  concentration_score?: number | null;
  total_pages_visited: number;
  focused_pages: number;
  distraction_count: number;
  summary?: string | null;
  key_insights?: string[];
  improvements?: string[];
}

// Page visit during session
export interface PageVisit {
  id: string;
  session_id: string;
  url: string;
  title: string;
  domain: string;
  timestamp: string;
  duration_seconds: number;
  is_focused: boolean;
  scroll_depth: number;
  interactions: number;
}

// Distraction event
export interface Distraction {
  id: string;
  session_id: string;
  url: string;
  title: string;
  domain: string;
  timestamp: string;
  duration_seconds: number;
  category: string;
  severity: 'low' | 'medium' | 'high';
}

// Session statistics
export interface SessionStats {
  total_sessions: number;
  total_focus_time_seconds: number;
  average_focus_score: number;
  average_concentration_score: number;
  total_distractions: number;
  top_distracting_domains: Array<{ domain: string; count: number }>;
  sessions_by_day: Array<{ date: string; count: number; total_duration: number }>;
}

// Start session request
export interface StartSessionRequest {
  goal: string;
  context?: string;
  tags?: string[];
}

// End session request  
export interface EndSessionRequest {
  session_id: string;
  reason?: 'completed' | 'abandoned';
}
