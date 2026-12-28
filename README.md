# CinemaHub - Movie Booking Platform

A full-stack web application for browsing movies and booking cinema seats with real-time seat locking.

- **Frontend:** Vue 3, Vue Router, Bootstrap 5, Vite, socket.io-client, vue3-google-login
- **Backend:** Bun, Elysia, Socket.IO (attached to the same HTTP server and port as the API via `@socket.io/bun-engine`)
- **Auth:** JWT access/refresh tokens signed with `jose`, bcrypt password hashing, Google Sign-In verified server-side

> **Demo only:** payment is a mock. No card details are requested, no money is charged and no email is sent.

## Prerequisites

- [Bun](https://bun.com) 1.2 or newer (runs the server and the tests)
- Git

## Setup

```bash
git clone https://github.com/qnam-11/COS30043-CinemaHub.git
cd COS30043-CinemaHub/CinemaHub
bun install
cp .env.example .env
```

Generate two different secrets and put them in `.env`:

```bash
openssl rand -hex 32   # ACCESS_TOKEN_SECRET
openssl rand -hex 32   # REFRESH_TOKEN_SECRET
```

The server refuses to start if either secret is missing.

### Environment variables (`CinemaHub/.env`)

| Variable | Used by | Purpose |
|----------|---------|---------|
| `ACCESS_TOKEN_SECRET` | Server | Signs 15-minute access tokens (required) |
| `REFRESH_TOKEN_SECRET` | Server | Signs 7-day refresh tokens (required, different from above) |
| `GOOGLE_CLIENT_ID` | Server | Google OAuth client ID; the server checks the ID token audience against it |
| `FRONTEND_URL` | Server | Allowed CORS origin and Socket.IO origin (default `http://localhost:5173`) |
| `PORT` | Server | API + Socket.IO port (default `3000`) |
| `VITE_API_URL` | Frontend | API and Socket.IO base URL (default `http://localhost:3000`) |
| `VITE_GOOGLE_CLIENT_ID` | Frontend | Same Google OAuth client ID as `GOOGLE_CLIENT_ID` |
| `VITE_BASE_PATH` | Frontend | Deploy subpath, e.g. `/cos30043/s105551859/Project/COS30043-CinemaHub/cinema/`; leave empty for Vercel (`/`) |

Google Sign-In also needs the deployed origin (for example `http://localhost:5173`) added to the Authorized JavaScript origins of the OAuth client in Google Cloud Console.

## Running

```bash
bun run app        # starts the API/Socket.IO server and Vite together
```

Or separately: `bun run server` (API + Socket.IO on port 3000) and `bun run dev` (Vite on port 5173). Open http://localhost:5173 and register an account.

## Tests and build

```bash
bun test           # server security/auth/socket tests (uses a temporary data folder)
bun run build      # production frontend build -> dist/
```

Tests cover: startup fails without secrets, forged Google credential is rejected, tokens signed with the old default secret are rejected, wrong password returns 401 JSON, `/users-data.json` is not served, and unauthenticated or forged-token sockets cannot connect or lock seats.

## Project structure

```
CinemaHub/
├── public/                 # Static JSON data (movies, cinemas, showtimes, news), images
├── server/
│   ├── index.ts            # Server entry point
│   ├── app.ts              # Elysia app + Socket.IO on one server
│   ├── app.test.ts         # bun test suite
│   ├── lib/                # config, errors, JWT helpers, JSON user store
│   ├── modules/auth/       # register, login, Google, refresh, logout, profile
│   ├── modules/seats/      # in-memory seat locks + Socket.IO handlers
│   └── data/               # local user/refresh-token store (git-ignored)
├── src/
│   ├── views/              # Home, Movies, MovieDetail, SeatSelection, Checkout, Profile, Login, Register, ...
│   ├── services/           # auth (API) and browser-side data services
│   ├── composables/        # useRealtimeSeats
│   └── router/
├── .env.example
├── vite.config.js
└── package.json
```

User and refresh-token data live in `server/data/` (or `CINEMA_DATA_DIR`), which is git-ignored. Refresh tokens are stored as SHA-256 hashes only.

## How auth and seats work

- **Tokens:** access token (15 min) and refresh token (7 days). Refresh tokens are hashed at rest; logout revokes the refresh token.
- **Google Sign-In:** the client sends only the Google ID token (`credential`). The server verifies its signature (Google JWKS), issuer, audience and expiry, then looks the user up by `sub`. It never links to an existing password/admin account by email.
- **Socket.IO:** connects to the API server with the access token in `auth.token`. The server verifies it and takes the user id from the token, never from event payloads. The socket disconnects when the token expires or the user logs out; an expired token is refreshed and the socket reconnects.
- **Seat locking:** joining a showtime sends the currently locked seats; clicking a seat asks the server to lock it and it is only selected after the server confirms. Locks expire after 3 minutes and are released on deselect, clear, leave or disconnect. An expiry disconnect keeps the locks while the client refreshes its token, and they still time out after 3 minutes. Past showtimes are hidden and rejected by the server.

## Data storage status

Movies, showtimes, likes, reviews and bookings are still stored in static JSON files / browser `localStorage`; seat locks are in memory on the server. Moving them to Neon Postgres behind server APIs is the remaining part of the remediation plan.

## Deployment notes

- Vercel (frontend only): build command `bun run build` in `CinemaHub/`, output `dist/`, base path `/`, with a rewrite of all paths to `index.html` for Vue Router deep links.
- API server: run as one always-on instance. Seat locks are in memory and users/refresh tokens are local JSON files, so serverless or multi-instance hosts such as Vercel are not reliable for the API until a shared database is added.
- Set `FRONTEND_URL` to the deployed site origin so CORS and Socket.IO accept it.
- On a subpath host (Mercury), set `VITE_BASE_PATH` and `VITE_API_URL` at build time.

## Contributors

- [qnam-11](https://github.com/qnam-11)
- [caphefalumi](https://github.com/caphefalumi)

Course: COS30043 Interface Design and Development, Swinburne University of Technology.
