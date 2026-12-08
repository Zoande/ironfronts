// At most 134 commands in any ten-second interval, leaving room in the server's
// 240-message limit for heartbeat, authentication, resync and sampled diagnostics.
export const COMMAND_SEND_INTERVAL_MS = 75;
export const MAX_QUEUED_COMMANDS = 10_000;

interface QueuedCommand {
  send(): void;
  reject(reason: string): void;
  detach(): void;
}

/** All gameplay commands share this FIFO; cancellation only removes unsent work. */
export class CommandQueue {
  private readonly queued = new Set<QueuedCommand>();
  private timer?: number;
  private nextSendAt = 0;

  constructor(private readonly ready: () => boolean) {}

  enqueue(send: () => void, reject: (reason: string) => void, signal?: AbortSignal): void {
    if (signal?.aborted) { queueMicrotask(() => reject('Order cancelled before it was sent.')); return; }
    if (this.queued.size >= MAX_QUEUED_COMMANDS) {
      queueMicrotask(() => reject(`Command queue is full (${MAX_QUEUED_COMMANDS} orders). Wait for pending orders to finish.`));
      return;
    }
    const cancel = (): void => {
      if (!this.queued.delete(entry)) return;
      entry.detach();
      reject('Order cancelled before it was sent.');
    };
    const entry: QueuedCommand = { send, reject, detach: () => signal?.removeEventListener('abort', cancel) };
    signal?.addEventListener('abort', cancel, { once: true });
    this.queued.add(entry);
    this.resume();
  }

  resume(): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.queued.size || !this.ready()) return;
    const remaining = this.nextSendAt - performance.now();
    if (remaining > 0) {
      this.timer = window.setTimeout(() => this.resume(), Math.ceil(remaining));
      return;
    }
    const entry = this.queued.values().next().value!;
    this.queued.delete(entry);
    entry.detach();
    this.nextSendAt = performance.now() + COMMAND_SEND_INTERVAL_MS;
    entry.send();
    if (this.queued.size) this.timer = window.setTimeout(() => this.resume(), COMMAND_SEND_INTERVAL_MS);
  }

  clear(reason: string): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    const entries = [...this.queued];
    this.queued.clear();
    this.nextSendAt = 0;
    for (const entry of entries) { entry.detach(); entry.reject(reason); }
  }
}
