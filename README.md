# Ironfronts 1.0

Ironfronts is a persistent multiplayer grand-strategy game. Lead a country in World at War or Europe at War using the WebGPU 3D map or the Canvas 2D operations map.

- Move, fight, and coordinate independent armies with group selection, queued orders, and real-time arrival scheduling.
- Train units and build facilities through separate province queues. Develop military technology, upgrade units, and commission fleets at coastal Shipyards.
- Trade through the order book and negotiate treaties with players or AI countries. Fog of war limits what each country can see.

## Run locally

Use Node.js 24 and npm. Run `npm ci` and set `SIMPLEAUTH=true` in `.env` to run the full stack locally. With the flag unset or false, follow the [EliteAuth install guide](docs/private-backend-install.md).

Copy `.env.example` to `.env` and review the local settings. Once the backend package is attached, run:

```sh
npm run dev:all
```

The launcher prepares both maps and starts the client on port 5173, auth on 3001, World at War on 3002, and Europe at War on 3003. Open `http://127.0.0.1:5173/login.html` to sign in or register. [Development and QA](docs/development.md)

## Play

- Click an army to select it. Shift-click owned armies to add or remove them.
- Use Move or Attack, then left-click the map. Shift-click while targeting to queue orders. Right-drag pans the map while an order is armed.
- Use Delay to wait or synchronize arrival in real time. Open the province's Train or Build workshop to manage its queues.
- The client falls back to Canvas 2D when WebGPU is unavailable. Use `/?renderer=canvas2d` after signing in to choose it explicitly. [Full controls](docs/client/README.md#controls)

## Build and verify

| Command | Purpose |
|---|---|
| `npm run build` | Generate both worlds and build the public frontend |
| `npm run build:frontend` | Build the frontend with existing generated maps |
| `npm run build:backend` | Check the backend workspaces and root TypeScript with EliteAuth attached |
| `npm run check` | Run workspace checks, lint, dependency-boundary checks, and Vitest with both maps and the private backend installed |
| `npx vitest run <test-file>` | Run a focused test without regenerating the maps |

## Handbook

- [Documentation index](docs/README.md)
- [Repository architecture](docs/architecture.md)
- [Game design](docs/game-design/README.md)
- [Deployment](docs/deployment.md)
- [Credits](CREDITS.md)
