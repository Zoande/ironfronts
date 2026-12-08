# Auth Server

The auth server is a loopback-bound Node.js HTTP service. It owns credentials and browser sessions, presents the public lobby API, coordinates permanent country claims with both campaign servers, and issues short-lived gameplay tickets. It does not run simulation or store country assignments itself.

## Start and configuration

Install and attach the pinned EliteAuth package first. [Private backend install](../private-backend-install.md)

```sh
npm run auth:dev
```

| Variable | Default | Meaning |
|---|---|---|
| `AUTH_PORT` | `3001` | Positive listener port. The process binds `127.0.0.1`. |
| `CLIENT_ORIGIN` | `http://127.0.0.1:5173` | Exact allowed browser origin for CORS and unsafe methods. |
| `GAME_INTERNAL_URL` | `http://127.0.0.1:3002` | Private game-server HTTP base URL. |
| `GAME_PUBLIC_WS_URL` | `ws://127.0.0.1:3002/v2/game` | Browser-visible gameplay WebSocket URL returned by connect. |
| `EUROPE_INTERNAL_URL` | `http://127.0.0.1:3003` | Private Europe at War HTTP base URL. |
| `EUROPE_PUBLIC_WS_URL` | `ws://127.0.0.1:3003/v2/game` | Public Europe at War gameplay URL. |
| `SESSION_TTL_SECONDS` | `86400` | Positive browser-session lifetime in seconds. |
| `AUTH_DATABASE_PATH` | `${DATA_DIRECTORY}/auth.sqlite` | Legacy SQLite path. The live EliteAuth database appends `.eliteauth`. |
| `DATA_DIRECTORY` | `data` | Shared default persistence directory. |
| `TICKET_SECRET` | insecure local fallback | HMAC ticket secret shared with the game server. Production requires a non-placeholder value of at least 32 bytes. |
| `INTERNAL_SERVICE_SECRET` | insecure local fallback | Bearer secret shared with the game server. Production requires a non-placeholder value of at least 32 bytes; generate it independently of the ticket secret. |
| `AUTH_TRUSTED_PROXY_ADDRESSES` | unset | Comma-separated exact proxy IPs permitted to supply `X-Forwarded-For`; e.g. `127.0.0.1,::1` for the same-host proxy. No wildcard or subnet syntax. |
| `IRONFRONTS_ADMIN_PASSWORD` | Unset | Optional password used to provision the reserved admin account. |
| `NODE_ENV` | unset | `production` enables secure cookies and rejects blank, fallback, example, or short service secrets. |

The database directory is created before opening SQLite. Start from the repository root or use an absolute database path.

## Browser session model

The cookie is named `ironfronts_session` and has:

- `HttpOnly`
- `Path=/`
- `SameSite=Lax`
- `Max-Age=<SESSION_TTL_SECONDS>`
- `Secure` only when `NODE_ENV=production`

The session token is returned in the cookie. EliteAuth owns session verification, fixed expiration, logout revocation, and periodic cleanup. Logout expires the cookie and revokes live gameplay sessions through the game server’s session check.

The browser client must use `credentials: include`; the included client API does so for every request.

## Accounts and passwords

Usernames are trimmed and normalized with `toLocaleLowerCase('en-US')`. Accepted display usernames contain 3–32 Unicode letters/numbers plus underscore, space, period, or hyphen. Normalized usernames are unique.

Passwords contain 8–256 characters and are verified by the pinned EliteAuth package. Public registration reserves `admin` and `pablo`. A configured admin password provisions `admin`. Changing it preserves the account and seats while revoking existing sessions.

SQLite uses strict tables, foreign keys, a five-second busy timeout, WAL journaling, and `synchronous = FULL` for file-backed databases. Deleting an account cascades to sessions, though no account-deletion endpoint currently exists.

## HTTP conventions

All responses are JSON with `Cache-Control: no-store`. Browser responses include:

```http
Access-Control-Allow-Origin: <CLIENT_ORIGIN>
Access-Control-Allow-Credentials: true
Vary: Origin
```

`OPTIONS` accepts only the configured exact origin and advertises `GET, POST, OPTIONS` plus the `content-type` header. Non-GET/HEAD requests also require the exact `Origin`. GET/HEAD requests are allowed without an Origin so health checks and service tooling work.

JSON request bodies are limited to 16 KiB. Errors are returned as `{ "error": "..." }` with a status that identifies the failure: malformed JSON or invalid input is 400, an oversized body is 413, and an existing username or country-claim conflict is 409. Campaign dependency failures use 502, 503, or 504 as described below; unexpected internal errors return 500 with a generic public message. The browser can read the exposed `Retry-After` header when a service is temporarily unavailable.

## Public API

### `GET /health`

No authentication required.

```json
{ "ok": true, "service": "auth-server" }
```

### `POST /v1/auth/register`

Body:

```json
{ "username": "Commander", "password": "at-least-eight" }
```

Creates an account, creates a browser session, sets the cookie, and returns HTTP 201 with a session response. Duplicate normalized usernames return 409.

### `POST /v1/auth/login`

Uses the same body. On success returns HTTP 200, sets a fresh session cookie, and returns a session response. Invalid credentials return 401 with a generic error.

