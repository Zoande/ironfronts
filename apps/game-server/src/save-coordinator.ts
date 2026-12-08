import { setImmediate as yieldToIo } from 'node:timers/promises';

export interface SaveRequestMetrics {
  queueWaitMilliseconds: number;
  coalescedRequests: number;
}

interface SaveBatch {
  requestedAt: number;
  requests: number;
  promise: Promise<void>;
  resolve(): void;
  reject(error: unknown): void;
}

/**
 * One active save and one pending request, with no pending state snapshots.
 * The save callback captures current state only when the writer is available.
 * A caller resolves only after a snapshot taken after its request is saved.
 */
export class SaveCoordinator {
  private pending?: SaveBatch;
  private draining?: Promise<void>;
  private activeAt?: number;
  private lastFailure?: { error: unknown };
  private lastSavedAt?: number;
  private requested = 0;
  private coalesced = 0;
  private completed = 0;
  private failed = 0;

  constructor(
    private readonly save: (metrics: SaveRequestMetrics) => Promise<void>,
    private readonly onError: (error: unknown) => void,
  ) {}

  request(): Promise<void> {
    this.requested++;
    if (this.pending) {
      this.pending.requests++;
      this.coalesced++;
    } else {
      let resolve!: () => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<void>((success, failure) => { resolve = success; reject = failure; });
      // Background callers deliberately do not await. Keep their errors handled
      // once per actual save, while returning the rejecting promise to join/exit.
      void promise.catch(() => undefined);
      this.pending = { requestedAt: performance.now(), requests: 1, promise, resolve, reject };
    }
    const completion = this.pending.promise;
    this.draining ??= this.drain();
    return completion;
  }

  /** Drain everything already requested; a failed last save remains a failure. */
  async flush(): Promise<void> {
    while (this.draining) await this.draining;
    if (this.lastFailure) throw this.lastFailure.error;
  }

  get stats() {
    const now = performance.now();
    return {
      activeSaves: this.activeAt === undefined ? 0 : 1,
      pendingSaves: this.pending ? 1 : 0,
      requestedSaves: this.requested,
      coalescedRequests: this.coalesced,
      completedSaves: this.completed,
      failedSaves: this.failed,
      activeMilliseconds: this.activeAt === undefined ? 0 : now - this.activeAt,
      lastSaveAgeMilliseconds: this.lastSavedAt === undefined ? null : now - this.lastSavedAt,
    };
  }

  private async drain(): Promise<void> {
    // Let command acknowledgements and other ready I/O run before cloning and
    // serializing a campaign. Synchronous command bursts share one snapshot.
    await yieldToIo();
    try {
      while (this.pending) {
        const batch = this.pending;
        this.pending = undefined;
        this.activeAt = performance.now();
        try {
          await this.save({ queueWaitMilliseconds: this.activeAt - batch.requestedAt,
            coalescedRequests: batch.requests - 1 });
          this.lastFailure = undefined;
          this.lastSavedAt = performance.now();
          this.completed++;
          batch.resolve();
        } catch (error) {
          this.lastFailure = { error };
          this.failed++;
          batch.reject(error);
          // A diagnostic sink must not stop later saves or strand join waiters.
          try { this.onError(error); } catch { /* Persistence failure is already retained above. */ }
        } finally {
          this.activeAt = undefined;
        }
        if (this.pending) await yieldToIo();
      }
    } finally {
      this.draining = undefined;
    }
  }
}
