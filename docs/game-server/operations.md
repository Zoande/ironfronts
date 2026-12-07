# Configuration and Operations

## Requirements and commands

- Node.js 24
- Public workspace dependencies and the attached EliteAuth package. [Private backend install](../private-backend-install.md)
- A complete generated world package at `WORLD_DIRECTORY`
- Write access to the directory containing `GAME_DATA_PATH`

Development:

```sh
npm run game:dev
```

Type-check the server workspace:

```sh
npm run check --workspace @ironfronts/game-server
```

Run `npm run game:europe:dev` for Europe at War. Both game watchers build their configured package first. The root `npm run check` needs both generated maps and the private backend install.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `MAP_KIND` | World at War | Set to `europe` to run Europe at War. |
| `GAME_PORT` | `3002` (World), `3003` (Europe) | Positive TCP port for internal HTTP and gameplay WebSocket traffic. |
| `CLIENT_ORIGIN` | `http://127.0.0.1:5173` | Exact allowed WebSocket `Origin`. No list or wildcard matching is performed. |
| `WORLD_PUBLIC_URL` | `${CLIENT_ORIGIN}/world` or `${CLIENT_ORIGIN}/europe` | Browser-visible base URL announced in `hello`; trailing slash is removed. The game server does not serve these assets. |
| `IRONFRONTS_MAPS` | Generated | Set to `legacy` to select the original local packages for both campaign services and the Vite build. |
| `WORLD_DIRECTORY` | `.mapmaker/campaigns/world` or `.mapmaker/campaigns/europe` | Local authoritative world package. Legacy mode selects `public/world` or `public/europe`. |
| `GAME_DATA_PATH` | `${DATA_DIRECTORY}/game-<campaign>-<package-hash>.json` for generated maps | Save path override. Original packages keep their `game.json` or `game-europe.json` defaults. |
| `DATA_DIRECTORY` | `data` | Default state directory when `GAME_DATA_PATH` is absent. |
| `DIAGNOSTICS_PATH` | unset | Optional JSONL diagnostics path. No diagnostics file or browser telemetry upload when unset. |
| `AUTH_INTERNAL_ORIGIN` | `http://127.0.0.1:${AUTH_PORT}` (default port 3001) | Private auth endpoint for ticket and session checks. |
| `TICKET_SECRET` | local development value | HMAC secret used to verify gameplay tickets. Required to differ from the fallback in production. Must match the issuer. |
| `INTERNAL_SERVICE_SECRET` | local development value | Bearer secret protecting `/internal/v2/*`. Required to differ from the fallback in production. Must match callers. |
| `IRONFRONTS_DEBUG_CONTROLS_ENABLED` | `false` | Deployment gate for debug controls. Access additionally requires a signed debug account entitlement. |
| `IRONFRONTS_DEV_SIM_SPEED` | unset | Optional uniform starting multiplier for debug deployments, clamped to 1–10,000×. Default tracks are movement 30×, training 2×, construction 7×, combat 6×, research 1× and resources 3×. |
| `IRONFRONTS_DEBUG_PASSWORD` | none | Server-side compatibility unlock secret. Entitled accounts already receive access when the deployment gate is enabled. |
| `NODE_ENV` | unset | When equal to `production`, startup rejects either fallback secret. |

Paths are resolved against `process.cwd()`. Start the process from the repository root unless explicit absolute paths are supplied.

Example production-oriented environment:

```dotenv
NODE_ENV=production
GAME_PORT=3002
CLIENT_ORIGIN=https://play.example.com
WORLD_PUBLIC_URL=https://cdn.example.com/world-<release-id>
WORLD_DIRECTORY=/srv/ironfronts/world-<release-id>
DATA_DIRECTORY=/var/lib/ironfronts
TICKET_SECRET=replace-with-a-long-random-shared-secret
INTERNAL_SERVICE_SECRET=replace-with-a-different-long-random-secret
IRONFRONTS_DEBUG_CONTROLS_ENABLED=false
# IRONFRONTS_ADMIN_PASSWORD=configure-privately-on-the-auth-server
```

## Network exposure

The process binds only to `127.0.0.1`. A same-host auth service or reverse proxy can reach it; remote clients cannot connect directly without a proxy. Route only what is needed:

- `GET /health` may be exposed to infrastructure monitoring if desired.
- `/internal/v2/*` is service-to-service and should remain private even though it has bearer authentication.
- WebSocket upgrades for `/v2/game` may be proxied to players. Preserve the browser `Origin` header and configure `CLIENT_ORIGIN` to its exact expected value.

The world asset URL in `hello` should point to the static host/CDN. Do not proxy the heavy world package through this process.

## Health and logs

`GET /health` does not require credentials and returns:

```json
{
  "ok": true,
  "service": "game-server",
  "gameId": "world-at-war-2",
  "revision": 42
}
```

This proves that the HTTP loop is responding and the runtime was constructed. It is not a deep filesystem or timer-liveness probe.

