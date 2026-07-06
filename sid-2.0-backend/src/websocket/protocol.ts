/**
 * WebSocket Protocol Definitions
 * 
 * Defines message types and interfaces for WebSocket communication
 * between the backend server and Lockin Browser clients.
 */

// ============= Base Message Interface =============

export interface WSMessage {
  type: string;
  id?: string;
  data?: any;
  timestamp?: number;
  error?: {
    code: string;
    message: string;
    details?: any;
  };
}

// ============= Connection Messages =============

export interface ConnectionHelloMessage extends WSMessage {
  type: 'connection:hello';
  data: {
    browserVersion: string;
    capabilities: {
      tools: string[];
      voice: {
        stt: boolean;
        tts: boolean;
        realtime: boolean;
      };
    };
  };
}

export interface ConnectionAckMessage extends WSMessage {
  type: 'connection:ack';
  data: {
    capabilities: {
      tools: string[];
      voice: {
        stt: boolean;
        tts: boolean;
        realtime: boolean;
      };
      research: {
        serpapi: boolean;
        apify: boolean;
        twitter: boolean;
        reddit: boolean;
      };
    };
    serverVersion: string;
  };
}

export interface ConnectionPingMessage extends WSMessage {
  type: 'connection:ping';
}

export interface ConnectionPongMessage extends WSMessage {
  type: 'connection:pong';
}

// ============= State Synchronization Messages =============

export interface StateSyncRequestMessage extends WSMessage {
  type: 'state:sync-request';
}

export interface StateSyncResponseMessage extends WSMessage {
  type: 'state:sync-response';
  data: BrowserStateShadow;
}

export interface StateDeltaMessage extends WSMessage {
  type: 'state:delta';
  data: {
    patches: Array<{
      op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test';
      path: string;
      value?: any;
      from?: string;
    }>;
  };
}

export interface StateConflictMessage extends WSMessage {
  type: 'state:conflict';
  data: {
    conflict: string;
    resolution?: 'client' | 'server';
  };
}

// ============= Browser State Shadow =============

export interface BrowserStateShadow {
  userId: string;
  deviceId: string;
  lastSync: number;
  tabs: Array<{
    id: string;
    url: string;
    title: string;
    isActive: boolean;
    position: number;
    favicon?: string;
  }>;
  activeSession: {
    id: string;
    goal: string;
    startedAt: number;
  } | null;
  bookmarks: Array<{
    id: string;
    url: string;
    title: string;
    folder?: string;
  }>;
  albums: Array<{
    id: string;
    name: string;
    color?: string;
    tabIds: string[];
  }>;
  recentHistory: Array<{
    url: string;
    title: string;
    visitedAt: number;
  }>;
  focusLock?: {
    isLocked: boolean;
    allowedApps: string[];
  };
}

// ============= Voice Messages =============

export interface VoiceStartMessage extends WSMessage {
  type: 'voice:start';
  data?: {
    mode?: 'traditional' | 'realtime';
  };
}

export interface VoiceChunkMessage extends WSMessage {
  type: 'voice:chunk';
  data: {
    audio: string; // base64 encoded audio
    sequence: number;
    isLast?: boolean;
  };
}

export interface VoiceEndMessage extends WSMessage {
  type: 'voice:end';
}

export interface VoiceTranscriptMessage extends WSMessage {
  type: 'voice:transcript';
  data: {
    text: string;
    language?: string;
    confidence?: number;
    segments?: Array<{
      start: number;
      end: number;
      text: string;
    }>;
  };
}

export interface VoiceTTSStartMessage extends WSMessage {
  type: 'voice:tts-start';
  data: {
    text: string;
    requestId?: string;
  };
}

export interface VoiceTTSChunkMessage extends WSMessage {
  type: 'voice:tts-chunk';
  data: {
    audio: string; // base64 encoded audio
    sequence: number;
    isLast?: boolean;
    requestId?: string;
  };
}

export interface VoiceTTSEndMessage extends WSMessage {
  type: 'voice:tts-end';
  data?: {
    requestId?: string;
  };
}

// ============= Tool Execution Messages =============

export interface ToolExecuteMessage extends WSMessage {
  type: 'tool:execute';
  data: {
    tool: string;
    parameters: Record<string, any>;
    requestId?: string;
  };
}

export interface ToolProgressMessage extends WSMessage {
  type: 'tool:progress';
  data: {
    requestId: string;
    progress: number; // 0-100
    message?: string;
  };
}

export interface ToolResultMessage extends WSMessage {
  type: 'tool:result';
  data: {
    requestId: string;
    success: boolean;
    result?: any;
    error?: {
      code: string;
      message: string;
      details?: any;
    };
    executionTimeMs: number;
  };
}

export interface ToolErrorMessage extends WSMessage {
  type: 'tool:error';
  data: {
    requestId: string;
    error: {
      code: string;
      message: string;
      details?: any;
    };
  };
}

// ============= Research Messages =============

export interface ResearchStartMessage extends WSMessage {
  type: 'research:start';
  data: {
    query: string;
    mode: 'regular' | 'deep-research';
    sources?: string[]; // ['serpapi', 'reddit', 'twitter', 'apify']
    requestId?: string;
  };
}

export interface ResearchProgressMessage extends WSMessage {
  type: 'research:progress';
  data: {
    requestId: string;
    progress: number; // 0-100
    stage: string;
    message?: string;
  };
}

export interface ResearchResultMessage extends WSMessage {
  type: 'research:result';
  data: {
    requestId: string;
    query: string;
    results: Array<{
      title: string;
      url: string;
      snippet: string;
      source: string;
      relevanceScore?: number;
      screenshotUrl?: string;
    }>;
    summary?: string;
    sources: string[];
  };
}

export interface ResearchErrorMessage extends WSMessage {
  type: 'research:error';
  data: {
    requestId: string;
    error: {
      code: string;
      message: string;
      details?: any;
    };
  };
}

// ============= Error Message =============

export interface ErrorMessage extends WSMessage {
  type: 'error';
  error: {
    code: string;
    message: string;
    details?: any;
  };
}

// ============= Type Guards =============

export function isWSMessage(obj: any): obj is WSMessage {
  return obj && typeof obj === 'object' && typeof obj.type === 'string';
}

export function isValidMessageType(type: string): boolean {
  const validTypes = [
    'connection:hello',
    'connection:ack',
    'connection:ping',
    'connection:pong',
    'state:sync-request',
    'state:sync-response',
    'state:delta',
    'state:conflict',
    'voice:start',
    'voice:chunk',
    'voice:end',
    'voice:transcript',
    'voice:tts-start',
    'voice:tts-chunk',
    'voice:tts-end',
    'voice:command',      // Voice command (text from STT)
    'voice:response',     // Voice response
    'voice:cancel',
    'voice:config',
    'chat:message',       // Text chat message
    'chat:response',      // Chat response
    'chat:clear',         // Clear chat history
    'tool:execute',
    'tool:progress',
    'tool:result',
    'tool:error',
    'research:start',
    'research:progress',
    'research:result',
    'research:error',
    'error',
  ];
  return validTypes.includes(type);
}

// ============= Message Helpers =============

export function createMessage(
  type: string,
  data?: any,
  id?: string
): WSMessage {
  return {
    type,
    id: id || `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    data,
    timestamp: Date.now(),
  };
}

export function createErrorMessage(
  code: string,
  message: string,
  details?: any,
  id?: string
): ErrorMessage {
  return {
    type: 'error',
    id: id || `error-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    timestamp: Date.now(),
    error: {
      code,
      message,
      details,
    },
  };
}


