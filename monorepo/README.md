# Lockin Monorepo

A cross-platform browser with real-time sync, AI research concierge, and focus session management.

## Architecture

```
lockin/
├── packages/
│   ├── @lockin/shared       # Shared types, schemas, utilities
│   ├── @lockin/sync-engine  # Sync logic for all platforms
│   └── @lockin/api-client   # API wrapper (TODO)
│
├── apps/
│   ├── desktop/             # Electron browser (existing)
│   ├── mobile/              # React Native companion app
│   └── backend/             # Fastify API server
```

## Getting Started

### Prerequisites

- Node.js 18+
- pnpm 8+
- Docker (optional, for database)

### Installation

```bash
# Install pnpm if not installed
npm install -g pnpm

# Install dependencies
pnpm install

# Build all packages
pnpm build
```

### Development

```bash
# Start backend server
pnpm dev:backend

# Start mobile app (in apps/mobile)
cd apps/mobile && pnpm dev

# Start desktop app (in apps/desktop or existing location)
# See existing desktop app instructions
```

### Environment Variables

Create `.env` files in each app directory:

**apps/backend/.env:**
```
PORT=3001
DATABASE_URL=./data/lockin.db
JWT_SECRET=your-secret-min-32-chars
JWT_REFRESH_SECRET=your-refresh-secret-min-32-chars
OPENAI_API_KEY=sk-your-key
SERPAPI_API_KEY=your-serpapi-key
```

**apps/mobile/.env:**
```
EXPO_PUBLIC_API_URL=http://localhost:3001
EXPO_PUBLIC_WS_URL=ws://localhost:3001
```

### Database

**Development (SQLite):**
- Automatic, no setup needed
- Data stored in `apps/backend/data/lockin.db`

**Production (PostgreSQL):**
```bash
# Start with Docker
docker-compose up -d postgres redis

# Update DATABASE_URL
DATABASE_URL=postgres://lockin:password@localhost:5432/lockin
```

## Features

### Real-time Sync
- Tabs sync across all devices
- Sessions visible on mobile
- Bidirectional WebSocket communication
- Conflict resolution with vector clocks

### AI Research Concierge
- Natural language queries
- Multi-source search (Google, YouTube, News via SerpAPI)
- AI-powered ranking and categorization
- Prepared tab groups delivered to desktop

### Focus Sessions
- Goal-based sessions
- Distraction tracking
- Concentration scoring
- Cross-device visibility

## API Routes

### Auth
- `POST /api/auth/register` - Create account
- `POST /api/auth/login` - Login
- `POST /api/auth/refresh` - Refresh tokens
- `GET /api/auth/me` - Get current user
- `GET /api/auth/sessions` - List sessions

### Research
- `POST /api/research` - Start research
- `GET /api/research` - List workspaces
- `GET /api/research/:id` - Get workspace
- `GET /api/research/:id/delivery` - Get results

### Sync
- `GET /api/sync/tabs` - Get all tabs
- `GET /api/sync/devices` - Get devices
- `GET /api/sync/sessions` - Get sessions
- `WS /ws` - Real-time sync

## Mobile App Screens

1. **Tabs** - View synced tabs from desktop
2. **Research** - AI research concierge
3. **Sessions** - Focus session history
4. **Profile** - Account & device management

## Contributing

1. Create a feature branch
2. Make changes
3. Run `pnpm typecheck` and `pnpm lint`
4. Submit PR

## License

MIT

