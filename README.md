# PlayerStats Enterprise — AI Football Intelligence & Predictive Platform ⚽📊

A production-grade, full-stack football intelligence and predictive analytics platform engineered with the **Google Stitch / Cohere 2026 Enterprise Web System** (`Next.js 14 App Router`) and a high-performance **FastAPI** machine learning microservice.

---

## 📸 Visual Tour — New UI (Google Stitch Enterprise 2026)

All 17 application pages have been rebuilt to match our Google Stitch design specifications 1:1, featuring the Cohere 2026 design system, 3-tier header stack, and tactical football analytics visualizers. Full-resolution retina screenshots for all pages are maintained in the [`screenshots/new_ui/`](screenshots/new_ui/) directory.

### 1. Live Matchday & Command Hub
| Matchday Hub (`/`) | Worldwide Fixtures (`/fixtures`) |
| :---: | :---: |
| ![Matchday Hub](screenshots/new_ui/01_matchday_hub.png) | ![Worldwide Fixtures](screenshots/new_ui/02_fixtures.png) |
| *Stitch Screen 02: 3-tier header, live news marquee, 3-column tactical workspace with 11v11 pitch & Telemetry Syndicate* | *Comprehensive 10-league calendar workspace with in-play status filters and model confidence* |

### 2. Tactical Studios & Pitch Simulators
| Dugout Tablet Tactical View (`/dugout`) | Substitution Timeline Simulation (`/simulation`) |
| :---: | :---: |
| ![Dugout View](screenshots/new_ui/05_dugout_tactical.png) | ![Substitution Simulation](screenshots/new_ui/07_substitution_simulation.png) |
| *Stitch Screen 07: Touchline touchscreen view with 22-man player trajectory vectors and defensive line controls* | *Stitch Screen 08: Heuristic substitution impact estimate with projected $\Delta\text{xG}$ delta calculations* |

| Match Outcome Forecaster (`/match-predictor`) | Tactical Scouting Studio (`/scouting-studio`) |
| :---: | :---: |
| ![Match Predictor](screenshots/new_ui/08_match_predictor.png) | ![Scouting Studio](screenshots/new_ui/06_scouting_studio.png) |
| *Stitch Screen 09: XGBoost multi-class win probability with interactive 11v11 Pitch Canvas* | *Unsupervised K-Means clustering ($k=4$) with Euclidean distance statistical twin finder* |

### 3. Machine Learning & Disciplinary Intelligence
| Transfer Value Predictor (`/transfer-predictor`) | Disciplinary & Foul Webhooks (`/inplay-fouls`) |
| :---: | :---: |
| ![Transfer Predictor](screenshots/new_ui/04_transfer_predictor.png) | ![In-Play Fouls](screenshots/new_ui/03_inplay_fouls.png) |
| *Stitch Screen 11: Regularized Ridge / OLS pipeline with searchable combobox and regression scatter plot* | *Real-time foul accumulation tracking with automated Telegram bot dispatch* |

| Referee Tendency Dial (`/referees`) | Player Comparison Matrix (`/comparison`) |
| :---: | :---: |
| ![Referee Tendency Dial](screenshots/new_ui/12_referees_telemetry.png) | ![Player Comparison](screenshots/new_ui/09_player_comparison.png) |
| *Stitch Screen 04: PGMOL referee strictness dial (1.0–10.0) and rolling 10-match card telemetry* | *Side-by-side radar matrix comparing 10 normalized tracking metrics* |

### 4. Global League & Team Intelligence
| Premier League Standings (`/league/premier-league`) | La Liga Standings & Verified Scorers (`/league/la-liga`) |
| :---: | :---: |
| ![Premier League](screenshots/new_ui/13_league_premier_league.png) | ![La Liga](screenshots/new_ui/14_league_la_liga.png) |
| *Full 20-club table with live goal differentials, recent form pills, and top scorers* | *Primera División table snapshot filtered with zero cross-league player leakage* |

| Chelsea FC Club Record (`/team/chelsea`) | Bukayo Saka Player Profile (`/player/bukayo-saka`) |
| :---: | :---: |
| ![Team Record](screenshots/new_ui/15_team_chelsea.png) | ![Player Profile](screenshots/new_ui/16_player_bukayo_saka.png) |
| *Club record, match log carousel, conceding analysis, and squad tactical metrics* | *Stitch Screen 01 & 03: Performance radar and Goal Frame Shot Map with post/woodwork vectoring* |

