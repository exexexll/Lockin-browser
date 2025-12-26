# Lockin Waitlist API - Railway Backend

## Deploy to Railway

1. Push this `backend/` folder to a GitHub repo (or as part of your main repo)
2. Go to [railway.app](https://railway.app)
3. Create new project → Deploy from GitHub
4. Select your repo and the `backend` folder

## Environment Variables

Set these in Railway dashboard → Variables:

```
DATABASE_URL      → Automatically set when you add PostgreSQL
FRONTEND_URL      → https://your-site.vercel.app
ADMIN_KEY         → your-secret-admin-key-change-this
NODE_ENV          → production
```

## Add PostgreSQL Database

1. In Railway project, click "New" → "Database" → "PostgreSQL"
2. Railway automatically sets `DATABASE_URL`
3. The app will create the `waitlist` table automatically on startup

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/` | GET | Health check |
| `/subscribe` | POST | Add email to waitlist |
| `/stats?key=ADMIN_KEY` | GET | Get signup stats |
| `/export?key=ADMIN_KEY` | GET | Export emails as CSV |

## Test Locally

```bash
cd backend
npm install
DATABASE_URL="postgresql://localhost:5432/lockin" npm start
```

