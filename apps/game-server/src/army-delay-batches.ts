import {
  MAX_DELAY_ARMIES_PER_BATCH, MAX_DELAY_ARMIES_PER_COMMAND, MAX_DELAY_BATCH_PARTS, type CommandPayload,
} from '@ironfronts/protocol';

type DelayCommand = Extract<CommandPayload, { type: 'delayArmies' }>;
export const DELAY_BATCH_TTL_MS = 60_000;
type Preparation = { kind: 'staged' } | { kind: 'ready'; command: DelayCommand } | { kind: 'rejected'; reason: string };
interface PendingBatch {
  id: string; total: number; nextIndex: number; schedule: DelayCommand['schedule'];
  armies: DelayCommand['armies']; seen: Set<string>; timer: ReturnType<typeof setTimeout>; expiresAt: number;
}
interface ConnectionBatches { pending?: PendingBatch; closed: Map<string, string> }

function sameSchedule(left: DelayCommand['schedule'], right: DelayCommand['schedule']): boolean {
  return left.kind === right.kind && (left.kind === 'resume'
    || left.kind === 'offset' && right.kind === 'offset' && left.waitMs === right.waitMs
    || left.kind === 'arrival' && right.kind === 'arrival' && left.arrivalEpochMs === right.arrivalEpochMs);
}

/** Bounded transport staging; only a completed selection reaches game rules. */
export class ArmyDelayBatches {
  private readonly connections = new WeakMap<object, ConnectionBatches>();

  private finish(connection: object, reason: string): void {
    const state = this.connections.get(connection);
    if (!state?.pending) return;
    clearTimeout(state.pending.timer);
    state.closed.set(state.pending.id, reason);
    if (state.closed.size > 64) state.closed.delete(state.closed.keys().next().value!);
    delete state.pending;
  }

  cancel(connection: object, batchId: string): void {
    if (this.connections.get(connection)?.pending?.id === batchId) {
      this.finish(connection, 'The delay selection was cancelled before it was applied.');
    }
  }

  disconnect(connection: object): void {
    this.finish(connection, 'The connection ended before the delay selection was applied.');
    this.connections.delete(connection);
  }

  prepare(connection: object, command: DelayCommand, now = Date.now()): Preparation {
    const batch = command.batch;
    if (!batch) return { kind: 'ready', command };
    let state = this.connections.get(connection);
    if (!state) { state = { closed: new Map() }; this.connections.set(connection, state); }
    if (state.pending && now >= state.pending.expiresAt) {
      this.finish(connection, 'The delay selection expired before all its armies arrived. Try again.');
    }
    const closed = state.closed.get(batch.id);
    if (closed) return { kind: 'rejected', reason: closed };
    const reject = (reason: string): Preparation => {
      if (state!.pending?.id === batch.id) this.finish(connection, reason);
      return { kind: 'rejected', reason };
    };
    if (!command.armies.length || command.armies.length > MAX_DELAY_ARMIES_PER_COMMAND
      || batch.total < 2 || batch.total > MAX_DELAY_BATCH_PARTS || batch.index < 0 || batch.index >= batch.total) {
      return reject('Invalid delay selection size or part number.');
    }
    if (batch.index === 0) {
      if (state.pending?.id === batch.id) return reject('A delay selection part was repeated.');
      this.finish(connection, 'A newer delay selection replaced the incomplete selection.');
      const timer = setTimeout(() => {
        if (state!.pending?.id === batch.id) this.finish(connection, 'The delay selection expired before all its armies arrived. Try again.');
      }, DELAY_BATCH_TTL_MS);
      timer.unref();
      state.pending = { id: batch.id, total: batch.total, nextIndex: 0, schedule: { ...command.schedule },
        armies: [], seen: new Set(), timer, expiresAt: now + DELAY_BATCH_TTL_MS };
    }
    const pending = state.pending;
    if (!pending || pending.id !== batch.id) return reject('The beginning of this delay selection is no longer available. Try again.');
    if (batch.index !== pending.nextIndex || batch.total !== pending.total || !sameSchedule(command.schedule, pending.schedule)) {
      return reject('The delay selection parts do not match or arrived out of order.');
    }
    if (pending.armies.length + command.armies.length > MAX_DELAY_ARMIES_PER_BATCH) {
      return reject(`A delay selection is limited to ${MAX_DELAY_ARMIES_PER_BATCH} armies.`);
    }
    for (const army of command.armies) {
      if (pending.seen.has(army.armyId)) return reject('Each army may be scheduled once per selection.');
      pending.seen.add(army.armyId);
      pending.armies.push({ ...army });
    }
    pending.nextIndex++;
    if (pending.nextIndex < pending.total) return { kind: 'staged' };
    const ready: DelayCommand = { type: 'delayArmies', armies: pending.armies, schedule: pending.schedule };
    this.finish(connection, 'This delay selection has already completed.');
    return { kind: 'ready', command: ready };
  }
}
