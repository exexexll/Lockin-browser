/**
 * OpenAI-Compatible Tool Schemas for Sid 2.0
 * 
 * Complete JSON Schema definitions for all browser control tools.
 * These schemas enable OpenAI's function calling feature to understand
 * available browser actions and their parameters.
 * 
 * Tool Categories:
 * - Tab Management (15 tools)
 * - Navigation (10 tools)
 * - Browser Features (15 tools)
 * - Research & Search (10 tools)
 * - Session & Focus (8 tools)
 * - Content & Media (7 tools)
 * 
 * Total: 65 tools
 * 
 * @module tool-schemas
 */

import { ToolDefinition } from './openai-service.js';

// ============= Tab Management Tools =============

export const createTabSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'create_tab',
    description: 'Create a new browser tab. Opens the specified URL or a blank new tab if no URL provided.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The URL to open in the new tab. Must be a valid http:// or https:// URL. If omitted, opens a blank new tab page.',
        },
        active: {
          type: 'boolean',
          description: 'Whether to make the new tab active (focused). Defaults to true.',
          default: true,
        },
        afterTabId: {
          type: 'string',
          description: 'ID of the tab after which to insert the new tab. If omitted, tab is added at the end.',
        },
        pinned: {
          type: 'boolean',
          description: 'Whether the tab should be pinned. Defaults to false.',
          default: false,
        },
      },
      required: [],
    },
  },
};

export const closeTabSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'close_tab',
    description: 'Close a specific browser tab by its ID. Cannot close the last remaining tab.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The unique identifier of the tab to close.',
        },
      },
      required: ['tabId'],
    },
  },
};

export const closeTabsByPatternSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'close_tabs_by_pattern',
    description: 'Close multiple tabs that match a specified pattern. Useful for bulk cleanup of related tabs.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description: 'The pattern to match against tabs. Case-insensitive substring match.',
        },
        matchType: {
          type: 'string',
          enum: ['url', 'title', 'domain'],
          description: 'What to match the pattern against: "url" matches the full URL, "title" matches the page title, "domain" matches just the hostname.',
        },
        excludeActive: {
          type: 'boolean',
          description: 'Whether to exclude the currently active tab from closing. Defaults to true for safety.',
          default: true,
        },
        maxToClose: {
          type: 'number',
          description: 'Maximum number of tabs to close. Safety limit to prevent accidental mass closure.',
        },
      },
      required: ['pattern', 'matchType'],
    },
  },
};

export const duplicateTabSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'duplicate_tab',
    description: 'Create a duplicate of an existing tab with the same URL.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to duplicate.',
        },
        active: {
          type: 'boolean',
          description: 'Whether to make the duplicated tab active. Defaults to false.',
          default: false,
        },
      },
      required: ['tabId'],
    },
  },
};

export const switchTabSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'switch_tab',
    description: 'Switch to (activate/focus) a specific tab by its ID.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to switch to.',
        },
      },
      required: ['tabId'],
    },
  },
};

export const reorderTabsSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'reorder_tabs',
    description: 'Reorder all tabs in the browser according to the provided order. All existing tab IDs must be included.',
    parameters: {
      type: 'object',
      properties: {
        tabIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of tab IDs in the desired order. Must include all existing tab IDs.',
        },
      },
      required: ['tabIds'],
    },
  },
};

export const groupTabsIntoAlbumSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'group_tabs_into_album',
    description: 'Group multiple tabs into a Tab Album for organization. Creates the album if it does not exist.',
    parameters: {
      type: 'object',
      properties: {
        tabIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of tab IDs to group into the album.',
        },
        albumName: {
          type: 'string',
          description: 'Name for the album. If an album with this name exists, tabs are added to it.',
        },
        albumColor: {
          type: 'string',
          description: 'Optional color for the album (hex code or named color).',
        },
      },
      required: ['tabIds', 'albumName'],
    },
  },
};

export const renameTabSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'rename_tab',
    description: 'Set a custom title for a tab, overriding the page title.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to rename.',
        },
        title: {
          type: 'string',
          description: 'The new custom title for the tab.',
        },
      },
      required: ['tabId', 'title'],
    },
  },
};

export const pinTabSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'pin_tab',
    description: 'Pin or unpin a tab. Pinned tabs appear at the start of the tab bar and cannot be accidentally closed.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to pin/unpin.',
        },
        pinned: {
          type: 'boolean',
          description: 'True to pin, false to unpin.',
        },
      },
      required: ['tabId', 'pinned'],
    },
  },
};

export const muteTabSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'mute_tab',
    description: 'Mute or unmute audio on a specific tab.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to mute/unmute.',
        },
        muted: {
          type: 'boolean',
          description: 'True to mute, false to unmute.',
        },
      },
      required: ['tabId', 'muted'],
    },
  },
};

export const reloadTabSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'reload_tab',
    description: 'Reload a specific tab. Can optionally bypass cache.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to reload. If omitted, reloads the active tab.',
        },
        bypassCache: {
          type: 'boolean',
          description: 'Whether to bypass the browser cache. Defaults to false.',
          default: false,
        },
      },
      required: [],
    },
  },
};

export const getTabContentSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'get_tab_content',
    description: 'Extract text content from a tab. Useful for summarization or analysis.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to extract content from. If omitted, uses the active tab.',
        },
        selector: {
          type: 'string',
          description: 'Optional CSS selector to limit extraction to specific elements.',
        },
        includeMetadata: {
          type: 'boolean',
          description: 'Whether to include page metadata (title, description, keywords). Defaults to true.',
          default: true,
        },
        maxLength: {
          type: 'number',
          description: 'Maximum character length of extracted content. Defaults to 50000.',
          default: 50000,
        },
      },
      required: [],
    },
  },
};

