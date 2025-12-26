# Mobile Sync & AI Concierge Integration Plan

## Overview

This document outlines the architecture and implementation plan for synchronizing the Lockin Browser desktop app with the mobile Expo app, including the AI Research Concierge feature.

---

## 1. Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        CLOUD BACKEND                             │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐  │
│  │   Auth      │  │   Sync      │  │   AI Research           │  │
│  │   Service   │  │   Gateway   │  │   Concierge Service     │  │
│  │             │  │  (WebSocket)│  │   (OpenAI + SerpAPI)    │  │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘  │
│                           │                                      │
│  ┌────────────────────────┴───────────────────────────────────┐ │
│  │                    PostgreSQL / SQLite                      │ │
│  │    Users | Devices | Tabs | Albums | Sessions | Research   │ │
│  └─────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────┘
                    │                           │
          ┌────────┴────────┐         ┌────────┴────────┐
          │   WebSocket     │         │   WebSocket     │
          │   Connection    │         │   Connection    │
          └────────┬────────┘         └────────┬────────┘
                   │                           │
    ┌──────────────┴──────────────┐ ┌──────────┴──────────────┐
    │       DESKTOP APP           │ │       MOBILE APP        │
    │  ┌───────────────────────┐  │ │  ┌───────────────────┐  │
    │  │ Electron Browser      │  │ │  │ React Native App  │  │
    │  │ - Tab Management      │  │ │  │ - View Tabs       │  │
    │  │ - Album Management    │  │ │  │ - Manage Albums   │  │
    │  │ - AI Research         │  │ │  │ - AI Research     │  │
    │  │ - Session Tracking    │  │ │  │ - Remote Control  │  │
    │  └───────────────────────┘  │ │  └───────────────────┘  │
    │  ┌───────────────────────┐  │ │  ┌───────────────────┐  │
    │  │ Local SQLite DB       │  │ │  │ Local SQLite DB   │  │
    │  │ (Primary)             │  │ │  │ (Mirror)          │  │
    │  └───────────────────────┘  │ │  └───────────────────┘  │
    └─────────────────────────────┘ └─────────────────────────┘
```

---

## 2. Sync Mechanism

### 2.1 Real-Time Sync (WebSocket)

When both devices are online:

```typescript
// Sync Events
interface SyncEvent {
  type: 'tab_created' | 'tab_closed' | 'tab_updated' | 
        'album_created' | 'album_updated' | 'album_deleted' |
        'tabs_reordered' | 'research_started' | 'research_completed';
  payload: any;
  deviceId: string;
  timestamp: number;
  userId: string;
}
```

**Flow:**
1. Desktop creates a tab → Emits `tab_created` via WebSocket
2. Backend receives → Broadcasts to all user's connected devices
3. Mobile receives → Updates local state & UI

### 2.2 Offline Sync (Change Queue)

When device is offline:

```typescript
interface PendingChange {
  id: string;
  operation: 'create' | 'update' | 'delete';
  entity: 'tab' | 'album' | 'session' | 'research';
  data: any;
  timestamp: number;
  synced: boolean;
}
```

**Flow:**
1. Device goes offline → Changes queue locally
2. Device reconnects → Sends queued changes to server
3. Server resolves conflicts (last-write-wins or merge)
4. Server broadcasts final state to all devices

### 2.3 Initial Sync (On Login)

```typescript
async function initialSync(userId: string, deviceId: string) {
  // 1. Get server state
  const serverState = await api.getFullState(userId);
  
  // 2. Get local state
  const localState = await localDb.getFullState();
  
  // 3. Merge (server wins for most recent)
  const mergedState = mergeStates(serverState, localState);
  
  // 4. Apply to local
  await localDb.applyState(mergedState);
  
  // 5. Push local-only changes to server
  await api.pushChanges(localState.pendingChanges);
}
```

---

## 3. Mobile AI Concierge

### 3.1 Feature: Research from Mobile

User can initiate AI research from mobile:

```typescript
// Mobile Research Flow
async function startMobileResearch(query: string, targetDevice?: string) {
  // 1. Send research request to backend
  const research = await api.createResearch({
    query,
    sourceDevice: 'mobile',
    targetDevices: targetDevice ? [targetDevice] : ['all'],
  });
  
  // 2. Backend processes with OpenAI + SerpAPI
  // 3. Backend categorizes results
  // 4. Backend notifies all connected devices
  
  return research;
}
```

### 3.2 Feature: Open Tabs on Desktop from Mobile

```typescript
// Mobile initiates tab opening on desktop
async function openTabsOnDesktop(
  results: ResearchResult[],
  desktopDeviceId: string
) {
  // 1. Create albums on server
  const albums = await api.createAlbums(
    groupByCategory(results)
  );
  
  // 2. Create tabs with album associations
  const tabs = await api.createTabs(
    results.map(r => ({
      url: r.url,
      title: r.title,
      albumId: albums[r.category].id,
    }))
  );
  
  // 3. Send command to desktop
  await websocket.emit('open_tabs', {
    targetDevice: desktopDeviceId,
    tabs,
    albums,
  });
  
  // Desktop receives and opens tabs
}
```

### 3.3 Feature: Pending Actions (Desktop Offline)

When desktop is offline:

```typescript
interface PendingAction {
  id: string;
  type: 'open_tabs' | 'create_album' | 'close_tabs';
  data: any;
  createdAt: string;
  targetDevice: string;
  executed: boolean;
}

