/**
 * React Hooks for Lockin Browser
 * 
 * Export all custom hooks.
 */

export { useVoiceRecorder } from './useVoiceRecorder';
export type { VoiceRecorderConfig, VoiceRecorderState, VoiceRecorderControls, UseVoiceRecorderReturn } from './useVoiceRecorder';

export { useAudioPlayback } from './useAudioPlayback';
export type { 
  AudioPlaybackConfig, 
  AudioFormat, 
  AudioChunk, 
  AudioPlaybackState, 
  AudioPlaybackControls, 
  UseAudioPlaybackReturn 
} from './useAudioPlayback';

export { useTabs } from './useTabs';

export { useScreenshotPreview, fetchScreenshotsBatch, preloadScreenshots } from './useScreenshotPreview';
export type {
  ScreenshotData,
  UseScreenshotPreviewOptions,
  UseScreenshotPreviewReturn,
} from './useScreenshotPreview';