export const getTabScreenshotSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'get_tab_screenshot',
    description: 'Capture a screenshot of a tab. Returns base64-encoded image.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to capture. If omitted, uses the active tab.',
        },
        fullPage: {
          type: 'boolean',
          description: 'Whether to capture the full scrollable page. Defaults to false (viewport only).',
          default: false,
        },
        format: {
          type: 'string',
          enum: ['jpeg', 'png', 'webp'],
          description: 'Image format. Defaults to jpeg.',
          default: 'jpeg',
        },
        quality: {
          type: 'number',
          description: 'Image quality 0-100 for jpeg/webp. Defaults to 80.',
          default: 80,
        },
      },
      required: [],
    },
  },
};

export const searchTabsSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'search_tabs',
    description: 'Search through open tabs by URL or title.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query to match against tab URLs and titles.',
        },
        matchType: {
          type: 'string',
          enum: ['all', 'url', 'title', 'domain'],
          description: 'What to search: "all" searches both URL and title, or limit to specific field.',
          default: 'all',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results to return. Defaults to 10.',
          default: 10,
        },
      },
      required: ['query'],
    },
  },
};

export const summarizeAllTabsSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'summarize_all_tabs',
    description: 'Get a summary of all open tabs, grouped by domain or category.',
    parameters: {
      type: 'object',
      properties: {
        groupBy: {
          type: 'string',
          enum: ['domain', 'album', 'none'],
          description: 'How to group the tabs in the summary. Defaults to domain.',
          default: 'domain',
        },
        includeContent: {
          type: 'boolean',
          description: 'Whether to include brief content preview for each tab. Defaults to false.',
          default: false,
        },
      },
      required: [],
    },
  },
};

// ============= Navigation Tools =============

export const navigateToSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'navigate_to',
    description: 'Navigate a tab to a specific URL.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The URL to navigate to. Must be a valid http:// or https:// URL.',
        },
        tabId: {
          type: 'string',
          description: 'The ID of the tab to navigate. If omitted, uses the active tab.',
        },
        waitForLoad: {
          type: 'boolean',
          description: 'Whether to wait for the page to fully load before returning. Defaults to true.',
          default: true,
        },
      },
      required: ['url'],
    },
  },
};

export const goBackSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'go_back',
    description: 'Navigate to the previous page in the tab history.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
      },
      required: [],
    },
  },
};

export const goForwardSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'go_forward',
    description: 'Navigate to the next page in the tab history.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
      },
      required: [],
    },
  },
};

export const reloadPageSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'reload_page',
    description: 'Reload the current page in a tab.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to reload. If omitted, uses the active tab.',
        },
        hardReload: {
          type: 'boolean',
          description: 'Whether to perform a hard reload (bypass cache). Defaults to false.',
          default: false,
        },
      },
      required: [],
    },
  },
};

export const scrollToElementSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'scroll_to_element',
    description: 'Scroll the page to bring a specific element into view.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        selector: {
          type: 'string',
          description: 'CSS selector for the element to scroll to.',
        },
        behavior: {
          type: 'string',
          enum: ['smooth', 'instant', 'auto'],
          description: 'Scroll behavior. Defaults to smooth.',
          default: 'smooth',
        },
        block: {
          type: 'string',
          enum: ['start', 'center', 'end', 'nearest'],
          description: 'Vertical alignment of the element. Defaults to center.',
          default: 'center',
        },
      },
      required: ['selector'],
    },
  },
};

export const scrollToPositionSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'scroll_to_position',
    description: 'Scroll the page to a specific position.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        x: {
          type: 'number',
          description: 'Horizontal scroll position in pixels. Defaults to 0.',
          default: 0,
        },
        y: {
          type: 'number',
          description: 'Vertical scroll position in pixels.',
        },
        behavior: {
          type: 'string',
          enum: ['smooth', 'instant', 'auto'],
          description: 'Scroll behavior. Defaults to smooth.',
          default: 'smooth',
        },
      },
      required: ['y'],
    },
  },
};

export const clickElementSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'click_element',
    description: 'Click on an element in the page. Use with caution.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        selector: {
          type: 'string',
          description: 'CSS selector for the element to click.',
        },
        waitForNavigation: {
          type: 'boolean',
          description: 'Whether to wait for navigation after the click. Defaults to false.',
          default: false,
        },
      },
      required: ['selector'],
    },
  },
};

export const fillFormFieldSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'fill_form_field',
    description: 'Fill in a form field with specified text. Only fills text inputs, not passwords.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        selector: {
          type: 'string',
          description: 'CSS selector for the input element.',
        },
        value: {
          type: 'string',
          description: 'The text value to fill in.',
        },
        clearFirst: {
          type: 'boolean',
          description: 'Whether to clear existing content before filling. Defaults to true.',
          default: true,
        },
      },
      required: ['selector', 'value'],
    },
  },
};

export const submitFormSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'submit_form',
    description: 'Submit a form on the page.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        formSelector: {
          type: 'string',
          description: 'CSS selector for the form element. If omitted, submits the first form on the page.',
        },
        waitForNavigation: {
          type: 'boolean',
          description: 'Whether to wait for navigation after submission. Defaults to true.',
          default: true,
        },
      },
      required: [],
    },
  },
};