// Server stores pending actions
// When desktop connects:
async function onDesktopConnect(deviceId: string) {
  const pendingActions = await db.getPendingActions(deviceId);
  
  for (const action of pendingActions) {
    websocket.emit('execute_action', action);
    await db.markActionExecuted(action.id);
  }
}
```

---

## 4. Tab & Album Management

### 4.1 Data Models

```typescript
// Syncable Tab
interface SyncableTab {
  id: string;
  userId: string;
  deviceId: string; // Origin device
  url: string;
  title: string;
  favicon?: string;
  albumId?: string;
  position: number;
  isActive: boolean;
  scrollPosition: { x: number; y: number };
  lastAccessedAt: string;
  createdAt: string;
  updatedAt: string;
  version: number; // For conflict resolution
}

// Syncable Album
interface SyncableAlbum {
  id: string;
  userId: string;
  name: string;
  color: string;
  tabIds: string[];
  isExpanded: boolean;
  isVisible: boolean;
  createdBy: 'user' | 'ai';
  aiCategory?: string;
  position: number;
  createdAt: string;
  updatedAt: string;
  version: number;
}
```

### 4.2 Mobile UI for Tab Management

```
┌─────────────────────────────────────┐
│  📱 Lockin Mobile                   │
├─────────────────────────────────────┤
│                                     │
│  Connected Devices:                 │
│  ┌─────────────────────────────┐   │
│  │ 💻 MacBook Pro (Online)     │   │
│  │    12 tabs · 3 albums       │   │
│  └─────────────────────────────┘   │
│                                     │
│  Tabs on Desktop:                   │
│  ┌─────────────────────────────┐   │
│  │ 📁 Research (3)         ▼  │   │
│  │   • Article 1               │   │
│  │   • Article 2               │   │
│  │   • Article 3               │   │
│  │ 📁 Tutorial (2)         ▶  │   │
│  │ 📑 Ungrouped (7)        ▶  │   │
│  └─────────────────────────────┘   │
│                                     │
│  Actions:                           │
│  [🔍 AI Research] [➕ New Tab]      │
│  [📋 Copy Tab to Phone]             │
│                                     │
└─────────────────────────────────────┘
```

### 4.3 Mobile Actions

| Action | Description |
|--------|-------------|
| View tabs | See all desktop tabs in real-time |
| Close tab | Close a tab on desktop remotely |
| Reorder tabs | Drag to reorder (syncs to desktop) |
| Create album | Create album, syncs to desktop |
| Move to album | Move tab to album |
| AI Research | Start research, open results on desktop |
| Copy to phone | Open tab URL on mobile browser |

---

## 5. Implementation Phases

### Phase 1: Backend Sync Infrastructure (Week 1-2)
- [ ] Extend PostgreSQL schema for sync
- [ ] Implement WebSocket sync gateway
- [ ] Add change tracking to all entities
- [ ] Implement conflict resolution
- [ ] Add pending actions queue

### Phase 2: Desktop Sync Integration (Week 2-3)
- [ ] Add sync service to desktop app
- [ ] Implement WebSocket client
- [ ] Add offline queue
- [ ] Sync tabs on create/close/update
- [ ] Sync albums on create/delete/update
- [ ] Handle incoming remote commands

### Phase 3: Mobile App Sync (Week 3-4)
- [ ] Create TabsScreen with sync
- [ ] Create AlbumsScreen with sync
- [ ] Implement WebSocket client
- [ ] Add offline support
- [ ] Real-time tab list updates

### Phase 4: Mobile AI Concierge (Week 4-5)
- [ ] Research screen with query input
- [ ] Results display with categories
- [ ] Selection UI
- [ ] "Open on Desktop" action
- [ ] Research history

### Phase 5: Polish & Testing (Week 5-6)
- [ ] Handle edge cases (reconnection, conflicts)
- [ ] Optimize sync performance
- [ ] Add sync status indicators
- [ ] Test across devices
- [ ] Handle rate limiting

---

## 6. API Endpoints

### Auth
```
POST /api/auth/register
POST /api/auth/login
POST /api/auth/refresh
POST /api/auth/logout
```

### Devices
```
GET    /api/devices                    # List user's devices
POST   /api/devices                    # Register device
DELETE /api/devices/:id                # Remove device
PUT    /api/devices/:id/status         # Update online status
```

### Tabs
```
GET    /api/tabs                       # Get all tabs (filterable by device)
POST   /api/tabs                       # Create tab
PUT    /api/tabs/:id                   # Update tab
DELETE /api/tabs/:id                   # Close tab
POST   /api/tabs/batch                 # Batch create
DELETE /api/tabs/batch                 # Batch close
PUT    /api/tabs/reorder               # Reorder tabs
```

### Albums
```
GET    /api/albums                     # Get all albums
POST   /api/albums                     # Create album
PUT    /api/albums/:id                 # Update album
DELETE /api/albums/:id                 # Delete album
POST   /api/albums/:id/tabs            # Add tabs to album
DELETE /api/albums/:id/tabs/:tabId     # Remove tab from album
```

### Research
```
POST   /api/research                   # Start research
GET    /api/research/:id               # Get research status/results
GET    /api/research                   # List research history
POST   /api/research/:id/open          # Open results as tabs
DELETE /api/research/:id               # Cancel research
```

### Sync
```
GET    /api/sync/state                 # Get full sync state
POST   /api/sync/changes               # Push local changes
GET    /api/sync/pending/:deviceId     # Get pending actions
```

### WebSocket Events
```
// Client → Server
'subscribe'           # Subscribe to user's events
'tab:create'          # Create tab
'tab:close'           # Close tab
'album:create'        # Create album
'research:start'      # Start research
'command:execute'     # Execute command on target device

