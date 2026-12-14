# Browser Client

The client is a Vite application with two HTML entries: `login.html` and the main dossier/game page in `index.html`. It authenticates through the auth server, maintains a filtered replica of the game server, and renders the generated world through WebGPU or Canvas 2D.

## Requirements and development

- A current browser with Canvas 2D. WebGPU is optional and enables the 3D map.
- Client, auth server, and game server configured with matching origins/endpoints
- A generated package for the campaign being played

Follow the [development setup](../development.md#local-process-order) to run the client and both campaigns locally.

The only client environment variable is:

| Variable | Default | Meaning |
|---|---|---|
| `VITE_AUTH_URL` | `http://127.0.0.1:3001` | Auth API base URL compiled into the browser bundle. Trailing slash is removed. |

Vite runs on `127.0.0.1:5173` in the supplied script. `vite.config.ts` builds both HTML entries and copies audio, menu, texture, and generated world directories into the production output.

## Entrypoints

`apps/client/src/main.ts` imports the stable `src/main.ts` facade; application orchestration lives in `src/app/bootstrap.ts`. `apps/client/src/login.ts` owns the login/register page.

### Login page

On load, the page calls `GET /v1/auth/session`. An already authenticated browser is redirected to `/`. The form switches between login and registration, submits credentials, displays the server's error, and redirects to `/` on success.

### Main page

The main entry checks the session before mounting the menu. An unauthenticated browser is redirected to `/login.html` and bootstrap is halted. It then fetches the v2 lobby and mounts the country-selection menu.

The renderer modules, device negotiation, and world assets are deferred until the player begins/continues an operation. Launch performs:

1. Claim the selected country if the account has no seat in that campaign.
2. Start the opening music asynchronously.
3. Request a game ticket and authenticate the gameplay WebSocket.
4. Receive the world descriptor and filtered baseline.
5. Configure the declared package URL and initialize `WorldRenderer`.
6. Mount the authoritative session adapter and HUD, then focus the start camera.

If WebGPU is unavailable or fails to initialize, campaign launch continues with Canvas 2D. If the alternate renderer or the world package fails to load, the loader offers Retry and Return to Command.

## HTTP client

`src/client/auth-api.ts` is the browser's auth/lobby facade. Every request:

- targets `VITE_AUTH_URL`;
- sends cookies with `credentials: include`;
- uses JSON content type;
- parses JSON and throws the response's `error` field for non-2xx status.

It exposes session, login, register, logout, lobby, join, and game-connect operations. See [Auth Server](../auth-server/README.md) for endpoint details.

## Gameplay connection

`GameConnection` owns the WebSocket and exact authoritative replica.

- Obtains a fresh connection descriptor/ticket from the auth server.
- Requires protocol v20.
- Opens the socket and authenticates immediately.
- Times initial connection out after 10 seconds.
- Runtime-validates every server message.
- Stores world descriptor, presentation catalogs, projection, and revision.
- Applies a delta only when `fromRevision` matches the current revision.
- Requests a full resync on a revision gap.
- Resolves command callbacks from `commandAck`.
- Times commands out locally after fifteen seconds.
- On an established connection loss, retries after one second; failed reconnect attempts retry every 2.5 seconds.
- Settles every pending command as failed when a socket closes.

Reconnection obtains a new single-use ticket and receives a current baseline. Client command IDs are UUIDs; the server provides process-local deduplication.

## Replica and pending commands

`replica-store.ts` applies deltas with a new root object and copies only dictionaries with upserts or removals. Unchanged projections are shared and treated as read-only. Reconnect baselines replace the replica.

`RemoteGameSession` gives the UI a session-shaped adapter over that replica. It provides ownership/province helpers, authoritative capabilities, catalogs, command methods, current clock, selection summaries, and event queues.

Commands create pending intent without changing authoritative orders, queues, status or resources. Acknowledgements identify the applied revision; pending intent clears when that revision is installed. Rejections remove intent and show the server reason. Timeouts trigger resynchronization because the outcome may be unknown.

War confirmation preserves the union of previously approved countries when another transit country requires consent.

## UI architecture

The UI has three layers:

- `src/menu`: pre-game dossier, country selection, settings, and audio interaction.
- `src/ui/ui-state.ts`: small typed observable store shared by game UI components.
- `src/ui/game-ui.ts`: stable HUD facade; shell composition lives under `src/ui/shell` and styling under `src/ui/styles`.

`src/app/bootstrap.ts` connects renderer callbacks, remote-session updates, UI state/actions, audio state, selection/targeting workflows, and teardown. The renderer is a presentation/cache layer; the UI reads projected state and sends commands through `RemoteGameSession`.

The client refreshes the visual clock every 250 ms and the HUD and map markers every 400 ms. A hidden tab suspends frame rendering and skips presentation refreshes while the game connection remains active. On return, the map and HUD catch up to the latest replica.

### Army and province panels

The army panel supports Move, Attack, Delay, Retreat, Split, Stop, Upgrade, and combat stances. Group selection draws each selected army's markers, active route, and visible queued waypoints. Supply, damage reports, and other per-army details remain specific to the armies that report them. [Army orders](../game-design/army-orders.md)

The province panel shows facilities, daily output, and separate active training and construction orders. The Train and Build workshop groups available projects, previews upcoming jobs, and offers a framed Queue action when a job is active. Each queue can hold eight entries including its active job. [Provincial economy](../game-design/campaign-pacing.md#provincial-economy)

### Map synchronization

Session presentation applies ownership patches alongside the movement interpolation that shows the capture. A fresh baseline or return from a hidden tab applies the current authoritative owners and cancels outstanding presentation timers. Army markers, routes, fog, and range indicators use the filtered projection. The renderer keeps province and army selection in the same map interaction flow.

## Clock and environment

The HUD time and sunlight follow the visual clock, which defaults to the server's real time and timezone. The campaign day counter uses elapsed gameplay time, which advances at 50× by default. The client interpolates visual clock samples at 1×, corrects drift gradually, and freezes when the connection goes stale. Inspector changes to the visual clock apply immediately.

The client freezes the renderer's independent demo time cycle and drives lighting from the interpolated server clock. The server publishes real-time weather and can persist an inspector weather override.

## Audio

`AudioManager` owns Web Audio buses for master, music, UI, ambience, and effects. Preferences are normalized to `0..1` and stored under `ironfronts.audio.v1`; unavailable storage degrades to in-memory defaults.

Browser autoplay restrictions are handled by priming menu music/assets and retrying unlock on the first real pointer/keyboard interaction. UI sample failures fall back to generated oscillator/noise cues. Ambience includes wind, rain, and proximity-driven ocean. Thunder is a spatial HRTF proof of concept.

`MusicDirector` is a state machine for menu, opening, peace, and war. It avoids a recent-history window of four tracks, waits a state-specific randomized gap between tracks, and uses the music catalog for track sources.

## Preferences

| Preference | Storage key | Notes |
|---|---|---|
| Graphics quality | `ironfronts:graphics-quality` | `low`, `medium`, `high` (default), or `ultra` |
| Frame cap | `ironfronts:frame-rate-cap` | 30 FPS, 60 FPS (default), or uncapped |
| Audio buses | `ironfronts.audio.v1` | JSON master/music/UI/ambience/effects levels |

Storage reads/writes are guarded so privacy modes or unavailable local storage do not break startup.

## Controls

| Input | Action |
|---|---|
| Left-click / tap | Select an army or province, or target an armed command |
| Shift + left-click | Toggle owned army selection. While Move or Attack is armed, queue an order instead. |
| Right or middle drag | Pan with either renderer, including while targeting |
| Left drag | Orbit and tilt in WebGPU, pan in Canvas 2D |
| Alt + left drag | Rotate and tilt in Canvas 2D |
| One-finger drag | Pan |
| Wheel / Ctrl+wheel / pinch | Zoom around the pointer or gesture center |
| Two-finger trackpad scroll | Pan |
| WASD / arrow keys | Pan relative to the camera |
| F or Follow | Follow one selected, identified army. Pan or press F again to release the camera. |
| `+` / `-` | Zoom |
| N | Arm a strategic strike when a warhead is ready |
| Escape | Cancel targeting or close the active selection |

Use the command buttons for movement and attack.

Debug controls are available to accounts with signed debug entitlement on a deployment
with `IRONFRONTS_DEBUG_CONTROLS_ENABLED=true`.

- Press **Ctrl+D**, then **E**, to toggle the World Inspector. The System menu offers inspector access when available. It starts closed.
- In the **World** tab, **Campaign Speed** offers **All 1×**, **All 50×**, and individual controls for the six gameplay systems. The chosen speeds apply to the live campaign for every player. Daylight, weather, periodic saves, and downtime catch-up use real time.
- `[` and `]` cycle renderer debug views while it is open.
- Inspector tabs cover world layers and graphs, the visual clock and
  persistent weather, server health, explicit cheats, and renderer/audio diagnostics.

URL parameters and development mode do not grant debug access.

## Teardown and failure behavior

On non-bfcache `pagehide`, the client stops music/audio, destroys UI, clears presentation timers/listeners, closes the game connection, and disposes renderer resources. A lost WebGPU device switches the running map to Canvas 2D while the gameplay connection stays open. Uncaptured GPU validation errors are reported to the console.

The client requires an authenticated connection to play. The game server continues authoritative orders while the player is disconnected. For the renderer and wire contracts, see [Rendering](rendering.md) and [Gameplay protocol](../game-server/protocol.md).

## Responsive command UI regression check

With `npm run dev` running, execute:

```sh
IRONFRONTS_BROWSER=/path/to/chrome node scripts/qa/command-ui-check.mjs
```

The check mounts the real HUD modules in a local browser fixture and exercises
idle and engaged armies at 320, 375, 640, 806, 1024 and 1280px. It checks damage
text containment, access to all army details by scrolling, page bounds, and the
six/seven-resource strips. It needs no account or GPU and sends no game commands.
`IRONFRONTS_NO_SANDBOX=true` is available for isolated container runners that cannot
start Chrome's sandbox. The normal launch keeps the browser sandbox enabled.