export const extractPageTextSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'extract_page_text',
    description: 'Extract readable text content from a web page, with optional cleaning and formatting.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        selector: {
          type: 'string',
          description: 'Optional CSS selector to limit extraction to specific elements.',
        },
        format: {
          type: 'string',
          enum: ['plain', 'markdown', 'html'],
          description: 'Output format. Defaults to plain text.',
          default: 'plain',
        },
        includeLinks: {
          type: 'boolean',
          description: 'Whether to include link URLs in the extracted text. Defaults to false.',
          default: false,
        },
        maxLength: {
          type: 'number',
          description: 'Maximum character length. Defaults to 100000.',
          default: 100000,
        },
      },
      required: [],
    },
  },
};

// ============= Browser Features Tools =============

export const activateCleanseSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'activate_cleanse',
    description: 'Activate Cleanse mode on a tab to extract and restructure content for focused reading.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        mode: {
          type: 'string',
          enum: ['reader', 'summary', 'outline', 'qa'],
          description: 'Cleanse mode: reader (clean reading view), summary (AI summary), outline (structure), qa (Q&A generation).',
          default: 'reader',
        },
      },
      required: [],
    },
  },
};

export const deactivateCleanseSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'deactivate_cleanse',
    description: 'Deactivate Cleanse mode and return to normal page view.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
      },
      required: [],
    },
  },
};

export const applyBoostThemeSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'apply_boost_theme',
    description: 'Apply a visual Boost theme to customize the browser appearance.',
    parameters: {
      type: 'object',
      properties: {
        themeName: {
          type: 'string',
          description: 'Name of the theme to apply (e.g., "midnight", "aurora", "forest", "ocean").',
        },
        intensity: {
          type: 'number',
          description: 'Theme intensity 0-100. Defaults to 50.',
          default: 50,
        },
      },
      required: ['themeName'],
    },
  },
};

export const startFocusSessionSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'start_focus_session',
    description: 'Start a new focus session with a specific goal. Enables distraction blocking.',
    parameters: {
      type: 'object',
      properties: {
        goal: {
          type: 'string',
          description: 'The goal or task for this focus session.',
        },
        durationMinutes: {
          type: 'number',
          description: 'Session duration in minutes. If omitted, session continues until manually ended.',
        },
        blockDistractions: {
          type: 'boolean',
          description: 'Whether to enable distraction blocking. Defaults to true.',
          default: true,
        },
        allowedSites: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of domains to allow during the session even if normally blocked.',
        },
      },
      required: ['goal'],
    },
  },
};

export const endFocusSessionSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'end_focus_session',
    description: 'End the current focus session.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Optional session ID. If omitted, ends the current active session.',
        },
        saveNotes: {
          type: 'string',
          description: 'Optional notes to save with the session summary.',
        },
      },
      required: [],
    },
  },
};

export const setFocusLockSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'set_focus_lock',
    description: 'Enable or disable Focus Lock mode, which prevents switching to non-browser apps.',
    parameters: {
      type: 'object',
      properties: {
        enabled: {
          type: 'boolean',
          description: 'Whether to enable focus lock.',
        },
        allowedApps: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of app names to allow even when locked.',
        },
        duration: {
          type: 'number',
          description: 'Optional duration in minutes after which lock auto-releases.',
        },
      },
      required: ['enabled'],
    },
  },
};

export const createBookmarkSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'create_bookmark',
    description: 'Create a new bookmark for a URL.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The URL to bookmark. If omitted, bookmarks the current tab URL.',
        },
        title: {
          type: 'string',
          description: 'Title for the bookmark. If omitted, uses the page title.',
        },
        folder: {
          type: 'string',
          description: 'Folder path to save the bookmark in (e.g., "Work/Projects").',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional tags for the bookmark.',
        },
      },
      required: [],
    },
  },
};

export const deleteBookmarkSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'delete_bookmark',
    description: 'Delete a bookmark by URL or ID.',
    parameters: {
      type: 'object',
      properties: {
        bookmarkId: {
          type: 'string',
          description: 'The ID of the bookmark to delete.',
        },
        url: {
          type: 'string',
          description: 'Alternative: delete bookmark matching this URL.',
        },
      },
      required: [],
    },
  },
};

export const organizeBookmarksSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'organize_bookmarks',
    description: 'Automatically organize bookmarks into folders based on content.',
    parameters: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          enum: ['all', 'unorganized', 'folder'],
          description: 'Which bookmarks to organize. Defaults to unorganized.',
          default: 'unorganized',
        },
        folderPath: {
          type: 'string',
          description: 'If scope is "folder", the path of the folder to organize.',
        },
        strategy: {
          type: 'string',
          enum: ['domain', 'topic', 'date', 'ai'],
          description: 'Organization strategy. "ai" uses AI to categorize by topic.',
          default: 'ai',
        },
      },
      required: [],
    },
  },
};

export const downloadFileSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'download_file',
    description: 'Download a file from a URL.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The URL of the file to download.',
        },
        filename: {
          type: 'string',
          description: 'Optional custom filename. If omitted, uses the original filename.',
        },
        saveDialog: {
          type: 'boolean',
          description: 'Whether to show a save dialog. Defaults to false (saves to default location).',
          default: false,
        },
      },
      required: ['url'],
    },
  },
};

export const captureScreenshotSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'capture_screenshot',
    description: 'Capture a screenshot of the current page and save it.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        fullPage: {
          type: 'boolean',
          description: 'Whether to capture the full scrollable page. Defaults to false.',
          default: false,
        },
        format: {
          type: 'string',
          enum: ['png', 'jpeg', 'webp'],
          description: 'Image format. Defaults to png.',
          default: 'png',
        },
        saveTo: {
          type: 'string',
          enum: ['clipboard', 'downloads', 'dialog'],
          description: 'Where to save: clipboard, downloads folder, or show save dialog.',
          default: 'downloads',
        },
      },
      required: [],
    },
  },
};

