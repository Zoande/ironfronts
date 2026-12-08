# Performance and reliability investigation — 8 December 2026

## Scope and evidence

This investigation correlates the supplied `diagnostics.tar.gz` with the production and upcoming-release code. The archive contains 63,959 valid JSON records: 9,387 authentication records, 52,866 Europe records, and 1,706 World records. Its overall window is **16:51:24–18:02:24 UTC** (17:51:24–19:02:24 in Amsterdam). Europe ends at 18:00:02 UTC.

The source revisions examined were:

| Revision | Role |
| --- | --- |
| [`dd20011`](https://github.com/Zoande/ironfronts/commit/dd20011ec1f41afa85fc415f745fe0b09d9f59c8) | `main`, reported as the currently running code |
| [`4f9d4b1`](https://github.com/Zoande/ironfronts/commit/4f9d4b1895e17b9bc9eaccc9baa32ee89a61a99c) | `development`, the next release base |
| [`6bea30c8`](https://github.com/Zoande/ironfronts/commit/6bea30c8dbc85a0e6a66d49bdb9219e9414a558e) | Integration of the four production-only commits into the development-based fix branch |

The archive does not record a build SHA, so the exact deployed revision cannot be independently established from the logs. The supplied branch information and matching instrumentation are the basis for the comparison. The raw archive, account identifiers, browser input coordinates, and campaign state have **not** been committed to the repository.

Log percentiles below use linear interpolation over the available samples. They describe retained records, not all operations during the incident; the logging system explicitly lost records under pressure. The separate benchmark uses the measured sample order statistics defined in its harness.

## Findings confirmed by logs and source

### 1. Save requests accumulated behind a serialized writer

| Recorded save duration | Europe | World |
| --- | ---: | ---: |
| Samples | 873 | 842 |
| Median | 832.79 ms | 160.95 ms |
| P95 | 99,288.66 ms | 272.11 ms |
| Maximum | 146,759.52 ms | 3,002.03 ms |

In production, [`saveGame`](../apps/game-server/src/main.ts) starts its timer before taking the runtime snapshot and awaiting [`GamePersistence.save`](../apps/game-server/src/persistence.ts). `GamePersistence` already serializes physical writes and uses a same-directory temporary file followed by rename. It serializes every requested snapshot immediately and retains that string until earlier writes finish.

Periodic saves, commands, and other mutations can request additional saves while previous requests remain pending. The recorded duration therefore combines **snapshot creation, JSON serialization, queue wait, and filesystem completion**. The diagnosis is an unbounded queue of save requests and retained snapshots; the logs do not establish that one physical write spent 146 seconds in the filesystem.

Reconstructing overlapping request intervals suggests up to 42 outstanding requests, **not 42 simultaneous physical writes**. Saved tick values never decrease in recorded completion order. There is no demonstrated save corruption or older-write-overwrites-newer-write race in this capture.

The appropriate correction is to bound work before snapshot creation: one active save and a coalesced request for the latest state. An operation that must wait for durable progress must resolve only after a snapshot containing its mutation is persisted. Ordinary background autosaves can share pending work. Timings need to separate queue delay from capture, serialization, and write duration.

[`SaveCoordinator`](../apps/game-server/src/save-coordinator.ts) implements that bound in this branch and yields before taking the next snapshot so command acknowledgements and ready I/O can run. Requests made during an active write wait for a subsequent snapshot. The lower-level writer flushes temporary-file contents before rename and retains failures, including serialization failures, for `flush()` callers. This improves file-content durability, but does not claim that rename is power-loss-proof without a parent-directory fsync.

### 2. Publishing repeats expensive work for each connected viewer

Europe's health samples show a median publication time of 204.19 ms and P95 of 349.38 ms. There are also 2,882 `slow_projection_publish` warnings, with a maximum of 547.07 ms. The two statistics describe different populations: the health samples retain the most recent publication; warning records retain publications above the threshold.

| Sampled connected clients | Samples | Median publication | Median health-timer lateness |
| --- | ---: | ---: | ---: |
| 2 | 313 | 165.10 ms | 25.73 ms |
| 3 | 242 | 250.28 ms | 156.22 ms |
| 4 | 42 | 352.02 ms | 347.57 ms |

The scheduled publication interval is 250 ms. By three viewers, the observed median publication occupies that entire interval. This is a material scalability problem even though the archive is not a controlled capacity benchmark.

The source builds each country's public rankings, territory/economic summaries, diplomacy assessments, and viewer projection repeatedly. Some country-level calculations themselves rescan armies or provinces. Close reconnaissance also compares province centers against vision sources. Successful commands request publication as part of the command path, magnifying the cost when several commands arrive together.

The optimizations in this branch share public work **within one synchronous publication**, aggregate country power in one pass, and share a spatial index of armies for reconnaissance. Viewer-specific armies, orders, stockpiles, and concealed information remain filtered separately. A publication-scoped cache is deliberate: the state mutates in place, and commands can change it without advancing the simulation tick. A persistent cache keyed only by state identity or tick would return stale information.

### 3. Diagnostics amplify callback and storage pressure

Production's shared [`DiagnosticLog`](../apps/server/diagnostic-log.ts) already limited its pending strings to 2 MB, but issued a separate `appendFile` operation for every accepted record. Each append opens, writes, and closes the file. The next record waits for that operation. This requires many filesystem callback turns while the game loop is also busy publishing.

Before integrating production changes, `development` had an older logger with an unbounded promise chain and repeated directory work. The production integration therefore matters independently of the subsequent performance changes.

The Europe archive contains **19,001 reported dropped records**, across 1,004 drop reports, from 17:09:19 to 17:35:11 UTC. Source inspection confirms `droppedLogRecords` is incremental: the counter is reset when an accepted record reports it. Summing these values is valid, but terminal drops could previously remain unreported if no later event was accepted.

The replacement logger:

- Batches queued records into append operations of approximately 64 KiB, preserving record order and complete JSON lines.
- Keeps the 2 MB queue bound, including in-flight data, independently of the 50 MB current/previous segment limits.
- Reserves the final quarter of queue capacity for warnings, errors, server health, completed saves, and lifecycle events. Routine telemetry cannot consume that reserve.
- Reports cumulative queue/drop statistics and writes a final drop summary on flush.
- Releases queued strings and disables a broken optional destination after one redacted error.
- Prevents serialization errors in optional diagnostic fields from interrupting gameplay.
- Retains sanitized nested error codes such as `ECONNREFUSED` when a `fetch` failure wraps them in a `TypeError`.

Priority capacity is finite. Critical records can still be lost if critical traffic alone exhausts the queue. The counters make that failure visible; there is no claim of an unbounded guaranteed-delivery log.

### 4. Authentication failures need distinct retry behavior

The archive records 427 `POST /v2/game/connect` responses: 18 successes, 332 unauthorized responses, and 77 bad-request responses. The 77 bad requests coincide with 77 `TypeError` failure records. Most occur during unavailable/startup periods. This is a request count that includes retries, not a distinct-player failure rate.

The previous general catch path maps unexpected upstream failures to a client 400 response. The connection client retries repeatedly, including situations that require authentication or a different campaign decision. The branch separates invalid input, unauthenticated/forbidden sessions, campaign conflicts, temporary service unavailability, and upstream timeout, then applies retry/backoff behavior appropriate to each class.

Production's EliteAuth watcher fix is also preserved. A revoked session must be closed, while an indeterminate dependency outage must not be mistaken for a confirmed revocation.

HTTP validation also distinguishes malformed JSON, non-object internal request bodies, and oversized requests from a server failure. A real HTTP regression verifies that exceeding the body limit returns 413 rather than destroying the socket before a response can be delivered. Unexpected persistence errors retain a sanitized diagnostic code while their internal paths and messages stay out of public responses.

### 5. Commander XP was already idempotent

All 255 recorded authentication-side XP requests returned 200, but nine Europe sync attempts reported failure. Those failures occur near slow requests of approximately three seconds or more, consistent with the sender's three-second timeout. There are no shared request IDs to prove each individual pairing.

[`CommanderProfiles.syncCampaignXp`](../apps/auth-server/src/commander-profiles.ts) already credits only the increase above the persisted absolute total for each account/campaign pair, in one SQLite transaction. Retrying an ambiguous timeout does **not** inherently duplicate XP. The initial log-only analysis raised this as a possibility; the code inspection resolves it.

The relevant improvements are to retain/coalesce the highest durable pending totals, retry them with bounded backoff, report timeout/status context, and avoid sending totals before their campaign save completes. The campaign file remains the durable recovery source after a restart.

### 6. Production save compatibility fixes must survive the branch integration

Production commit `dd20011` clamps completed naval embark/disembark timers to zero and accepts finite negative legacy timers when loading saves. Without that change, a completed crossing saved by an older engine can prevent campaign startup.

The branch retains this fix alongside development's newer transport/navigation behavior. Regression tests cover negative timers in all three crossing phases, reject non-finite timer corruption, and exercise an oversized embark step followed by save/reload and successful landing with the original cargo intact.

### 7. Valid road movement could also prevent restoration

The generated-map investigation exposed a separate reproducible save-compatibility defect in development. Parallel roads can share the same graph endpoints. A valid exact destination or occupied road records its selected physical edge ID, but restoration looked up the shortest edge between the endpoints instead. A legal order on the other road could therefore fail validation on reload.

[`validateWorldState`](../src/game/state/state-invariants.ts) now checks the recorded edge, its actual endpoints, the occupied position, and the final path leg together. It still rejects unrelated edge IDs, mismatched endpoints, changing roads while already occupying an edge, and cached positions on another road. Exact road stops also had a floating-point boundary case: summing segment lengths with `sqrt` could exceed the authoritative `hypot` length by a few rounding steps. New snaps are clamped to the edge length; restoration normalizes only machine-precision endpoint noise and rejects a material overshoot.

[`projection-routes`](../apps/game-server/src/projection-routes.ts) now uses the selected physical edge when rendering the final exact-stop leg too, so both full route coordinates and compact road routes follow the order. The restoration/rounding suite contains ten focused regressions, with additional route-projection coverage. These are source/test-confirmed defects; the diagnostic archive does not contain the saved campaign needed to establish whether they caused any particular production startup failure.

## Corrections and limits to the initial log-only interpretation

| Initial concern | Source-supported conclusion |
| --- | --- |
| Many simultaneous disk writes | Physical saves were already serialized. Many queued save requests and retained snapshots are the problem. |
| XP retry could duplicate rewards | Existing transactional absolute-total synchronization is idempotent. Retry scheduling and visibility still needed work. |
| Missing health records prove a long server freeze | Other activity continues and log drops are explicit. The gaps prove incomplete telemetry, not a multi-minute stop. |
| `eventLoopDelayMilliseconds` is a full event-loop distribution | It measures lateness of a five-second health timer. It is not a `monitorEventLoopDelay` histogram or a CPU utilization metric. |
| High RSS proves a JavaScript leak | Peak RSS is about 953 MiB, but used heap falls from about 488 MiB to 113 MiB in five seconds. Retained work and allocator high-water behavior are plausible; no heap profile proves a leak. |
| Browser receipt timestamps establish network latency | Browser diagnostics can queue 100 events and drain at two per second; clock skew also exists. Local elapsed durations and correlation IDs are required. |
| A revision gap proves a client missed a delta | Missing diagnostic records can explain the gaps. No retained matching command result contradicts its acknowledgement. |
| World is a like-for-like healthy control | World has no authenticated players in the samples and a different campaign. It supports the publication hypothesis but does not isolate it experimentally. |
| Startup initialization repeats prove one specific crash | The file records repeated initialization without process identity or stderr. The exact startup failure cannot be reconstructed conclusively. |

The visible-browser samples are generally responsive (main-thread delay P95 about 11.5 ms). All seven browser-health warnings occur in hidden tabs. No renderer rewrite is justified by this archive. Recorded stockpiles and research also pass useful consistency checks, but they do not exercise shortages or every game-rule edge case.

## Validation and benchmark results

### Targeted diagnostics and restoration tests

- Diagnostic logger/context: 10 tests pass, including stalled filesystem pressure, FIFO batching, bounded rotation, final drop reporting, error isolation, and browser telemetry redaction.
- The batching regression writes 1,000 records in fewer than five append operations, compared with one append per record in the old writer. This is a deterministic I/O-operation reduction, not a production latency claim.
- State invariants/naval crossing: 25 tests pass, including seven added restoration regressions.
- Persistence fault-injection tests cover partial temporary writes, rename failure, cyclic/BigInt serialization failure, call ordering, retention of the previous valid save, and successful subsequent retries. Save coordinator tests exercise coalesced bursts, slow storage, pending callers, and shutdown/failure semantics.
- Internal HTTP input and shutdown tests cover malformed/null/non-object bodies, a real oversized-body response, preservation of claim conflicts, sanitized persistence failures, readiness during shutdown, and requests whose bodies finish after shutdown starts.
- Tests use temporary directories outside production campaign paths and contain no raw diagnostic identifiers.

### Portable real-service smoke test

[`server-reliability.test.ts`](../tests/integration/server-reliability.test.ts) launches the actual auth and game entrypoints as separate Node processes. It creates a small twelve-province world package, temporary SQLite database, diagnostic files, and campaign save. It does not need a generated production map or the private EliteAuth package. It verifies:

- Registration/login, a durably saved country claim, real WebSocket authentication, and an acknowledged gameplay command.
- A clean auth-service restart using the existing persisted login, a newly issued gameplay ticket, and the retained authoritative army name.
- SIGTERM immediately after a later command acknowledgement, without waiting for the periodic save, followed by recovery of that final command and seat from disk.
- A game restart with the auth service unavailable, a logged XP synchronization failure, eventual retry after auth recovery, and exactly the expected XP total after a second clean shutdown.

The XP scenario inserts a known absolute total into the stopped, isolated test campaign to model durable progress awaiting synchronization. It tests recovery/idempotency and does not simulate earning XP in battle. SimpleAuth is a local test mode; the external EliteAuth service, credential integration, browser rendering, reverse proxy, real network latency, and production campaign scale remain outside this smoke test. EliteAuth revocation/grace and browser reconnect behavior have separate focused tests.

Run the portable test with:

```sh
npx vitest run tests/integration/server-reliability.test.ts
```

### Projection benchmark

The baseline is the merged production/development source tree `7ea10b9a2938f038376be5f903bc9823c5f2181c`, represented by integration commit [`6bea30c8`](https://github.com/Zoande/ironfronts/commit/6bea30c8dbc85a0e6a66d49bdb9219e9414a558e), before the performance fixes. Baseline and optimized checkouts used the same host, dependency versions, and generated Europe map. Runs were sequential while other CPU-intensive verification was paused.

[`projection-benchmark.mjs`](../tests/performance/projection-benchmark.mjs) uses **634 provinces, 53 countries, 116 armies, and 16 eligible human-controlled countries**. It varies connected viewers through 0, 1, 2, 4, 8, and 16 while keeping all sixteen countries present in each fixture. Each point has ten warmup publications and forty measured publications. The moving scenario assigns legitimate own-territory movement orders to 62 armies, advances a fixed synthetic clock by 250 ms at 100× game speed, and runs simulation outside the timed publication. AI planning is disabled in this fixture.

The timed work includes the real publisher, projection/delta construction, and JSON message serialization. It excludes sockets, network transfer, authentication, and simulation. The idle case advances clocks without movement. Zero-viewer controls remain below 0.06 ms at P95 with zero output bytes in both revisions.

For forty measured samples, the harness reports the upper middle sample (21st sorted value) as the median and the 39th sorted value as P95. It does not interpolate these benchmark percentiles.

**Idle publication timings (milliseconds)**

| Connected viewers | Baseline median | Optimized median | Baseline P95 | Optimized P95 |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 30.04 | 10.77 | 40.44 | 52.85 |
| 2 | 60.09 | 13.00 | 82.19 | 28.07 |
| 4 | 120.63 | 20.33 | 132.48 | 36.37 |
| 8 | 221.51 | 35.37 | 248.19 | 42.39 |
| 16 | 440.44 | 67.03 | 509.60 | 118.87 |

**Moving-army publication timings (milliseconds)**

| Connected viewers | Baseline median | Optimized median | Baseline P95 | Optimized P95 |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 31.67 | 12.43 | 42.37 | 17.98 |
| 2 | 79.28 | 16.67 | 118.10 | 20.52 |
| 4 | 138.72 | 28.34 | 283.67 | 38.94 |
| 8 | 250.68 | 44.04 | 385.43 | 71.90 |
| 16 | 519.45 | 70.87 | 586.80 | 95.04 |

At four viewers the measured median is 83.1% lower for the idle fixture and 79.6% lower for movement. Mean serialized payload bytes match exactly at every viewer count in the optimization-only comparison; the reduction comes from computation rather than withholding state or publishing less frequently. The separate parallel-road rendering correction was applied afterward and intentionally changes affected route geometry, so this is not a claim that every final-branch message is byte-identical to the baseline.

The original CPU profile places about 86.9% of sampled time inside `projectFor` under treaty-quote work, including repeated recipient visibility; `SpatialIndex.query` accounts for about 46.9% self time within that projection sample. These nested shares are not additive and do not mean the branch eliminates 86.9% of all server CPU work. They support the choice to share recipient observations and spatial/public summaries within each publication.

This is one controlled run per scenario, not a production capacity guarantee. The idle one-viewer P95 increased from 40.44 to 52.85 ms despite a lower median; JIT, allocation, and garbage-collection variation remain visible. The benchmark cannot reproduce the incident's campaign state because the archive contains events rather than the campaign save. Use repeated runs and real service/host measurements before setting a supported player limit.

To reproduce the fixture and both scenarios:

```sh
npm run build:europe
IRONFRONTS_PROJECTION_ACTIVITY=idle IRONFRONTS_PROJECTION_REPORT=artifacts/projection-idle.json node --import tsx tests/performance/projection-benchmark.mjs
IRONFRONTS_PROJECTION_ACTIVITY=moving IRONFRONTS_PROJECTION_REPORT=artifacts/projection-moving.json node --import tsx tests/performance/projection-benchmark.mjs
```

For a baseline comparison, use the same harness and generated map in a checkout of the baseline tree; each checkout must resolve its own workspace packages so it actually measures that revision. The script writes the fixture details, each timing row, and mean payload sizes to its JSON report.

### Final integration gates

Validation used Node.js 24.22.3 and the repository's locked public dependencies. Both World and Europe map packages were generated successfully.

| Check | Result |
| --- | --- |
| Public CI test selection | **185 files, 1,355 test cases passed** in 23.99 seconds, with the existing headless GPU condition described below |
| Protocol and game-core workspace TypeScript | Passed |
| Frontend TypeScript and production Vite build | Passed; the application chunk is about 668 kB minified / 225 kB gzip and still triggers Vite's size warning |
| Script ESLint | Passed |
| Dead-code reachability | Passed, 351 runtime modules |
| Architecture boundaries | Passed as part of the full public suite |
| Dawn null-backend shader/pipeline check | 17 actual shader modules compiled without errors; 13 render pipelines created successfully |
| Whitespace/error-marker review | `git diff --check` passed |
| Full backend/root TypeScript and six private-package suites | Blocked by the unavailable pinned EliteAuth package; not represented as a pass |

The public test selection matches `.github/workflows/multiplayer-qa.yml`:

```sh
CI=true npx vitest run \
  --exclude tests/integration/live-multiplayer-sessions.test.ts \
  --exclude tests/server/auth-store.test.ts \
  --exclude tests/server/commander-profile.test.ts \
  --exclude tests/server/debug-authorization.test.ts \
  --exclude tests/server/gateway-backpressure.test.ts \
  --exclude tests/server/ticket-protocol.test.ts
```

The first run without `CI` passed 1,354 tests and failed only because Dawn could not obtain a Vulkan adapter on this host. The existing CI path returns early for that hardware-dependent check. A separate, genuine semantic check used the installed WebGPU package's documented `create(['backend=null'])` adapter: a temporary copy of the same shader test retained its compilation/pipeline assertions, changed only the adapter option and relative import roots, and ran with `CI` unset. That check passed. It establishes shader and pipeline semantics, not hardware rendering, browser visuals or GPU performance. No tracked shader test was weakened.

The exact private `@elitedevs-org/auth@0.1.0` installation returned HTTP 401 from GitHub Packages without the authorized credentials. Consequently the full server/root type checks report missing private imports and their lost type inference, and the six existing private-package suites above cannot run here. The production package was not replaced or stubbed. The portable SimpleAuth service smoke and focused session/reconnect tests cover useful behavior but do not validate the external EliteAuth integration. Before release, attach the approved dependency using [the existing install procedure](private-backend-install.md), then run `npm run build:backend` and `npm run check`.

Three inherited test fixtures were also corrected to satisfy their existing types: complete combat damage profiles, construction of a fog-enabled immutable state, and an assertion of the runtime's existing fog setting. Production gameplay rules were not changed by those fixture corrections.

## Operational verification after rollout

Collect the same workload with diagnostics enabled and compare rates as well as totals. Keep the generated test campaign and simulation speeds fixed for any repeatable load comparison.

| What to inspect | Why it matters | Expected result |
| --- | --- | --- |
| `persistence.activeSaves`, `pendingSaves`, `coalescedRequests`, `lastSaveAgeMilliseconds` in server health | Distinguishes requested saves from physical work | Bounded work even during storage stalls; latest state eventually committed |
| `campaign_saved` queue wait, snapshot, serialization, write, total durations, bytes and tick | Separates CPU work from queue and storage delay | No growing request backlog; persistence advances monotonically |
| Publication duration, connected viewers, and command processing/acknowledgement durations | Verifies the actual expensive path improved | Lower cost at the same viewer/workload count; correctness tests remain green |
| `diagnostics.pendingBytes`, `pendingRecords`, `droppedRecords`, `droppedDebugRecords`, `disabled` in server health | Shows whether observability itself is falling behind | Pending bytes recover after bursts; no unexplained gaps or disabled sink |
| Five-second health timer lateness, event-loop histogram percentiles/utilization, process CPU, simulation debt and effective speed | Detects sustained scheduling pressure | No accumulated simulation debt under the supported workload |
| RSS, used heap, total heap, external/array-buffer allocations | Distinguishes live retention from resident high-water behavior | Stable long-run live allocation rather than inferring a leak from RSS alone |
| Auth response status, upstream failure code and reconnect delay | Distinguishes expired credentials from an unavailable service | Authentication failures stop unsuitable retries; temporary failures back off |
| XP pending accounts, request status/duration and retry delay | Demonstrates durable progression eventually converges | Queued highest totals are acknowledged after dependency recovery |
| Browser session hash, event sequence, original connection attempt and monotonic sample time | Makes delayed telemetry interpretable | Events remain attributable to their original attempt after reconnect |
| Startup phases, process-instance identity, saved tick, and the build revision recorded by the deployment system | Detects release and compatibility mistakes | Intended build restores the existing campaign and reaches readiness |

Do not compare the absolute log totals across captures without accounting for duration, sampling, simulation-speed settings, and dropped records. Capture OS/process CPU, filesystem latency, and a heap/CPU profile if latency or resident memory remains excessive. Those measurements are absent from this archive and are necessary to establish any remaining host-level bottleneck.
