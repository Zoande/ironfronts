import { appendFile, mkdir, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

// Keep the current and previous segment together within 100 MB per service.
const SEGMENT_BYTES = 50_000_000;
const MAX_PENDING_BYTES = 2_000_000;

export type DiagnosticLevel = 'debug' | 'info' | 'warn' | 'error';

/** Serialized, bounded JSONL diagnostics shared by the server and browser. */
export class DiagnosticLog {
  private queue = Promise.resolve();
  private approximateBytes = 0;
  private disabled = false;
  private initialized = false;
  private pendingBytes = 0;
  private dropped = 0;

  constructor(
    readonly filePath?: string,
    private readonly maxBytes = SEGMENT_BYTES,
  ) {}

  write(level: DiagnosticLevel, source: 'game-server' | 'auth-server' | 'browser', event: string,
    fields: Record<string, unknown> = {}): void {
    const filePath = this.filePath;
    if (!filePath || this.disabled) return;
    const dropped = this.dropped;
    const record = JSON.stringify({
      ...fields, ...(dropped ? { droppedLogRecords: dropped } : {}), timestamp: new Date().toISOString(), level, source, event,
    }) + '\n';
    const bytes = Buffer.byteLength(record);
    if (bytes > this.maxBytes || this.pendingBytes + bytes > MAX_PENDING_BYTES) {
      this.dropped++;
      return;
    }
    this.dropped = 0;
    this.pendingBytes += bytes;
    this.queue = this.queue.then(async () => {
      if (this.disabled) return;
      const previousPath = `${filePath}.1`;
      if (!this.initialized) {
        await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
        this.approximateBytes = await stat(filePath).then(value => value.size, () => 0);
        const previousBytes = await stat(previousPath).then(value => value.size, () => 0);
        if (previousBytes > this.maxBytes) await unlink(previousPath);
        this.initialized = true;
      }
      if (this.approximateBytes + bytes > this.maxBytes) {
        if (this.approximateBytes > this.maxBytes) await unlink(filePath);
        else if (this.approximateBytes > 0) await rename(filePath, previousPath);
        this.approximateBytes = 0;
      }
      await appendFile(filePath, record, { encoding: 'utf8', mode: 0o600 });
      this.approximateBytes += bytes;
    }).catch(() => {
      this.disabled = true;
      console.error('[diagnostic-log] Unable to write diagnostic file.');
    }).finally(() => { this.pendingBytes -= bytes; });
  }

  async flush(): Promise<void> { await this.queue; }
}

const KNOWN_MESSAGES = new Set([
  'Gameplay session is unavailable', 'Session ended', 'Session verification unavailable',
  'Connection stale', 'Connection timeout', 'Resync timeout', 'Authentication required',
  'Server shutting down', 'Message rate limit exceeded', 'Resynchronize slow connection',
  'Server rejected connection', 'Connection failed',
]);

export function diagnosticMessage(value: unknown): string | undefined {
  return typeof value === 'string' && KNOWN_MESSAGES.has(value) ? value : undefined;
}

export function failureFields(error: unknown): Record<string, string | undefined> {
  const code = error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;
  return {
    errorType: error instanceof SyntaxError ? 'SyntaxError' : error instanceof TypeError ? 'TypeError'
      : error instanceof Error ? 'Error' : 'Unknown',
    errorCode: typeof code === 'string' && /^(?:ERR_|SQLITE_|E[A-Z])[A-Z0-9_]{1,48}$/.test(code) ? code : undefined,
    message: diagnosticMessage(error instanceof Error ? error.message : undefined),
  };
}
