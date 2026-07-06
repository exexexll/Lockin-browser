/**
 * Mini Player Types
 * Floating mini-window with its own tab management system
 */

import { BrowserView } from 'electron';

export interface MiniTab {
  id: string;
  url: string;
  title: string;
  favicon: string;
  isActive: boolean;
  sourceTabId: string | null; // Original tab this came from
  view: BrowserView;
}

export interface MiniTabData {
  id: string;
  url: string;
  title: string;
  favicon: string;
  isActive: boolean;
}

export interface MiniPlayerState {
  isVisible: boolean;
  position: { x: number; y: number };
  size: { width: number; height: number };
  sizeMode: 'normal' | 'minimized' | 'expanded';
  vibrancyColor: string;
  isPinned: boolean;
}

export interface MiniPlayerConfig {
  defaultSize: { width: number; height: number };
  minSize: { width: number; height: number };
  maxSize: { width: number; height: number };
  expandedSize: { width: number; height: number };
  minimizedSize: { width: number; height: number };
  cornerRadius: number;
  borderWidth: number;
  tabBarHeight: number;
}

export const DEFAULT_MINI_PLAYER_CONFIG: MiniPlayerConfig = {
  defaultSize: { width: 480, height: 320 },
  minSize: { width: 320, height: 200 },
  maxSize: { width: 1200, height: 900 },
  expandedSize: { width: 800, height: 600 },
  minimizedSize: { width: 320, height: 52 }, // Just tab bar
  cornerRadius: 12,
  borderWidth: 3,
  tabBarHeight: 48
};

export const DEFAULT_MINI_PLAYER_STATE: MiniPlayerState = {
  isVisible: false,
  position: { x: -1, y: -1 }, // -1 = auto position
  size: { width: 480, height: 320 },
  sizeMode: 'normal',
  vibrancyColor: '#6366f1',
  isPinned: true
};

