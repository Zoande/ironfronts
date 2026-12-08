import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommanderXpSync } from '../../apps/game-server/src/commander-xp-sync';

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function synchronizer(onFailure = vi.fn()) {
  return new CommanderXpSync({ origin: 'http://127.0.0.1:3001', secret: 'secret', campaignId: 'campaign', onFailure });
}
const ok = () => Promise.resolve(Response.json({ ok: true }));

describe('durable commander XP synchronization', () => {
  it('coalesces totals while a request is in flight and never regresses a confirmed total', async () => {
    let complete!: (response: Response) => void;
    const fetch = vi.fn().mockImplementationOnce(() => new Promise<Response>(resolve => { complete = resolve; }))
      .mockImplementation(ok);
    vi.stubGlobal('fetch', fetch);
    const sync = synchronizer();
    sync.submit([['a', 100]]);
    sync.submit([['a', 120], ['b', 10]]);
    sync.submit([['a', 110], ['b', 20]]);
    expect(fetch).toHaveBeenCalledTimes(1);
    complete(Response.json({ ok: true }));
    await sync.flush();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body).totals).toEqual([['a', 120], ['b', 20]]);
    sync.submit([['a', 120], ['b', 5]]);
    await sync.flush();
    expect(fetch).toHaveBeenCalledTimes(2);
    sync.close();
  });
  it('retries ambiguous failures without needing another save and includes newer durable totals', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError')).mockImplementation(ok);
    vi.stubGlobal('fetch', fetch);
    const failure = vi.fn();
    const sync = synchronizer(failure);
    sync.submit([['a', 100]]);
    await vi.advanceTimersByTimeAsync(0);
    sync.submit([['a', 125]]);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[1][1].body).totals).toEqual([['a', 125]]);
    expect(failure).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ retryDelayMs: 1_000, pendingAccounts: 1 }));
    sync.close();
  });
  it('backs off persistent failures and cancels retry work when closed', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const failure = vi.fn();
    const sync = synchronizer(failure);
    sync.submit([['a', 100]]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetch.mock.calls.length).toBeLessThan(12);
    expect(failure.mock.calls.at(-1)?.[1].retryDelayMs).toBe(30_000);
    sync.close();
    const requests = fetch.mock.calls.length;
    await vi.advanceTimersByTimeAsync(120_000);
    sync.submit([['a', 200]]);
    expect(fetch).toHaveBeenCalledTimes(requests);
  });
  it('flush waits for follow-up batches submitted while a successful request is draining', async () => {
    const completes: Array<(response: Response) => void> = [];
    const fetch = vi.fn().mockImplementation(() => new Promise<Response>(resolve => completes.push(resolve)));
    vi.stubGlobal('fetch', fetch);
    const sync = synchronizer();
    sync.submit([['a', 100]]);
    sync.submit([['a', 120]]);
    const finished = vi.fn();
    const flushed = sync.flush().then(finished);
    completes[0](Response.json({ ok: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);
    sync.submit([['a', 140]]);
    completes[1](Response.json({ ok: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(finished).not.toHaveBeenCalled();
    completes[2](Response.json({ ok: true }));
    await flushed;
    expect(finished).toHaveBeenCalledOnce();
    sync.close();
  });
  it('flush returns after a failed attempt without spinning through retry delays', async () => {
    const fetch = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetch);
    const sync = synchronizer();
    sync.submit([['a', 100]]);
    await sync.flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    sync.close();
  });
});