Both registration and login are rate-limited independently by client address and endpoint: 20 attempts in a fixed 15-minute window. Limits are in-memory and process-local. By default the identity is the socket peer and forwarding headers are ignored. When the immediate peer is in `AUTH_TRUSTED_PROXY_ADDRESSES`, the server reads `X-Forwarded-For` from right to left, crossing only explicitly trusted proxy hops, and uses the nearest untrusted client address. Malformed forwarding metadata falls back to the socket peer.

For a same-host reverse proxy, set `AUTH_TRUSTED_PROXY_ADDRESSES=127.0.0.1,::1` on the auth service and configure the proxy to overwrite `X-Forwarded-For` with its observed client address, or correctly append that address to the chain. For multiple proxies, list only the actual trusted intermediary addresses. Keep direct access to the listener restricted. This prevents unrelated proxied players from sharing one login allowance while preserving the per-client limit. These address rules apply to both SimpleAuth and EliteAuth modes.

### `POST /v1/auth/logout`

Revokes the current token if present and expires the cookie. The endpoint is idempotent and returns:

```json
{ "ok": true }
```

### `GET /v1/auth/session`

Unauthenticated:

```json
{ "authenticated": false }
```

Authenticated:

```json
{
  "authenticated": true,
  "account": { "id": "...", "username": "Commander" },
  "assignment": { "gameId": "world-at-war-2", "countryId": 44 },
  "profile": { "level": 1, "xp": 0, "xpIntoLevel": 0, "xpForNextLevel": 100, "achievements": [] }
}
```

`assignment` is the first available assigned seat in World at War, then Europe at War. It can be `null`. The client fetches the selected campaign’s lobby for its specific seat.

### `GET /v1/profile`

Returns the authenticated account’s commander profile. Campaign XP is shared across World at War and Europe at War.

### `GET /v2/game`

Requires an authenticated browser session. The lobby includes playable countries, seat availability, and the caller’s seat. This route, Join, and Connect accept `?gameId=world-at-war-2` or `?gameId=europe-at-war-1`. Omit it to use World at War.

### `POST /v2/game/join`

Requires authentication. Body:

```json
{ "countryId": 44 }
```

The auth server forwards `{ accountId, countryId, username }` to the game server. Success returns:

```json
{ "assignment": { "gameId": "world-at-war-2", "countryId": 44 } }
```

The game server is authoritative for eligibility, existing assignments, claims, and persistence.

### `POST /v2/game/connect`

Requires authentication and an existing assignment. The body may be `{}`. Success returns:

```json
{
  "ticket": "<signed single-use token>",
  "websocketUrl": "ws://127.0.0.1:3002/v2/game",
  "protocolVersion": 23
}
```

The opaque, signed ticket expires after 30 seconds and is scoped to the campaign ID. It carries an account/session reference, the assigned country, debug entitlement, and a single-use nonce. The game server validates the seat and checks the live auth session through the private authority endpoint. [Gameplay protocol](../game-server/protocol.md)

## Game-server dependency

Internal calls add JSON content type and:

```http
Authorization: Bearer <INTERNAL_SERVICE_SECRET>
```

Lobby and seat calls have a five-second timeout. The reverse dependency is the private `/internal/eliteauth/game-session` endpoint on auth, used by the game servers to verify ticket admission and active sessions.

An unavailable campaign service returns HTTP 503; an upstream timeout returns 504, and malformed upstream JSON returns 502. Unavailable/timeout responses include `Retry-After: 5`. Invalid browser input remains 400, an oversized request body is 413, and an actual country-claim conflict is 409. An internal service-credential rejection does not become a browser login failure. Unexpected internal errors return 500 with a generic public message and structured diagnostics.

Game servers send changed cumulative XP totals from durable saves to `POST /internal/v1/commander-xp`. The auth server credits only increases for each account and campaign instance, so retrying the same save does not award XP twice. Each game server keeps one synchronization request in flight and coalesces newer saved totals by account. Failed requests retain their totals and retry with delays from one to thirty seconds. Unsaved progress is never submitted; after a restart the campaign save supplies the durable retry source.

## Persistence and backup

Back up the SQLite database and its WAL state consistently. The simplest safe procedure is to stop the auth service and copy the live `auth.sqlite.eliteauth` plus any adjacent `-wal`/`-shm` files, or use SQLite's online backup facilities. Copying only the main database during active WAL writes is not a complete backup strategy.

A full recovery requires the live auth database and both campaign saves. The unsuffixed database is the read-only migration source. [Migration and rollback](../eliteauth-local.md)

## Operations and security

- Keep the listener behind a reverse proxy or trusted same-host boundary; it binds loopback only.
- Terminate HTTPS at the proxy in production so Secure cookies can be used.
- Use independent high-entropy ticket and internal-service secrets.
- Keep `CLIENT_ORIGIN` exact, including scheme and port.
- Keep both `/internal/v2/*` and `/internal/eliteauth/game-session` private.
- Treat structured logs as operational metadata; current events include `listening`, `registered`, `logged_in`, `request_failed`, and `shutdown`.
- `SIGINT`/`SIGTERM` stop cleanup, close the HTTP server, close SQLite, and exit. A five-second hard timeout exits with failure.

## Current limitations

- No email verification, password reset, MFA, account deletion, or session-list UI.
- No distributed rate limiter; deployment proxy identities must be explicitly configured.
- No CSRF token; unsafe requests rely on exact Origin validation plus SameSite cookies.
- Session and API version remain v1 while game/lobby endpoints are v2.
