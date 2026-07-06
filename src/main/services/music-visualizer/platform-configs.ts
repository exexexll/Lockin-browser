/**
 * Platform Configurations
 * Selectors and settings for each music streaming platform
 */

import { MusicPlatform, PlatformConfig } from '../../types/music';

export const PLATFORM_CONFIGS: Record<MusicPlatform, PlatformConfig> = {
  'youtube-music': {
    name: 'YouTube Music',
    urlPattern: /music\.youtube\.com/,
    supportsAudioAccess: true, // Can access <video> element
    supportsMediaSession: true,
    selectors: {
      mediaElement: 'video.html5-main-video, video.video-stream, video',
      playButton: 'tp-yt-paper-icon-button.play-pause-button, .play-pause-button, ytmusic-play-button-renderer tp-yt-paper-icon-button, [aria-label="Play"], [aria-label="Pause"]',
      nextButton: 'tp-yt-paper-icon-button.next-button, .next-button, [aria-label="Next"], [title="Next"]',
      prevButton: 'tp-yt-paper-icon-button.previous-button, .previous-button, [aria-label="Previous"], [title="Previous"]',
      albumArt: '__YOUTUBE_MUSIC_THUMBNAIL__', // Special marker - use video ID extraction
      // Updated selectors - more specific to avoid picking up button text
      title: 'ytmusic-player-bar .content-info-wrapper .title yt-formatted-string, ytmusic-player-bar .title.style-scope.ytmusic-player-bar, .content-info-wrapper yt-formatted-string.title, ytmusic-player-bar yt-formatted-string.title',
      artist: 'ytmusic-player-bar .content-info-wrapper .subtitle yt-formatted-string a, ytmusic-player-bar .byline yt-formatted-string a, .content-info-wrapper .subtitle a',
      album: '.byline.ytmusic-player-bar a:last-child',
      progressBar: '#progress-bar, .ytmusic-player-bar #progress-bar',
      volumeSlider: '#volume-slider, .ytmusic-player-bar #volume-slider',
      duration: '.time-info .duration',
      currentTime: '.time-info .current-time'
    }
  },

  'spotify': {
    name: 'Spotify',
    urlPattern: /open\.spotify\.com/,
    supportsAudioAccess: false, // EME encrypted
    supportsMediaSession: true,
    selectors: {
      mediaElement: null, // EME - no direct access
      playButton: '[data-testid="control-button-playpause"], button[aria-label="Play"], button[aria-label="Pause"]',
      nextButton: '[data-testid="control-button-skip-forward"], button[aria-label="Next"]',
      prevButton: '[data-testid="control-button-skip-back"], button[aria-label="Previous"]',
      // Comprehensive Spotify cover art selectors (Spotify updates UI frequently)
      albumArt: '[data-testid="CoverSlotCollapsed__container"] img, [data-testid="now-playing-widget"] img, .cover-art img, .Root__now-playing-bar img, [data-testid="coverSlot"] img, .now-playing-bar img, img[alt*="album"], img[data-testid*="cover"], .player-controls img, [class*="CoverSlot"] img, [class*="cover-art"] img, .now-playing img, img[src*="i.scdn.co"], .PlayerControls img, [class*="coverArt"] img, .main-nowPlayingWidget-coverArt img, .now-playing-bar img[srcset], .player img',
      title: '[data-testid="context-item-info-title"], [data-testid="nowplaying-track-link"], .track-info__name a',
      artist: '[data-testid="context-item-info-artist"], [data-testid="nowplaying-artist"], .track-info__artists a',
      album: '[data-testid="context-item-info-album"]',
      progressBar: '[data-testid="playback-progressbar"], .playback-bar .progress-bar',
      volumeSlider: '[data-testid="volume-bar"], .volume-bar',
      duration: '[data-testid="playback-duration"]',
      currentTime: '[data-testid="playback-position"]'
    }
  },

  'soundcloud': {
    name: 'SoundCloud',
    urlPattern: /soundcloud\.com/,
    supportsAudioAccess: true, // Can access <audio> element
    supportsMediaSession: true,
    selectors: {
      mediaElement: 'audio',
      // IMPORTANT: Use ONLY the player bar controls (bottom of page), not track/playlist buttons
      // .playControls is the player bar container, .playControl is the play/pause button inside it
      playButton: '.playControls .playControl, .playControls button[aria-label="Play current"], .playControls button[aria-label="Pause current"]',
      nextButton: '.playControls .skipControl__next, .playControls button[aria-label="Next"]',
      prevButton: '.playControls .skipControl__previous, .playControls button[aria-label="Previous"]',
      albumArt: '.playbackSoundBadge__avatar span, .image__full, .sc-artwork img, .sound__coverArt span, .playbackSoundBadge span.sc-artwork, .listenArtworkWrapper span, .fullHero__artwork span, .visualFullHero span[style*="background"], img[src*="sndcdn.com"]',
      title: '.playbackSoundBadge__titleLink, .playbackSoundBadge__title a, .soundTitle__title span',
      artist: '.playbackSoundBadge__lightLink, .soundTitle__username a',
      progressBar: '.playbackTimeline__progressWrapper, .playbackTimeline__timePassed',
      volumeSlider: '.volume__sliderWrapper input',
      duration: '.playbackTimeline__duration span:last-child',
      currentTime: '.playbackTimeline__timePassed span:last-child'
    }
  },

  'apple-music': {
    name: 'Apple Music',
    urlPattern: /music\.apple\.com|beta\.music\.apple\.com/,
    supportsAudioAccess: false, // EME encrypted
    supportsMediaSession: true,
    selectors: {
      mediaElement: null,
      playButton: '[data-testid="play-pause-button"], .playback-play, button.button--play-pause, .web-chrome-playback-controls__playback-btn',
      nextButton: '[data-testid="skip-forward-button"], .playback-next, button.button--next',
      prevButton: '[data-testid="skip-back-button"], .playback-previous, button.button--previous',
      albumArt: '.lcd-meta-artwork img, .artwork-component img, .web-chrome-playback-lcd__artwork img, picture.artwork-component source',
      title: '.lcd-meta-line.song-name, .song-name-container, .web-chrome-playback-lcd__song-name-scroll-inner',
      artist: '.lcd-meta-line.artist-name, .artist-name-container, .web-chrome-playback-lcd__sub-copy-scroll-inner a:first-child',
      album: '.lcd-meta-line.album-name',
      progressBar: '.playback-progress, .web-chrome-playback-controls__time-container input',
      volumeSlider: '.volume-slider input',
      duration: '.playback-duration',
      currentTime: '.playback-time'
    }
  },

  'amazon-music': {
    name: 'Amazon Music',
    urlPattern: /music\.amazon\.|amazon\.[a-z.]+\/music/,
    supportsAudioAccess: false, // EME encrypted
    supportsMediaSession: true,
    selectors: {
      mediaElement: null,
      playButton: '[data-testid="playback-controls-play-pause-button"], .playbackControlsView button.playButton, .iconButton.playIcon, .iconButton.pauseIcon',
      nextButton: '[data-testid="playback-controls-next-button"], .playbackControlsView button.nextButton, .iconButton.skipForward',
      prevButton: '[data-testid="playback-controls-previous-button"], .playbackControlsView button.previousButton, .iconButton.skipBack',
      albumArt: '[data-testid="now-playing-image"] img, .albumArtWrapper img, .nowPlayingDetail .albumImage img',
      title: '[data-testid="now-playing-title"], .trackInfoContainer .trackTitle, .nowPlayingDetail .trackTitle',
      artist: '[data-testid="now-playing-artist"], .trackInfoContainer .artistLink, .nowPlayingDetail .artistLink',
      album: '.trackInfoContainer .albumLink',
      progressBar: '.playbackControlsView input[type="range"]',
      volumeSlider: '.volumeSlider input',
      duration: '.playbackControlsView .totalTime',
      currentTime: '.playbackControlsView .currentTime'
    }
  },

  'tidal': {
    name: 'Tidal',
    urlPattern: /tidal\.com|listen\.tidal\.com/,
    supportsAudioAccess: false, // EME encrypted
    supportsMediaSession: true,
    selectors: {
      mediaElement: null,
      playButton: '[data-test="play"], [data-test="pause"], button[class*="playButton"]',
      nextButton: '[data-test="next"], button[class*="nextButton"]',
      prevButton: '[data-test="previous"], button[class*="previousButton"]',
      albumArt: '[data-test="current-media-imagery"] img, .css-1k5o0q img, figure[class*="artwork"] img',
      title: '[data-test="footer-track-title"], .css-1mzg5bl, span[class*="mediaItemTitle"]',
      artist: '[data-test="footer-track-artists"] a, .css-1bqui5c a, span[class*="mediaItemArtist"]',
      progressBar: '[data-test="playback-progress-bar"]',
      volumeSlider: '[data-test="volume-slider"]',
      duration: '[data-test="duration"]',
      currentTime: '[data-test="current-time"]'
    }
  },

  'deezer': {
    name: 'Deezer',
    urlPattern: /deezer\.com/,
    supportsAudioAccess: false, // EME encrypted
    supportsMediaSession: true,
    selectors: {
      mediaElement: null,
      playButton: '[data-testid="play_button_play"], [data-testid="play_button_pause"], .svg-icon-play, .svg-icon-pause',
      nextButton: '[data-testid="play_button_next"], .svg-icon-next',
      prevButton: '[data-testid="play_button_prev"], .svg-icon-prev',
      albumArt: '.player-cover img, [data-testid="item_image"] img, .track-cover img',
      title: '[data-testid="item_title"], .track-title, .marquee-content span:first-child',
      artist: '[data-testid="item_artist"], .track-artist a',
      album: '[data-testid="item_album"]',
      progressBar: '.slider-track-input',
      volumeSlider: '.volume-progress input',
      duration: '.slider-counter-max',
      currentTime: '.slider-counter-current'
    }
  },

  'pandora': {
    name: 'Pandora',
    urlPattern: /pandora\.com/,
    supportsAudioAccess: false,
    supportsMediaSession: true,
    selectors: {
      mediaElement: null,
      playButton: '[data-qa="play_button"], [data-qa="pause_button"], .PlayButton, .PauseButton',
      nextButton: '[data-qa="skip_button"], .SkipButton',
      prevButton: '[data-qa="replay_button"]', // Pandora uses replay instead of previous
      albumArt: '[data-qa="album_art"] img, .AlbumArt img, .ImageLoader img',
      title: '[data-qa="track_name"], .Tuner__Audio__TrackDetail__title, .nowPlayingTopInfo__current__trackName',
      artist: '[data-qa="track_artist"], .Tuner__Audio__TrackDetail__artist a, .nowPlayingTopInfo__current__artistName',
      progressBar: '.ProgressBar input',
      volumeSlider: '.VolumeSlider input',
      duration: '.ProgressBar__duration',
      currentTime: '.ProgressBar__currentTime'
    }
  },

  'youtube': {
    name: 'YouTube',
    urlPattern: /youtube\.com\/watch|youtu\.be/,
    supportsAudioAccess: true, // Can access <video> element
    supportsMediaSession: true,
    selectors: {
      mediaElement: 'video.html5-main-video, video.video-stream, video',
      playButton: '.ytp-play-button, button[aria-label="Play (k)"], button[aria-label="Pause (k)"]',
      nextButton: '.ytp-next-button, button[aria-label="Next"]',
      prevButton: '.ytp-prev-button', // May not always exist
      albumArt: '__YOUTUBE_THUMBNAIL__', // Special marker - extracted from URL
      title: 'h1.ytd-watch-metadata yt-formatted-string, #title h1, ytd-watch-metadata h1.title, yt-formatted-string.style-scope.ytd-watch-metadata',
      artist: '#channel-name a, ytd-channel-name a, #owner-name a',
      progressBar: '.ytp-progress-bar',
      volumeSlider: '.ytp-volume-panel input, .ytp-volume-slider',
      duration: '.ytp-time-duration',
      currentTime: '.ytp-time-current'
    }
  },

  'bandcamp': {
    name: 'Bandcamp',
    urlPattern: /bandcamp\.com/,
    supportsAudioAccess: true,
    supportsMediaSession: true,
    selectors: {
      mediaElement: 'audio',
      playButton: '.playbutton, .play-btn, .playpause',
      nextButton: '.nextbutton, .next-btn',
      prevButton: '.prevbutton, .prev-btn',
      albumArt: '#tralbumArt img, .popupImage img, .art img',
      title: '.track_info .title, .title-section .title, .trackTitle',
      artist: '.track_info .artist, span[itemprop="byArtist"] a, .artistTitle',
      album: '.track_info .album, .fromAlbum a',
      progressBar: '.progress-bar',
      volumeSlider: '.vol-slider',
      duration: '.time_total',
      currentTime: '.time_elapsed'
    }
  },

  'mixcloud': {
    name: 'Mixcloud',
    urlPattern: /mixcloud\.com/,
    supportsAudioAccess: false,
    supportsMediaSession: true,
    selectors: {
      mediaElement: null,
      playButton: '[data-testid="player-play-button"], .play-button',
      nextButton: '[data-testid="player-next-button"]',
      prevButton: '[data-testid="player-previous-button"]',
      albumArt: '.player-artwork img, [data-testid="player-artwork"] img',
      title: '.player-cloudcast-title, [data-testid="player-title"]',
      artist: '.player-cloudcast-owner a, [data-testid="player-owner"]',
      progressBar: '.player-progress-bar',
      volumeSlider: '.player-volume-slider',
      duration: '.player-duration',
      currentTime: '.player-current-time'
    }
  },

  'unknown': {
    name: 'Generic',
    urlPattern: /.*/,
    supportsAudioAccess: true,
    supportsMediaSession: true,
    selectors: {
      // Generic selectors that work on many sites
      mediaElement: 'audio, video',
      playButton: '[class*="play"], [aria-label*="play" i], [aria-label*="pause" i], button.play, button.pause',
      nextButton: '[class*="next"], [aria-label*="next" i], [class*="skip"], button.next',
      prevButton: '[class*="prev"], [aria-label*="prev" i], [class*="back"], button.prev',
      albumArt: '[class*="album"] img, [class*="cover"] img, [class*="artwork"] img, .player img',
      title: '[class*="title"]:not([class*="subtitle"]), [class*="track-name"], .song-name',
      artist: '[class*="artist"], [class*="author"], .by-line',
      progressBar: '[class*="progress"], input[type="range"]',
      volumeSlider: '[class*="volume"] input, [aria-label*="volume" i] input'
    }
  }
};

/**
 * Detect platform from URL
 */
export function detectPlatform(url: string): MusicPlatform {
  const lowerUrl = url.toLowerCase();
  
  for (const [platform, config] of Object.entries(PLATFORM_CONFIGS)) {
    if (platform === 'unknown') continue;
    if (config.urlPattern.test(lowerUrl)) {
      return platform as MusicPlatform;
    }
  }
  
  return 'unknown';
}

/**
 * Get platform config
 */
export function getPlatformConfig(platform: MusicPlatform): PlatformConfig {
  return PLATFORM_CONFIGS[platform] || PLATFORM_CONFIGS['unknown'];
}

/**
 * Check if a URL is a music platform
 */
export function isMusicPlatform(url: string): boolean {
  return detectPlatform(url) !== 'unknown';
}

/**
 * Get all supported platforms
 */
export function getSupportedPlatforms(): MusicPlatform[] {
  return Object.keys(PLATFORM_CONFIGS).filter(p => p !== 'unknown') as MusicPlatform[];
}

