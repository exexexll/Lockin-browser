import type { BaseEntity } from './base';

// Tab entity
export interface Tab extends BaseEntity {
  user_id: string;
  device_id: string;
  url: string;
  title: string;
  favicon?: string | null;
  position: number;
  group_id?: string | null;
  is_pinned: boolean;
  is_active: boolean;
  is_muted: boolean;
  scroll_position_x: number;
  scroll_position_y: number;
  zoom_level: number;
  og_image?: string | null;
  og_description?: string | null;
  reading_time_minutes?: number | null;
  last_accessed_at: string;
  opened_at: string;
}

// Tab group entity
export interface TabGroup extends BaseEntity {
  user_id: string;
  device_id: string;
  name: string;
  color: TabGroupColor;
  collapsed: boolean;
  position: number;
}

// Tab group colors
export type TabGroupColor = 
  | 'grey' 
  | 'blue' 
  | 'red' 
  | 'yellow' 
  | 'green' 
  | 'pink' 
  | 'purple' 
  | 'cyan' 
  | 'orange';

// Tab creation request
export interface CreateTabRequest {
  url: string;
  title?: string;
  favicon?: string;
  position?: number;
  group_id?: string;
  is_pinned?: boolean;
}

// Tab update request
export interface UpdateTabRequest {
  url?: string;
  title?: string;
  favicon?: string;
  position?: number;
  group_id?: string | null;
  is_pinned?: boolean;
  is_active?: boolean;
  is_muted?: boolean;
  scroll_position_x?: number;
  scroll_position_y?: number;
  zoom_level?: number;
}
