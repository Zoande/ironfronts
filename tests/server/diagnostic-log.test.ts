import { appendFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiagnosticLog, failureFields } from '../../apps/server/diagnostic-log';

vi.mock('node:fs/promises', async importOriginal => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return { ...original, appendFile: vi.fn(original.appendFile) };
});

const { appendFile: realAppendFile } = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  vi.restoreAllMocks();
  vi.mocked(appendFile).mockClear();
});

async function destination(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'ironfronts-diagnostics-'));
  directories.push(directory);
  return path.join(directory, 'diagnostics.jsonl');
}

async function records(filePath: string): Promise<Array<Record<string, unknown>>> {
  return (await readFile(filePath, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
}

describe('diagnostic JSONL log', () => {
  it('is a no-op when no destination is configured', async () => {
    const log = new DiagnosticLog();
    log.write('error', 'game-server', 'sample');
    await expect(log.flush()).resolves.toBeUndefined();
  });

  it('serializes writes and rotates a bounded current file', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'ironfronts-diagnostics-'));
    directories.push(directory);
    const filePath = path.join(directory, 'diagnostics.jsonl');
    const log = new DiagnosticLog(filePath, 300);
    for (let index = 0; index < 8; index++) {
      log.write('info', 'game-server', 'sample', { index, detail: 'x'.repeat(30) });
    }
    await log.flush();
    const current = await readFile(filePath, 'utf8');
    const previous = await readFile(`${filePath}.1`, 'utf8');
    for (const line of `${previous}${current}`.trim().split('\n')) expect(() => JSON.parse(line)).not.toThrow();
    expect(Buffer.byteLength(current)).toBeLessThanOrEqual(300);
    expect(Buffer.byteLength(previous)).toBeLessThanOrEqual(300);
    expect(previous + current).not.toContain('"index":0');
    expect(current).toContain('"source":"game-server"');
  });

  it('batches a burst without losing records or reordering them', async () => {
    const filePath = await destination();
    const log = new DiagnosticLog(filePath);
    for (let index = 0; index < 1_000; index++) log.write('debug', 'game-server', 'delta', { index });
    await log.flush();
    expect((await records(filePath)).map(record => record.index)).toEqual(Array.from({ length: 1_000 }, (_, i) => i));
    // The old implementation issued 1,000 separate open/write/close sequences.
    expect(vi.mocked(appendFile).mock.calls.length).toBeLessThan(5);
    expect(log.stats).toMatchObject({ pendingBytes: 0, pendingRecords: 0, droppedRecords: 0, disabled: false });
  });

  it('bounds in-flight memory and reserves space for health and failures while storage is stalled', async () => {
    const filePath = await destination();
    const log = new DiagnosticLog(filePath, 10_000, { maxPendingBytes: 2_000, batchBytes: 512 });
    let release!: () => void;
    const stalled = new Promise<void>(resolve => { release = resolve; });
    vi.mocked(appendFile).mockImplementationOnce(async (...args) => { await stalled; await realAppendFile(...args); });
    log.write('debug', 'game-server', 'first');
    await vi.waitFor(() => expect(appendFile).toHaveBeenCalled());
    for (let index = 0; index < 100; index++) log.write('debug', 'game-server', 'delta', { index, text: 'x'.repeat(200) });
    const drops = log.stats.droppedRecords;
    expect(drops).toBeGreaterThan(0);
    log.write('info', 'game-server', 'server_health', { connections: 4 });
    log.write('error', 'game-server', 'game_save_failed', { errorCode: 'EIO' });
    expect(log.stats.pendingBytes).toBeLessThanOrEqual(2_000);
    expect(log.stats.droppedRecords).toBe(drops);
    release();
    await log.flush();
    const saved = await records(filePath);
    expect(saved).toContainEqual(expect.objectContaining({ event: 'server_health', droppedLogRecords: drops }));
    expect(saved).toContainEqual(expect.objectContaining({ event: 'game_save_failed' }));
    expect(log.stats.pendingBytes).toBe(0);
  });

  it('reports the final dropped records on flush even if no subsequent event is written', async () => {
    const filePath = await destination();
    const log = new DiagnosticLog(filePath, 1_024);
    log.write('debug', 'auth-server', 'too_large', { text: 'x'.repeat(2_000) });
    await log.flush();
    expect(await records(filePath)).toEqual([expect.objectContaining({
      source: 'auth-server', event: 'diagnostic_records_dropped', droppedLogRecords: 1,
    })]);
    expect(log.stats).toMatchObject({ droppedRecords: 1, droppedDebugRecords: 1 });
  });

  it('isolates serialization errors from gameplay and still flushes later events', async () => {
    const filePath = await destination();
    const log = new DiagnosticLog(filePath);
    const fields: Record<string, unknown> = {};
    fields.cycle = fields;
    expect(() => log.write('debug', 'game-server', 'invalid', fields)).not.toThrow();
    log.write('info', 'game-server', 'server_health');
    await log.flush();
    expect(await records(filePath)).toEqual([expect.objectContaining({ event: 'server_health', droppedLogRecords: 1 })]);
  });

  it('stops once on a broken destination and releases the whole pending queue', async () => {
    const filePath = await destination();
    const log = new DiagnosticLog(filePath);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(appendFile).mockRejectedValueOnce(new Error('private storage path or credential'));
    for (let i = 0; i < 10; i++) log.write('debug', 'game-server', 'sample');
    await log.flush();
    log.write('warn', 'game-server', 'another');
    await log.flush();
    expect(appendFile).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledExactlyOnceWith('[diagnostic-log] Unable to write diagnostic file.');
    expect(log.stats).toMatchObject({ pendingBytes: 0, pendingRecords: 0, droppedRecords: 10, disabled: true });
  });
});

describe('diagnostic failure context', () => {
  it('retains a fetch failure code from its cause without logging sensitive text', () => {
    const cause = Object.assign(new Error('connect failed at a private address'), { code: 'ECONNREFUSED' });
    expect(failureFields(new TypeError('fetch failed with token=secret', { cause })))
      .toEqual({ errorType: 'TypeError', errorCode: 'ECONNREFUSED', message: undefined });
    expect(failureFields(new DOMException('secret detail', 'TimeoutError')).errorType).toBe('TimeoutError');
  });
});
