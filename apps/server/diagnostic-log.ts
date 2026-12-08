import { appendFile, mkdir, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

// Current + previous segment remain within 100 MB per service. The queue is
// bounded independently: a slow filesystem must not retain unlimited strings.
const SEGMENT_BYTES = 50_000_000;
const MAX_PENDING_BYTES = 2_000_000;
const BATCH_BYTES = 64 * 1024;

export type DiagnosticLevel = 'debug' | 'info' | 'warn' | 'error';
type DiagnosticSource = 'game-server' | 'auth-server' | 'browser';

export interface DiagnosticLogOptions {
  maxPendingBytes?: number;
  batchBytes?: number;
}

interface PendingRecord { text: string; bytes: number; level: DiagnosticLevel; }

const priorityEvents = new Set([
  'server_health', 'campaign_saved', 'listening', 'diagnostics_file_enabled',
  'startup_phase_completed', 'offline_simulation_caught_up', 'shutdown', 'shutdown_saved',
  'uncaught_exception', 'unhandled_rejection',
]);

/** Bounded, batched JSONL writes; health and failures retain reserved capacity. */
export class DiagnosticLog {
  private records: Array<PendingRecord | undefined> = [];
  private nextRecord = 0;
  private draining?: Promise<void>;
  private approximateBytes = 0;
  private initialized = false;
  private disabled = false;
  private pendingBytes = 0;
  private pendingRecords = 0;
  private droppedRecords = 0;
  private droppedDebugRecords = 0;
  private unreportedDrops = 0;
  private serviceSource: Exclude<DiagnosticSource, 'browser'> = 'game-server';
  private readonly maxPendingBytes: number;
  private readonly ordinaryPendingBytes: number;
  private readonly batchBytes: number;

  constructor(
    readonly filePath?: string,
    private readonly maxBytes = SEGMENT_BYTES,
    options: DiagnosticLogOptions = {},
  ) {
    this.maxPendingBytes = options.maxPendingBytes ?? MAX_PENDING_BYTES;
    this.ordinaryPendingBytes = Math.floor(this.maxPendingBytes * 0.75);
    this.batchBytes = options.batchBytes ?? BATCH_BYTES;
    if (![maxBytes, this.maxPendingBytes, this.batchBytes].every(value => Number.isSafeInteger(value) && value > 0)) {
      throw new RangeError('Diagnostic log byte limits must be positive integers.');
    }
  }

  get stats() {
    return {
      pendingBytes: this.pendingBytes, pendingRecords: this.pendingRecords,
      droppedRecords: this.droppedRecords, droppedDebugRecords: this.droppedDebugRecords, disabled: this.disabled,
    };
  }

  write(level: DiagnosticLevel, source: DiagnosticSource, event: string,
    fields: Record<string, unknown> = {}): void {
    if (!this.filePath || this.disabled) return;
    if (source !== 'browser') this.serviceSource = source;
    let text: string;
    try {
      text = JSON.stringify({
        ...fields, ...(this.unreportedDrops ? { droppedLogRecords: this.unreportedDrops } : {}),
        timestamp: new Date().toISOString(), level, source, event,
      }) + '\n';
    } catch {
      // Optional diagnostics must not abort a command because an unexpected
      // field contains a cycle, BigInt, or a throwing toJSON implementation.
      this.recordDrop(level);
      return;
    }
    const bytes = Buffer.byteLength(text);
    const priority = level === 'warn' || level === 'error'
      || (source !== 'browser' && priorityEvents.has(event));
    const limit = priority ? this.maxPendingBytes : this.ordinaryPendingBytes;
    if (bytes > this.maxBytes || this.pendingBytes + bytes > limit) {
      this.recordDrop(level);
      return;
    }
    this.unreportedDrops = 0;
    this.pendingBytes += bytes;
    this.pendingRecords++;
    this.records.push({ text, bytes, level });
    this.startDrain();
  }

  private recordDrop(level: DiagnosticLevel): void {
    this.unreportedDrops++;
    this.droppedRecords++;
    if (level === 'debug') this.droppedDebugRecords++;
  }

  private startDrain(): void {
    if (this.draining || this.disabled) return;
    // Collect records produced in the same turn before issuing filesystem work.
    this.draining = Promise.resolve().then(() => this.drain()).catch(() => {
      // Release all retained records and report an unavailable optional sink
      // exactly once. Never expose a filesystem error's potentially secret text.
      this.disabled = true;
      this.droppedRecords += this.pendingRecords;
      this.droppedDebugRecords += this.records.reduce((count, record) => count + (record?.level === 'debug' ? 1 : 0), 0);
      this.records = [];
      this.nextRecord = 0;
      this.pendingBytes = 0;
      this.pendingRecords = 0;
      console.error('[diagnostic-log] Unable to write diagnostic file.');
    }).finally(() => {
      this.draining = undefined;
      // A caller can enqueue while the completed drain's promise is settling.
      if (this.pendingRecords) this.startDrain();
    });
  }

  private async drain(): Promise<void> {
    const filePath = this.filePath!;
    const previousPath = `${filePath}.1`;
    if (!this.initialized) {
      await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
      const size = async (target: string): Promise<number> => stat(target).then(value => value.size, error => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
        throw error;
      });
      this.approximateBytes = await size(filePath);
      if (await size(previousPath) > this.maxBytes) await unlink(previousPath);
      this.initialized = true;
    }
    while (this.nextRecord < this.records.length) {
      const first = this.records[this.nextRecord]!;
      if (this.approximateBytes + first.bytes > this.maxBytes) {
        await unlink(previousPath).catch(error => {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        });
        if (this.approximateBytes > this.maxBytes) await unlink(filePath);
        else if (this.approximateBytes > 0) await rename(filePath, previousPath);
        this.approximateBytes = 0;
      }
      const limit = Math.min(this.maxBytes - this.approximateBytes, Math.max(this.batchBytes, first.bytes));
      const batch: string[] = [];
      let bytes = 0;
      let end = this.nextRecord;
      while (end < this.records.length) {
        const record = this.records[end]!;
        if (bytes + record.bytes > limit) break;
        batch.push(record.text);
        bytes += record.bytes;
        end++;
      }
      // One append replaces a chain of open/write/close operations per record.
      // In-flight bytes remain charged until the write completes.
      await appendFile(filePath, batch.join(''), { encoding: 'utf8', mode: 0o600 });
      this.approximateBytes += bytes;
      this.pendingBytes -= bytes;
      this.pendingRecords -= end - this.nextRecord;
      for (; this.nextRecord < end; this.nextRecord++) this.records[this.nextRecord] = undefined;
      if (this.nextRecord === this.records.length) {
        this.records = [];
        this.nextRecord = 0;
      } else if (this.nextRecord >= 1024) {
        this.records = this.records.slice(this.nextRecord);
        this.nextRecord = 0;
      }
    }
  }

  async flush(): Promise<void> {
    do {
      await this.draining;
      // A final saturated record otherwise disappears from all drop reports.
      // A tiny custom segment may not fit even the summary; do not loop forever.
      if (!this.disabled && this.unreportedDrops && this.maxBytes >= 256 && this.maxPendingBytes >= 256) {
        this.write('warn', this.serviceSource, 'diagnostic_records_dropped');
      }
    } while (this.draining);
  }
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
  let cause = error;
  let code: string | undefined;
  for (let depth = 0; depth < 4 && cause instanceof Error; depth++) {
    const candidate = (cause as NodeJS.ErrnoException).code;
    if (typeof candidate === 'string' && /^(?:ERR_|SQLITE_|E[A-Z])[A-Z0-9_]{1,48}$/.test(candidate)) {
      code = candidate;
      break;
    }
    cause = cause.cause;
  }
  const name = error instanceof Error ? error.name : '';
  return {
    errorType: ['AbortError', 'TimeoutError', 'SyntaxError', 'TypeError'].includes(name) ? name
      : error instanceof Error ? 'Error' : 'Unknown',
    errorCode: code,
    message: diagnosticMessage(error instanceof Error ? error.message : undefined),
  };
}
