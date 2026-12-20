# Cricket Live Auction

An IPL-style live player auction platform for organizing cricket tournaments, building teams through competitive bidding, and presenting the auction in real time to an audience.

<div align="center">

**Built by Padmajak Innovations**

[Features](#features) · [Application map](#application-map) · [Screenshots](#screenshots) · [Quick start](#quick-start) · [Configuration](#configuration) · [Auction operation](#auction-operation)

</div>

---

## What the application does

Cricket Live Auction manages the full event lifecycle: users sign in and complete their profiles, administrators create events and assign access, organizers prepare teams and player pools, auctioneers run the live auction, and spectators follow the same presentation on a separate screen.

The application is designed for office leagues, community tournaments, and other cricket events that need a controlled player auction.

## Features

### Event and participant management
- Create and manage multiple auction events.
- Configure event identity, schedule, timezone, venue, tournament details, sponsors, rules, and contact information.
- Assign organizers and auctioneers and control permitted email domains.
- Manage event teams, team colours/logos, budgets, squad limits, and captains.
- Maintain player profiles, photographs, skill ratings, categories, base prices, and event-specific player status.
- Invite participants by email when an email provider is configured.

### Auction operations
- Real-time auction state and bid updates over WebSockets.
- Configurable starting price, team purse, squad limit, bid increments/slabs, and countdown.
- Server-persisted auction state and deadlines, so a browser refresh or reconnect does not become the source of truth.
- Soft-close timer extensions for bids arriving near the end of the countdown.
- Sold, unsold, pending, and re-auction workflows.
- Team purse, spending, remaining budget, squad counts, and auction history.
- Keyboard-assisted auction controls for the auctioneer.

### Spectator and presentation
- A read-only spectator route using the same auction dashboard presentation component as the auctioneer.
- Presentation stages for Welcome, Team Introduction, Live Auction, and Squad Overview.
- Live synchronization of the selected stage, selected squad team, and Players / No Bid panels.
- Reconnecting spectators receive the current presentation state.
- Spectators cannot place bids or operate auction controls.

### Platform
- Password and magic-code sign-in flows.
- Multi-role account handling.
- Player onboarding with profile photo and cricket skill ratings.
- Optional email delivery through AWS SES-compatible configuration.
- Optional S3-compatible profile-photo storage; local upload storage is available.
- Docker Compose deployment and a Windows NSSM service installer.

## Application map

The following is the current frontend route inventory. Event-specific routes use the event ID shown as `[eventId]`.

| Module / page | Route | Purpose |
|---|---|---|
| Public landing | `/` | Product introduction and sign-in / registration entry |
| Sign in | `/auth/login` | Password or magic-code authentication |
| Registration | `/auth/signup` | Create a participant account |
| Profile onboarding | `/onboarding` | Profile photo, phone, and cricket skill ratings |
| Main dashboard | `/dashboard` | Browse events, view assigned roles, and open an event |
| Admin — events | `/admin/events` | Create and administer events |
| Admin — event details | `/admin/events/[eventId]` | Assign event roles, manage access domains, and scheduling |
| Admin — settings | `/admin/settings` | Platform administration settings |
| Organizer — events | `/organizer/events` | Organizer's event list |
| Organizer — event workspace | `/organizer/events/[eventId]` | Event profile, readiness, teams, player pool, and auction setup |
| Auctioneer | `/auction/[eventId]/auctioneer` | Operate and control the live auction |
| Spectator | `/auction/[eventId]/spectate` | Read-only live presentation |
| Accept invitation | `/accept-invite` | Complete an invitation flow |
| Development access | `/godmode` | Development-only access utility; do not expose in production |

### Role overview

| Role | Main responsibilities |
|---|---|
| **Admin** | Create events, assign organizers and auctioneers, manage event access |
| **Organizer** | Configure event details, teams, player pool, and auction readiness |
| **Auctioneer** | Control the auction, bring players up, manage bidding, and complete the event |
| **Viewer / Spectator** | Follow the live auction in read-only mode |
| **Player** | Maintain a participant profile and view available event information |

A user's available pages depend on the roles assigned to their account and event. Team captains are managed as part of team setup; they are not a separate login role in the current application model.

## Screenshots

Screenshots are stored in `readme_asset/`. The images below are the currently tracked reference captures; they should be replaced with fresh captures when the corresponding UI refresh is completed.

| Page | Screenshot |
|---|---|
| Landing page | ![Landing page](readme_asset/Landing_Page.png) |
| Multi-role selection | ![Multi-role selection](readme_asset/Multi_Role.png) |
| Auctioneer dashboard | ![Event dashboard](readme_asset/event_section.png) |
| Spectator dashboard | ![Completed event](readme_asset/event_completed_view.png) |
| Squad Overview | ![Squad overview](readme_asset/Squad_Overview.png) |


### Full page screenshot capture checklist

Capture a current screenshot for every route below after the UI refresh. Use consistent desktop viewport dimensions and realistic sample data. Use clearly identifiable placeholder portraits and team marks where approved event assets are unavailable. Do not use fabricated screenshots or leave old captures presented as current.

- [ ] `landing-page.png` — Public landing
- [ ] `login.png` — Sign in
- [ ] `signup.png` — Registration
- [ ] `onboarding.png` — Profile onboarding
- [ ] `dashboard.png` — Main event dashboard
- [ ] `admin-events.png` — Admin event list
- [ ] `admin-event-details.png` — Admin event workspace
- [ ] `admin-settings.png` — Admin settings
- [ ] `organizer-events.png` — Organizer event list
- [ ] `organizer-event-workspace.png` — Organizer event workspace
- [ ] `auctioneer-dashboard.png` — Auctioneer live auction
- [ ] `spectator-dashboard.png` — Spectator live presentation
- [ ] `accept-invite.png` — Invitation acceptance
- [ ] `godmode.png` — Development-only access page

Store refreshed captures under `readme_asset/` and update this gallery in the same change as the corresponding UI work. Screenshots should show the complete page, not cropped fragments of the interface.

## Auction workflow

1. **Admin creates an event** and assigns an organizer and, where appropriate, an auctioneer.
2. **Organizer configures the event**: event profile, schedule, rules, teams, team budgets, squad limits, player pool, categories, and base prices.
3. **Organizer checks readiness** and publishes / marks the event ready when the required setup is complete.
4. **Auctioneer starts the auction**, selects or advances to a player, and operates the bidding.
5. **Auction state updates live** for connected clients. Team spending, remaining purse, squad counts, and player status are updated as the auction progresses.
6. **Auctioneer completes the event** and the application presents the completed auction information.

Exact auction settings and available actions are controlled by the event configuration and the current auction state.

## Auctioneer and spectator behaviour

The auctioneer and spectator pages render the shared `AuctionDashboard` component. The spectator page passes the read-only mode, rather than maintaining a separate, simplified dashboard.

The shared presentation includes:
- Welcome
- Team Introduction
- Live Auction
- Squad Overview

The selected presentation stage and squad selection are synchronized with spectator clients. The Players and No Bid panels also mirror the auctioneer's open / closed state. Spectator clients cannot change these controls.

### Auctioneer keyboard shortcuts

| Key | Action |
|---|---|
| `↑` / `↓` | Increase / decrease the current bid |
| `←` / `→` | Change the selected eligible bidding team |
| `Enter` | Submit a sale (confirmation applies) |
| `N` | Mark the player No Bid (confirmation applies) |
| `E` | Open the bid editor |
| `P` | Pause / resume the auction |
| `Space` | Bring up the next pending player when no player is active |
| `Esc` | Close the bid editor or active panel |

The first eligible team is highlighted when a new player comes up. That initial selection remains stable during the player's bidding; the auctioneer can intentionally change the selected team.

## Technology

| Layer | Implementation |
|---|---|
| Frontend | Next.js 14 App Router, React 18, TypeScript |
| Styling | Tailwind CSS |
| Client state | Zustand |
| Backend API | FastAPI |
| Persistence | SQLAlchemy async + PostgreSQL (SQLite is supported by the local Windows installer setup) |
| Schema migrations | Alembic |
| Live updates | WebSockets |
| Authentication | JWT-based authentication |
| Optional media storage | Local uploads or AWS S3 |
| Optional email | AWS SES-compatible mail configuration |
| Local deployment | Docker Compose or Windows NSSM services |
| Production edge / TLS | Traefik with Let's Encrypt |

## Quick start

### Requirements

- Docker Engine and Docker Compose plugin for the containerized setup; or
- Python 3.10+ and Node.js 18+ for local development (the CI workflow currently tests Python 3.12 and Node.js 20).
- A database supported by the configured SQLAlchemy URL.

### Option A — Docker Compose

1. Clone the repository:

   ```bash
   git clone https://github.com/paragairun/Cricket-Live-Auction.git
   cd Cricket-Live-Auction
   ```

2. Create the local environment file:

   ```bash
   cp .env.example .env
   ```

   On Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Review the secrets and URLs in `.env`. Then start the stack:

   ```bash
   docker compose up --build
   ```

4. Open the application:

   - Frontend through Nginx: [http://localhost](http://localhost)
   - Frontend directly: [http://localhost:3000](http://localhost:3000)
   - Backend API: [http://localhost:8000](http://localhost:8000)
   - API docs through the API service: [http://localhost:8000/docs](http://localhost:8000/docs)

The Compose setup starts PostgreSQL, runs Alembic migrations through the migrator service, and starts the backend, frontend, and Nginx.

### Option B — Local development

Start PostgreSQL separately and configure `DATABASE_URL` in the backend environment. Then run the backend and frontend in separate terminals.

**Backend**

```bash
cd backend
python -m venv venv

# macOS / Linux
source venv/bin/activate

# Windows PowerShell
# .\venv\Scripts\Activate.ps1

pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**Frontend**

```bash
cd frontend
npm install
npm run dev
```

Set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_WS_URL` to match the backend / reverse-proxy endpoints used by your local setup.

### Option C — Windows service installation

The repository includes `install-windows.ps1` and a bundled NSSM executable for installing the backend and frontend as Windows services. The installer is designed to run directly from a GitHub-downloaded ZIP; a Git checkout is not required.

1. On GitHub, choose **Code → Download ZIP** and extract the complete ZIP to a permanent folder (do not run the script from inside the ZIP preview).
2. Open **Windows PowerShell as Administrator**.
3. Run the following commands, replacing the folder path if necessary:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
& "C:\path\to\Cricket-Live-Auction-main\install-windows.ps1"
```

Use 64-bit Windows 10 version 1809 or newer (or Windows 11), an Administrator account, and an internet connection. The installer bootstraps WinGet if it is missing, then installs/verifies Git for Windows, Python 3.12, Node.js LTS (including npm), and NSSM. It installs and verifies all Python requirements, installs the exact frontend lockfile dependencies, builds the frontend, and configures the backend/frontend Windows services and local-subnet firewall rules. Internet access is required for the first setup. Git is installed for future maintenance, but the ZIP-based installation does not run `git pull` and does not require a `.git` directory.

Existing `backend/.env`, the SQLite database, and uploaded files are preserved. The installer may recreate only the Python virtual environment when it is not using Python 3.12. For an existing installation, `enable-lan.ps1` is available to configure local-network access.

## Configuration

Copy `.env.example` to `.env` for local development. For production, use `.env.prod` with `docker-compose.prod.yml`.

Important settings:

| Variable | Purpose |
|---|---|
| `ENVIRONMENT` | Runtime environment such as `local`, `dev`, or `prod` |
| `SECRET_KEY` | Signing secret; use a strong unique value outside local development |
| `GODMODE_SECRET` | Development-only God Mode secret; never enable or expose this in production |
| `DATABASE_URL` | SQLAlchemy database connection |
| `CORS_ORIGINS` | Allowed browser origins |
| `NEXT_PUBLIC_API_URL` | Frontend API base URL |
| `NEXT_PUBLIC_WS_URL` | Frontend WebSocket base URL |
| `AUCTION_TIMER_SECONDS` | Base player auction countdown |
| `SOFT_CLOSE_THRESHOLD_SECONDS` | Remaining-time threshold that triggers a soft close |
| `SOFT_CLOSE_EXTENSION_SECONDS` | Initial soft-close extension |
| `SOFT_CLOSE_SHRINK_FACTOR` | Factor used to reduce successive extensions |
| `SOFT_CLOSE_MIN_EXTENSION_SECONDS` | Minimum soft-close extension |
| `AWS_MAIL_ACCESS_KEY_ID`, `AWS_MAIL_SECRET_ACCESS_KEY`, `AWS_REGION`, `EMAIL_FROM` | Optional email delivery |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_BUCKET_NAME` | Optional S3 media storage |
| `PUBLIC_DOMAIN`, `TRAEFIK_ACME_EMAIL` | Production domain and TLS certificate contact |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Production PostgreSQL credentials |

Generate strong secrets for any internet-accessible deployment. Do not commit `.env`, `.env.prod`, credentials, signing keys, or real participant data.

### Database migrations

Docker Compose runs migrations using its `migrator` service. For a manually started backend:

```bash
cd backend
alembic upgrade head
```

## Production deployment

The repository includes `docker-compose.prod.yml`, which runs the application behind Traefik and provisions HTTPS certificates through Let's Encrypt.

1. Copy and configure the production environment file:

   ```bash
   cp .env.example .env.prod
   ```

2. Set a real `PUBLIC_DOMAIN`, `TRAEFIK_ACME_EMAIL`, strong `SECRET_KEY`, strong PostgreSQL password, and production frontend URLs. Set `ENVIRONMENT=prod` and configure `CORS_ORIGINS` for the production origin.

3. Point the domain's DNS records to the server and allow inbound TCP ports 80 and 443.

4. Build and start the production stack:

   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod up --build -d
   ```

The production Compose file runs migrations before the backend and keeps PostgreSQL on the internal Compose network. Review the deployment files and infrastructure security before exposing the service publicly.

## Local projector / LAN setup

A local auction host can serve a projector or spectator laptop over the same Wi-Fi network:

1. Start the application on the host machine.
2. Connect the projector laptop to the same router or the host's mobile hotspot.
3. Find the host's LAN IPv4 address.
4. Permit the required application ports through the host firewall for the local subnet only.
5. Open the host address from the projector laptop and sign in with an account that has spectator access.
6. Open the event's Spectator page and use the browser's full-screen mode.

The host machine must remain powered on and the application services must remain running. This LAN arrangement does not require the projector laptop to access a public deployment. Email delivery and cloud media storage are external services; configure local alternatives if the event must operate without internet access.

## WebSocket interface

The auction WebSocket endpoint is:

```text
/api/auction/ws/{eventId}?token=<jwt>
```

The server sends the current auction snapshot when a client connects and broadcasts auction / presentation changes to connected clients. Event names used by the frontend include:

| Event | Purpose |
|---|---|
| `auction_state` | Current auction snapshot |
| `player_up` | Player brought up for auction |
| `new_bid` | Bid accepted |
| `player_sold` | Player sold |
| `player_unsold` | Player marked unsold |
| `auction_paused` | Auction paused |
| `auction_resumed` | Auction resumed |
| `auction_completed` | Auction completed |
| `presentation_stage_changed` | Shared presentation stage / squad selection changed |
| `presentation_drawer_changed` | Players / No Bid presentation panel changed |

Use the backend implementation as the authoritative contract when integrating another client.

## Tests and quality checks

The GitHub Actions workflow runs backend tests, frontend unit tests, and a frontend production build.

Run the same checks locally:

**Backend**

```bash
cd backend
pip install -r requirements.txt
PYTHONPATH=. pytest -q
```

**Frontend**

```bash
cd frontend
npm install
npm test
npm run build
```

The frontend test suite uses Vitest. Backend tests use pytest.

## Repository structure

```text
.
├── backend/
│   ├── app/
│   │   ├── api/           # Authentication, admin, events, organizer, auction APIs
│   │   ├── core/          # Configuration, database, security, dependencies
│   │   ├── models/        # Database models
│   │   ├── schemas/       # API schemas
│   │   ├── services/      # Auction engine, timer, bid rules, mail, storage
│   │   └── ws/            # WebSocket connection manager
│   ├── alembic/           # Database migrations
│   └── tests/             # Backend tests
├── frontend/
│   ├── app/               # Next.js routes
│   ├── components/        # Shared UI and auction presentation
│   ├── lib/               # API helpers and shared utilities
│   └── store/             # Zustand state stores
├── readme_asset/          # Documentation screenshots
├── docker-compose.yml
├── docker-compose.prod.yml
├── .env.example
└── install-windows.ps1
```

## Contributing

1. Fork the repository.
2. Create a focused feature branch.
3. Make the change and add or update tests.
4. Run the backend tests, frontend tests, and frontend production build.
5. Open a pull request describing the user-visible change and test results.

For UI changes, include updated screenshots for every page affected. For auction or synchronization changes, include the relevant backend and frontend tests.

## License

See [LICENSE](LICENSE) for the project license.

---

<div align="center">

**Cricket Live Auction · Padmajak Innovations**

</div>


## YouTube Live integration

Event admins and organizers connect a YouTube channel from the event's **YouTube Live** section. After authorization, **Start auction broadcast** automatically captures the complete read-only spectator dashboard and sends it to YouTube. The capture includes the current auction screen and synchronized presentation states such as team introductions, Squad Overview, Sold Players, and No Bid. The platform manages Chromium and FFmpeg; organizers do not need OBS, a separate encoder, or manual RTMP configuration. The audience link is displayed for the organizer to share independently through WhatsApp, Telegram, or any other channel.

### One-time platform setup

1. In Google Cloud Console, create an OAuth 2.0 Client ID of type **Web application**.
2. Enable **YouTube Data API v3** for the same Google Cloud project.
3. Add the exact value of `YOUTUBE_REDIRECT_URI` to the OAuth client's **Authorized redirect URIs**.
4. Configure these backend environment variables in `.env.prod`:
   - `SITE_URL=https://auction.example.com` (the public frontend origin used after OAuth completes)
   - `YOUTUBE_CLIENT_ID`
   - `YOUTUBE_CLIENT_SECRET`
   - `YOUTUBE_REDIRECT_URI=https://auction.example.com/api/youtube/callback` (must exactly match the Google OAuth client's redirect URI)
   - `YOUTUBE_TOKEN_ENCRYPTION_KEY` (generate with `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`)
5. Keep the encryption key stable and backed up. It encrypts both YouTube refresh tokens and stream-ingestion credentials. Rotating or losing it makes stored credentials unreadable. Never commit OAuth secrets or the encryption key.
6. Deploy with `docker compose -f docker-compose.prod.yml --env-file .env.prod up --build -d`. The production stack includes a dedicated `youtube-worker` service with Chromium and FFmpeg; it shares the database and signing/encryption configuration with the backend.

The Google account must have a YouTube channel with live streaming enabled and be eligible to create live broadcasts. Broadcast visibility defaults to **Unlisted**, suitable for sharing the link directly. OAuth credentials are configured once by the platform owner; each event organizer only authorizes the YouTube channel they want to use. The app stores stream-ingestion credentials encrypted and never displays the stream key in the organizer interface.

The backend callback must be reachable over HTTPS in production, and the Google OAuth redirect URI must match it exactly. The capture browser uses `YOUTUBE_CAPTURE_BASE_URL`, set by the production Compose file to the public HTTPS origin. The rest of the auction app continues to work when YouTube is not configured.