export const printPageSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'print_page',
    description: 'Print the current page or save as PDF.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        silent: {
          type: 'boolean',
          description: 'Whether to print silently (no dialog). Defaults to false.',
          default: false,
        },
        printBackground: {
          type: 'boolean',
          description: 'Whether to print background graphics. Defaults to true.',
          default: true,
        },
        saveAsPdf: {
          type: 'boolean',
          description: 'Whether to save as PDF instead of printing. Defaults to false.',
          default: false,
        },
      },
      required: [],
    },
  },
};

export const enableExtensionSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'enable_extension',
    description: 'Enable a browser extension.',
    parameters: {
      type: 'object',
      properties: {
        extensionId: {
          type: 'string',
          description: 'The ID of the extension to enable.',
        },
      },
      required: ['extensionId'],
    },
  },
};

export const disableExtensionSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'disable_extension',
    description: 'Disable a browser extension.',
    parameters: {
      type: 'object',
      properties: {
        extensionId: {
          type: 'string',
          description: 'The ID of the extension to disable.',
        },
      },
      required: ['extensionId'],
    },
  },
};

export const configureExtensionSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'configure_extension',
    description: 'Update configuration settings for an extension.',
    parameters: {
      type: 'object',
      properties: {
        extensionId: {
          type: 'string',
          description: 'The ID of the extension to configure.',
        },
        settings: {
          type: 'object',
          description: 'Key-value pairs of settings to update.',
        },
      },
      required: ['extensionId', 'settings'],
    },
  },
};

// ============= Research & Search Tools =============

export const performWebSearchSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'perform_web_search',
    description: 'Perform a web search and return results. Uses multiple search providers for comprehensive results.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The search query.',
        },
        sources: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['google', 'bing', 'reddit', 'twitter', 'news'],
          },
          description: 'Which sources to search. Defaults to ["google"].',
          default: ['google'],
        },
        maxResults: {
          type: 'number',
          description: 'Maximum number of results per source. Defaults to 10.',
          default: 10,
        },
        timeRange: {
          type: 'string',
          enum: ['day', 'week', 'month', 'year', 'all'],
          description: 'Time range filter. Defaults to all time.',
          default: 'all',
        },
      },
      required: ['query'],
    },
  },
};

export const performDeepResearchSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'perform_deep_research',
    description: 'Perform comprehensive deep research on a topic using GPT-o1 reasoning model. Returns structured analysis with sources.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The research topic or question.',
        },
        depth: {
          type: 'string',
          enum: ['quick', 'standard', 'comprehensive'],
          description: 'Research depth. Comprehensive takes longer but provides more thorough analysis.',
          default: 'standard',
        },
        focusAreas: {
          type: 'array',
          items: { type: 'string' },
          description: 'Specific aspects to focus on during research.',
        },
        maxSources: {
          type: 'number',
          description: 'Maximum number of sources to analyze. Defaults to 20.',
          default: 20,
        },
        outputFormat: {
          type: 'string',
          enum: ['summary', 'report', 'outline', 'qa'],
          description: 'Desired output format.',
          default: 'report',
        },
      },
      required: ['query'],
    },
  },
};

export const searchRedditSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'search_reddit',
    description: 'Search Reddit for discussions and community perspectives on a topic.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The search query.',
        },
        subreddit: {
          type: 'string',
          description: 'Optional subreddit to limit search to.',
        },
        sort: {
          type: 'string',
          enum: ['relevance', 'hot', 'new', 'top', 'comments'],
          description: 'Sort order for results.',
          default: 'relevance',
        },
        timeFilter: {
          type: 'string',
          enum: ['hour', 'day', 'week', 'month', 'year', 'all'],
          description: 'Time filter for results.',
          default: 'all',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results. Defaults to 25.',
          default: 25,
        },
      },
      required: ['query'],
    },
  },
};

export const searchTwitterSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'search_twitter',
    description: 'Search Twitter/X for recent posts and discussions.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The search query. Supports Twitter search operators.',
        },
        resultType: {
          type: 'string',
          enum: ['recent', 'popular', 'mixed'],
          description: 'Type of results to return.',
          default: 'mixed',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results. Defaults to 50.',
          default: 50,
        },
        includeReplies: {
          type: 'boolean',
          description: 'Whether to include reply tweets. Defaults to false.',
          default: false,
        },
      },
      required: ['query'],
    },
  },
};

export const scrapeWebsiteSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'scrape_website',
    description: 'Extract structured data from a website using Apify scrapers.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The URL to scrape.',
        },
        type: {
          type: 'string',
          enum: ['article', 'product', 'profile', 'listing', 'generic'],
          description: 'Type of content to extract. Affects extraction strategy.',
          default: 'generic',
        },
        selectors: {
          type: 'object',
          description: 'Optional custom CSS selectors for specific elements.',
        },
        followPagination: {
          type: 'boolean',
          description: 'Whether to follow pagination links. Defaults to false.',
          default: false,
        },
        maxPages: {
          type: 'number',
          description: 'Maximum pages to scrape if pagination enabled. Defaults to 5.',
          default: 5,
        },
      },
      required: ['url'],
    },
  },
};

