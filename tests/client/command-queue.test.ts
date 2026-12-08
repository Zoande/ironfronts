import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandQueue, MAX_QUEUED_COMMANDS } from '../../src/client/command-queue';

afterEach(() => vi.unstubAllGlobals());
describe('bounded outgoing command queue', () => {
  it('reports capacity exhaustion and settles every cancelled unsent order', async () => {
    vi.stubGlobal('window', globalThis);
    const queue = new CommandQueue(() => false);
    const send = vi.fn(), rejected = vi.fn(), overflow = vi.fn();
    for (let index = 0; index < MAX_QUEUED_COMMANDS; index++) queue.enqueue(send, rejected);
    queue.enqueue(send, overflow);
    await Promise.resolve();
    expect(overflow).toHaveBeenCalledWith(expect.stringContaining('queue is full'));
    expect(send).not.toHaveBeenCalled();
    queue.clear('Connection closed; queued order was not sent.');
    expect(rejected).toHaveBeenCalledTimes(MAX_QUEUED_COMMANDS);
    expect(send).not.toHaveBeenCalled();
  });
});
