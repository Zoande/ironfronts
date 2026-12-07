# Validation and Troubleshooting

## Validation commands

Game-server workspace type check:

```sh
npm run check --workspace @ironfronts/game-server
```

Shared protocol and game-core checks:

```sh
npm run check --workspace @ironfronts/protocol
npm run check --workspace @ironfronts/game-core
```

Repository-wide validation with the private backend attached:

```sh
npm run build:world
npm run build:europe
npm run check
```

The root check includes workspace and root TypeScript, script linting, architecture checks, and Vitest. Use `npx vitest run <test-file>` for focused checks. [Development and QA](../development.md#test-layout)

Server-focused coverage currently lives in:

- `tests/server/game-runtime.test.ts`: seats, lobby, projections, delta behavior, snapshot save/restore.
- `tests/server/ticket-protocol.test.ts`: ticket signing/verification, nonce replay, and v10 command and event schemas.
- `tests/server/publisher-delivery.test.ts` and `gateway-backpressure.test.ts`: event-only publication, retry identity, and overload handling.
- `tests/client/game-connection-lifecycle.test.ts`: baseline timeout, malformed messages, reconnect, resync, and cleanup.
- `tests/client/game-clock.test.ts`: shared server timing and clock constants.
- `tests/game/timeline-balance.test.ts`: continuous fixed-step combat duration and timestep stability.
- `tests/game/state-invariants.test.ts` and `tests/client/world-integrity.test.ts`: schema defaults, invalid references, and world artifact identity.
- `tests/game/*` covers authoritative rules including the order queue, movement delays, market, treaties, and construction.
- `tests/integration/live-multiplayer-sessions.test.ts` covers real auth and two-player WebSocket sessions with temporary persistence.
- `tests/architecture/architecture.test.ts`: dependency and ownership boundaries.

## Important invariants

When changing the server, preserve these properties:

- The authenticated seat supplies command country identity.
- Every army/province mutation passes an authoritative ownership check.
- `GameState` remains JSON-serializable plain data.
- A player projection never contains another country's private economy, queues, orders, hidden armies, or private movement waits.
- Projection deltas are calculated from the exact last projection stored for that connection.
- Save operations remain serialized and use same-directory atomic rename.
- World/save compatibility is checked before restore.
- Simulation systems retain deterministic ordering.
- All due close-combat damage is computed before any due damage is applied.
- Peaceful opposition starts no battle or war. Eligible friendly armies can merge through the normal arrival rules.
- Order confirmation and all required war declarations commit atomically.
- A split either creates and routes the complete detachment or changes nothing.

## Common startup failures

### Secret required in production

Symptom: startup throws that `TICKET_SECRET` or `INTERNAL_SERVICE_SECRET` must be a non-placeholder secret of at least 32 bytes.

Cause: `NODE_ENV=production` with an absent, blank, fallback, example, or short secret.

Resolution: configure independent shared secrets. Ensure ticket issuer/caller configuration matches.

### Missing world file

Symptom: `ENOENT` for `world.json`, a sidecar, or binary field.

Cause: wrong working directory/`WORLD_DIRECTORY`, or incomplete world deployment.

Resolution: generate or deploy the whole package, then use an absolute `WORLD_DIRECTORY` when process working directory is uncertain.

### Incompatible save preserved

Symptom: startup stops with `SaveCompatibilityError`; the existing save stays at `GAME_DATA_PATH`.

Cause: an unsupported envelope/runtime version, game/world mismatch, malformed saved data, or failed runtime validation.

Resolution: retain a backup and deploy the matching server/world version or repair the underlying issue. Recognized pre-adjacency world hashes have a narrowly scoped, explicitly backed-up migration via `GAME_ALLOW_LEGACY_WORLD_HASH=true`; follow [the migration procedure](operations.md#state-format-and-compatibility). The server never resets a saved campaign because restoration failed.

### Persisted country assignments are invalid

Symptom: the server preserves a readable snapshot and stops during restore.

Cause: duplicate country claims, empty account IDs, country IDs absent from restored state, or another invalid runtime reference.

Resolution: restore a known-good snapshot. Treat manual JSON repair as a last resort and preserve the original.

### Address already in use

Symptom: listen error on port 3002 (or configured port).

Cause: another process owns the port.

Resolution: stop the stale process or set a different `GAME_PORT`, then update the trusted caller/proxy.

## Common connection failures

### Upgrade returns 403

Check both the exact path `/v2/game` and the exact `Origin` versus `CLIENT_ORIGIN`. Scheme, host, port, and trailing form matter.

### Authentication required / socket closes 4401

The connection did not authenticate within five seconds. Obtain a fresh ticket and send `authenticate` immediately after open.

### Invalid ticket, expired ticket, or reused ticket

Check the shared secret, campaign audience, protocol v18, expiry, live auth session, and authoritative seat. Obtain a fresh ticket on every attempt. The persistent replay store also rejects reuse after restart. Check `AUTH_INTERNAL_ORIGIN` if the authority probe fails.

### Client replica revision gap

Send `{ "type": "resync", "afterRevision": <local revision> }` and replace the replica with the returned baseline. Do not try to apply a delta whose `fromRevision` differs.

### Command asks for war declaration

Use `requiredWarCountryIds` from the rejection to show confirmation, then resubmit with those IDs in `confirmedWarCountryIds`. Do not assume the second attempt must succeed: ownership/routes are revalidated and the required list can change.

## Runtime diagnostics

Useful read-only checks:

- `GET /health` for listener/runtime liveness and current transport revision.
- `GET /internal/v2/lobby?accountId=...` with service credentials for seat/liveness state.
- A fresh authenticated baseline for the exact per-country authoritative projection.
- Structured startup compatibility errors, save failures, and explicit migration backup paths.
- File timestamps/sizes for `game.json`, `.tmp`, and adjacent `.migration-backup-*` files; retain older incompatible-save backups for recovery.

If simulation appears frozen while health responds, compare `simulationTick` across two baselines/deltas. The civil clock can continue to display interpolated wall time independently and is not proof that simulation ticks are executing.

## Adding or changing a command

1. Define and validate its client payload in `packages/protocol/src/client-messages.ts`. The package entrypoint re-exports it.
2. Define the country-stamped domain command in `src/game/commands/types.ts`.
3. Put complex validation/mutation in a focused `src/game/commands/*` module.
4. Add only ownership gating/dispatch to `src/game/commands.ts`.
5. Adapt the protocol payload in `GameRuntime.command` without accepting client country identity.
6. Project any required authoritative result without leaking unrelated state.
7. Update [Protocol v18](protocol.md), relevant simulation documentation, and focused coverage.

## Adding a simulation system

Keep its state plain, make the tick ordering explicit in `GameSession`, and decide deliberately:

- which clock drives it;
- how it persists/restarts;
- what is private/public/contact-visible;
- whether it emits durable state, transient events, or both;
- how commands are validated atomically;
- which deterministic tie-breakers it uses;
- what happens when ownership or diplomacy changes mid-action.
