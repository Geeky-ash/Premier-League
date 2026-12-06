# Deploying PlayerStats

The project is two services:

| Part | What it is | Where it goes |
| :--- | :--- | :--- |
| Backend | FastAPI + trained models + SQLite (`backend/`, `models/`, `data/`) | **Render**, Docker web service with a persistent disk (`render.yaml`) |
| Frontend | Next.js 14 (`frontend/`) | **Vercel** |

Users' browsers call the backend directly, so the backend needs a public HTTPS address and must list
the frontend's address in its CORS settings.

Cost: Render Starter is about $7/month plus about $0.25/GB/month for the disk; Vercel's Hobby plan is
free for personal, non-commercial projects. Check both pricing pages, as plans change.

---

## 1. Backend on Render

1. Sign in at [render.com](https://render.com) with GitHub and allow access to this repository.
2. **New → Blueprint**, pick the repository. Render reads [`render.yaml`](render.yaml) and proposes a
   web service `premier-league-api` (Docker, Starter plan, Singapore, 1 GB disk at `/var/data`).
3. Render asks for the variables marked `sync: false`. For now leave `CORS_ALLOWED_ORIGINS` empty
   (you will fill it in step 3). `ADMIN_API_KEY` and `TELEGRAM_BOT_TOKEN` are optional.
   `AUTH_SECRET_KEY` is generated for you; never change it casually, as that signs everyone out.
4. **Apply**. The first build takes a few minutes. When the service is live, open
   `https://<your-service>.onrender.com/api/v1/health` and check it returns JSON with `"status"`.
5. Copy the service URL, e.g. `https://premier-league-api.onrender.com`.

What the blueprint sets:

| Variable | Value | Why |
| :--- | :--- | :--- |
| `APP_DB_PATH` | `/var/data/app_state.db` | Accounts, favorites and alert rules live on the persistent disk |
| `AUTH_SECRET_KEY` | generated | Signs login tokens; stable across restarts |
| `TRUSTED_PROXY_HOPS` | `1` | Rate limits see each visitor's address instead of Render's proxy |
| `PORT` | set by Render | The Dockerfile listens on whatever port Render provides |

## 2. Frontend on Vercel

1. Sign in at [vercel.com](https://vercel.com) with GitHub → **Add New… → Project** → import this repository.
2. **Root Directory**: `frontend`. Vercel detects Next.js; keep the default build settings.
3. **Environment Variables**: `NEXT_PUBLIC_API_URL` = the Render URL from step 1
   (e.g. `https://premier-league-api.onrender.com`, no trailing `/api/v1` needed).
   This value is built into the site, so changing it later needs a redeploy.
4. **Deploy**, then copy the production URL, e.g. `https://premier-league.vercel.app`.

## 3. Connect them

1. In Render → your service → **Environment**, set
   `CORS_ALLOWED_ORIGINS` = your Vercel production URL (several can be comma-separated;
   add your custom domain here too if you attach one). Save; Render restarts the service.
2. Optional, to make Vercel preview deployments work too, set `CORS_ALLOWED_ORIGIN_REGEX`, e.g.
   `^https://premier-league(-[a-z0-9-]+)?\.vercel\.app$` (use your Vercel project name).
   It must start with `^https://` and end with `$`, or the backend ignores it.

## 4. Check it works

- Open the Vercel URL: the matchday scoreboard loads and the Yesterday / Today / Tomorrow tabs switch.
- Open a match's **Scorecard**, the **Match Predictor**, **Referees** and **Simulation** pages.
- Create an account, then in Render click **Manual Deploy → Deploy latest commit**, and sign in again.
  If the account still exists, the disk is set up correctly.
- If the browser console shows a CORS error, `CORS_ALLOWED_ORIGINS` does not exactly match the
  address in the browser's address bar (scheme, host, no trailing slash).

## 5. Keeping it up to date

- Every push to `main` redeploys both services automatically.
- The **Weekly Data & Model Refresh** workflow commits new data and models to `main` on Mondays and
  Thursdays, which redeploys the backend with them. Vercel also rebuilds on those commits; that is
  harmless. To skip it, set Vercel's *Ignored Build Step* to `git diff --quiet HEAD^ HEAD -- .`
  (it runs inside `frontend/`, so only frontend changes trigger a build).

---

## Alternative: one server with Docker Compose

Cheaper for more memory (e.g. a 2–4 GB VPS at Hetzner or DigitalOcean), but you run the server,
HTTPS and updates yourself.

```bash
git clone https://github.com/Geeky-ash/Premier-League.git && cd Premier-League
cp .env.example .env    # set AUTH_SECRET_KEY, CORS_ALLOWED_ORIGINS=https://app.example.com
PUBLIC_API_URL=https://api.example.com docker compose up -d --build
```

Put a reverse proxy with automatic HTTPS (e.g. Caddy) in front, sending `app.example.com` to port
3000 and `api.example.com` to port 8001, and set `TRUSTED_PROXY_HOPS=1` in `.env`. Accounts are kept
in the `app_state` Docker volume. To update: `git pull && PUBLIC_API_URL=... docker compose up -d --build`.
