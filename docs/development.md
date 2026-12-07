# Development and QA

## Prerequisites

- Node.js 24 (the auth store uses the built-in `node:sqlite` API)
- npm
- Git and network access to public Mapmaker inputs for the first campaign build
- A current browser. WebGPU enables the 3D map. Canvas 2D is supported.
- Sufficient disk/time to generate the world package

Install public dependencies with `npm ci`. Attach the pinned EliteAuth package before running the backends or authenticated tests. [Private backend install](private-backend-install.md)

## Environment setup

`.env.example` lists the combined client/service variables. Vite automatically reads supported `.env` files for `VITE_*` values. The Node service entrypoints read `process.env` directly and do not import a dotenv loader, so export their variables through the shell, Node/process-manager environment support, or another explicit loader.

Copy `.env.example` to `.env` for `npm run dev:all`, which loads that file explicitly. Keep the two shared secrets consistent across the auth and game services. Leave `GAME_PORT`, `WORLD_DIRECTORY`, `WORLD_PUBLIC_URL`, and `GAME_DATA_PATH` unset in the shared file so each campaign uses its own defaults. Set custom values separately for each campaign process. Production requires independent non-default values.

## Local process order

Start the full stack from the repository root:

```sh
npm run dev:all
```

The launcher prepares both maps and runs the client, auth, World at War, and Europe at War. It stops them together on Ctrl+C or when a service exits. Start these commands in separate terminals to manage services individually:

```sh
npm run game:dev
npm run game:europe:dev
npm run auth:dev
npm run dev
```

Each game watcher runs its own prebuild. The auth service can listen while a campaign is still starting. Joining and connecting require the selected campaign to be available.

Open `http://127.0.0.1:5173/login.html`, create an account, select a country, and launch.

Generated runtime data:

- `.mapmaker/campaigns/world/` and `.mapmaker/campaigns/europe/` hold the active generated campaigns. Legacy fixtures are built separately into `public/world/` and `public/europe/`.
- `data/auth.sqlite.eliteauth*` holds live account, session, and profile data. `data/auth.sqlite` is the legacy migration source when present.
- `data/game-<campaign>-<package-hash>.json` holds the generated campaign state and seats. `data/game.json` and `data/game-europe.json` are the legacy saves. Adjacent `.tickets.sqlite` files track consumed gameplay tickets.
- `artifacts/`: QA reports/screenshots and road cache

All are ignored by git. The active campaign save holds simulation state and seats. The auth database holds accounts and sessions. Preserve backups before resetting either.

## npm scripts

| Script | Behavior |
|---|---|
| `npm run dev:all` | Generate both maps and run Vite, auth, and both campaigns |
| `npm run dev` | Vite client at `127.0.0.1:5173` |
| `npm run auth:dev` | Watch/restart auth server through `tsx` |
| `npm run game:dev` | Watch/restart game server through `tsx` |
| `npm run reset:data` | Ask for confirmation, then reset the repository's local `data/` directory |
| `npm run build:world` | Build and install the pinned World at War package |
| `npm run pregame:dev` | Alias for world build |
| `npm run build:europe` | Compile the Europe campaign package |
| `npm run build:maps` | Build and install both campaigns |
| `npm run build:legacy-maps` | Compile the original packages for reference and legacy asset tests |
| `npm run pregame:europe:dev` | Build and promote the Europe package |
| `npm run game:europe:dev` | Run the Europe game server with its package |
| `npm run build:campaign-map` | Generate the campaign map source asset |
| `npm run build:land-models` | Build original land army models |
| `npm run check:land-visuals` | Check land army asset visual budgets |
| `npm run build` | Generate both campaign packages, type-check the public client, and build Vite production assets |
| `npm run build:frontend` | Type-check and build the public client when both campaign packages have already been generated |
| `npm run build:backend` | Check Node workspaces and root TypeScript with the private auth dependency installed |
| `npm run preview` | Preview Vite production output |
| `npm run check` | Workspace and root type checks, lint, dead-code and architecture checks, and Vitest. Requires both maps and the private backend package. |
| `npm run qa:eliteauth` | Authenticated migration and session QA with temporary data and both generated maps |
| `npm test` | Builds the legacy fixtures, then runs Vitest |
| `npm run test:architecture` | Architecture dependency tests only |
| `npm run lint:scripts` | ESLint over generator/QA `.mjs` scripts |
| `npm run visual-check` | Playwright visual/diagnostic capture |
| `npm run performance-check` | Playwright renderer scenario benchmark |
| `npm run import:music -- <archive>` | Import/verify the soundtrack archive into public audio |