export const analyzePageContentSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'analyze_page_content',
    description: 'Analyze the content of a web page using AI. Returns insights, summary, and key points.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to analyze. If omitted, uses the active tab.',
        },
        url: {
          type: 'string',
          description: 'Alternative: URL to analyze instead of a tab.',
        },
        analysisType: {
          type: 'string',
          enum: ['summary', 'sentiment', 'entities', 'topics', 'comprehensive'],
          description: 'Type of analysis to perform.',
          default: 'summary',
        },
        language: {
          type: 'string',
          description: 'Output language for analysis. Defaults to English.',
          default: 'en',
        },
      },
      required: [],
    },
  },
};

export const generateResearchReportSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'generate_research_report',
    description: 'Generate a comprehensive research report from collected sources and research results.',
    parameters: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          description: 'The topic for the report.',
        },
        sources: {
          type: 'array',
          items: { type: 'string' },
          description: 'URLs of sources to include in the report.',
        },
        format: {
          type: 'string',
          enum: ['markdown', 'html', 'pdf', 'docx'],
          description: 'Output format for the report.',
          default: 'markdown',
        },
        sections: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional specific sections to include.',
        },
        maxLength: {
          type: 'number',
          description: 'Approximate maximum word count.',
        },
      },
      required: ['topic'],
    },
  },
};

export const categorizeResultsSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'categorize_results',
    description: 'Categorize and organize search or research results using AI.',
    parameters: {
      type: 'object',
      properties: {
        results: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              url: { type: 'string' },
              snippet: { type: 'string' },
            },
          },
          description: 'Array of results to categorize.',
        },
        categories: {
          type: 'array',
          items: { type: 'string' },
          description: 'Predefined categories. If omitted, AI generates categories.',
        },
        maxCategories: {
          type: 'number',
          description: 'Maximum number of categories to create. Defaults to 5.',
          default: 5,
        },
      },
      required: ['results'],
    },
  },
};

export const summarizeSourcesSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'summarize_sources',
    description: 'Create a unified summary from multiple sources.',
    parameters: {
      type: 'object',
      properties: {
        sources: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              url: { type: 'string' },
              title: { type: 'string' },
              content: { type: 'string' },
            },
          },
          description: 'Array of sources to summarize.',
        },
        style: {
          type: 'string',
          enum: ['brief', 'detailed', 'bullet-points', 'academic'],
          description: 'Summary style.',
          default: 'detailed',
        },
        maxLength: {
          type: 'number',
          description: 'Maximum word count for summary.',
        },
        includeComparison: {
          type: 'boolean',
          description: 'Whether to compare and contrast sources. Defaults to true.',
          default: true,
        },
      },
      required: ['sources'],
    },
  },
};

export const getResearchHistorySchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'get_research_history',
    description: 'Retrieve past research sessions and their results.',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Maximum number of sessions to retrieve. Defaults to 10.',
          default: 10,
        },
        topic: {
          type: 'string',
          description: 'Filter by topic/query.',
        },
        dateRange: {
          type: 'object',
          properties: {
            start: { type: 'string', description: 'Start date (ISO format)' },
            end: { type: 'string', description: 'End date (ISO format)' },
          },
          description: 'Filter by date range.',
        },
      },
      required: [],
    },
  },
};

// ============= Session & Context Tools =============

export const getCurrentContextSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'get_current_context',
    description: 'Get the current browser context including active tab, session, and user activity.',
    parameters: {
      type: 'object',
      properties: {
        include: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['tabs', 'session', 'history', 'bookmarks', 'activity'],
          },
          description: 'What to include in the context. Defaults to all.',
          default: ['tabs', 'session', 'history'],
        },
        historyLimit: {
          type: 'number',
          description: 'Number of recent history entries to include. Defaults to 20.',
          default: 20,
        },
      },
      required: [],
    },
  },
};

export const setReminderSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'set_reminder',
    description: 'Set a reminder that will appear at a specific time or after a duration.',
    parameters: {
      type: 'object',
      properties: {
        message: {
          type: 'string',
          description: 'The reminder message.',
        },
        triggerType: {
          type: 'string',
          enum: ['time', 'duration', 'url'],
          description: 'When to trigger: specific time, after duration, or when visiting URL.',
        },
        triggerValue: {
          type: 'string',
          description: 'For time: ISO datetime. For duration: "5m", "1h", etc. For url: the URL.',
        },
        repeat: {
          type: 'boolean',
          description: 'Whether reminder should repeat. Defaults to false.',
          default: false,
        },
      },
      required: ['message', 'triggerType', 'triggerValue'],
    },
  },
};

export const getSessionSummarySchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'get_session_summary',
    description: 'Get a summary of the current or past focus session.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Optional session ID. If omitted, uses current session.',
        },
        includeActivity: {
          type: 'boolean',
          description: 'Whether to include detailed activity log. Defaults to false.',
          default: false,
        },
      },
      required: [],
    },
  },
};

// ============= Utility Tools =============

export const speakTextSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'speak_text',
    description: 'Use text-to-speech to read text aloud.',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'The text to speak.',
        },
        voice: {
          type: 'string',
          description: 'Voice ID to use. If omitted, uses default.',
        },
        speed: {
          type: 'number',
          description: 'Speech speed multiplier (0.5 to 2.0). Defaults to 1.0.',
          default: 1.0,
        },
        emotion: {
          type: 'string',
          enum: ['neutral', 'happy', 'sad', 'excited', 'calm'],
          description: 'Emotional tone for speech.',
          default: 'neutral',
        },
      },
      required: ['text'],
    },
  },
};

