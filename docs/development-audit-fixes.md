# Development audit fixes

This change addresses audit findings IF-01 through IF-28, except IF-12, which was deliberately excluded. It adds no workflow triggers for commits to `development`. The gameplay changes are limited to the requested merge rules, modest AI improvements, fair information, storage minimum and removal of phase gates.

## Requested gameplay rules

- **Merging:** different stances still allow a merge. The largest original army, measured by surviving unit count, supplies the resulting stance. A player-entered name beats an automatic name; among custom names the oldest naming timestamp wins. Name history survives later merges and saves. Equal-size or equal-age choices use stable army IDs. Old saves have no historical rename dates, so recognizable automatic names are classified and other names are preserved as older custom names with deterministic ties. See [formation merging](game-design/formation-merging.md).
- **Easy AI:** ordinary recruitment still orders at most one unit per country per economic pass. It distributes work among facilities and accounts for the upkeep of queued troops. Specialized air recruitment has small planning budgets, and an unproductive AI patrol can return after ten quiet minutes. These changes do not give the AI human-level planning or larger recruiting throughput.
- **Fair information:** hidden enemies are absent from AI planning. Unidentified contacts reveal only the same owner and position available to a player. Strength estimates use visible troop roles and damage; a contact gets a fixed uncertain estimate rather than its hidden army size.
- **Storage:** funds, manpower, food, stone, metal and oil each have capacity `max(50,000, domestic hourly income × 78 × Resources speed)`. The world average has no influence. Warheads retain their separate inventory rule.
- **Research:** each branch progresses to its next level after the previous one, with the existing costs, research duration and research-slot limit. Country phase, buildings and campaign age do not block research. Country phase no longer blocks construction or unit training either; their normal research, location and production-facility requirements remain. Legacy phase metadata stays readable in old saves. No campaign-ending or victory mechanic is introduced.

## Full audit coverage

