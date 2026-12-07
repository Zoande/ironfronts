# Game Server

This directory documents the authoritative Ironfronts game server as implemented by `apps/game-server`, `packages/game-core`, and the game-facing part of `packages/protocol`.

The server runs the configured campaign profile. World at War is the default; Europe can be selected with `MAP_KIND=europe`. It owns the simulation, country seats, command validation, fog-of-war projections, game state persistence, and the HTTP/WebSocket interfaces used to enter and play. The browser is a replica and presentation layer; it is never authoritative.

This documentation intentionally does not cover account/session management, browser implementation, or how the world package is generated. It does cover the server's use and validation of the generated world package because that is part of starting and preserving a game.

## Documentation map

- [Architecture](architecture.md): process boundaries, source layout, ownership, data flow, and extension points.
- [Configuration and operations](operations.md): environment, startup, health, logs, deployment, shutdown, and recovery.
- [Protocol v10](protocol.md): gameplay WebSocket, commands, messages, revisions, delivery, and errors.
- [Authoritative simulation](simulation.md): tick order, movement, combat, retreat, artillery, economy, production, construction, research, capture, AI, and fog of war.
- [Validation and troubleshooting](validation.md): checks, useful diagnostics, failure modes, and invariants.

## Quick start

Install and attach EliteAuth, then run `npm run game:dev` from the repository root. The command builds the World package before starting its watcher. Run `npm run game:europe:dev` for Europe. [Private backend install](../private-backend-install.md)

The default process listens on `127.0.0.1:3002`, loads World at War from `.mapmaker/campaigns/world`, and stores its game in a package-specific file in `data`. In production, set both secrets and place a reverse proxy or trusted service in front of the loopback-only listener. See [Configuration and operations](operations.md).

## Stable contracts

- Gameplay protocol version: `10`
- World at War uses campaign ID `world-at-war-2` and ruleset `world-at-war@4`.
- Europe at War uses campaign ID `europe-at-war-1` and ruleset `europe-at-war@1`.
- Save envelope format and runtime snapshot version: `2`; contained game state version: `4`
- Default live campaign speed is 50 simulation seconds per real second.
- Authoritative simulation scheduler cadence: 10 pumps per real second
- Day and night cycle: real wall-clock time in the server's timezone by default
- Projection publish cadence: up to 4 updates per real second
- Combat: continuous damage integrated over authoritative simulation steps

Changing a wire shape belongs in `packages/protocol`. Changing authoritative rules belongs in `packages/game-core` / `src/game`. The server process should coordinate those modules rather than duplicate their rules.

Save format, compatibility checks, atomic snapshots, and restore behavior are documented in [Configuration, operations, and persistence](operations.md#state-format-and-compatibility).

## Persistent army order queues

Shift-click move and attack orders are stored on the authoritative army, up to 32
pending orders. They survive browser reloads, disconnects and server save/restore.
The simulation starts the next order when the army becomes idle. Intermediate
waypoints do not merge the ordered stack into friendly troops and discard its queue.
A successful direct move, attack, stop, retreat or split replaces the queue;
a rejected command leaves it intact.

The server revalidates each leg when it starts. An invalid addition leaves existing orders intact. A lost target, blocked route, or
required new war stops the queue when that order reaches the front and exposes the reason in the army activity line.
Queued orders never silently declare a new war.

The selected army shows its pending count and dashed arrows to queued destinations.
These indicate intent; the solid active route is the authoritative legal road path.
Hidden enemy positions are never used to draw queued target arrows. Queue support
is negotiated in the handshake so a new client cannot turn an enqueued command
into an immediate replacement on an older server.

The active order may also carry a persisted real-time wait. A group schedule uses one authoritative instant and each army's current travel time. [Army orders](../game-design/army-orders.md)
