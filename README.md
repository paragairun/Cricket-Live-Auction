<div align="center">

# 🏏 Cricket Auction Platform

**An open-source, IPL-style player auction system with real-time bidding**

Experience the thrill of live player auctions — perfect for office cricket leagues, fantasy sports, or any team-building event!

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Docker](https://img.shields.io/badge/Docker-Ready-blue.svg)](https://www.docker.com/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](http://makeapullrequest.com)

<img src="readme_asset/landing-page.png" alt="Landing Page" width="800"/>

</div>

---

## Features

- **Real-time Bidding** — WebSocket-powered live auctions with instant updates
- **Multi-Role System** — Admin, Organizer, Auctioneer, Captain, Player, Spectator
- **Smart Timer** — Auto-resets on bids, configurable duration
- **Live Dashboard** — Track budgets, rosters, and bid history in real-time
- **Automatic Team Highlighting** — Highlights the first eligible bidding team when each new player comes up, then keeps that selection stable throughout the bidding for that player
- **Synchronized Spectator Panels** — The Players and No Bid panels open and close in sync with the auctioneer dashboard; spectator screens remain read-only
- **Spectator Mode** — Projector-ready, read-only dashboard that mirrors the auctioneer's live screen and presentation stage
- **Email Invitations** — Automated invites via AWS SES (or configure your own SMTP)
- **Player Profiles** — Photo uploads with skill ratings
- **Secure Auth** — JWT-based authentication with magic link support
- **Docker Ready** — One-command deployment with Docker Compose
- **Single source of truth** — auction state and deadlines live in the database
- **Local server timer** — deadlines and progression state are persisted in the database; no Redis service or separate worker is required

---

## Screenshots

<details>
<summary><b>Click to view screenshots</b></summary>

### Event Dashboard
<img src="readme_asset/event-section.png" alt="Event Dashboard" width="700"/>

### Multi-Role Selection
<img src="readme_asset/multi-role.png" alt="Multi-Role" width="500"/>

### Login
<img src="readme_asset/login_form.png" alt="Login" width="500"/>

### Auction Completed Summary
<img src="readme_asset/event_completed_view.png" alt="Completed View" width="700"/>

</details>

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Backend** | FastAPI, SQLAlchemy (async), PostgreSQL |
| **Frontend** | Next.js 14 (App Router), TailwindCSS, Zustand |
| **Storage** | AWS S3 (or local uploads) |
| **Email** | AWS SES (configurable) |
| **Infrastructure** | Docker Compose, Traefik (TLS/Let's Encrypt) |

---

## Quick Start

### Option 1: Full Docker Setup (Recommended)

This runs the backend, frontend and PostgreSQL in Docker. The backend owns the auction timer.

```bash
# 1. Clone the repository
git clone https://github.com/your-username/cricket-auction.git
cd cricket-auction

# 2. Copy environment file
cp .env.example .env

# 3. Start all services
docker compose up --build

# 4. Open http://localhost in your browser
```

### Option 2: Use Your Own Database

If you have an existing PostgreSQL database and want to use it instead of Docker's:

```bash
# 1. Copy environment file
cp .env.example .env

# 2. Edit .env with your database connection
DATABASE_URL=postgresql+asyncpg://user:password@your-db-host:5432/auction_db

# 3. Start services (without db)
docker compose up --build backend frontend nginx
```

### Option 3: Local Development (No Docker)

```bash
# Backend
cd backend
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# Frontend (new terminal)
cd frontend
npm install
npm run dev
```

**Note:** You need only the configured database. The FastAPI process runs the timer and WebSocket manager locally; do not start a separate worker process.

---

## Windows Installation (NSSM Services)

For a Windows PC, the repository includes a PowerShell installer that prepares both applications and registers them as Windows services using the bundled NSSM executable.

1. Install Git, or download and extract this repository.
2. Open **PowerShell as Administrator** in the project root (the folder containing `install-windows.ps1`).
3. Run:

   ```powershell
   Set-ExecutionPolicy -Scope Process Bypass
   .\install-windows.ps1
   ```

The installer checks for Python 3.10+ and Node.js 18+. If either is missing and `winget` is available, the script attempts to install the required runtime. It then creates the backend virtual environment, installs Python and npm dependencies, builds the frontend, and configures these automatic-start services:

- `auction-backend` — FastAPI on `http://localhost:8000`
- `auction-frontend` — Next.js on `http://localhost:3000`

NSSM is already included under `backend/nssm`; there is no separate NSSM download. On first install, the script creates `backend/.env` with a generated local signing key and a local SQLite database. Existing `backend/.env` files are preserved. If either service already exists, the installer asks before replacing its service configuration; it does not delete the database or uploaded files.

After installation, open [http://localhost:3000](http://localhost:3000). The installer also checks the backend health endpoint. Logs are written to `backend/backend.log`, `backend/backend-error.log`, `frontend/frontend.log`, and `frontend/frontend-error.log`. Back up `backend/auction.db` and `backend/uploads`.

## Configuration

### Environment Variables

Create a `.env` file in the root directory:

```bash
# ── App ──────────────────────────────────────────────────────────────────────
SECRET_KEY=your-super-secret-key-change-this
GODMODE_SECRET=testing-secret-for-dev-only

# ── Database ─────────────────────────────────────────────────────────────────
# Option A: Use Docker's PostgreSQL (default)
DATABASE_URL=postgresql+asyncpg://auction:auction@db:5432/auction

# Option B: Use your own PostgreSQL
# DATABASE_URL=postgresql+asyncpg://user:password@your-host:5432/your_db

# ── Frontend URLs ────────────────────────────────────────────────────────────
NEXT_PUBLIC_API_URL=http://localhost/api
NEXT_PUBLIC_WS_URL=ws://localhost/api/auction/ws

# ── AWS SES (Email) - Optional ───────────────────────────────────────────────
# Leave empty to disable email features
AWS_MAIL_ACCESS_KEY_ID=
AWS_MAIL_SECRET_ACCESS_KEY=
AWS_REGION=ap-south-1
EMAIL_FROM=auction@yourdomain.com

# ── AWS S3 (Profile Photos) - Optional ───────────────────────────────────────
# Leave empty to use local file storage
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_BUCKET_NAME=
```

### Database Migrations

After starting the services, run migrations:

```bash
# With Docker
docker compose exec backend alembic upgrade head

# Without Docker
cd backend && alembic upgrade head
```

### Seed Test Data (Optional)

```bash
docker compose exec backend python seed_players.py
```

---

## Production Deployment

### Using Docker Compose + Traefik (Recommended)

```bash
# 1. Create production env file
cp .env.prod.example .env.prod

# 2. Configure production values (REQUIRED changes marked)
nano .env.prod
```

**Required changes in `.env.prod`:**

```bash
# Your domain (must point to your server IP)
PUBLIC_DOMAIN=auction.yourdomain.com
TRAEFIK_ACME_EMAIL=admin@yourdomain.com

# Generate strong secrets!
SECRET_KEY=$(openssl rand -hex 32)
GODMODE_SECRET=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 16)
```

```bash
# 3. Deploy
docker compose -f docker-compose.prod.yml --env-file .env.prod up --build -d

# 4. Run migrations
docker compose -f docker-compose.prod.yml exec backend alembic upgrade head
```

### Using External Database

To use an external PostgreSQL (e.g., AWS RDS, Supabase, Neon):

1. Remove the `db` service from `docker-compose.prod.yml`
2. Update `DATABASE_URL` in `.env.prod`:
   ```bash
   DATABASE_URL=postgresql+asyncpg://user:password@your-rds-endpoint:5432/auction
   ```
3. Remove `db` from `depends_on` in backend and migrator services

---

## User Roles

| Role | Capabilities |
|------|--------------|
| **Admin** | Create events, assign organizers/auctioneers, manage allowed email domains |
| **Organizer** | Configure event settings, add players, create teams, assign captains |
| **Auctioneer** | Start/pause auction, pick players, hammer sales, finish event |
| **Captain** | Place bids, view budget & roster, bookmark players |
| **Player** | Complete profile (photo, ratings), view personal dashboard |
| **Spectator** | View the same live auction presentation as the auctioneer in read-only mode, including Players and No Bid panels, standings and history |

---

## Auction Flow

```
┌─────────────────────────────────────────────────────────────────┐
│  1. ADMIN creates event → assigns ORGANIZER                     │
├─────────────────────────────────────────────────────────────────┤
│  2. ORGANIZER sets up event:                                    │
│     • Configure budget, max players per team                    │
│     • Add players (by email domain)                             │
│     • Create teams, assign CAPTAINS                             │
│     • Mark event as "Ready"                                     │
├─────────────────────────────────────────────────────────────────┤
│  3. System sends email invitations to all participants          │
├─────────────────────────────────────────────────────────────────┤
│  4. AUCTIONEER starts auction:                                  │
│     • Pick player (random or manual)                            │
│     • Server records the configured auction deadline                        │
├─────────────────────────────────────────────────────────────────┤
│  5. CAPTAINS bid in real-time:                                  │
│     • Bids update the persisted deadline according to the soft-close rules                                  │
│     • Max bid increment: min(50% of current, 5% of budget)      │
├─────────────────────────────────────────────────────────────────┤
│  6. Server timer processes expired players                      │
│     • Unsold players can be re-auctioned                        │
├─────────────────────────────────────────────────────────────────┤
│  7. AUCTIONEER finishes auction → Summary displayed             │
└─────────────────────────────────────────────────────────────────┘
```

---

## Auctioneer and Spectator Display

The auctioneer and spectator routes use the same dashboard presentation. The spectator screen is read-only: it cannot place bids, change auction state, select teams, or operate auction controls. It follows the auctioneer's presentation stages — Welcome, Team Intro, Live Auction and Squad Overview — and mirrors the currently selected squad team.

When the auctioneer opens or closes the **Players** or **No Bid** panel, the spectator display mirrors that panel. This presentation state is persisted for the event and broadcast to connected spectator screens, so a spectator joining or reconnecting while a panel is open receives the current view.

For faster auction operation, the auctioneer can use these keyboard shortcuts:

| Key | Action |
|-----|--------|
| `↑` / `↓` | Increase / decrease the current bid |
| `←` / `→` | Cycle through eligible bidding teams |
| `Enter` | Submit a sale (confirmation required) |
| `N` | Mark the player No Bid (confirmation required) |
| `E` | Open the bid editor |
| `P` | Pause / resume the auction |
| `Space` | Bring up the next pending player when no player is active |
| `Esc` | Close the bid editor or active panel |

The first eligible team is highlighted automatically for each new player. The highlight does not jump to another team if eligibility changes while that player's bidding is in progress; the auctioneer can still change the team manually.

The browser tab intentionally has no visible favicon.

---

## WebSocket Events

Connect to: `ws://your-domain/api/auction/ws/{eventId}?token=<jwt>`

| Event | Description |
|-------|-------------|
| `auction_state` | Full state snapshot on connect |
| `player_up` | New player put up for auction |
| `new_bid` | A captain placed a bid |
| `player_sold` | Player sold to a captain |
| `player_unsold` | Player went unsold |
| `auction_paused` | Auctioneer paused the auction |
| `auction_resumed` | Auctioneer resumed the auction |
| `auction_completed` | Auction finished |
| `presentation_stage_changed` | Auctioneer changed the shared presentation stage or selected squad team |
| `presentation_drawer_changed` | Auctioneer opened or closed the Players / No Bid panel |

---

## Testing & Development

### God Mode (Dev Only)

Instantly log in as any user without password:

```
http://localhost/auth/login?godmode=YOUR_GODMODE_SECRET&email=user@example.com
```

### API Documentation

- Swagger UI: `http://localhost/api/docs`
- ReDoc: `http://localhost/api/redoc`

### Running Tests

```bash
# Backend tests
cd backend
pytest

# Frontend tests
cd frontend
npm test
```

---

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

---

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

## Acknowledgments

- Inspired by IPL player auctions
- Built with ❤️ for cricket lovers

---

## Contact & Support

<div align="center">

**A project by Padmajak Innovations**

Have questions? Need help?

For questions or support, please contact the repository maintainers.

---

**⭐ Star this repo if you find it useful!**

[Report Bug](https://github.com/AuctionApp/cricket-auction/issues) · [Request Feature](https://github.com/AuctionApp/cricket-auction/issues)

</div>


## Local projector setup (no internet required during the auction)

The auctioneer laptop runs the complete application and acts as the local server. The projector laptop only opens the read-only spectator page.

1. On the host laptop, connect both laptops to the same Wi-Fi router or turn on the host laptop's mobile hotspot and connect the projector laptop to it.
2. Start the app on the host laptop with `docker compose up -d`. The database, API, frontend and Nginx run locally.
3. Find the host laptop's Wi-Fi / hotspot IPv4 address with `ipconfig` (Windows) or `ip addr` (Linux/macOS).
4. Allow inbound TCP port **80** through the host laptop firewall, limited to the local subnet. In elevated PowerShell: `New-NetFirewallRule -DisplayName "Cricket Auction LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 80 -RemoteAddress LocalSubnet -Profile Any`.
5. On the host laptop, open `http://localhost`. On the projector laptop, open `http://<HOST-LAN-IP>`, sign in with a spectator account and open the event's **Spectate** page.
6. Put the spectator browser into full-screen mode (F11 on Windows). The screen follows the auctioneer's Welcome, Team Intro, Live Auction and Squad Overview stage selections in real time.

No public internet connection is used between the two laptops. The host laptop must stay powered on with Docker services running. For a fully offline event, pre-pull/build the Docker images and install dependencies before arriving at the venue. Email delivery and cloud-hosted S3 media are optional external services; use local uploads and disable email-dependent workflows for an offline-only event.


### Windows NSSM installation

For the Windows service installation, the host laptop can serve the projector directly without Docker or Nginx:

1. Run `install-windows.ps1` as Administrator for a fresh install. The installer binds the frontend/backend to the LAN interface and adds inbound firewall rules restricted to the local subnet.
2. For an existing NSSM installation, run `enable-lan.ps1` from the repository folder in an elevated PowerShell window. It updates both services and restarts them.
3. Connect both laptops to the same router or host laptop's mobile hotspot. On the host, run `ipconfig` and note the IPv4 address of the active Wi-Fi/hotspot adapter.
4. On the projector laptop, open `http://<HOST-LAN-IP>:3000`, sign in with an existing spectator account, and open the event's Spectate page.
5. Use F11 for browser full-screen mode.

The Windows firewall rules allow only devices on the local subnet to reach ports 3000 and 8000. Create user accounts and sign in before the event if you also need to avoid email-dependent registration/reset flows. Password login itself works locally.
