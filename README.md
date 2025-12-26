# 🔒 Lockin Browser

A cross-platform, distraction-free browser ecosystem with AI-powered focus sessions, real-time device sync, and research concierge — built for deep work.

![Lockin Browser](assets/screenshot.png)

## 🎯 Overview

Lockin Browser is a productivity-first browser ecosystem consisting of:

- **Desktop Browser** — Electron-based Chromium browser with AI focus sessions
- **Mobile Companion** — React Native (Expo) app for synced browsing and AI research
- **Backend Server** — Fastify API with WebSocket real-time sync

---

## ✨ Core Features

### 🧠 AI-Powered Focus Sessions
- Define work goals and context before browsing
- GPT-4 powered distraction detection analyzes page content in real-time
- Upload reference files for better context understanding
- Search query warnings for off-topic searches
- Session summaries with focus metrics and concentration scoring
- **Sid** — Your AI browsing companion that proactively helps you stay focused

### 🔬 AI Research Concierge
- Natural language research queries
- Multi-source search (Google, YouTube, News via SerpAPI)
- AI-powered ranking and categorization of results
- Automatically creates organized tab albums by topic
- Streaming results with real-time insights
- Research history with follow-up conversations

### 📱 Cross-Device Sync
- Real-time tab sync between desktop and mobile
- WebSocket-based bidirectional communication
- View and control desktop tabs from mobile
- Send research results from mobile to desktop
- Session visibility across all devices
- Device presence indicators

### 🔐 Focus Lock
- System-level app blocking during focus sessions
- Whitelist allowed applications
- Desktop-to-mobile sync for unified focus mode
- Emergency unlock requests
- Strict mode for maximum productivity

### 📂 Tab Albums
- AI-generated tab groupings by research category
- Manual album creation with color coding
- Drag-and-drop tab organization
- Collapsed/expanded album views
- Cross-device album sync

### ⚡ Workflow Builder
- Visual node-based automation builder
- Pre-built nodes: Open URLs, AI Analysis, Summarize, Create Albums
- Generate workflows from natural language (`/workflow` command)
- Save and reuse workflow templates
- Execute multi-step browser automations

### 🛡️ Privacy Protection
- Built-in tracker and ad blocking
- HTTPS enforcement
- Fingerprint protection
- Do Not Track signals
- One-click data clearing
- Auto-clear on exit option

### 🧩 Extension Support
- **Built-in Extensions**: Focus Mode, Bionic Reading, Dark Reader, Speed Reader
- **Chrome Web Store**: Install and manage Chrome extensions
- Extension permissions management
- Quick toggle in toolbar

### 👤 Multi-Profile Support
- Create multiple browsing profiles
- Separate browsing data per profile
- Quick profile switching
- Email-based authentication

### 📦 Browser Data Import
- One-click import from Chrome, Firefox, Edge, Safari, Brave, Arc
- Import history, bookmarks, and passwords (via CSV)
- Seamless transition from existing browsers

---

## 🏗️ Architecture

```
lockin-browser/
├── src/                          # Desktop Electron app
│   ├── main/                     # Main process
│   │   ├── main.ts               # Entry point
│   │   ├── preload.ts            # Preload script
│   │   └── services/             # Backend services
│   │       ├── ai-service.ts     # OpenAI integration
│   │       ├── session-manager.ts
│   │       ├── tab-manager.ts
│   │       ├── sync-service.ts   # Cloud sync
│   │       ├── focus-lock-service.ts
│   │       ├── research-service.ts
│   │       ├── sid-service.ts    # AI companion
│   │       ├── chrome-extensions/
│   │       └── workflow/
│   └── renderer/                 # React frontend
│       ├── App.tsx
│       ├── components/
│       └── hooks/
│
├── monorepo/                     # Cross-platform packages
│   ├── apps/
│   │   ├── backend/              # Fastify API server
│   │   │   └── src/
│   │   │       ├── index.ts      # Server entry
│   │   │       ├── modules/      # API routes
│   │   │       └── websocket/    # Real-time sync
│   │   └── mobile/               # React Native app
│   │       ├── app/              # Expo Router screens
│   │       └── src/
│   │           ├── screens/
│   │           └── services/
│   └── packages/
│       ├── shared/               # Shared types & utilities
│       ├── api-client/           # API wrapper
│       └── sync-engine/          # Sync logic
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** 18+
- **pnpm** 8+ (for monorepo)
- **npm** (for desktop app)
- OpenAI API key (for AI features)
- SerpAPI key (for research features)

---

## 📟 Quick Start Commands

### 🖥️ Desktop Browser (Electron)

```bash
# Navigate to project root
cd "/Users/hansonyan/Lockin Browser"

