# Lockin Browser - Landing Page

Minimalistic waitlist landing page with **Vercel** (frontend) + **Railway** (backend + PostgreSQL).

## 📁 Project Structure

```
website/
├── index.html          # Main landing page (Vercel)
├── vercel.json         # Vercel configuration
├── iconnew.png         # Logo
├── Showcase.png        # Browser mockup
├── Showcase screen.png # Background image
├── assets/             # Videos & images
└── backend/            # Railway API
    ├── index.js        # Express server
    ├── package.json
    └── railway.json
```

---

## 🚀 Deployment Steps

### Step 1: Push to GitHub

```bash
cd "/Users/hansonyan/Lockin Browser/website"
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/lockin-website.git
git push -u origin main
```

---

### Step 2: Deploy Backend on Railway

1. Go to [railway.app](https://railway.app) and sign in with GitHub
2. Click **"New Project"** → **"Deploy from GitHub repo"**
3. Select your repo
4. Railway will detect the `backend/` folder - select it as root directory
5. Click **"Add Service"** → **"Database"** → **"PostgreSQL"**
6. Go to **Variables** tab and add:
   ```
   ADMIN_KEY = your-secret-key-here
   FRONTEND_URL = https://your-site.vercel.app
   ```
7. Railway auto-provides `DATABASE_URL`
8. Click **"Deploy"**
9. Copy your Railway URL (e.g., `https://lockin-api-production.up.railway.app`)

---

### Step 3: Deploy Frontend on Vercel

1. Go to [vercel.com](https://vercel.com) and sign in with GitHub
2. Click **"Add New Project"** → Import your repo
3. Set **Root Directory** to `website` (not `website/backend`)
4. Click **"Deploy"**
5. Your site is live! (e.g., `https://lockin-browser.vercel.app`)

---

### Step 4: Connect Frontend to Backend

1. Open `index.html`
2. Find the CONFIG section and update `apiEndpoint`:

```javascript
apiEndpoint: 'https://your-railway-app.up.railway.app/subscribe',
```

3. Commit and push - Vercel will auto-redeploy

---

### Step 5: Add Custom Domain (Optional)

**Vercel:**
1. Go to Project Settings → Domains
2. Add `lockinbrowser.com`
3. Update DNS records as instructed

**Railway:**
1. Go to Settings → Networking
2. Generate a domain or add custom subdomain (e.g., `api.lockinbrowser.com`)

---

## 📊 Admin Access

View your signups:
```
https://your-railway-app.up.railway.app/stats?key=YOUR_ADMIN_KEY
```

Export to CSV:
```
https://your-railway-app.up.railway.app/export?key=YOUR_ADMIN_KEY
```

---

## 🔧 Environment Variables

### Railway (Backend)
| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | Auto-set by Railway PostgreSQL |
| `ADMIN_KEY` | Secret key for admin endpoints |
| `FRONTEND_URL` | Your Vercel URL (for CORS) |

### Vercel (Frontend)
No environment variables needed - API URL is in index.html

---

## 🧪 Test Locally

**Backend:**
```bash
cd backend
npm install
DATABASE_URL="postgresql://localhost:5432/lockin" ADMIN_KEY="test" npm start
```

**Frontend:**
```bash
cd website
python3 -m http.server 3001
# Open http://localhost:3001
```

---

## ✅ Deployment Checklist

- [ ] Push code to GitHub
- [ ] Deploy backend on Railway
- [ ] Add PostgreSQL database on Railway
- [ ] Set environment variables on Railway
- [ ] Copy Railway URL
- [ ] Update `apiEndpoint` in index.html
- [ ] Deploy frontend on Vercel
- [ ] Test email signup
- [ ] (Optional) Add custom domain

---

## 💰 Cost

- **Vercel**: Free tier (100GB bandwidth/month)
- **Railway**: Free tier ($5 credit/month, enough for small sites)
- **Total**: $0/month for low traffic

---

Built with ❤️ for focus.