export const showNotificationSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'show_notification',
    description: 'Show a notification to the user.',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Notification title.',
        },
        body: {
          type: 'string',
          description: 'Notification body text.',
        },
        type: {
          type: 'string',
          enum: ['info', 'success', 'warning', 'error'],
          description: 'Notification type. Defaults to info.',
          default: 'info',
        },
        duration: {
          type: 'number',
          description: 'Duration in milliseconds. 0 for persistent. Defaults to 5000.',
          default: 5000,
        },
        actions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              action: { type: 'string' },
            },
          },
          description: 'Optional action buttons.',
        },
      },
      required: ['title', 'body'],
    },
  },
};

export const copyToClipboardSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'copy_to_clipboard',
    description: 'Copy text or content to the clipboard.',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Text to copy to clipboard.',
        },
        format: {
          type: 'string',
          enum: ['text', 'html', 'markdown'],
          description: 'Content format. Defaults to text.',
          default: 'text',
        },
      },
      required: ['text'],
    },
  },
};

export const openSettingsSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'open_settings',
    description: 'Open browser settings to a specific section.',
    parameters: {
      type: 'object',
      properties: {
        section: {
          type: 'string',
          enum: ['general', 'appearance', 'privacy', 'search', 'extensions', 'shortcuts', 'sync', 'advanced'],
          description: 'Settings section to open. Defaults to general.',
          default: 'general',
        },
      },
      required: [],
    },
  },
};

// ============= Missing Tools (Added for Full Coverage) =============

export const searchNewsSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'search_news',
    description: 'Search for recent news articles on a topic.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The news search query.',
        },
        timeRange: {
          type: 'string',
          enum: ['hour', 'day', 'week', 'month'],
          description: 'Time range for news articles. Defaults to week.',
          default: 'week',
        },
        sources: {
          type: 'array',
          items: { type: 'string' },
          description: 'Specific news sources to search.',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results. Defaults to 20.',
          default: 20,
        },
      },
      required: ['query'],
    },
  },
};

export const searchHistorySchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'search_history',
    description: 'Search through browser history for previously visited pages.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query to match against history URLs and titles.',
        },
        timeRange: {
          type: 'string',
          enum: ['hour', 'day', 'week', 'month', 'all'],
          description: 'Time range to search. Defaults to week.',
          default: 'week',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results. Defaults to 50.',
          default: 50,
        },
      },
      required: ['query'],
    },
  },
};

export const summarizePageSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'summarize_page',
    description: 'Generate an AI-powered summary of the current page content.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab to summarize. If omitted, uses the active tab.',
        },
        style: {
          type: 'string',
          enum: ['brief', 'detailed', 'bullet-points', 'key-takeaways'],
          description: 'Summary style. Defaults to brief.',
          default: 'brief',
        },
        maxLength: {
          type: 'number',
          description: 'Maximum word count for summary. Defaults to 300.',
          default: 300,
        },
      },
      required: [],
    },
  },
};

export const comparePagesSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'compare_pages',
    description: 'Compare the content of two web pages and highlight differences.',
    parameters: {
      type: 'object',
      properties: {
        url1: {
          type: 'string',
          description: 'First URL or tab ID to compare.',
        },
        url2: {
          type: 'string',
          description: 'Second URL or tab ID to compare.',
        },
        compareType: {
          type: 'string',
          enum: ['content', 'visual', 'structure'],
          description: 'Type of comparison. Defaults to content.',
          default: 'content',
        },
      },
      required: ['url1', 'url2'],
    },
  },
};

export const extractStructuredDataSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'extract_structured_data',
    description: 'Extract structured data (tables, lists, prices, etc.) from a web page.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        dataType: {
          type: 'string',
          enum: ['table', 'list', 'product', 'contact', 'event', 'auto'],
          description: 'Type of data to extract. "auto" detects automatically.',
          default: 'auto',
        },
        selector: {
          type: 'string',
          description: 'Optional CSS selector to limit extraction scope.',
        },
      },
      required: [],
    },
  },
};

export const getSessionStatusSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'get_session_status',
    description: 'Get the current status of a focus session including time remaining and progress.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Optional session ID. If omitted, gets status of current session.',
        },
      },
      required: [],
    },
  },
};

export const pauseSessionSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'pause_session',
    description: 'Pause the current focus session. Timer stops and distractions are temporarily unblocked.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Optional session ID. If omitted, pauses current session.',
        },
        reason: {
          type: 'string',
          description: 'Optional reason for pausing.',
        },
      },
      required: [],
    },
  },
};

export const resumeSessionSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'resume_session',
    description: 'Resume a paused focus session.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Optional session ID. If omitted, resumes current session.',
        },
      },
      required: [],
    },
  },
};

export const getFocusStatsSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'get_focus_stats',
    description: 'Get statistics about focus sessions including total time, sessions completed, etc.',
    parameters: {
      type: 'object',
      properties: {
        timeRange: {
          type: 'string',
          enum: ['day', 'week', 'month', 'year', 'all'],
          description: 'Time range for statistics. Defaults to week.',
          default: 'week',
        },
        includeBreakdown: {
          type: 'boolean',
          description: 'Whether to include daily breakdown. Defaults to false.',
          default: false,
        },
      },
      required: [],
    },
  },
};

export const setBreakReminderSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'set_break_reminder',
    description: 'Set a reminder to take a break after a certain duration of browsing.',
    parameters: {
      type: 'object',
      properties: {
        intervalMinutes: {
          type: 'number',
          description: 'Interval in minutes between break reminders. Defaults to 25 (Pomodoro).',
          default: 25,
        },
        breakDurationMinutes: {
          type: 'number',
          description: 'Suggested break duration in minutes. Defaults to 5.',
          default: 5,
        },
        enabled: {
          type: 'boolean',
          description: 'Whether to enable or disable break reminders.',
          default: true,
        },
      },
      required: [],
    },
  },
};

