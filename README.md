# InfluenceOS — Setup & Usage Guide
### BrandBikega · Influencer Marketing CRM

Open the existing deployment at [InfluenceOS](https://influenceos-1-alpha.vercel.app/). It uses the API at `https://influenceos.onrender.com/api`.

---

## Stack (all free or ~₹600/mo total)

| Layer | Platform | Cost |
|---|---|---|
| Database (PostgreSQL) | **Neon** — neon.tech | Free forever |
| Backend API (Node.js) | **Render** — render.com | $7/mo (~₹600) |
| Frontend (React) | **Vercel** — vercel.com | Free forever |

---

## PART 1: ONE-TIME SETUP

### Step 1 — Set up the Database on Neon (free, no card)

1. Go to **neon.tech** → Sign up (GitHub login works)
2. Click **New Project** → name it `influenceos` → Create
3. On the project dashboard, click **SQL Editor**
4. Open the file `backend/schema.sql` from this zip → paste the entire contents → click **Run**
   - You'll see "Success" for each table created
5. Go to **Dashboard → Connection Details** → copy the **Connection string**
   - It looks like: `postgresql://user:pass@ep-abc123.us-east-2.aws.neon.tech/neondb?sslmode=require`
   - **Save this string** — you'll need it in the next two steps

---

### Step 2 — Deploy the Backend on Render (~₹600/mo)

1. Push the `backend/` folder to a GitHub repository
   - Create a new repo on github.com, then:
     ```bash
     cd backend
     git init
     git add .
     git commit -m "InfluenceOS backend"
     git remote add origin https://github.com/YOUR_USERNAME/influenceos-backend.git
     git push -u origin main
     ```

2. Go to **render.com** → Sign up → **New → Web Service**
3. Connect your GitHub account → select `influenceos-backend`
4. Configure:
   - **Name**: influenceos-api
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `node server.js`
   - **Instance Type**: Starter ($7/mo) ← important, free tier sleeps
5. Click **Advanced → Add Environment Variables** and add these 4:

   | Key | Value |
   |---|---|
   | `DATABASE_URL` | Paste your Neon connection string from Step 1 |
   | `JWT_SECRET` | Any long random string, e.g. `mY5uperS3cretK3y_InfluenceOS_2024_BrandBikeGa` |
   | `NODE_ENV` | `production` |
   | `FRONTEND_URL` | Leave blank for now, fill after Step 3 |

6. Click **Create Web Service** → wait for deploy (~2 min)
7. Copy your Render URL: `https://influenceos.onrender.com`

---

### Step 3 — Deploy the Frontend on Vercel (free)

1. Push the `frontend/` folder to a second GitHub repository
   ```bash
   cd frontend
   git init
   git add .
   git commit -m "InfluenceOS frontend"
   git remote add origin https://github.com/YOUR_USERNAME/influenceos-frontend.git
   git push -u origin main
   ```

2. Go to **vercel.com** → Sign up → **New Project**
3. Import `influenceos-frontend` from GitHub
4. In **Environment Variables**, add:

   | Key | Value |
   |---|---|
   | `REACT_APP_API_URL` | Your Render service URL followed by `/api` (existing deployment: `https://influenceos.onrender.com/api`) |

5. Click **Deploy** → wait ~2 min
6. Copy your Vercel deployment URL (existing deployment: `https://influenceos-1-alpha.vercel.app`).

7. Go back to **Render dashboard → influenceos-api → Environment** and update:
   - `FRONTEND_URL` = your Vercel deployment URL
   - Click **Save** (this triggers a redeploy, takes ~1 min)

---

### Step 4 — Create Your First Account

Open your browser and go to your Vercel URL. You'll see the login page.

Since there's no public signup button (intentional — only your team should have accounts), register via the browser console once:

1. Open your app URL in Chrome
2. Press **F12** → click the **Console** tab
3. Paste this (replace with your details):

```js
fetch('https://influenceos.onrender.com/api/auth/register', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  body: JSON.stringify({
    name: 'Tisha',
    email: 'tisha@brandbikega.com',
    password: 'choose-a-strong-password'
  })
}).then(r => r.json()).then(console.log)
```

4. Press Enter — you'll see `{token: "...", user: {...}}` if it worked
5. Now log in normally on the login page
6. Repeat for each team member (just change name, email, password)

---

## PART 2: RUNNING LOCALLY (for development / testing)

```bash
# You need Node.js 18+ installed: https://nodejs.org

# Terminal 1 — Backend
cd backend
cp .env.example .env
# Open .env and fill in:
#   DATABASE_URL = your Neon connection string (or a local PostgreSQL URL)
#   JWT_SECRET = any long string
npm install
node server.js
# API now running at http://localhost:4000

# Terminal 2 — Frontend
cd frontend
npm install
npm start
# App opens at http://localhost:3000
```

---

## PART 3: HOW TO USE THE APP

### Logging In
Go to your Vercel URL → enter email and password.

---

### Importing Your Existing Spreadsheets (fastest way to get data in)

1. Go to **Import Data** in the left sidebar
2. Prepare your `.xlsx` or `.csv` file with any of these column names
   (the system recognises common variations automatically):

   | Column name in your sheet | What it maps to |
   |---|---|
   | Name / Influencer Name / Full Name | Influencer name |
   | Instagram / IG Handle / IG | Instagram handle |
   | YouTube Channel / YT | YouTube channel name |
   | LinkedIn / LI Handle | LinkedIn handle |
   | Niche / Category / Genre | Content niche |
   | IG Followers / Followers | Instagram follower count |
   | YT Subscribers / Subscribers | YouTube subscribers |
   | LI Followers / LinkedIn Followers | LinkedIn followers |
   | Engagement Rate / Eng Rate | Engagement % (e.g. 4.2) |
   | Rate Reel / Reel Rate / IG Reel Rate | Price per Instagram reel (₹) |
   | Rate Post / Post Rate | Price per Instagram post (₹) |
   | Rate Story / Story Rate | Price per story (₹) |
   | Rate YT Video / YouTube Rate | Price per YouTube video (₹) |
   | Rate LI Post / LinkedIn Rate | Price per LinkedIn post (₹) |
   | Manager / Manager Name | Manager or agency contact name |
   | Manager Phone / Manager Contact | Contact number |
   | Manager Email | Contact email |
   | Agency / Agency Name | Agency name |
   | Status | active / inactive / negotiating / blacklisted |
   | Notes / Remarks | Any free text |

3. Drag the file onto the upload area → a preview shows which columns were recognised
4. Click **Import** → done in seconds

**Re-importing is safe** — the system matches by Instagram handle (or name if no handle).
Existing records are updated; new ones are created. No duplicates.

---

### Managing Influencers

**Search & filter:**
- Search bar searches name + all handles simultaneously
- Filter by niche, platform (IG/YT/LI), or status
- Sort by followers, engagement rate, reel rate, or name

**Add manually:**
- Click **Add Influencer** → fill the form → Save

**Edit a record:**
- Click any row → opens the full profile
- Click **Edit** → change any field → **Save Changes**

**Status options:**
- `active` — currently working with
- `negotiating` — discussing rates
- `inactive` — not active right now
- `blacklisted` — do not use (add a note with the reason)

---

### Managing Campaigns

**Create a campaign:**
1. Campaigns → **New Campaign**
2. Set client, platform, budget, dates, brief → Save

**Add influencers to a campaign:**
1. Open the campaign → **Add Influencer**
2. Search by name → enter the **total agreed creator fee for all deliverables** (not a per-deliverable rate) + content type → Add. A positive fee creates one pending payment atomically with the new assignment; blank or zero creates no payment obligation. Re-adding an unchanged assignment does not create another payment. Existing or imported payment history is not automatically corrected.
3. A payment record is automatically created

**Track deliverables — update each influencer's status:**
- `outreach` → `confirmed` → `content_pending` → `content_submitted` → `approved` → `published` → `paid`

**Log a live URL:**
- Click **Update URL** next to any influencer → paste the Instagram/YouTube link

---

### Managing Payments

- **Payments page** shows all payment records across all campaigns
- Filter by status: pending / overdue / paid
- Click **Mark Paid ✓** to record a payment with today's date
- Use the status dropdown to set: pending / processing / paid / overdue / disputed
- Overdue total is shown prominently at the top

---

### Clients

- Add a client once → it's available when creating campaigns
- Each client card shows total campaigns and total spend

---

### Dashboard

Shows at a glance:
- Total influencers, active campaigns, pending and overdue payment amounts
- Campaign progress (influencers published vs total)
- Recent activity log (who did what and when)

---

## PART 4: KEEPING DATA FRESH

**Updating influencer stats monthly:**
1. Pull your latest data into a spreadsheet (follower counts, new rates)
2. Make sure the `IG Handle` column is present (used for matching)
3. Import again — existing records are updated, not duplicated

**Adding new influencers as you find them:**
- Import a small new CSV, or use **Add Influencer** manually

---

## PART 5: COST SUMMARY

| Service | Plan | Monthly cost |
|---|---|---|
| Neon (database) | Free | ₹0 |
| Render (backend API) | Starter | ~₹600 |
| Vercel (frontend) | Hobby (free) | ₹0 |
| **Total** | | **~₹600/month** |

The Render Starter plan ($7/mo) ensures your API never sleeps — no cold-start delays when you or a team member opens the app.

---

## PART 6: TROUBLESHOOTING

**"Invalid token" or getting logged out:**
JWT tokens expire after 7 days. Just log in again.

**Cold start / slow first load:**
This only happens if you're on Render's free tier (not Starter). Upgrade to Starter ($7/mo) to fix it.

**Import shows wrong column mapping:**
Rename your spreadsheet headers to match the expected names in the table above and re-upload.

**"Cannot connect to database":**
- Check that `DATABASE_URL` in your Render environment variables is the exact Neon connection string
- Make sure it ends with `?sslmode=require`
- In Render dashboard → your service → **Environment** → verify the value

**Backend won't deploy on Render:**
- Check Render → your service → **Logs** for the exact error
- Most common cause: missing environment variable

**Frontend shows blank / API errors:**
- Check that `REACT_APP_API_URL` in Vercel points to your Render URL (no trailing slash)
- In Vercel dashboard → your project → **Settings → Environment Variables**

---

## PART 7: FILE STRUCTURE

```
influenceos/
├── README.md                        ← You are here
├── backend/
│   ├── server.js                    ← Express API entry point
│   ├── db.js                        ← Neon/PostgreSQL connection
│   ├── schema.sql                   ← Run this in Neon SQL Editor FIRST
│   ├── render.yaml                  ← Render deploy config
│   ├── .env.example                 ← Copy to .env for local dev
│   ├── package.json
│   ├── middleware/
│   │   └── auth.js                  ← JWT authentication
│   └── routes/
│       ├── auth.js                  ← Login / register
│       ├── influencers.js           ← Influencer CRUD + search
│       ├── campaigns.js             ← Campaign management
│       ├── clients.js               ← Client management
│       ├── payments.js              ← Payment tracking
│       ├── import.js                ← CSV/XLSX import with column mapping
│       └── dashboard.js             ← Dashboard stats
└── frontend/
    ├── package.json
    ├── public/
    │   └── index.html
    └── src/
        ├── App.jsx                  ← Routes
        ├── index.js                 ← Entry point
        ├── context/
        │   └── AuthContext.jsx      ← Login state management
        ├── lib/
        │   └── api.js               ← All API calls (axios)
        ├── components/
        │   ├── Layout.jsx           ← Sidebar + navigation
        │   └── ui.jsx               ← Shared UI components
        └── pages/
            ├── LoginPage.jsx
            ├── DashboardPage.jsx
            ├── InfluencersPage.jsx
            ├── InfluencerDetailPage.jsx
            ├── CampaignsPage.jsx
            ├── CampaignDetailPage.jsx
            ├── ClientsPage.jsx
            ├── PaymentsPage.jsx
            └── ImportPage.jsx
```

---

## PART 8: API REFERENCE

Base URL (production): `https://influenceos.onrender.com/api`

```
POST   /auth/login                          Login
POST   /auth/register                       Register new user
GET    /auth/me                             Get current user

GET    /influencers                         List (params: search, niche, status, platform, sort, page, limit)
POST   /influencers                         Create
GET    /influencers/:id                     Get with campaigns + payments
PUT    /influencers/:id                     Update
DELETE /influencers/:id                     Delete

GET    /campaigns                           List (params: status, client_id)
POST   /campaigns                           Create
GET    /campaigns/:id                       Get with influencers + payments
PUT    /campaigns/:id                       Update
POST   /campaigns/:id/influencers           Add influencer to campaign
PUT    /campaigns/:id/influencers/:ciId     Update assignment status / live URL

GET    /clients                             List with spend totals
POST   /clients                             Create
GET    /clients/:id                         Get with campaigns
PUT    /clients/:id                         Update

GET    /payments                            List (params: status, campaign_id)
PUT    /payments/:id                        Update status / paid date

GET    /dashboard                           All dashboard stats

POST   /import/preview                      Parse file, return column mapping + preview rows
POST   /import/influencers                  Full import (upsert)
```
# influenceos
