# Deploying PlayerStats for free

The project is three pieces, each on a free plan:

| Part | What it is | Where it goes | Free plan limits |
| :--- | :--- | :--- | :--- |
| Backend | FastAPI + trained models (`backend/`, `models/`, `data/`) | **Render** free web service, built from `backend/Dockerfile` via [`render.yaml`](render.yaml) | 512 MB memory (the backend peaks around 360 MB); sleeps after 15 minutes without traffic, and the next visit waits about a minute while it wakes; no lasting disk |
| Accounts database | Users, favourites, Telegram alert rules | **Neon** free PostgreSQL | 0.5 GB storage (far more than needed); pauses when idle and wakes in about a second |
| Frontend | Next.js 14 (`frontend/`) | **Vercel** Hobby | Free for personal, non-commercial projects |

Users' browsers call the backend directly, so the backend needs its public HTTPS address and must
list the frontend's address in its CORS settings. Free plans and limits change, so check each pricing
page; none of these steps needs a paid plan.

Do the steps in order: the database first, then the backend, then the frontend, then connect them.

---

## 1. Database on Neon (about 2 minutes)

1. Sign up at [neon.tech](https://neon.tech) (GitHub sign-in works). Choose the **Free** plan.
2. Create a project: any name, Postgres version left at default, **Region: AWS Asia Pacific
   (Singapore)**, the same region as the backend.
3. On the project dashboard click **Connect** and copy the connection string. It looks like
   `postgresql://neondb_owner:...@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`.
   Keep it private: it contains the database password.

The backend creates its tables on first start; there is nothing else to set up in Neon.

## 2. Backend on Render

1. Sign in at [render.com](https://render.com) with GitHub and allow access to this repository.
2. In the left sidebar click **Blueprints** → **New Blueprint Instance**, and pick the repository.
   Render reads [`render.yaml`](render.yaml) and shows one service, `premier-league-api`
   (Docker, **Free** plan, Singapore).
3. Render asks for the variables marked as yours to fill in:
   - `DATABASE_URL`: paste the Neon connection string from step 1.
   - `CORS_ALLOWED_ORIGINS`: leave empty for now; you fill it in at step 4.
   - `CORS_ALLOWED_ORIGIN_REGEX`, `ADMIN_API_KEY`, `TELEGRAM_BOT_TOKEN`: optional, leave empty.

   `AUTH_SECRET_KEY` is generated for you. Don't change it later, or everyone is signed out.
4. Click **Apply**. The first build takes several minutes.
5. When the service shows **Live**, open `https://<your-service>.onrender.com/api/v1/health`.
   It should return JSON containing `"account_storage": "postgresql"`. If it says `"sqlite"`,
   `DATABASE_URL` is missing or mistyped.
6. Copy the service address, e.g. `https://premier-league-api.onrender.com`.

What the blueprint sets:

| Variable | Value | Why |
| :--- | :--- | :--- |
| `DATABASE_URL` | your Neon string | Accounts survive restarts, sleeps and redeploys |
| `AUTH_SECRET_KEY` | generated | Signs login tokens; stays the same across restarts |
| `TRUSTED_PROXY_HOPS` | `1` | Rate limits see each visitor's address instead of Render's proxy |
| `PORT` | set by Render | The Dockerfile listens on whatever port Render provides |

## 3. Frontend on Vercel

1. Sign in at [vercel.com](https://vercel.com) with GitHub, choose the free **Hobby** plan,
   then **Add New… → Project** and import this repository.
2. **Root Directory**: `frontend`. Vercel detects Next.js; keep the default build settings.
3. **Environment Variables**: `NEXT_PUBLIC_API_URL` = the Render address from step 2
   (e.g. `https://premier-league-api.onrender.com`). It is built into the site, so changing it
   later needs a redeploy.
4. **Deploy**, then copy the production address, e.g. `https://premier-league.vercel.app`.

## 4. Connect them

1. In Render → your service → **Environment**, set `CORS_ALLOWED_ORIGINS` to the Vercel production
   address exactly as it appears in the browser (`https://...`, no trailing slash). Several addresses
   can be comma-separated. Save; Render restarts the service.
2. Optional, so Vercel preview deployments work too: set `CORS_ALLOWED_ORIGIN_REGEX`, e.g.
   `^https://premier-league(-[a-z0-9-]+)?\.vercel\.app$` (use your Vercel project name). It must
   start with `^https://` and end with `$`, or the backend ignores it.

## 4b. Email (optional): password reset and goal-alert emails

Without email, everything else works: "Forgot password?" says reset by email isn't set up, and goal
alerts appear under the bell on the site only.

**Use Resend (an HTTPS API), not SMTP, on Render's free plan.** Since September 2025 free Render
services can't open outgoing connections on the SMTP ports (25, 465, 587), so Gmail or Brevo SMTP
settings would fail there. SMTP only works on a paid Render instance or another host.

1. Create a free account at [resend.com](https://resend.com) (3,000 emails a month, 100 a day).
2. **Domain** (needed to email anyone other than yourself): Resend → **Domains** → **Add Domain**,
   enter a domain you own (a subdomain such as `mail.yourdomain.com` is fine), then add the DNS
   records Resend shows at your domain's DNS provider and click **Verify**. A `*.vercel.app` or
   `*.onrender.com` address can't be used, because you can't add DNS records to them.
3. Resend → **API Keys** → **Create API Key**, permission **Sending access**. Copy it (it starts with
   `re_` and is shown once).
4. Render → your service → **Environment**, add the variables below and **Save Changes**:

| Variable | Example | Notes |
| :--- | :--- | :--- |
| `FRONTEND_URL` | `https://premier-league.vercel.app` | Where reset links and alert emails point; no trailing slash |
| `RESEND_API_KEY` | `re_...` | Secret: only ever paste it into Render |
| `EMAIL_FROM` | `PlayerStats <no-reply@mail.yourdomain.com>` | Must be on the domain you verified. Leave empty to test before verifying |

To test before you have a domain, set only `RESEND_API_KEY` and `FRONTEND_URL`: emails then come from
`onboarding@resend.dev` and are delivered only to the address you signed up to Resend with.

If an email doesn't arrive, check the spam folder, then Render → **Logs** for a line starting with
`Resend refused the email`, which gives Resend's reason.

## 5. Check it works

- Open the Vercel address. If the backend was asleep, the first load can take about a minute.
- The matchday scoreboard loads and the Yesterday / Today / Tomorrow tabs switch.
- Open a match's **Scorecard**, the **Match Predictor**, **Referees** and **Simulation** pages.
- Create an account, then in Render click **Manual Deploy → Deploy latest commit** and sign in again
  once it is live. If the account is still there, Neon is storing it.
- If the browser console shows a CORS error, `CORS_ALLOWED_ORIGINS` does not exactly match the
  address in the browser's address bar.

## 6. Keeping it up to date

- Every push to `main` redeploys the backend on Render and the frontend on Vercel.
- The **Weekly Data & Model Refresh** workflow commits new data and models to `main` on Mondays and
  Thursdays, which redeploys the backend with them. Accounts are unaffected because they live in Neon.
- Vercel also rebuilds on those data commits; that is harmless. To skip it, set Vercel's
  *Ignored Build Step* to `git diff --quiet HEAD^ HEAD -- .` (it runs inside `frontend/`).
- The repository's **Keep backend awake** workflow requests `/api/v1/health` every 10 minutes so the
  backend doesn't sleep (set the repository variable `KEEP_ALIVE_URL` if your address differs).
  Render's free plan includes 750 hours a month, enough for one service running all month. The
  health check and the per-minute alert pollers don't query the database, so Neon still sleeps
  when nobody is using the site.

---

## Alternative: one server with Docker Compose

If you later have a server (a VPS), everything can run on it with Docker Compose; you then manage
the server, HTTPS and updates yourself.

```bash
git clone https://github.com/Geeky-ash/Premier-League.git && cd Premier-League
cp .env.example .env    # set AUTH_SECRET_KEY, CORS_ALLOWED_ORIGINS=https://app.example.com
PUBLIC_API_URL=https://api.example.com docker compose up -d --build
```

Put a reverse proxy with automatic HTTPS (e.g. Caddy) in front, sending `app.example.com` to port
3000 and `api.example.com` to port 8001, and set `TRUSTED_PROXY_HOPS=1` in `.env`. Accounts are kept
in the `app_state` Docker volume (or in Postgres if you set `DATABASE_URL`).
