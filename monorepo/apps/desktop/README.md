# Desktop Sync Integration

This guide shows how to integrate cloud sync into your existing Lockin desktop app.

## Installation

Add these dependencies to your desktop app:

```bash
npm install @lockin/shared @lockin/sync-engine @lockin/api-client
```

## Usage

### 1. Initialize Cloud Sync Service

In your main process (e.g., `main.ts`):

```typescript
import { createCloudSync } from './services/cloud-sync';
import { v4 as uuidv4 } from 'uuid';

// Get or create persistent device ID
const deviceId = store.get('deviceId') || uuidv4();
store.set('deviceId', deviceId);

// Create sync service
const cloudSync = createCloudSync({
  deviceId,
  deviceName: require('os').hostname(),
  platform: process.platform,
  onAuthRequired: () => {
    // Show login UI
    mainWindow.webContents.send('auth-required');
  },
  onSyncError: (error) => {
    console.error('Sync error:', error);
  },
});

// Export for use in other modules
export { cloudSync };
```

### 2. Handle Authentication

```typescript
// In your IPC handlers
ipcMain.handle('cloud-login', async (_, email: string, password: string) => {
  try {
    const user = await cloudSync.login(email, password);
    await cloudSync.connect();
    return { success: true, user };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('cloud-logout', async () => {
  await cloudSync.logout();
  return { success: true };
});

// Restore auth on startup
const savedTokens = store.get('cloudTokens');
const savedUser = store.get('cloudUser');
if (savedTokens && savedUser) {
  cloudSync.loadAuth(savedTokens, savedUser);
  cloudSync.connect().catch(console.error);
}
```

### 3. Sync Tabs

```typescript
// When a tab is created
tabManager.on('tab-created', (tab) => {
  cloudSync.trackTabCreated({
    id: tab.id,
    url: tab.url,
    title: tab.title,
    favicon: tab.favicon,
    position: tab.position,
    is_active: tab.isActive,
    // ... other properties
  });
});

// When a tab is updated
tabManager.on('tab-updated', (tabId, updates) => {
  cloudSync.trackTabUpdated(tabId, updates);
});

// When a tab is closed
tabManager.on('tab-closed', (tabId) => {
  cloudSync.trackTabClosed(tabId);
});

// When tab is activated
tabManager.on('tab-activated', (tabId) => {
  cloudSync.trackTabActivated(tabId);
});

// Listen for remote tab changes
cloudSync.on('tabs-updated', (remoteTabs) => {
  // Update UI with tabs from other devices
  mainWindow.webContents.send('remote-tabs-updated', remoteTabs);
});
```

### 4. Sync Sessions

```typescript
// When session starts
sessionManager.on('session-started', (session) => {
  cloudSync.trackSessionStarted(session.goal, session.context);
});

// When session ends
sessionManager.on('session-ended', (sessionId, reason) => {
  cloudSync.trackSessionEnded(sessionId, reason);
});

// Listen for session changes from other devices
cloudSync.on('session-started', (session, deviceId) => {
  console.log(`Session started on device ${deviceId}:`, session.goal);
});
```

### 5. AI Research Integration

```typescript
// Start research from desktop
async function startResearch(query: string) {
  const workspace = await cloudSync.createResearch(query, {
    max_results: 20,
    target_device_ids: [cloudSync.config.deviceId],
  });
  
  return workspace;
}

// Listen for research ready (can come from mobile)
cloudSync.on('research-ready', async (delivery) => {
  // Open prepared tabs
  for (const preparedTab of delivery.prepared_tabs) {
    await tabManager.createTab(preparedTab.url);
  }
});
```

## Environment Variables

Set these in your `.env` file:

```bash
LOCKIN_API_URL=http://localhost:3001
LOCKIN_WS_URL=ws://localhost:3001
```

For production:
```bash
LOCKIN_API_URL=https://api.lockin.app
LOCKIN_WS_URL=wss://api.lockin.app
```

## Full Integration Example

See the complete integration example at:
`/monorepo/apps/desktop/src/services/cloud-sync.ts`

## Events

The CloudSyncService emits these events:

| Event | Data | Description |
|-------|------|-------------|
| `connected` | - | WebSocket connected |
| `disconnected` | - | WebSocket disconnected |
| `authenticated` | User | User authenticated |
| `auth-error` | - | Authentication required |
| `tabs-updated` | Tab[] | Remote tabs changed |
| `tab-created` | Tab, deviceId | Tab created on remote device |
| `tab-updated` | tabId, updates, deviceId | Tab updated on remote device |
| `tab-closed` | tabId, deviceId | Tab closed on remote device |
| `session-started` | FocusSession, deviceId | Session started |
| `session-ended` | sessionId, deviceId | Session ended |
| `device-online` | DeviceInfo | Device came online |
| `device-offline` | deviceId | Device went offline |
| `research-ready` | ResearchDelivery | Research results ready |
| `sync-error` | Error | Sync error occurred |

