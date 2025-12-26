import type { BaseEntity } from './base';

// Bookmark entity
export interface Bookmark extends BaseEntity {
  user_id: string;
  url: string;
  title: string;
  favicon?: string | null;
  description?: string | null;
  folder_id?: string | null;
  position: number;
  tags?: string[];
}

// Bookmark folder
export interface BookmarkFolder extends BaseEntity {
  user_id: string;
  name: string;
  parent_id?: string | null;
  position: number;
  color?: string | null;
  icon?: string | null;
}
