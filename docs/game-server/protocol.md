# Gameplay protocol v10

## Authentication

The game server accepts WebSocket upgrades at `/v2/game` from the configured browser origin. Open the socket and send `authenticate` with protocol version 11 and a fresh ticket from the auth service. The game checks the campaign scope, ticket expiry, replay store, active account session, and authoritative seat. Successful authentication sends `hello` with capabilities and the world descriptor, then a filtered `baseline` and debug state. [Auth server](../auth-server/README.md)

## Commands

Send a `command` envelope with a unique `commandId` and payload. The connection supplies country identity. The server validates current ownership, diplomacy, visibility, and command-specific rules. Successful commands publish their effects before their `commandAck`, which carries the applied revision. Duplicate command IDs return the cached acknowledgement for that account. The client presents pending intent until it receives the applicable revision.

- Move and attack can set `enqueue: true`. The server validates additions before appending, and revalidates the target and route when an order starts. An order that goes stale can stop the queue. A neutral-route order can request explicit war confirmation.
- `delayArmies` accepts army IDs paired with active order serials and a schedule. An `offset` supplies `waitMs`, an `arrival` supplies `arrivalEpochMs`, and `resume` clears an active wait. Group estimates share one authoritative time. Private wait and travel data are projected only to the owner.
- `cancelProvinceOrder` identifies the province, training or construction queue, and order ID. The ID guards against acting on an order that already finished or moved.
- `marketPlaceOrder` supplies a side, resource, amount, and price in hundredths of a fund. `marketFillOrder` takes an order ID and amount. `marketCancelOrder` takes an order ID. The projection lists public offers with fillable quantities and includes the viewer's fills in `marketSummary`.
- `proposeTreaty` supplies a target, optional name, minimum duration in real days, and separate `from` and `to` articles. An optional `amendId` counteroffers an incoming pending treaty. `respondTreaty` accepts, rejects, withdraws, or cancels by ID. The two parties receive their treaty history. Public diplomatic colors and effective relations use the corresponding projected relationship data.

The complete command list and validation rules are in [the client message schema](../../packages/protocol/src/client-messages.ts).

## Baselines, deltas, and reconnects

A delta names its `fromRevision` and `revision`. The client applies changes only from its installed revision. A revision mismatch or an acknowledgement timeout can trigger one resync request. The client gives the resync five seconds, then reconnects if needed. Reconnection obtains a fresh ticket and current baseline. A different world identity requires a new campaign launch.

Nested messages validate concrete projections, catalogs, timeline, routes, market entries, treaties, and events. Events have monotonic IDs and carry the applicable ownership and location fields. The publisher keeps bounded per-country event backlogs, and the client deduplicates delivered IDs. [Server message schema](../../packages/protocol/src/server-schema.ts)

## Connection limits

The gateway caps WebSocket message size at 32 KiB. It applies per-socket inbound and resync limits and caps concurrent connections per account. Persistent send backpressure closes the socket with code 1013. Debug operations require the deployment gate and the authenticated account entitlement. [Configuration and operations](operations.md)