export const clearBrowsingDataSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'clear_browsing_data',
    description: 'Clear browser data like history, cache, cookies, etc.',
    parameters: {
      type: 'object',
      properties: {
        dataTypes: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['history', 'cache', 'cookies', 'downloads', 'localStorage', 'passwords', 'formData'],
          },
          description: 'Types of data to clear. Defaults to ["cache", "cookies"].',
          default: ['cache', 'cookies'],
        },
        timeRange: {
          type: 'string',
          enum: ['hour', 'day', 'week', 'month', 'all'],
          description: 'Time range of data to clear. Defaults to hour.',
          default: 'hour',
        },
        origin: {
          type: 'string',
          description: 'Optional: only clear data for this origin/domain.',
        },
      },
      required: [],
    },
  },
};

export const toggleDarkModeSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'toggle_dark_mode',
    description: 'Toggle dark mode for the browser interface.',
    parameters: {
      type: 'object',
      properties: {
        enabled: {
          type: 'boolean',
          description: 'True for dark mode, false for light mode. If omitted, toggles current state.',
        },
        scope: {
          type: 'string',
          enum: ['browser', 'pages', 'all'],
          description: 'Where to apply dark mode. Defaults to all.',
          default: 'all',
        },
      },
      required: [],
    },
  },
};

export const setZoomSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'set_zoom',
    description: 'Set the zoom level for a page.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        level: {
          type: 'number',
          description: 'Zoom level as percentage (50-300). 100 is default.',
        },
        action: {
          type: 'string',
          enum: ['set', 'in', 'out', 'reset'],
          description: 'Zoom action: set to specific level, zoom in/out, or reset to 100%.',
          default: 'set',
        },
      },
      required: [],
    },
  },
};

export const controlMediaSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'control_media',
    description: 'Control media playback (play, pause, skip, volume) on a tab.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab with media.',
        },
        action: {
          type: 'string',
          enum: ['play', 'pause', 'toggle', 'skip', 'previous', 'mute', 'unmute'],
          description: 'Media control action.',
        },
        seekSeconds: {
          type: 'number',
          description: 'For skip action, number of seconds to skip (negative for backward).',
        },
        volume: {
          type: 'number',
          description: 'Set volume level 0-100.',
        },
      },
      required: ['action'],
    },
  },
};

export const translatePageSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'translate_page',
    description: 'Translate the current page to a different language.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        targetLanguage: {
          type: 'string',
          description: 'Target language code (e.g., "en", "es", "zh", "fr"). Defaults to English.',
          default: 'en',
        },
        showOriginal: {
          type: 'boolean',
          description: 'Whether to show original text alongside translation.',
          default: false,
        },
      },
      required: [],
    },
  },
};

export const readAloudSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'read_aloud',
    description: 'Read the page content aloud using text-to-speech.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        selector: {
          type: 'string',
          description: 'Optional CSS selector to read specific content.',
        },
        voice: {
          type: 'string',
          description: 'Voice to use. If omitted, uses default.',
        },
        speed: {
          type: 'number',
          description: 'Reading speed multiplier (0.5-2.0). Defaults to 1.0.',
          default: 1.0,
        },
      },
      required: [],
    },
  },
};

export const stopReadingSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'stop_reading',
    description: 'Stop reading aloud.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
};

export const getPageImagesSchema: ToolDefinition = {
  type: 'function',
  function: {
    name: 'get_page_images',
    description: 'Get all images from a page with their URLs and alt text.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The ID of the tab. If omitted, uses the active tab.',
        },
        minWidth: {
          type: 'number',
          description: 'Minimum image width to include. Defaults to 100.',
          default: 100,
        },
        minHeight: {
          type: 'number',
          description: 'Minimum image height to include. Defaults to 100.',
          default: 100,
        },
        includeBackground: {
          type: 'boolean',
          description: 'Whether to include CSS background images. Defaults to false.',
          default: false,
        },
      },
      required: [],
    },
  },
};

// ============= Export All Schemas =============

/**
 * All available tool schemas organized by category
 */