Workspace-only type checks avoid world generation and the full suite:

```sh
npm run check --workspace @ironfronts/auth-server
npm run check --workspace @ironfronts/game-server
npm run check --workspace @ironfronts/protocol
npm run check --workspace @ironfronts/game-core
```

Run `npx tsc -p tsconfig.frontend.json` for the public frontend type check.

## Test layout

| Area | Coverage |
|---|---|
| `tests/server` | Auth store, game runtime/persistence/projection, tickets/protocol |
| `tests/client` | Replica deltas, pending command behavior, interpolated clock, world integrity |
| `tests/game` | State/scenario/world graph, commands, movement, visibility, combat/retreat, economy/construction/resources |
| `tests/rendering` | Camera, picking, quality, labels, environment, performance accounting, shaders, and map presentation |
| `tests/assets`, `tests/audio` | Asset integrity, generated assets, world package data, sound, and music |
| `tests/client/ui`, `tests/client/menus`, `tests/client/debug` | Client interface, menus, debug controls, and lifecycle behavior |
| `tests/integration` | Cross-feature startup, campaign, map, audio, and playtest flows |
| `tests/architecture/architecture.test.ts` | Cycles and layer/dependency/browser-global rules |

Use `npx vitest run <test-file>` for focused checks. Generate any map a test loads. `npm test` prebuilds World at War only, and the full suite also needs Europe at War. Public GitHub Actions use the public lockfile and run the portable suite and dependency audits. Run the tests that import EliteAuth in a private checkout with the package attached.

## Visual check

`scripts/qa/visual-check.mjs` launches Chromium, collects console/page errors, captures world/showcase/debug views, validates label/weather/time behavior, and writes screenshots plus `artifacts/visual-report.json`.

Browser variables:

| Variable | Default | Meaning |
|---|---|---|
| `IRONFRONTS_BROWSER` | Windows Chrome path | Chromium-family executable |
| `IRONFRONTS_HEADLESS` | Headed on Windows, headless elsewhere | Explicit `true`/`false` override |

On headless runs it enables unsafe WebGPU/SwiftShader/Vulkan flags. Hardware results from headed desktop Chrome are more representative.

The visual check expects a campaign page with the inspector renderer handle. Supply an authenticated test seat when using that path. The standalone performance harness and command UI fixtures can run without an account.

## Performance check

With Vite running and both maps generated, use the renderer-only harness:

```sh
npm run performance-check -- "http://127.0.0.1:5173/perf-harness.html"
```

Append `?renderer=canvas2d` to exercise the flat renderer. The harness covers overview, dense urban views, weather, camera motion, and layer ablations. The visibility browser test checks repeated hide/resume cycles.

| Variable | Default | Meaning |
|---|---:|---|
| `IRONFRONTS_BENCHMARK_MS` | 2200 | Measurement duration per scenario |
| `IRONFRONTS_BENCHMARK_WARMUP_MS` | 600 | Warmup before sample reset |
| `IRONFRONTS_BENCHMARK_QUICK` | false | Smaller set of scenes for smoke runs |

Reports are written to `artifacts/performance-report.json` and `artifacts/performance-report.md`. Compare the same hardware, renderer, preset, and scene. Frame or GPU timings require adequate samples. [Performance audit](performance-energy-audit-2026-12-05.md)

## Debug mode

Set `IRONFRONTS_DEBUG_CONTROLS_ENABLED=true` on an approved QA deployment and
sign in with a debug-entitled account, then press **Ctrl+D**, followed by **E**, to open the inspector. It provides:

- world, server, cheat, and renderer tabs;
- debug rendering views and layer toggles;
- the unified IANA-aware civil clock and persistent weather controls;
- lazy movement/waterway graph overlays;
- scheduler health, performance snapshots, and explicit cheat commands;
- `window.__ironfrontsRenderer` and `window.__ironfrontsSession` automation handles.

The game server applies the deployment gate independently to every
authenticated WebSocket connection. URL parameters, forged client messages,
and development mode do not grant access. Full projected session state is not
exposed on ordinary player pages.

## Change workflow

When changing protocol/state:

1. Update shared types/schemas.
2. Update server validation/mutation and projection.
3. Update client replica/adapter/UI.
4. Decide save/world compatibility implications.
5. Update relevant docs and focused coverage.

When changing generated artifacts:

1. Update writer and manifest types/consumers together.
2. Bump world/report versions where compatibility changes.
3. Rebuild from clean source inputs.
4. Inspect the generation report and debug views.
5. Deploy server/client copies atomically as one package.

Avoid committing generated `public/world`, runtime `data`, or QA `artifacts`.
