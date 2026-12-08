export interface CommanderXpSyncOptions {
  readonly origin: string;
  readonly secret: string;
  readonly campaignId: string;
  readonly onFailure: (error: unknown, fields: {
    durationMs: number; pendingAccounts: number; retryDelayMs: number; status: number | null;
  }) => void;
}

/**
 * Coalesce absolute XP totals from completed campaign saves. The campaign file
 * is the durable retry source; no XP is sent before its save succeeds. The auth
 * endpoint credits only increases, so an ambiguous timeout is safe to retry.
 */
export class CommanderXpSync {
  private readonly pending = new Map<string, number>();
  private readonly confirmed = new Map<string, number>();
  private inFlight?: Promise<void>;
  private controller?: AbortController;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private failures = 0;
  private closed = false;

  constructor(private readonly options: CommanderXpSyncOptions) {}

  submit(totals: ReadonlyArray<readonly [accountId: string, xp: number]>): void {
    if (this.closed) return;
    for (const [accountId, xp] of totals) {
      if (xp > (this.confirmed.get(accountId) ?? 0) && xp > (this.pending.get(accountId) ?? 0)) {
        this.pending.set(accountId, xp);
      }
    }
    if (!this.retryTimer) this.start();
  }

  /** Drain successful submissions; return after a failure rather than waiting through retry backoff. */
  async flush(): Promise<void> {
    if (this.closed) return;
    clearTimeout(this.retryTimer); this.retryTimer = undefined;
    this.start();
    // Completing a request can immediately replace inFlight with a newer
    // coalesced batch. Re-read it until drained; awaiting just the first promise
    // would return while that follow-up still owns durable progress.
    while (this.inFlight) {
      await this.inFlight;
      if (this.closed || this.retryTimer) return;
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retryTimer); this.retryTimer = undefined;
    this.controller?.abort();
  }

  private start(): void {
    if (this.closed || this.inFlight || !this.pending.size) return;
    const totals = [...this.pending];
    const started = performance.now();
    const controller = new AbortController();
    this.controller = controller;
    let succeeded = false;
    let status: number | null = null;
    this.inFlight = (async () => {
      try {
        const response = await fetch(`${this.options.origin}/internal/v1/commander-xp`, {
          method: 'POST', redirect: 'error',
          headers: { authorization: `Bearer ${this.options.secret}`, 'content-type': 'application/json' },
          body: JSON.stringify({ campaignId: this.options.campaignId, totals }),
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3_000)]),
        });
        status = response.status;
        await response.arrayBuffer();
        if (!response.ok) throw new Error(`Profile service returned HTTP ${response.status}.`);
        if (this.closed) return;
        for (const [accountId, xp] of totals) {
          this.confirmed.set(accountId, xp);
          if ((this.pending.get(accountId) ?? 0) <= xp) this.pending.delete(accountId);
        }
        this.failures = 0;
        succeeded = true;
      } catch (error) {
        if (this.closed) return;
        const retryDelayMs = Math.min(30_000, 1_000 * 2 ** Math.min(this.failures++, 5));
        this.retryTimer = setTimeout(() => {
          this.retryTimer = undefined;
          this.start();
        }, retryDelayMs).unref();
        try {
          this.options.onFailure(error, { durationMs: performance.now() - started,
            pendingAccounts: this.pending.size, retryDelayMs, status });
        } catch { /* Reporting a failure must not discard its scheduled retry. */ }
      }
    })().finally(() => {
      this.inFlight = undefined;
      this.controller = undefined;
      // Saves completed during the request may contain newer XP. Keep only the
      // highest total per account, then send it without waiting for another save.
      if (succeeded) this.start();
    });
  }
}