Application logs are newline-delimited JSON on standard output. Every normal log includes `timestamp`, `level`, `service`, and `event`. Current high-value events are:

- `listening`
- `client_connected`
- `country_claimed`
- `incompatible_save_archived`
- `game_save_failed`
- `shutdown`
- `final_game_save_failed`

Structured socket events report invalid messages, authentication failures, throttling, and backpressure. Most errors are also returned to the affected client.

## Timers and capacity characteristics

| Work | Cadence |
|---|---|
| Authoritative simulation | 100 ms / 10 Hz |
| Projection diff and event publication | 250 ms / 4 Hz |
| Save snapshot | 5 seconds |
| Visual clock synchronization | 1 second |

The process is single-threaded. Simulation, projection construction, JSON serialization, HTTP, and WebSocket callbacks share the Node event loop. Projection work is deduplicated by country and debug access level per publish pass, but all connected sockets and all visible state still affect cost.

The live campaign runs at 50× by default. Restore applies one simulation hour for each hour of downtime and clears queued presentation events after catch-up. Order waits continue to use absolute real-time timestamps. The day and night cycle follows the server's wall clock by default. An inspector clock override persists in the save.

## Graceful shutdown

`SIGINT` and `SIGTERM`:

1. Stop all recurring timers.
2. Close gameplay sockets with code `1001` and reason `Server shutting down`.
3. Queue and flush a final snapshot.
4. Close the HTTP server and exit `0`.

If the final save fails, the process logs `final_game_save_failed`, closes the server, and exits `1`. A five-second hard timeout also exits `1`. Because save writes are serialized, shutdown waits behind any already queued save.

## Backup and restore

The live save is a self-contained JSON snapshot. For an operator backup, copy it while stopped and back up the adjacent `.tickets.sqlite` replay store consistently with its WAL. JSON saves use atomic replacement.

To restore, stop the process, preserve the current save and adjacent backups, deploy the matching complete world package, put the compatible snapshot at `GAME_DATA_PATH`, and restart. Review the [persistence contract](#state-format-and-compatibility) below. A mismatch is moved aside and a fresh game starts.

## Security notes

- Use independent high-entropy values for the two secrets.
- Keep the internal API on a trusted network boundary.
- Terminate TLS at the reverse proxy and expose the gameplay endpoint as `wss://` in production.
- Keep the save directory private; snapshots contain all countries' authoritative state and permanent account-to-country assignments.
- Ticket nonces are stored in `GAME_DATA_PATH.tickets.sqlite` and remain single-use across restarts. Auth session checks revoke gameplay access when a session ends.
- The gameplay server enforces a 32 KiB WebSocket message limit and a 32 KiB internal HTTP request-body limit. It throttles inbound traffic and full resyncs and caps concurrent sockets per account. Send backpressure above 8 MiB temporarily pauses writes. If it persists for ten seconds, the server closes the socket with code 1013 and the client reconnects.

`IRONFRONTS_ADMIN_PASSWORD` provisions the reserved `admin` account in the auth service. Password changes preserve its ID/campaign seats and revoke old sessions. Public registration reserves `admin` and `pablo`.

## State format and compatibility

`GAME_DATA_PATH` stores an atomically replaced JSON envelope with format version 2 and runtime version 2. The contained `GameState` is version 4. It includes the authoritative epoch, elapsed game hours, fractional fixed-step remainder, simulation tick, gameplay records, permanent account seats, and ID counters. Sockets, transport revisions, command deduplication, and presentation event backlogs are process-local.

The server serializes writes, writes a same-directory temporary file with restrictive permissions, then renames it over the destination. It snapshots after creation, country claims, accepted commands, every five seconds, and graceful shutdown. A crash can lose work since the last completed snapshot.

The current state schema requires `GameState` version 4. Additive fields supported within that version receive deterministic defaults, and selected legacy fields are normalized during parsing. Older state schemas are rejected during load. Valid envelopes with incompatible format, runtime, game, or world versions are archived before fresh state is created. If a valid envelope fails world or graph checks during runtime restore, the server likewise archives it. Malformed JSON or schema-invalid nested state fails during save load.

Compatibility requires the current game ID, game version, envelope/runtime versions, and world identity. The current world identity is SHA-256 over a sorted map of SHA-256 hashes for `world.json`, province details, owners, province IDs, surface, height, movement connections, and canonical road sidecar and centerlines when declared. The loader checks that the manifest refers to those identified canonical files. The browser receives the same map, verifies its aggregate identity, and verifies each gameplay artifact when downloaded.

The legacy raw-manifest hash is accepted only for a compatible `world-at-war@2` save. Other incompatible saves are moved to the adjacent timestamped backup path before a fresh game is created. Restore rebuilds immutable world lookups and graph caches, recomputes income, and validates seat uniqueness.

For manual recovery, stop the process, preserve the save and adjacent backups, deploy the matching complete world package, put the compatible snapshot at `GAME_DATA_PATH`, restart, and inspect structured startup logs and `/health`. Never edit a live save while queued snapshots can overwrite it.