### 5. Opposition Analysis & Enterprise Authentication
| Opposition Conceded Analytics (`/opposition`) | Season Statistical Leaders (`/leaderboards`) |
| :---: | :---: |
| ![Opposition Analytics](screenshots/new_ui/10_opposition_analytics.png) | ![Leaderboards](screenshots/new_ui/11_leaderboards.png) |
| *Defensive concession positional heatmaps and vulnerable pitch zones* | *Live goal/assist leaders for 21 leagues and European cups worldwide, plus the detailed 2025/26 Premier League table (minutes, cards, market value)* |

| Minimal Authentication Terminal (`/auth` & `/login`) |
| :---: |
| ![Authentication Terminal](screenshots/new_ui/17_auth_terminal.png) |
| *Stitch Screen 12: Standalone terminal with pitch grid watermarks, field coordinates, mode switcher pill, and SSO* |

---

## ⚠️ Data Provenance — Read This First

Not every feature runs on real data. `GET /api/v1/health` returns the same table as `data_provenance`.

| Feature | Data source |
| :--- | :--- |
| Match Outcome Predictor, Head-to-Head records | **Real** — Premier League results 2019/20 onward from [football-data.co.uk](https://www.football-data.co.uk/) |
| Live scores, standings, lineups, news | **Real** — ESPN public endpoints and RSS feeds |
| Players, transfer values, Transfer Predictor, Scouting Studio, Comparison, the detailed Premier League leaderboard, per-match player logs | **Real** — Premier League 2019/20–2025/26 appearances (minutes, goals, assists, cards, starts) and Transfermarkt market values from [transfermarkt-datasets](https://github.com/dcaribou/transfermarkt-datasets) (`data_ingestion/fetch_real_players.py`) |
| Opposition analytics | **Real** — goals and assists conceded by the scorer's position and the opponent's formation for the Premier League and 30 more domestic leagues (transfermarkt-datasets), plus Premier League shots and corners conceded (football-data.co.uk) |
| Substitution simulation | **Heuristic** — a fatigue formula that ignores which players are swapped |
| Worldwide leaderboards (`/leaderboards` league selector) | **Live** — current-season top scorers and assist providers per competition from ESPN's public statistics feed (`backend/services/world_leaderboards.py`, cached 30 minutes). Combined views: “European leagues” (the default), “Americas” and “Asia”, kept apart because calendar-year seasons (MLS, Brazil, Argentina) are at a different stage; “All leagues” merges all 18 domestic leagues. Per-90 rates use minutes played from ESPN's stats API for each league's top 40 scorers and top 40 assist providers, with at least 450 minutes |
| Team pages (`/team/[slug]`) for any club or national team | **Live** — ESPN league position, fixtures (including live scores), results merged across league, domestic and continental cups, box-score averages and squad (`backend/services/team_profile.py`, `GET /api/v1/teams/{slug}`, cached 10 minutes) |
| League pages (`/league/[slug]`) for 21 competitions | **Live** — ESPN standings for every group with qualification notes, live games, recent results, upcoming fixtures, top scorers and assists (`backend/services/league_profile.py`, `GET /api/v1/leagues/{slug}`, cached 5 minutes) |
| Player pages (`/player/[id]`) for any player ESPN covers | **Live** — ESPN bio, season stats per competition and the season's match log across club competitions; no minutes or ratings, since ESPN doesn't publish them for most leagues (`backend/services/player_profile.py`, `GET /api/v1/players/{id}`, cached 15 minutes) |

Pages that run on heuristics show a "Demo data" banner in the UI; today that is only the Substitution simulation.

### Player data: source, licence and refresh

| | |
| :--- | :--- |
| Source | [dcaribou/transfermarkt-datasets](https://github.com/dcaribou/transfermarkt-datasets): `games`, `appearances`, `game_events`, `players`, `player_valuations` tables, filtered to the Premier League (`GB1`) from 2019/20 |
| Licence | **CC0-1.0** (public domain dedication), so the data can be cached and redistributed in this repo. Market values are Transfermarkt's crowd estimates, not transfer fees |
| Cached copy | `data/raw/real_pl_{games,appearances,players,valuations}.csv`; the app and tests run offline from these files |
| Refresh cadence | Refreshed automatically twice a week (see [Weekly data refresh](#weekly-data-refresh)). Upstream updates are currently paused, so the player data still ends with 2025/26; the refresh picks up 2026/27 as soon as it is published |
| Offline behaviour | Cache first; if a download fails the cached CSVs are used; with no cache and no network it raises an error. It never generates players |

The source has no shots, passes, dribbles, tackles, aerial duels, fouls or xG per player, so features built on those (xG/shot props, prop histories, team prop totals, pass-completion and defensive-action stats, position-level shots/fouls conceded) were **removed** rather than kept synthetic. "Started" is derived from substitution events.

### Player models: honest evaluation
Both models are scored on later seasons they were not trained on:

| Model | Split | Held-out result | Gate |
| :--- | :--- | :--- | :--- |
| Transfer value (Ridge, age spline + log counts + position, chosen over plain OLS on 2023/24) | train 2019/20–2023/24 (2,633 player-seasons), test 2024/25–2025/26 (1,065) | **MAE €10.3M, R² 0.47** (median error €6.4M); predicting the median scores MAE €15.8M | R² ≥ 0.35, MAE ≤ €13M, must beat the median baseline |
| Scouting K-Means (k=4 chosen on 2024/25) | fit 2019/20–2024/25, score 2025/26 (316 outfield players with 900+ minutes) | **silhouette 0.34** | ≥ 0.25 |

These are lower than the earlier synthetic numbers (R² ≥ 0.60, silhouette > 0.35): goals, assists, minutes, age and position explain only about half of a player's market value. The served transfer model is refit on all seasons after evaluation.

### Match predictor: honest evaluation
The real-data model (logistic regression + XGBoost ensemble) is evaluated with a chronological split: train on 2019/20–2023/24, choose hyperparameters and ensemble weights on 2024/25, then score the untouched 2025/26–2026/27 matches once. On that test set it is **less accurate than bookmaker closing odds** (latest run: 46.9% vs 49.4% accuracy; log-loss 1.033 vs 1.013 on 486 matches). The UI says so next to every pre-match lean, and nothing in this project is betting advice. 18+ — if gambling is affecting you, visit [BeGambleAware.org](https://www.begambleaware.org/).

### Weekly data refresh
`.github/workflows/update_data.yml` runs `python -m models.weekly_refresh` every Monday and Thursday at 06:00 UTC (and on demand from the Actions tab, with optional *dry run* and *force retrain*). It:

1. downloads the latest results (football-data.co.uk) and player tables (transfermarkt-datasets); a source that is unreachable falls back to its cached copy, and a season that fails or comes back truncated keeps its cached rows;
2. rejects the run if any source loses rows, seasons or its latest date;
3. stops with nothing to commit if no source changed;
4. rebuilds `data/processed/` and retrains the match, transfer-value and scouting models;
5. rejects the run if a model fails its gate (match: log-loss ≤ 1.08, accuracy ≥ 42%; transfer and scouting: the gates above) or scores clearly worse than the model it replaces;
6. runs the full test suite, then commits the data, models and `data/processed/refresh_report.json`.

A rejected run restores every file and fails the workflow, so GitHub emails the repository owner; the job page shows a before/after table. Run it locally with `python -m models.weekly_refresh --dry-run` to see what would change without touching any file.

---

## 🌟 Key Features & Tactical Modules

### 1. Live Matchday Hub & Fixtures (`/` & `/fixtures`)
*Real-time worldwide scoreboard hub paired with Google Stitch Screen 02 UI tokens.*
- **3-Tier Enterprise Header (`Navbar.tsx`)**:
  - `36px` Microcopy Announcement Bar: SSE telemetry indicator and direct webhook shortcuts.
  - `64px` Primary Navigation: Brand identity (`[C] PlayerStats V2.6`), competition dropdown, `Props Finder` suite, `Starred Favorites` sync badge, `Ctrl+K` global search across all active players worldwide, and analyst session status (cleanly collapsing at `xl` / `< 1280px`).
  - `40px` Live News Marquee: Continuously animated headline ticker ingesting tier-1 RSS feeds with article breakdown modals.
- **Real-Time & Historical Scoreboard (`live_scoreboard.py`)**:
  - **Dynamic Rolling Date Strip & History Date Picker**: Instant navigation across `YEST`, `TODAY`, `TOMO`, +/-3 days, and any custom historical or future calendar date via `/api/v1/live/scoreboard`.
  - **Official Scorecard & Lineups Modal (`LiveScorecardModal.tsx`)**: Click any match to inspect chronological goals/cards/subs timelines, head-to-head team boxscore stats (possession, shots, SoT, corners, fouls, cards), and clickable Starting XI & Substitutes via `/api/v1/live/match/{event_id}`.
  - **Live League Standings & League Filters**: Real-time ESPN competition tables (`PL`, `LL`, `CL`, `BL`, `SA`, `L1`), collapsible **11v11 Tactical Pitch Visualizer**, interactive **Goal Frame Shot Map**, and CSV prop export.

---

### 2. Minimal Authentication Terminal (`/auth` & `/login`)
*Replicated 1:1 from Google Stitch Screen 12 ("Minimal Authentication - Cohere 2026").*
- **Minimal Top Bar**: Standalone navigation with `[C] PlayerStats V2.6` and `← Back to Matchday Hub`.
- **Pitch Tactical Watermark**: Hairline field coordinates (`COORD_X 0.00`, `SYS_GATEWAY // 2026`, `SEC_LEVEL: TIER-1`, `PITCH_DIM 105x68M`) on a subtle radial grid canvas.
- **Analyst Access Card (`max-w-[440px]`)**:
  - Segmented Soft Stone pill switcher: Toggle between **Sign In** and **Create Account**.
  - Email + password accounts: passwords are hashed with scrypt; the backend issues HMAC-signed bearer tokens (`POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/auth/me`).
  - Optional 30-day session ("Keep me signed in"); otherwise sessions last 12 hours.
  - Favorites sync and in-play alert rules require a signed-in user and are scoped to that user.
  - **Change password** (profile page): needs the current password and signs out every other device.
  - **Forgot password** (`/forgot-password` → emailed link → `/reset-password`): links last 30 minutes,
    work once, and at most 3 are sent per address per hour. The reply is the same whether or not the
    email has an account. Needs an email service (`RESEND_API_KEY` or SMTP, see [DEPLOYMENT.md](DEPLOYMENT.md));
    without one the page says reset by email isn't set up.
  - **Delete account** (profile page): password plus typing `DELETE`; removes the account, profile,
    photo, favourites, alert rules, notifications and reset links, and ends every session.
  - Google/GitHub sign-in is not implemented.
  - Available as both a dedicated page (`/auth`, `/login`) and an inline popup modal (`AuthModal.tsx`).

**Profile page (`/profile`)**, opened from the signed-in name chip in the navigation bar:
- Display name, location and a short bio, editable in place (`GET`/`PUT /api/v1/profile`).
- Profile photo: the browser crops and shrinks it to 256x256 before upload; the backend accepts only JPEG,
  PNG or WebP up to 200 KB whose bytes match the declared type (`PUT`/`DELETE /api/v1/profile/avatar`).
  Photos are stored in the database, since free hosts such as Render have no lasting disk.
- Favourite team (any club or national team worldwide) and up to 10 favourite players from any league, chosen by live search (`/api/v1/global/search`); the team's crest and page link are saved with it.
- **Your news**: the latest headlines about the favourite team and each favourite player
  (`GET /api/v1/profile/news`), from a Google News search per subject, cached for 15 minutes, ranked so
  headlines naming the club or player come first. If the search fails, the general live feed is
  filtered for the subject instead.
- **Your team's matches**: under the favourite team, its live match, next fixture and last result (from the team page data).
- **Goal alerts**: when the favourite team or a favourite player scores in a live match (any league
  ESPN covers), an alert appears under the bell in the navigation bar, as a browser notification if
  allowed, and optionally by email (`PUT /api/v1/profile/goal-alerts` with `site`, `email` or `off`;
  `GET /api/v1/notifications`). The server checks ESPN's scoreboard once a minute, only while
  someone has alerts on, and keeps the subscriber list in memory so the database isn't queried every
  minute. `GOAL_ALERTS=0` turns the poller off.

---

### 3. Machine Learning Core & Statistical Pipelines

#### Transfer Value Predictor (`/transfer-predictor`)
- **Engine**: Scikit-learn Ridge regression on goals, assists, minutes, age (spline) and position, trained on real Premier League player-seasons.
- **Benchmarks**: Held-out MAE €10.3M, R² 0.47 on 2024/25–2025/26 (see *Data Provenance*).
- **Interactive Capabilities**: Searchable combobox over the real 2025/26 squad, quick picks for the six highest-valued players, and a Recharts scatter of model vs Transfermarkt value. If the API is down the page shows an error instead of a made-up valuation.

#### Match Outcome Forecaster (`/match-predictor`)
- **Engine**: Logistic regression + `XGBoost` ensemble trained on real Premier League results, predicting Home Win, Draw, or Away Win probabilities. See *Data Provenance* above for its held-out accuracy against bookmaker odds.
- **Live Table Form Sync**: One-click **Sync Live Table Form** (`/api/v1/live/club-form`) populates real-time ESPN standings ranks, Points-Per-Game (PPG), and scaled Last-5 form points into prediction inputs.
- **Visuals**: Embedded **11v11 Pitch Canvas** (`PitchCanvas.tsx`) displaying tactical lineups and passing lanes.

#### Tactical Scouting Studio & Twin Matcher (`/scouting-studio`)
- **Engine**: Unsupervised `K-Means` clustering ($k=4$) on goals, assists and cards per 90 for outfield players with 900+ minutes, plus 2D PCA for the map.
- **Archetypes**: Named from the fitted centroids: *Goal Threats*, *Creators*, *High Card Rate*, *Low Goal Involvement*. They describe output and discipline, not full playing style (the source has no passing or defensive data).
- **Similarity Search**: Euclidean distance in standardized per-90 space to find the five closest 2025/26 players.

---

### 4. Specialized Tactical Workspaces
- **Referee Tendency Dial (`/referees`)**: PGMOL Referee strictness index (1.0–10.0), 10-match rolling card history (🟨 / 🟥), and foul-to-card conversion rates via [`RefGauge.tsx`](file:///e:/Premier%20League/frontend/src/components/RefGauge.tsx).
- **Dugout Tablet Tactical View (`/dugout`)**: Touch-optimized pitch layout with real-time positional markers and manager tactical instructions.
- **Substitution Timeline Simulation (`/simulation`)**: Heuristic fatigue-based estimate of a substitution's projected xG change via `POST /api/v1/simulation/tactical` (not a Monte Carlo simulation; it ignores which players are swapped).
- **Goal Frame Shot Map (`GoalShotMap.tsx` on `/player/[id]`)**: Goalpost vectoring highlighting post-shot xG, woodwork strikes, and saved efforts.
- **In-Play Disciplinary & Foul Alerts (`/inplay-fouls`)**: Live foul counter with configurable automated Telegram bot alert thresholds.
- **Opposition Analysis (`/opposition`)**: scout how a club concedes, in the Premier League or any of 30 more leagues (LaLiga, Bundesliga, Serie A, Ligue 1, the rest of Europe, Brasileirão, Argentina, Liga MX, MLS, Saudi Pro League, J1, K League 1, A-League), each club ranked within its own league. This season's live numbers from ESPN (position, goals and shots conceded, clean sheets, last six, next opponent), then the latest completed season from transfermarkt-datasets: goals + assists conceded by the attacker's position compared with the league average and ranked, home/away splits, goals conceded by opponent formation (small samples flagged), the players who scored most against them, and a match-by-match chart. The transfermarkt-datasets mirror has not published 2026/27 matches yet, so the in-depth view is 2025/26.
- **1v1 Comparison Matrix (`/comparison`)**: Radar chart comparing two players' real 2025/26 goals, assists, minutes, cards and market value.
- **Leaderboard compare**: on the live leaderboards, **Compare** on any two rows opens them side by side: league goals, assists, minutes and per-90 rates, plus all-competition season totals from their player pages.

---

### 5. Multi-League Data Ingestion & Caching
The navigation menu links these 10 competitions; league pages and the worldwide leaderboards cover 21 (adding Portugal, Brazil, Argentina, Mexico, Turkey, Belgium, Scotland, the Europa and Conference Leagues and more), all from live ESPN data cached in memory:
- 🏴󠁧󠁢󠁥󠁮󠁧󠁿 **Premier League** (`PL`)
- 🇪🇸 **La Liga** (`PD`)
- 🇩🇪 **Bundesliga** (`BL1`)
- 🇮🇹 **Serie A** (`SA`)
- 🇫🇷 **Ligue 1** (`FL1`)
- 🇪🇺 **UEFA Champions League** (`CL`)
- 🏴󠁧󠁢󠁥󠁮󠁧󠁿 **EFL Championship**
- 🇺🇸 **Major League Soccer (MLS)**
- 🇸🇦 **Saudi Pro League**
- 🇳🇱 **Eredivisie**

*No invented numbers*: tables, results and leaders come straight from ESPN; when a crest or photo is missing the page shows initials rather than a look-alike image. Player photos try the global search's curated photo first, then ESPN's headshot, then initials.

---

## 🎨 Enterprise Cohere Design System

Constructed around the **Cohere Enterprise Web System** design tokens:
- **Surfaces**: Canvas White (`#ffffff`), Soft Stone (`#eeece7`), Pale Green (`#edfce9`), Pale Blue (`#f1f5ff`), Deep Enterprise Green (`#003c33`), Primary Ink (`#17171c`).
- **Accents**: Coral (`#ff7759`), Soft Coral (`#ffad9b`), Action Blue (`#1863dc`), Error Red (`#b30000`).
- **Dividers & Rules**: Hairline 1px borders (`#d9d9dd`), Light Border (`#e5e7eb`).
- **Typography**: Space Grotesk (display headings), Space Mono (technical telemetry & badges), and Inter (body copy).
- **Border Radii**: Strict geometric scale (`xs: 4px`, `sm: 8px`, `md: 16px`, `lg: 22px`, `pill: 32px`).

---

## 🛠️ Architecture & Tech Stack

```
[ External Football APIs / RSS Feeds ]
                  │
                  ▼
       [ FastAPI Microservice ] (Port 8001)
     ├── Endpoints (/api/v1/*, /referees, /simulation/tactical)
     ├── Serialized ML Models (Ridge, XGBoost, PCA, KMeans)
     └── Pydantic v2 Schema Validation & Resilient Caching
                  │
                  ▼
       [ Next.js 14 Frontend ] (Port 3000)
     ├── App Router (17 Static & Dynamic Routes)
     ├── Cohere Enterprise Tailwind Design Tokens
     ├── Tactical Pitch & Shot Map SVG Visualizers
     └── Next.js Server Proxy Rewrites (/api/v1/* -> 8001)
```

- **Frontend**: Next.js 14 (App Router), TypeScript, Tailwind CSS, Material Symbols Outlined, Lucide Icons, Recharts.
- **Backend**: FastAPI, Uvicorn, Pydantic v2, HTTPX, ElementTree XML parsing.
- **Machine Learning**: Scikit-learn 1.6+, XGBoost, NumPy, Pandas, Joblib.
- **Design Source**: Google Stitch Canvas (`stitch-export/` with 12 complete HTML screen specs).

---

## 🚀 Quickstart & Setup

### 1. Prerequisites
- Python 3.10+
- Node.js 18+ and `npm`

### 2. Backend Setup (FastAPI Microservice)
```bash
# Configure secrets (.env is gitignored). Set AUTH_SECRET_KEY for anything beyond local dev,
# otherwise sessions reset whenever the backend restarts. See .env.example for all options.
cp .env.example .env

# Install Python dependencies
pip install -r requirements-dev.txt   # runtime only: requirements.txt

# Launch FastAPI server on port 8001
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8001
```
*Interactive Swagger documentation available at: `http://127.0.0.1:8001/docs`*

### 3. Frontend Setup (Next.js 14 App Router)
```bash
cd frontend

# Install Node modules
npm install

# Build & start production server on port 3000
npm run build && npm run start -- -p 3000
```
*Frontend terminal available at: `http://localhost:3000`*

### 4. Docker Compose (Single-Command Full Stack)
```bash
cp .env.example .env
docker compose up --build
```

### 5. Deploying to the internet
All on free plans: backend on Render (Docker, defined in [`render.yaml`](render.yaml)), accounts in a free Neon PostgreSQL database (`DATABASE_URL`; SQLite is used when it is not set), frontend on Vercel. Step-by-step instructions are in **[DEPLOYMENT.md](DEPLOYMENT.md)**.

Render's free plan sleeps after 15 idle minutes. [`.github/workflows/keep-alive.yml`](.github/workflows/keep-alive.yml) pings `/api/v1/health` every 10 minutes to keep it awake (the health check doesn't touch the database, so Neon still sleeps), and the site shows a "Server is waking up…" notice if the API is slow to answer. Once running, the API refreshes every competition's leaders in the background every 25 minutes, so "All leagues" on the leaderboards loads straight from memory (`WARM_CACHES=0` turns that off).

---

## 🧪 Automated Testing & Build Validation

### 1. Backend Test Suite (Pytest)
```bash
pytest tests/ -v
```
- **Results**: **177 passed** locally (plus 5 PostgreSQL tests that run in CI against a real server) covering live/historical scoreboards (grouped by the viewer's local day), the weekly data refresh checks and gates, proxy-aware rate limiting, the CORS origin regex, identical SQLite/PostgreSQL account storage, password auth and per-user ownership (`/api/v1/auth/*`, `/api/v1/favorites/*`, `/api/v1/alerts/*`), user profiles (details, photo validation, worldwide favourites, personalised news), worldwide leaderboards (ESPN parsing, ranking, league selection), team pages (domestic-league detection, results merged across competitions, live fixtures), league pages (standings groups and notes, matchday selection for leagues and cups), player pages (season stats, match logs merged across competitions), background leaderboard refresh, per-90 rankings (minutes lookups, time budget, regional league groups), opposition profiles for 30 more leagues (season choice, ESPN name matching, own goals, league ranks), account security (change/forgot/reset password, delete account, session revocation), goal alerts (live goal detection, matching, one alert per goal), rate limiting, CORS, real-data H2H, the match-model holdout protocol, live club form, referee strictness, tactical simulation, data pipelines, and ML inference benchmarks.

### 2. Playwright Interactive & Multi-Route Verification
```bash
node frontend/scripts/verify_interactions.mjs
```
- **Results**: **11 / 11 interactive checks passed (`0` console errors, `0` page errors, `0` window dialogs)** across live/yesterday/tomorrow/historical scoreboards, Scorecard & Lineups modal, `Kobbie Mainoo` global search, `1024x768` navbar responsiveness, `/auth` persistence, `/dugout`, `/inplay-fouls`, `/comparison`, `/leaderboards`, `/league/[slug]`, `/team/[slug]`, `/player/[id]`, `/scouting-studio`, `/referees`, `/simulation`, `/match-predictor`, `/opposition`, and `/transfer-predictor`.

### 3. TypeScript & Production Build Check
```bash
npx --prefix frontend tsc -p frontend/tsconfig.json --noEmit
npm --prefix frontend run build
```
- **Results**: All **17 routes** compiled cleanly with 0 TypeScript or build errors:
  - `○ /` (Early Kickoffs & Live Matchday Hub)
  - `○ /fixtures` (Matchday Calendar)
  - `○ /auth` (Minimal Authentication Terminal)
  - `○ /login` (Auth Terminal alias)
  - `○ /referees` (Referee Tendency Dial)
  - `○ /dugout` (Dugout Tactical View)
  - `○ /simulation` (Substitution Timeline Sim)
  - `○ /match-predictor` (XGBoost Match Predictor)
  - `○ /transfer-predictor` (Transfer Valuation Suite)
  - `○ /scouting-studio` (K-Means Tactical Twin Engine)
  - `○ /comparison` (1v1 Player Matrix)
  - `○ /opposition` (Conceded Stats Heatmap)
  - `○ /leaderboards` (Season Multi-Stat Leaders)
  - `○ /inplay-fouls` (Foul Counter & Webhooks)
  - `ƒ /league/[slug]` (League Overview & Standings)
  - `ƒ /team/[slug]` (Team Record & Analytics)
  - `ƒ /player/[id]` (Player Profile & Goal Frame Shot Map)

---

## 📂 Project Structure

```
├── backend/
│   ├── main.py                     # FastAPI entrypoint, 60s foul poller & SQLite-backed endpoints
│   ├── schemas.py                  # Pydantic v2 request/response contracts
│   ├── Dockerfile                  # Backend container image
│   └── services/
│       ├── database.py             # SQLite persistence (subscriptions, dispatch logs, users, favorites)
│       ├── live_scoreboard.py      # Real-time ESPN scoreboards, boxscores, standings & player search
│       ├── global_football.py      # Multi-league catalogs, team schedules, player dossiers & fallbacks
│       ├── alerts.py               # Telegram Bot API & SMTP dispatch with deduplication
│       ├── goal_alerts.py          # Per-minute check for goals by users' favourite teams and players
│       ├── mailer.py               # Resend or SMTP email (reset links, goal alerts)
│       ├── opposition_leagues.py   # League picker and club lookup for the opposition page
│       └── live_news.py            # Real-time RSS news aggregator with TTL caching
├── .github/workflows/ci.yml        # GitHub Actions CI (pytest + tsc + next build)
├── docker-compose.yml              # Full-stack multi-container orchestration
├── .env.example                    # Optional Telegram & Football-Data API token template
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   │   ├── layout.tsx          # Root layout with Cohere 2026 fonts & styling
│   │   │   ├── globals.css         # Design tokens, marquee animations & tactical grid CSS
│   │   │   ├── page.tsx            # Stitch Screen 02: Early Kickoffs & Live Matchday Hub
│   │   │   ├── auth/page.tsx       # Stitch Screen 12: Minimal Authentication Terminal
│   │   │   ├── login/page.tsx      # Auth alias route
│   │   │   ├── referees/page.tsx   # Stitch Screen 04: Referee Tendency Dial
│   │   │   ├── dugout/page.tsx     # Stitch Screen 07: Dugout Tablet Tactical View
│   │   │   ├── simulation/page.tsx # Stitch Screen 08: Substitution Timeline Simulation
│   │   │   ├── match-predictor/    # Module 2: XGBoost Match Forecaster
│   │   │   ├── transfer-predictor/ # Module 1: Transfer Value Regression Suite
│   │   │   ├── scouting-studio/    # Module 3: K-Means Tactical Twin Engine
│   │   │   ├── fixtures/           # Worldwide Matchday Workspace
│   │   │   ├── comparison/         # 1v1 Player Comparison Matrix
│   │   │   ├── opposition/         # Conceded Positional Heatmaps
│   │   │   ├── leaderboards/       # Season Multi-Stat Leaders
│   │   │   ├── inplay-fouls/       # Disciplinary & Real-Time Foul Webhooks
│   │   │   ├── league/[slug]/      # League Overview & Standings
│   │   │   ├── team/[slug]/        # Club Record & Form Logs
│   │   │   └── player/[id]/        # Player Profile & Radar Scouting
│   │   ├── components/
│   │   │   ├── MainContentWrapper.tsx # Global responsive layout container & header offset
│   │   │   ├── Navbar.tsx          # 3-tier header (announcement + nav + news ticker)
│   │   │   ├── Footer.tsx          # Cohere Engine 2026 status footer
│   │   │   ├── AuthModal.tsx       # Stitch-styled authentication popup
│   │   │   ├── GoalShotMap.tsx     # Goal Frame Shot Map SVG visualizer
│   │   │   ├── RefGauge.tsx        # PGMOL Referee strictness dial
│   │   │   ├── PitchCanvas.tsx     # 11v11 tactical formation visualizer
│   │   │   └── GlobalSearchModal.tsx # Ctrl+K global search combobox
│   │   └── lib/
│   │       ├── api.ts              # Typed REST client with port 8001 / fallback handling
│   │       └── logos.ts            # High-res club badges and player headshot resolvers
│   ├── next.config.mjs             # Next.js API rewrites to FastAPI backend
│   └── tailwind.config.js          # Cohere design system palette and typography
├── models/                         # Trained ML pipelines (.joblib)
├── data/                           # Processed player & fixture datasets
├── screenshots/
│   └── new_ui/                     # 17 High-resolution screenshots of all New UI pages
├── stitch-export/                  # Complete HTML/CSS exports for 12 Google Stitch screens
├── tests/                          # 63 automated Pytest verification tests
└── README.md
```

---

## 📄 License
MIT License. Created by [Ashirwad Sharma](https://github.com/Geeky-ash).
