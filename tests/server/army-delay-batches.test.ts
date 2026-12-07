import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_DELAY_ARMIES_PER_BATCH, MAX_DELAY_ARMIES_PER_COMMAND, MAX_DELAY_BATCH_PARTS,
  clientMessageSchema, type CommandPayload } from '@ironfronts/protocol';
import { ArmyDelayBatches, DELAY_BATCH_TTL_MS } from '../../apps/game-server/src/army-delay-batches';

type Delay = Extract<CommandPayload, { type: 'delayArmies' }>;
const part = (index: number, overrides: Partial<Delay> = {}): Delay => ({ type: 'delayArmies',
  batch: { id: 'selection', index, total: 2 }, armies: [{ armyId: `army-${index}`, orderSerial: index }],
  schedule: { kind: 'offset', waitMs: 0 }, ...overrides });
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('bounded delay selection staging', () => {
  it('requires nonempty, ordered parts with an unchanged total and schedule', () => {
    for (const invalid of [
      part(1),
      part(0, { armies: [] }),
      part(0, { batch: { id: 'selection', index: 0, total: MAX_DELAY_BATCH_PARTS + 1 } }),
    ]) expect(new ArmyDelayBatches().prepare({}, invalid).kind).toBe('rejected');
    for (const invalid of [
      part(0), part(1, { batch: { id: 'selection', index: 1, total: 3 } }),
      part(1, { schedule: { kind: 'offset', waitMs: 1 } }),
      part(1, { armies: [{ armyId: 'army-0', orderSerial: 0 }] }),
    ]) {
      const batches = new ArmyDelayBatches(), connection = {};
      expect(batches.prepare(connection, part(0))).toEqual({ kind: 'staged' });
      expect(batches.prepare(connection, invalid).kind).toBe('rejected');
      expect(batches.prepare(connection, part(1)).kind).toBe('rejected');
    }
    expect(clientMessageSchema.safeParse({ type: 'command', commandId: 'empty', command: part(0, { armies: [] }) }).success).toBe(false);
  });

  it('combines a selection only once and keeps the requested schedule and order identities', () => {
    const batches = new ArmyDelayBatches(), connection = {};
    const schedule = { kind: 'arrival' as const, arrivalEpochMs: 100_000 };
    expect(batches.prepare(connection, part(0, { schedule }))).toEqual({ kind: 'staged' });
    const ready = batches.prepare(connection, part(1, { schedule }));
    expect(ready).toEqual({ kind: 'ready', command: { type: 'delayArmies', schedule, armies: [
      { armyId: 'army-0', orderSerial: 0 }, { armyId: 'army-1', orderSerial: 1 },
    ] } });
    expect(batches.prepare(connection, part(1, { schedule }))).toMatchObject({ kind: 'rejected', reason: expect.stringContaining('completed') });
    expect(batches.prepare(connection, part(0, { schedule }))).toMatchObject({ kind: 'rejected', reason: expect.stringContaining('completed') });
  });

  it('accepts 10,000 armies but rejects the first entry above the total bound', () => {
    for (const length of [MAX_DELAY_ARMIES_PER_BATCH, MAX_DELAY_ARMIES_PER_BATCH + 1]) {
      const batches = new ArmyDelayBatches(), connection = {};
      const total = Math.ceil(length / MAX_DELAY_ARMIES_PER_COMMAND);
      let prepared: ReturnType<ArmyDelayBatches['prepare']> | undefined;
      for (let index = 0; index < total; index++) {
        const first = index * MAX_DELAY_ARMIES_PER_COMMAND;
        prepared = batches.prepare(connection, part(index, {
          batch: { id: 'selection', index, total },
          armies: Array.from({ length: Math.min(MAX_DELAY_ARMIES_PER_COMMAND, length - first) }, (_, offset) => ({ armyId: `army-${first + offset}`, orderSerial: 1 })),
        }));
      }
      expect(prepared?.kind).toBe(length === MAX_DELAY_ARMIES_PER_BATCH ? 'ready' : 'rejected');
      if (prepared?.kind === 'ready') expect(prepared.command.armies).toHaveLength(MAX_DELAY_ARMIES_PER_BATCH);
    }
  });

  it('expires incomplete selections and discards cancelled or disconnected work', async () => {
    const batches = new ArmyDelayBatches();
    const expired = {}, cancelled = {}, disconnected = {};
    for (const connection of [expired, cancelled, disconnected]) batches.prepare(connection, part(0));
    batches.cancel(cancelled, 'selection');
    batches.disconnect(disconnected);
    await vi.advanceTimersByTimeAsync(DELAY_BATCH_TTL_MS + 1);
    expect(batches.prepare(expired, part(1))).toMatchObject({ kind: 'rejected', reason: expect.stringContaining('expired') });
    expect(batches.prepare(cancelled, part(1))).toMatchObject({ kind: 'rejected', reason: expect.stringContaining('cancelled') });
    expect(batches.prepare(disconnected, part(1))).toMatchObject({ kind: 'rejected' });
  });

  it('allows one active selection and does not let cancellation of an older selection remove the newer one', () => {
    const batches = new ArmyDelayBatches(), connection = {};
    batches.prepare(connection, part(0));
    expect(batches.prepare(connection, part(0, { batch: { id: 'newer', index: 0, total: 2 } }))).toEqual({ kind: 'staged' });
    batches.cancel(connection, 'selection');
    expect(batches.prepare(connection, part(1))).toMatchObject({ kind: 'rejected', reason: expect.stringContaining('newer') });
    expect(batches.prepare(connection, part(1, { batch: { id: 'newer', index: 1, total: 2 } })).kind).toBe('ready');
  });
});