export const TOOL_SCHEMAS = {
  // Tab Management
  create_tab: createTabSchema,
  close_tab: closeTabSchema,
  close_tabs_by_pattern: closeTabsByPatternSchema,
  duplicate_tab: duplicateTabSchema,
  switch_tab: switchTabSchema,
  reorder_tabs: reorderTabsSchema,
  group_tabs_into_album: groupTabsIntoAlbumSchema,
  rename_tab: renameTabSchema,
  pin_tab: pinTabSchema,
  mute_tab: muteTabSchema,
  reload_tab: reloadTabSchema,
  get_tab_content: getTabContentSchema,
  get_tab_screenshot: getTabScreenshotSchema,
  search_tabs: searchTabsSchema,
  summarize_all_tabs: summarizeAllTabsSchema,
  
  // Navigation
  navigate_to: navigateToSchema,
  go_back: goBackSchema,
  go_forward: goForwardSchema,
  reload_page: reloadPageSchema,
  scroll_to_element: scrollToElementSchema,
  scroll_to_position: scrollToPositionSchema,
  click_element: clickElementSchema,
  fill_form_field: fillFormFieldSchema,
  submit_form: submitFormSchema,
  extract_page_text: extractPageTextSchema,
  
  // Browser Features
  activate_cleanse: activateCleanseSchema,
  deactivate_cleanse: deactivateCleanseSchema,
  apply_boost_theme: applyBoostThemeSchema,
  start_focus_session: startFocusSessionSchema,
  end_focus_session: endFocusSessionSchema,
  set_focus_lock: setFocusLockSchema,
  create_bookmark: createBookmarkSchema,
  delete_bookmark: deleteBookmarkSchema,
  organize_bookmarks: organizeBookmarksSchema,
  download_file: downloadFileSchema,
  capture_screenshot: captureScreenshotSchema,
  print_page: printPageSchema,
  enable_extension: enableExtensionSchema,
  disable_extension: disableExtensionSchema,
  configure_extension: configureExtensionSchema,
  
  // Research & Search
  perform_web_search: performWebSearchSchema,
  perform_deep_research: performDeepResearchSchema,
  search_reddit: searchRedditSchema,
  search_twitter: searchTwitterSchema,
  search_news: searchNewsSchema,
  search_history: searchHistorySchema,
  scrape_website: scrapeWebsiteSchema,
  analyze_page_content: analyzePageContentSchema,
  generate_research_report: generateResearchReportSchema,
  categorize_results: categorizeResultsSchema,
  summarize_sources: summarizeSourcesSchema,
  summarize_page: summarizePageSchema,
  compare_pages: comparePagesSchema,
  extract_structured_data: extractStructuredDataSchema,
  get_research_history: getResearchHistorySchema,
  
  // Session & Context
  get_current_context: getCurrentContextSchema,
  set_reminder: setReminderSchema,
  get_session_summary: getSessionSummarySchema,
  get_session_status: getSessionStatusSchema,
  pause_session: pauseSessionSchema,
  resume_session: resumeSessionSchema,
  get_focus_stats: getFocusStatsSchema,
  set_break_reminder: setBreakReminderSchema,
  
  // Browser Advanced
  clear_browsing_data: clearBrowsingDataSchema,
  toggle_dark_mode: toggleDarkModeSchema,
  set_zoom: setZoomSchema,
  
  // Media & Content
  control_media: controlMediaSchema,
  translate_page: translatePageSchema,
  read_aloud: readAloudSchema,
  stop_reading: stopReadingSchema,
  get_page_images: getPageImagesSchema,
  
  // Utility
  speak_text: speakTextSchema,
  show_notification: showNotificationSchema,
  copy_to_clipboard: copyToClipboardSchema,
  open_settings: openSettingsSchema,
} as const;

/**
 * Get all tool schemas as an array (for OpenAI API)
 */
export function getAllToolSchemas(): ToolDefinition[] {
  return Object.values(TOOL_SCHEMAS);
}

/**
 * Get tool schemas by category
 */
export function getToolSchemasByCategory(category: 'tab' | 'navigation' | 'browser' | 'research' | 'session' | 'utility' | 'media'): ToolDefinition[] {
  const categoryMap: Record<string, string[]> = {
    tab: ['create_tab', 'close_tab', 'close_tabs_by_pattern', 'duplicate_tab', 'switch_tab', 'reorder_tabs', 'group_tabs_into_album', 'rename_tab', 'pin_tab', 'mute_tab', 'reload_tab', 'get_tab_content', 'get_tab_screenshot', 'search_tabs', 'summarize_all_tabs'],
    navigation: ['navigate_to', 'go_back', 'go_forward', 'reload_page', 'scroll_to_element', 'scroll_to_position', 'click_element', 'fill_form_field', 'submit_form', 'extract_page_text'],
    browser: ['activate_cleanse', 'deactivate_cleanse', 'apply_boost_theme', 'start_focus_session', 'end_focus_session', 'set_focus_lock', 'create_bookmark', 'delete_bookmark', 'organize_bookmarks', 'download_file', 'capture_screenshot', 'print_page', 'enable_extension', 'disable_extension', 'configure_extension', 'clear_browsing_data', 'toggle_dark_mode', 'set_zoom'],
    research: ['perform_web_search', 'perform_deep_research', 'search_reddit', 'search_twitter', 'search_news', 'search_history', 'scrape_website', 'analyze_page_content', 'generate_research_report', 'categorize_results', 'summarize_sources', 'summarize_page', 'compare_pages', 'extract_structured_data', 'get_research_history'],
    session: ['get_current_context', 'set_reminder', 'get_session_summary', 'get_session_status', 'pause_session', 'resume_session', 'get_focus_stats', 'set_break_reminder'],
    media: ['control_media', 'translate_page', 'read_aloud', 'stop_reading', 'get_page_images'],
    utility: ['speak_text', 'show_notification', 'copy_to_clipboard', 'open_settings'],
  };
  
  const toolNames = categoryMap[category] || [];
  return toolNames.map(name => TOOL_SCHEMAS[name as keyof typeof TOOL_SCHEMAS]).filter(Boolean);
}

/**
 * Get a specific tool schema by name
 */
export function getToolSchema(name: string): ToolDefinition | undefined {
  return TOOL_SCHEMAS[name as keyof typeof TOOL_SCHEMAS];
}

/**
 * Get tool names list
 */
export function getToolNames(): string[] {
  return Object.keys(TOOL_SCHEMAS);
}

/**
 * Validate if a tool name exists
 */
export function isValidTool(name: string): boolean {
  return name in TOOL_SCHEMAS;
}

/**
 * Get tool count by category
 */
export function getToolCountByCategory(): Record<string, number> {
  return {
    tab: 15,
    navigation: 10,
    browser: 18,
    research: 15,
    session: 8,
    media: 5,
    utility: 4,
    total: Object.keys(TOOL_SCHEMAS).length,
  };
}