# Install dependencies
npm install

# Start development server
npm run dev
```

**Build for production:**
```bash
npm run package          # Current platform
npm run package:mac      # macOS
npm run package:win      # Windows
npm run package:all      # All platforms
```

---

### 🌐 Backend Server (Fastify)

```bash
# Navigate to monorepo
cd "/Users/hansonyan/Lockin Browser/monorepo"

# Install dependencies
pnpm install

# Build shared packages first
pnpm shared:build

# Start backend server
pnpm backend:dev
```

**Or directly:**
```bash
cd "/Users/hansonyan/Lockin Browser/monorepo/apps/backend"
pnpm dev
```

The server runs at:
- **HTTP**: `http://localhost:3001`
- **WebSocket**: `ws://localhost:3001/ws`
- **Health**: `http://localhost:3001/health`

---

### 📱 Mobile App (Expo Go)

```bash
# Navigate to mobile app
cd "/Users/hansonyan/Lockin Browser/monorepo/apps/mobile"

# Install dependencies
pnpm install

# Start Expo development server
pnpm start
```

**Or with platform-specific commands:**
```bash
pnpm ios       # iOS simulator
pnpm android   # Android emulator
pnpm web       # Web browser
```

**Scan the QR code with Expo Go app on your phone to run.**

---

## 🔄 Restart Commands (All Platforms)

### Full Restart Script

```bash
# Kill existing processes and restart everything

# Terminal 1: Desktop Browser
cd "/Users/hansonyan/Lockin Browser" && npm run dev

# Terminal 2: Backend Server
cd "/Users/hansonyan/Lockin Browser/monorepo" && pnpm backend:dev

# Terminal 3: Mobile App (Expo)
cd "/Users/hansonyan/Lockin Browser/monorepo/apps/mobile" && pnpm start --clear
```

### Individual Restart Commands

**Desktop Browser:**
```bash
# Stop: Ctrl+C in terminal
# Restart:
cd "/Users/hansonyan/Lockin Browser" && npm run dev
```

**Backend Server:**
```bash
# Stop: Ctrl+C in terminal
# Restart:
cd "/Users/hansonyan/Lockin Browser/monorepo" && pnpm backend:dev

# Or with hot reload already running, just save a file
```

**Mobile App (Expo Go):**
```bash
# Stop: Ctrl+C in terminal
# Restart with cache clear:
cd "/Users/hansonyan/Lockin Browser/monorepo/apps/mobile" && pnpm start --clear

# Or just restart:
cd "/Users/hansonyan/Lockin Browser/monorepo/apps/mobile" && pnpm start

# Reload in Expo Go: Shake device or press 'r' in terminal
```

---

## ⚙️ Environment Variables

### Desktop App (`/Users/hansonyan/Lockin Browser/.env`)
```env
# Optional - Can be set in Settings UI instead
OPENAI_API_KEY=sk-your-openai-key
```

### Backend Server (`/Users/hansonyan/Lockin Browser/monorepo/.env`)
```env
# Server
PORT=3001
HOST=0.0.0.0

# Database (SQLite by default)
DATABASE_URL=./apps/backend/data/lockin.db

# Auth
JWT_SECRET=your-secret-min-32-chars-long-here
JWT_REFRESH_SECRET=your-refresh-secret-min-32-chars

# AI Services
OPENAI_API_KEY=sk-your-openai-key
SERPAPI_KEY=your-serpapi-key

# CORS (comma-separated origins)
CORS_ORIGIN=http://localhost:5173,http://localhost:3000,exp://192.168.*.*:8081
```

