# Deployment

The repository does not currently ship a container, reverse-proxy, or process-manager definition. Deployment consists of a static client/world host plus Node.js 24 services for auth and one authoritative process per hosted campaign.

## Components

| Component | Public? | Persistent data |
|---|---|---|
| Static Vite build | Yes | Immutable build only |
| World package/CDN | Yes, readable by browser | Immutable generated package |
| Auth server | Through HTTPS proxy | EliteAuth SQLite database and WAL |
| Auth session authority | Private | Same process as auth |
| Game server WebSocket | Through WSS proxy | Campaign JSON snapshot and SQLite ticket replay store |
| Game internal HTTP | No | Same process as WebSocket |

All Node services bind to `127.0.0.1`; a reverse proxy or same-host service boundary is required for remote access.

## Build order

```sh
npm ci
npm run build
```

The root build compiles the pinned Mapmaker campaigns into `.mapmaker/campaigns/world` and
`.mapmaker/campaigns/europe`, checks client TypeScript, and publishes them to `dist/world` and
`dist/europe` with the other Vite assets. The public build uses the public lockfile. Local, CI and Cloudflare Pages builds compile the checked-in exports offline after dependency installation.
Use `npm run regenerate:maps` to reproduce the exports from upstream sources. [Map packages and reproducibility](world-generator/mapmaker-packages.md)

Use `npm run build:backend` for the Node and root type checks after the
[private backend install](private-backend-install.md).

For reproducible releases, generate each campaign once and deploy matching world packages to:

- the game server's local `WORLD_DIRECTORY`; and
- the browser-facing `WORLD_PUBLIC_URL`.

Prefer a versioned immutable CDN path. Cross-origin world hosts must allow the client origin to fetch JSON and binary files with CORS.

## Required production configuration

```dotenv
NODE_ENV=production
CLIENT_ORIGIN=https://play.example.com

AUTH_PORT=3001
GAME_INTERNAL_URL=http://127.0.0.1:3002
GAME_PUBLIC_WS_URL=wss://play.example.com/v2/game
SESSION_TTL_SECONDS=86400
AUTH_DATABASE_PATH=/var/lib/ironfronts/auth.sqlite

AUTH_INTERNAL_ORIGIN=http://127.0.0.1:3001
GAME_PORT=3002
WORLD_DIRECTORY=/srv/ironfronts/world-<release-id>
WORLD_PUBLIC_URL=https://cdn.example.com/world-<release-id>
DATA_DIRECTORY=/var/lib/ironfronts

TICKET_SECRET=<long random value shared by auth and game services>
INTERNAL_SERVICE_SECRET=<different long random value shared by auth and game services>
```

For Europe, run a separate game process with `MAP_KIND=europe`, its own game save, and its own generated package. Its default port is 3003. Point the auth service's `EUROPE_INTERNAL_URL` and `EUROPE_PUBLIC_WS_URL` to that process and its public WSS route. Give each campaign a separate public WebSocket address. The game service always receives the upgrade on `/v2/game`.

New-map saves and ticket replay stores use each compiled package hash in the filename. Campaign IDs and ticket audiences stay stable. Existing country seats belong to their original save, and the generated maps start fresh. Keep the legacy packages and their existing saves together for rollback. To select the legacy build locally, use `IRONFRONTS_MAPS=legacy` when building the client and running both game processes. In a deployment with explicit asset URLs and directories, roll back each matching server and static package together with its original save configuration.

Build the client with `VITE_AUTH_URL` set to the public auth API origin/base. If the auth API is reverse-proxied under the same public origin, that same-origin URL simplifies cookies and CORS.

The Node entrypoints do not themselves load `.env`; inject variables through the supervisor/environment or explicitly start Node with an environment-file mechanism.

## Proxy routing

A typical single-origin layout is:

| Public route | Backend |
|---|---|
| `/`, `/login.html`, compiled assets | Static `dist` |
| `/world/*`, `/europe/*`, or their versioned CDN URLs | Generated campaign packages |
| `/v1/auth/*`, `/v1/profile`, `/v2/game` HTTP, `/v2/game/join`, `/v2/game/connect` | Auth server |
| WebSocket upgrade `/v2/game` | Game server |

HTTP and WebSocket use the same public path in this example but are distinguished by upgrade handling. Ensure ordinary `GET /v2/game` reaches auth while WebSocket upgrade `/v2/game` reaches the game process.

Keep `/internal/v2/*` and `/internal/eliteauth/game-session` private. Preserve the browser `Origin` header on WebSocket upgrade; the game server requires an exact `CLIENT_ORIGIN` match.

TLS should terminate at the proxy. The auth server marks its cookie Secure only in production, so players must use HTTPS.

## Startup and readiness

Recommended order:

1. Deploy immutable static/world assets.
2. Mount writable persistence paths with correct ownership.
3. Start auth and the configured game processes, then check `GET /health` on each.
4. Verify an authenticated baseline for each campaign before directing players to it.
5. Enable proxy traffic/static release.

The auth health endpoint does not probe the game server; perform both checks. The game health endpoint is not a deep filesystem/timer check, so monitoring may additionally establish a baseline and observe advancing `simulationTick`.

## Persistence and backups

Back up:

- the live `AUTH_DATABASE_PATH.eliteauth` database consistently with WAL state or a SQLite online backup, plus the legacy source if needed for migration;
- each `GAME_DATA_PATH`, its adjacent `.tickets.sqlite` replay store and WAL, and any compatible save archives;
- deployed world package associated with each recoverable game snapshot;
- release configuration/secrets through a secure secret-management system.

A game snapshot is compatible only with its game/save versions and aggregate gameplay-artifact hash. Keep the matching server build and complete world package for reliable rollback.

The game server saves every five seconds, after successful commands, after country claims, and at graceful shutdown. Command acknowledgement does not synchronously guarantee disk durability. The auth store commits directly through SQLite.

## Rolling updates and downtime

There is one authoritative process per campaign. Stop accepting upgrades, terminate it gracefully, wait for exit and the final save, deploy, and restart. The server replays downtime at one simulation hour per real hour. Live gameplay runs at 50× by default after startup.

Protocol/game/world compatibility changes may intentionally archive the old snapshot and create a fresh world. Announce/reset seats accordingly. Deploy clients and services together when changing protocol compatibility. Use the migration procedure for a legacy auth store. [EliteAuth migration and rollback](eliteauth-local.md)

The auth service is also single-instance with an in-memory rate limiter, though SQLite persists accounts/sessions. Multiple instances would need deliberate shared-database and distributed-rate-limit design.

## Security checklist

- Unique, high-entropy production secrets; never expose them to Vite/browser variables.
- Exact `CLIENT_ORIGIN` and restrictive proxy routes.
- HTTPS/WSS with Secure cookies.
- Private game API and auth session authority.
- Persistence paths readable only by service users/operators.
- Static/CDN CORS restricted as operationally appropriate.
- Request/body/proxy size limits compatible with server limits (16 KiB auth JSON, 32 KiB game internal/WebSocket).
- Log collection without leaking cookies, tickets, passwords, or secrets.
- Backups tested through restore, including matching world artifacts.

## Current operational limitations

- No horizontal scaling, high availability, or distributed coordination.
- No metrics endpoint or tracing; health and JSON logs are the primary signals.
- Auth supports the one-time legacy account/profile import. Game saves support selected migrations and archive incompatible state.
- No supplied container/service/proxy manifests.
- Non-graceful failure may lose recent unpersisted simulation progress.