| Finding | What changed |
| --- | --- |
| IF-01 — Landing saves | A convoy's planned road destination is validated from its landing node. Valid sailing, unloading and onward-movement saves restore. If any save cannot be restored, startup preserves it and fails clearly rather than replacing the campaign. |
| IF-02 — Mixed formations | The army presenter places every model family in a formation, including legal combinations with more than eight families. These formations no longer crash the map. |
| IF-03 — Right of Way | An ordinary movement order uses granted passage without demanding war. Explicit attacks still require the usual authorization. |
| IF-04 — Territorial AI deals | AI valuations consider the provinces actually exchanged: public geography and population, known output and facilities, national cores and access. Capitals and the last remaining territory receive protection against cheap giveaways. |
| IF-05 — Unpaid supply | Connected forces can no longer refill to full readiness while none of their upkeep is paid. Supported reserves follow actual payments across the full supply interval for resources those troops consume. The payment ledger survives saves; decline stays gradual and the existing effectiveness tiers remain. |
| IF-06 — Naval scan cost | Naval contact checks use nearby candidates and bypass contact scanning when no naval forces exist. Existing combat decisions remain in place. |
| IF-07 — Missing armies on large maps | CPU and GPU buffers grow with the presented army/model count. The former 1,024-marker and 4,096-model ceilings no longer hide ordinary armies, and range rings do not take their slots. Picking retains the full presented army list. |
| IF-08 — Treaty growth | Duplicate offers are rejected, pending offers have per-pair/per-country/campaign limits and expire, and resolved history is compacted. The latest betrayal for each directed pair survives compaction; record IDs remain monotonic. |
| IF-09 — Proxy rate limits | Explicitly trusted proxy addresses allow rate limits to distinguish real client addresses. Forwarding headers from untrusted peers are ignored. |
| IF-10 — Malformed upgrades | Invalid WebSocket upgrade URLs are handled as rejected requests instead of uncaught exceptions that terminate the process. |
| IF-11 — Partial lobby outages | Each campaign loads independently. A healthy theater can be entered while the other loads or fails; unavailable theaters show a retry control. Both failing leaves the menu usable, with no duplicate menu listeners on retry. |
| IF-12 — Development QA workflows | Excluded as requested. No workflow files or triggers are added or changed. |
| IF-13 — Overlap selection | Repeated clicks cycle through every overlapping army in a stable order, including when rendering moves the selected army to the front of the picker list. A lone selected army can still yield to the province underneath. |
| IF-14 — Pending aircraft orders | The owner sees missions waiting for refueling and queued ground orders. The activity panel explains the pending action and enables Stop. Foreign players do not receive private pending orders. |
| IF-15 — Shift orders for patrols | Queued orders stay behind an active patrol, refueling or pending air operation rather than immediately replacing it because the surface status happens to be idle. |
| IF-16 — Artillery Stop | Stop clears the manual artillery target. Normal automatic targeting remains available afterward. |
| IF-17 — Merge intent | Merged stance and name follow the requested largest-army and oldest-custom-name rules independently of which army ID survives. Multi-way merges compare original sizes before absorption. |
| IF-18 — False garrisons | An offshore fleet or embarked force with an old land-node reference no longer counts as a city's land garrison. Defenders must physically occupy that land node. |
| IF-19 — Neutral landings | A neutral port can participate in landing planning and request the normal war confirmation. Peace restrictions still apply. Disconnected friendly ports cannot consume the entire neutral-port search budget. |
| IF-20 — Trust after exchanges | One-time exchanges become Completed, so a gift does not create permanent active-treaty trust. A previous betrayal keeps its penalty even when another agreement remains active. |
| IF-21 — Treaty storage settlement | Resource exchanges are validated against the capacity after all promised territorial transfers. A payment that will not fit is rejected before live balances, province ownership or queues change. |
| IF-22 — Large army selections | A bounded, paced client command queue keeps large selections below the connection's abuse limit. ACK timers begin when commands are sent. Unsent work is cancelled on abort/disconnect, and automatic removal of a merged/lost army does not cancel the other armies' orders. Large Delay selections arrive in bounded messages and are scheduled together at the server, so every army uses one authoritative schedule. Cancelling the dialog stops remaining unsent work. Each army's result is reported. |
| IF-23 — Rejected baselines | A connection's saved projection/revision advances only after the baseline is accepted for sending. A refused baseline is retried before later deltas can depend on it. |
| IF-24 — Aircraft statistics | Protocol validation retains aircraft attack and defense statistics in baselines and updates while respecting visibility restrictions. |
| IF-25 — Power comparison | Public and personal Power use the same currently controlled-territory definition, so occupation does not make the figures disagree. |
| IF-26 — World identity | Authoritative adjacency is included in world identity and required artifact checks. Changes to movement connections can no longer retain the same aggregate world hash. |
| IF-27 — Production secrets | Production services reject blank, placeholder and undersized shared secrets before listening. Development-only defaults remain available for local work. |
| IF-28 — Old or incompatible saves | Unsupported save formats, wrong worlds and invalid runtime snapshots produce a clear compatibility error and preserve the original file. A recognized previous world hash has an explicit, backed-up migration path. |

## Deployment and compatibility

Deploy the matching frontend, auth service and game services together for protocol 18. Older clients must reload before connecting; large delay batches must never be interpreted by an older server as independent scheduling requests.

The new adjacency check changes the aggregate world identity even when the map looks the same. Existing saves made with a recognized earlier hash need a deliberate one-time migration: verify the deployed map and adjacency files, then use `GAME_ALLOW_LEGACY_WORLD_HASH=true`. The server validates restoration and creates a recoverable backup before writing the updated identity. Unrecognized or invalid saves still stop startup; they are never permission to start a fresh campaign. Remove the flag after the successful migration. See [game operations](game-server/operations.md).

Deployments behind a reverse proxy should configure `AUTH_TRUSTED_PROXY_ADDRESSES` with the exact trusted proxy IPs and ensure the proxy appends its observed peer address. Configure independent production ticket and internal-service secrets of at least 32 bytes. See [deployment](deployment.md).

## Validation approach

Regression coverage exercises actual commands and restores, three-way merge permutations, pending-air privacy, full-capacity rendering uploads and picking, partial lobby loading/retry, fair AI observations, treaty settlement and limits, paced group commands, failed baseline delivery, malformed upgrade requests and save compatibility. The frontend build, shared checks and portable tests are run locally; no development-push QA workflow is introduced.

Hardware GPU drawing, real browser interaction and the private EliteAuth test suites require their respective runtime/dependency. Shader compilation can be checked separately through Dawn’s null backend. The pull request records the exact checks completed and any environment limits.
