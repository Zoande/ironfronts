import { timingSafeEqual } from 'node:crypto';
import type { ClientMessage, ServerMessage } from '@ironfronts/protocol';
import type { CommandResult } from '@ironfronts/game-core';
import type { GameplayConnection, GameplayGatewayOptions } from './gameplay-gateway';
import { deliverBaseline } from './baseline-delivery';
import { ArmyDelayBatches } from './army-delay-batches';
import { commandContext, diagnosticId } from './diagnostic-context';

function passwordMatches(supplied: string, expected: string | undefined): boolean {
  if (!expected) return false;
  const a = Buffer.from(supplied, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

interface AuthenticatedTransport {
  send(connection: GameplayConnection, message: ServerMessage): boolean;
  broadcast(message: ServerMessage): void;
  sendDebugState(connection: GameplayConnection): void;
  broadcastDebugState(): void;
}

/** Dispatch already authenticated and validated messages. The gateway owns the socket. */
export function createAuthenticatedDispatch(options: GameplayGatewayOptions, transport: AuthenticatedTransport) {
  const recentCommands = new Map<string, Map<string, ServerMessage>>();
  const delayBatches = new ArmyDelayBatches();
  function dispatch(
    connection: GameplayConnection,
    socketId: number,
    message: Exclude<ClientMessage, { type: 'authenticate' | 'ping' | 'clientDiagnostic' }>,
  ): void {
    if (message.type === 'cancelArmyDelayBatch') {
      delayBatches.cancel(connection, message.batchId);
      return;
    }
    if (message.type === 'devUnlockDebug') {
      if (!connection.debugEntitled) {
        transport.send(connection, {
          type: 'error', code: 'unauthorized_debug',
          message: 'This account is not entitled to debug controls.',
        });
        return;
      }
      if (!passwordMatches(message.password, options.debugPassword)) {
        options.log('warn', 'debug_unlock_failed', { accountId: connection.accountId, countryId: connection.countryId });
        transport.send(connection, { type: 'devDebugAccess', enabled: false, message: 'Incorrect debug password.' });
        return;
      }
      if (!connection.debugEnabled) {
        connection.debugEnabled = true;
        const projection = options.runtime.projection(
          connection.countryId, options.devSimSpeed.get(),
        );
        deliverBaseline(connection, {
          type: 'baseline', revision: options.revision(), state: projection,
          catalogs: options.runtime.catalogs, clock: options.clock.snapshot(),
        }, transport.send);
        options.log('info', 'debug_unlocked', { accountId: connection.accountId, countryId: connection.countryId });
      }
      transport.send(connection, { type: 'devDebugAccess', enabled: true, message: 'World Inspector unlocked.' });
      transport.sendDebugState(connection);
      return;
    }
    if (message.type === 'devSetSimSpeed' || message.type === 'devSetClock' || message.type === 'devLinkClockTimezone') {
      if (!connection.debugEnabled) {
        transport.send(connection, {
          type: 'error', code: 'unauthorized_debug',
          message: 'Debug controls are disabled on this deployment.',
        });
        return;
      }
      options.beforeDebugChange();
      if (message.type === 'devSetSimSpeed') {
        if (message.track) options.devSimSpeed.set(message.multiplier, message.track);
        else options.devSimSpeed.set(message.multiplier);
        options.publishNow();
        transport.broadcastDebugState();
        return;
      }
      if (message.type === 'devSetClock') options.clock.setEpoch(message.epochMs);
      else options.clock.linkTimezone(message.timeZone);
      options.publishNow();
      transport.broadcast({ type: 'clockSync', clock: options.clock.snapshot() });
      options.saveGameInBackground();
      transport.broadcastDebugState();
      return;
    }
    if (message.type === 'devSetWeather') {
      options.runtime.setWeatherMode(message.mode);
      options.publishNow();
      options.saveGameInBackground();
      return;
    }
    if (message.type === 'devCheatBuild' || message.type === 'devCheatSpawnUnit'
      || message.type === 'devCheatGiveResource') {
      const result = message.type === 'devCheatBuild'
        ? options.runtime.cheatBuild(message.provinceId, message.buildingId, message.level)
        : message.type === 'devCheatSpawnUnit'
          ? options.runtime.cheatSpawnUnit(message.provinceId, message.countryId, message.unitTypeId)
          : options.runtime.cheatGiveResource(message.countryId, message.resource, message.amount);
      const action = message.type === 'devCheatBuild' ? 'build'
        : message.type === 'devCheatSpawnUnit' ? 'spawn' : 'resource';
      options.log(result.ok ? 'info' : 'warn', 'debug_cheat', {
        action, accountId: connection.accountId, countryId: connection.countryId, result: result.message,
      });
      if (result.ok) {
        options.publishNow();
        options.saveGameInBackground();
      }
      transport.send(connection, { type: 'devCheatResult', action, ...result });
      return;
    }
    if (message.type === 'resync') {
      options.log('warn', 'client_resync_requested', {
        socketId, accountId: connection.accountId, countryId: connection.countryId,
        clientRevision: message.afterRevision ?? null, serverRevision: options.revision(),
        bufferedAmount: connection.socket.bufferedAmount,
      });
      const projection = options.runtime.projection(
        connection.countryId, options.devSimSpeed.get(),
      );
      deliverBaseline(connection, {
        type: 'baseline', revision: options.revision(), state: projection,
        catalogs: options.runtime.catalogs, clock: options.clock.snapshot(),
      }, transport.send);
      return;
    }

    const accountCommands = recentCommands.get(connection.accountId)
      ?? new Map<string, ServerMessage>();
    recentCommands.set(connection.accountId, accountCommands);
    const existing = accountCommands.get(message.commandId);
    if (existing) {
      transport.send(connection, existing);
      return;
    }
    const commandStarted = performance.now();
    const prepared = message.command.type === 'delayArmies' ? delayBatches.prepare(connection, message.command) : undefined;
    const staged = prepared?.kind === 'staged';
    const result: CommandResult = staged ? { ok: true }
      : prepared?.kind === 'rejected' ? { ok: false, reason: prepared.reason }
      : options.runtime.command(connection.countryId, prepared?.kind === 'ready' ? prepared.command : message.command);
    const executionMilliseconds = performance.now() - commandStarted;
    const publishStarted = performance.now();
    if (result.ok && !staged) options.publishNow();
    const publishMilliseconds = performance.now() - publishStarted;
    const acknowledgement: ServerMessage = {
      type: 'commandAck', commandId: message.commandId, ok: result.ok,
      ...(result.ok && !staged ? { appliedRevision: connection.revision } : {}),
      ...(message.command.type === 'delayArmies' && message.command.batch ? {
        delayBatch: { id: message.command.batch.id, status: staged ? 'staged' as const : 'complete' as const },
      } : {}),
      ...(result.ok && result.armyId ? { armyId: result.armyId } : {}),
      ...(result.armyResults ? { armyResults: result.armyResults } : {}),
      ...(result.reason ? { reason: result.reason } : {}),
      ...(result.requiredWarCountryIds?.length
        ? { requiredWarCountryIds: result.requiredWarCountryIds } : {}),
    };
    accountCommands.set(message.commandId, acknowledgement);
    if (accountCommands.size > 256) accountCommands.delete(accountCommands.keys().next().value!);
    transport.send(connection, acknowledgement);
    // The coordinator defers snapshot work to the next I/O turn. Preserve the
    // existing state-before-ack ordering without cloning in the command path.
    if (result.ok && !staged) options.saveGameInBackground();
    options.log(result.ok ? 'info' : 'warn', 'command_processed', {
      socketId, accountId: connection.accountId, countryId: connection.countryId,
      commandId: diagnosticId(message.commandId), commandType: message.command.type, ok: result.ok,
      ...(options.clientLog ? { parameters: commandContext(message.command) } : {}),
      ...(staged ? { staged: true } : {}),
      reason: result.reason ?? null, revision: connection.revision,
      milliseconds: performance.now() - commandStarted,
      executionMilliseconds, publishMilliseconds,
    });
  }
  return Object.assign(dispatch, { disconnect: (connection: GameplayConnection) => delayBatches.disconnect(connection) });
}
