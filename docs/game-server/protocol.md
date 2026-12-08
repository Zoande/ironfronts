# Gameplay protocol v23

## Authentication

The game server accepts WebSocket upgrades at `/v2/game` from the configured browser origin. Open the socket and send `authenticate` with protocol version 23 and a fresh ticket from the auth service. The game checks the campaign scope, ticket expiry, replay store, active account session, and authoritative seat. Successful authentication sends `hello` with capabilities and the world descriptor, then a filtered `baseline` and debug state. Deploy the matching v23 client, auth and game services together. Older clients must reload. [Auth server](../auth-server/README.md)

Province output and completed building counts are public. Building types, levels, and queue progress are projected for owned provinces or when the province center is inside the inner vision range of a friendly or vision-sharing army. Those records are removed from the replica when reconnaissance is lost. Province orders, stockpiles, and rally points remain private to the controlling player. A partial army contact reports the count of distinct detectable troop families. Concealed groups outside the viewer's reveal capabilities do not contribute to that count.


## Commands

Send a `command` envelope with a unique `commandId` and payload. The connection supplies country identity. The server validates current ownership, diplomacy, visibility, and command-specific rules. Successful applied commands publish their effects before their `commandAck`, which carries the applied revision. Intermediate delay-part receipts explicitly carry no applied revision. Duplicate command IDs return the cached acknowledgement for that account. The client presents pending intent until it receives the applicable revision.

- Move and attack can set `enqueue: true`. The server validates additions before appending, and revalidates the target and route when an order starts. An order that goes stale can stop the queue. A neutral-route order can request explicit war confirmation.
- `delayArmies` accepts up to 32 army IDs paired with active order serials and a schedule. An `offset` supplies `waitMs`, an `arrival` supplies `arrivalEpochMs`, and `resume` clears an active wait. Larger selections use the staging contract below, so all selected armies share one authoritative scheduling time. Private wait and travel data are projected only to the owner.
- `cancelProvinceOrder` identifies the province, training or construction queue, and order ID. The ID guards against acting on an order that already finished or moved.
- `research` starts the next project in a named branch. The owning player's projection uses level 0 for an unresearched branch and includes active Level I projects.
- `marketPlaceOrder` supplies a side, resource, amount, and price in hundredths of a fund. `marketFillOrder` takes an order ID and amount. `marketCancelOrder` takes an order ID. The projection lists public offers with fillable quantities and includes the viewer's fills in `marketSummary`.
- `proposeTreaty` supplies a target, optional name, an agreed duration in real days, and separate `from` and `to` articles. An optional `amendId` counteroffers an incoming pending treaty. `respondTreaty` accepts, rejects, withdraws, or cancels by ID. Either signatory can cancel an active treaty at any time. The two parties receive their treaty history. Public diplomatic colors and effective relations use the corresponding projected relationship data.

The complete command list and validation rules are in [the client message schema](../../packages/protocol/src/client-messages.ts).

## Large delay selections

The `staged-army-delays` capability is required before a client submits a large selection. Keep the requested schedule unchanged and attach `batch: { id, index, total }` to each `delayArmies` payload. The selection ID is unique to this attempt, indices start at zero and arrive consecutively, and every part has the same schedule and part count. Each part still has its own unique `commandId` and at most 32 armies.

The server stages one selection per connection, up to 10,000 distinct army IDs and 313 parts. A selection expires 60 seconds after its first part. Starting a new selection replaces an older incomplete selection. Repeated armies, repeated/out-of-order parts, inconsistent schedules/counts, expired selections and oversized totals are rejected. No army changes during staging.

| Acknowledgement | Meaning |
|---|---|
| `ok: true`, `delayBatch: { id, status: 'staged' }` | Part received. No `appliedRevision` or `armyResults`; no publication or save. |
| `delayBatch: { id, status: 'complete' }` | Selection finished or was rejected. `ok`, `reason`, and final per-army outcomes describe acceptance. A successful authoritative application carries `appliedRevision`. |

On the final part, the server revalidates the whole assembled selection's ownership, active order serials, routes, timing and waiting limits, then calls the normal delay rule once. An offset is resolved from that one current authoritative time; an exact arrival is never silently shifted. Eligible armies may be scheduled while changed/ineligible armies are reported as skipped, matching small-selection semantics. The final `armyResults` contains the outcome of every requested army. Intermediate receipts are never counted as applied orders.

`{ type: 'cancelArmyDelayBatch', batchId }` discards a matching incomplete selection. Disconnect and expiry also discard staged data. Cancellation cannot undo an already completed application. The client cancels its unsent parts on dismissal/abort, sends the explicit cancellation control, and reports a lost acknowledgement as an uncertain outcome. It never silently replays the selection after reconnect.

## Baselines, deltas, and reconnects

A delta names its `fromRevision` and `revision`. The client applies changes only from its installed revision. A revision mismatch or an acknowledgement timeout can trigger one resync request. The client gives the resync five seconds, then reconnects if needed. Reconnection obtains a fresh ticket and current baseline. A different world identity requires a new campaign launch.

Temporary outages reconnect after one second, then use jittered exponential backoff capped at thirty seconds and honor the auth service's `Retry-After` header (up to five minutes). Descriptor requests time out after ten seconds and are cancelled when the campaign closes. Authentication failures and other permanent HTTP client errors stop automatic retries and show the player how to sign in or rejoin; HTTP 408 and 429 remain retryable. There is no session-refresh endpoint in the current fixed-lifetime authentication model.

An explicit session revocation closes the socket with code 4401. Temporary session-authority failures retain an already authenticated connection only within the existing twelve-second confirmation grace period, then close with the reconnectable code 1013. A new ticket always requires a positive authority response. Protocol or policy close codes 1002/1008 stop automatic reconnection after an established session. No pending gameplay commands are silently replayed.

Nested messages validate concrete projections, catalogs, timeline, routes, market entries, treaties, and events. Events have monotonic IDs and carry the applicable ownership and location fields. The publisher keeps bounded per-country event backlogs, and the client deduplicates delivered IDs. [Server message schema](../../packages/protocol/src/server-schema.ts)

Country projections describe current territory. Commanders keep their assigned seats and diplomatic and market access after losing their last province.

## Connection limits

The gateway caps WebSocket message size at 32 KiB. It allows 240 inbound messages per socket per ten-second window, applies separate resync limits, and caps concurrent connections per account. The browser shares one FIFO between gameplay commands, sends at 75 ms intervals, limits queued work to 10,000 commands, and starts acknowledgement deadlines only on transmission. Browser diagnostics are bounded to two uploads per second so a large selection does not exhaust the inbound allowance. Persistent send backpressure closes the socket with code 1013. Debug operations require the deployment gate and the authenticated account entitlement. [Configuration and operations](operations.md)

Speed and debug-access messages are sent on admission and when those values change. Inspector health diagnostics are sent only to connections with debug access. Track-speed controls also update from authoritative state deltas, so another inspector's change remains visible without repeated unchanged control messages.

Shutdown stops accepting upgrades, ticket admissions, and gameplay messages before the final save. Connections first receive a normal 1001 close; any peer still waiting to acknowledge the close can be terminated after durable shutdown work completes.