### Mobile App (`/Users/hansonyan/Lockin Browser/monorepo/apps/mobile/.env`)
```env
EXPO_PUBLIC_API_URL=http://YOUR_LOCAL_IP:3001
EXPO_PUBLIC_WS_URL=ws://YOUR_LOCAL_IP:3001
```

> **Note**: Replace `YOUR_LOCAL_IP` with your machine's local IP (e.g., `192.168.1.100`) for mobile device testing.

---

## 📱 Mobile App Screens

| Screen | Description |
|--------|-------------|
| **Tabs** | View and manage synced desktop tabs |
| **Research** | AI Research Concierge with natural language queries |
| **Browser** | Built-in WebView for browsing |
| **Albums** | Manage tab albums across devices |
| **Sessions** | View focus session history |
| **History** | Unified browsing history |
| **Profile** | Account & device management |
| **Settings** | App configuration |

---

## 🔌 API Routes

### Authentication
- `POST /api/auth/register` — Create account
- `POST /api/auth/login` — Login
- `POST /api/auth/refresh` — Refresh tokens
- `GET /api/auth/me` — Get current user

### Research
- `POST /api/research` — Start AI research
- `GET /api/research` — List research workspaces
- `GET /api/research/:id` — Get workspace details

### Sync
- `GET /api/sync/tabs` — Get all synced tabs
- `GET /api/sync/devices` — Get connected devices
- `GET /api/sync/sessions` — Get sessions
- `WS /ws` — Real-time WebSocket sync

### Tabs
- `GET /api/tabs` — Get user's tabs
- `POST /api/tabs` — Create tab
- `DELETE /api/tabs/:id` — Delete tab

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Cmd/Ctrl + L` | Focus URL bar |
| `Cmd/Ctrl + T` | New tab |
| `Cmd/Ctrl + W` | Close tab |
| `Cmd/Ctrl + R` | Refresh page |
| `Cmd/Ctrl + F` | Find in page |
| `Cmd/Ctrl + D` | Bookmark page |
| `Cmd/Ctrl + H` | Open history |
| `Cmd/Ctrl + J` | Open downloads |
| `Cmd/Ctrl + [` | Go back |
| `Cmd/Ctrl + ]` | Go forward |
| `Cmd/Ctrl + +` | Zoom in |
| `Cmd/Ctrl + -` | Zoom out |
| `Cmd/Ctrl + 0` | Reset zoom |
| `Cmd/Ctrl + Tab` | Next tab |
| `Cmd/Ctrl + Shift + Tab` | Previous tab |
| `F11` | Toggle focus mode |
| `F5` | Refresh |
| `F12` | Developer tools |

---

## 🎨 Theming

Customize your browser's appearance:
- **10 accent colors** to choose from
- Adjustable translucent border intensity
- Dark/light mode toggle
- Grayscale mode for focus
- Custom welcome screen backgrounds

---

## 🧪 Development Tips

### Hot Reload
- **Desktop**: Vite hot reloads renderer, restart for main process changes
- **Backend**: tsx watch auto-restarts on file changes
- **Mobile**: Expo fast refresh, shake device for developer menu

### Debugging
```bash
# Desktop: Open DevTools
Cmd/Ctrl + Shift + I

# Backend: View logs in terminal
# Add DEBUG=* for verbose logging

# Mobile: Shake device → "Debug Remote JS"
```

### Database
- **Development**: SQLite at `monorepo/apps/backend/data/database.json`
- **Production**: PostgreSQL recommended

---

## 📄 License

MIT License - see [LICENSE](LICENSE) for details.

---

## 🙏 Acknowledgments

- Built with [Electron](https://www.electronjs.org/) & [React](https://reactjs.org/)
- UI powered by [Tailwind CSS](https://tailwindcss.com/) & [Framer Motion](https://www.framer.com/motion/)
- Mobile with [Expo](https://expo.dev/) & [React Native](https://reactnative.dev/)
- Backend with [Fastify](https://www.fastify.io/) & [Drizzle ORM](https://orm.drizzle.team/)
- AI powered by [OpenAI](https://openai.com/)
- Search by [SerpAPI](https://serpapi.com/)

---

<p align="center">
  Made with ❤️ for deep, focused work
</p>