// Server → Client  
'tab:created'         # Tab was created
'tab:closed'          # Tab was closed
'tab:updated'         # Tab was updated
'album:created'       # Album was created
'album:updated'       # Album was updated
'research:progress'   # Research progress update
'research:complete'   # Research completed
'command:pending'     # Command waiting for execution
'sync:full'           # Full state sync
```

---

## 7. Security Considerations

1. **Authentication**: JWT with refresh tokens
2. **Device verification**: Each device has unique ID
3. **Rate limiting**: Prevent abuse of sync/research
4. **Data encryption**: Encrypt sensitive data at rest
5. **WebSocket auth**: Validate JWT on connection

---

## 8. Offline Behavior

| Scenario | Desktop | Mobile |
|----------|---------|--------|
| Desktop offline | Queues changes | Shows "Desktop Offline", read-only |
| Mobile offline | Full functionality | Queues changes, syncs on reconnect |
| Both offline | Full functionality | Read-only, queues commands |
| Server down | Full functionality | Full functionality (local only) |

---

## 9. File Changes Required

### Backend (`monorepo/apps/backend/`)
- `src/database/schema.ts` - Add sync fields
- `src/modules/sync/sync.service.ts` - Sync logic
- `src/modules/tabs/tabs.service.ts` - Tab CRUD with sync
- `src/modules/albums/albums.service.ts` - Album CRUD with sync
- `src/websocket/sync.gateway.ts` - WebSocket handlers

### Desktop (`src/`)
- `src/main/services/cloud-sync.ts` - Sync client
- `src/main/services/tab-manager.ts` - Add sync hooks
- `src/main/services/tab-album-service.ts` - Add sync hooks
- `src/main/main.ts` - Initialize sync

### Mobile (`monorepo/apps/mobile/`)
- `src/services/sync.ts` - Sync client
- `src/screens/TabsScreen.tsx` - Tab management UI
- `src/screens/AlbumsScreen.tsx` - Album management UI
- `src/screens/ResearchScreen.tsx` - AI research UI
- `src/hooks/useTabs.ts` - Tab state with sync
- `src/hooks/useAlbums.ts` - Album state with sync

---

## 10. Success Metrics

- **Sync latency**: < 500ms for real-time updates
- **Offline queue**: 100% of changes synced on reconnect
- **Conflict resolution**: 0 data loss
- **Mobile research**: Same quality as desktop
- **User experience**: Seamless cross-device workflow

