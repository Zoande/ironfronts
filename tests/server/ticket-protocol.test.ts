import { describe, expect, it } from 'vitest';
import {
  clientMessageSchema, commandPayloadSchema, GAME_ID, PROTOCOL_VERSION, serverMessageSchema,
} from '../../packages/protocol/src/index';
import { createGameTickets } from '@elitedevs-org/auth/game-ticket';

describe('game tickets and command wire schema', () => {
  it('keeps gameplay authenticate compatible with an opaque issued ticket', () => {
    const tickets = createGameTickets({
      application: 'ironfronts', audience: GAME_ID, protocolVersion: PROTOCOL_VERSION,
      signingKeyId: 'current', keys: { current: 'synthetic-protocol-fixture-key-123456' },
    });
    const ticket = tickets.issue(
      { accountId: 'account-fixture', sessionId: 'session-fixture', accountVersion: 1 },
      { countryId: 7, debugEntitled: false },
    );
    expect(clientMessageSchema.parse({ type: 'authenticate', protocolVersion: PROTOCOL_VERSION, ticket }))
      .toEqual({ type: 'authenticate', protocolVersion: PROTOCOL_VERSION, ticket });
  });

  it('strips forged ownership fields from network commands', () => {
    const parsed = commandPayloadSchema.parse({ type: 'stopArmy', armyId: 'army-1', countryId: 999 });
    expect(parsed).toEqual({ type: 'stopArmy', armyId: 'army-1' });
    expect('countryId' in parsed).toBe(false);
  });

  it('accepts typed v3 attack, retreat, and split commands', () => {
    expect(commandPayloadSchema.parse({
      type: 'attackArmy', armyId: 'army-1', target: { kind: 'army', armyId: 'army-2' },
    })).toMatchObject({ target: { kind: 'army', armyId: 'army-2' } });
    expect(commandPayloadSchema.parse({
      type: 'retreatArmy', armyId: 'army-1', x: 700, z: 900,
    }).type).toBe('retreatArmy');
    const split = { type: 'splitArmy', armyId: 'army-1', groups: [{ typeId: 'infantry', count: 2 }] };
    const attackTarget = { kind: 'army', armyId: 'army-2' };
    expect(commandPayloadSchema.parse({ ...split, x: 10, z: 20 }).type).toBe('splitArmy');
    expect(commandPayloadSchema.parse({ ...split, attackTarget })).toMatchObject({ attackTarget });
    expect(commandPayloadSchema.safeParse({ ...split, x: 10, z: 20, attackTarget }).success).toBe(false);
  });

  it('validates diplomacy commands and strips forged sender ids', () => {
    expect(commandPayloadSchema.parse({
      type: 'sendDiplomaticMessage', targetCountryId: 2, body: 'Hello', countryId: 999,
    })).toEqual({ type: 'sendDiplomaticMessage', targetCountryId: 2, body: 'Hello' });
    expect(commandPayloadSchema.parse({
      type: 'proposeDiplomacy', targetCountryId: 2, proposal: 'alliance', countryId: 999,
    })).toEqual({ type: 'proposeDiplomacy', targetCountryId: 2, proposal: 'alliance' });
    expect(commandPayloadSchema.parse({
      type: 'respondDiplomacy', proposalId: 'proposal-1', accept: true, countryId: 999,
    })).toEqual({ type: 'respondDiplomacy', proposalId: 'proposal-1', accept: true });
    expect(commandPayloadSchema.parse({
      type: 'declareWar', targetCountryId: 2, countryId: 999,
    })).toEqual({ type: 'declareWar', targetCountryId: 2 });
    expect(commandPayloadSchema.parse({
      type: 'endAlliance', targetCountryId: 2, countryId: 999,
    })).toEqual({ type: 'endAlliance', targetCountryId: 2 });
    expect(() => commandPayloadSchema.parse({
      type: 'sendDiplomaticMessage', targetCountryId: 2, body: 'x'.repeat(501),
    })).toThrow();
    expect(() => commandPayloadSchema.parse({
      type: 'proposeDiplomacy', targetCountryId: 2, proposal: 'surrender',
    })).toThrow();
  });

  it('validates visual-clock, weather, and cheat controls', () => {
    expect(clientMessageSchema.parse({ type: 'devSetClock', epochMs: 13.5 }))
      .toEqual({ type: 'devSetClock', epochMs: 13.5 });
    expect(clientMessageSchema.parse({ type: 'devLinkClockTimezone', timeZone: 'Europe/Amsterdam' }))
      .toEqual({ type: 'devLinkClockTimezone', timeZone: 'Europe/Amsterdam' });
    expect(clientMessageSchema.parse({ type: 'devSetWeather', mode: 'automatic' }))
      .toEqual({ type: 'devSetWeather', mode: 'automatic' });
    expect(serverMessageSchema.parse({
      type: 'devDiagnostics', requestedSpeed: 100, effectiveSpeed: 99.5,
      pendingSimulationSeconds: 0, lastPumpSteps: 2, lastPumpMilliseconds: 1,
      overloaded: false, devControlsEnabled: true,
    })).toMatchObject({ type: 'devDiagnostics', requestedSpeed: 100 });
    expect(clientMessageSchema.parse({ type: 'devCheatBuild', provinceId: 4, buildingId: 'industry', level: 5 }))
      .toMatchObject({ type: 'devCheatBuild', level: 5 });
  });

  it('accepts bounded browser diagnostics and rejects structured payload injection', () => {
    expect(clientMessageSchema.parse({
      type: 'clientDiagnostic', level: 'warn', event: 'revision_mismatch',
      clientEpochMs: 123, fields: { localRevision: 4, online: true, reason: null },
    })).toMatchObject({ type: 'clientDiagnostic', event: 'revision_mismatch' });
    expect(clientMessageSchema.safeParse({
      type: 'clientDiagnostic', level: 'info', event: 'bad', clientEpochMs: 123,
      fields: { nested: { secret: 'not accepted' } },
    }).success).toBe(false);
  });

  it('requires kind-specific event identity and ownership fields', () => {
    const envelope = (event: unknown) => ({ type: 'delta', fromRevision: 0, revision: 1,
      delta: { changed: {}, upserts: {}, removals: {}, redactions: [] }, events: [event] });
    expect(serverMessageSchema.safeParse(envelope({ id: 'event-1', kind: 'unitCompleted', provinceId: 2, unitTypeId: 'infantry' })).success).toBe(false);
    expect(serverMessageSchema.safeParse(envelope({ id: 'event-1', kind: 'unitCompleted', ownerCountryId: 1,
      provinceId: 2, unitTypeId: 'infantry', armyId: 'army-3', x: 10, z: 20 })).success).toBe(true);
    expect(serverMessageSchema.safeParse(envelope({ id: 'event-2', kind: 'engaged', attacker: 1, defender: 2,
      battleId: 'battle-1', frontId: 'front-1' })).success).toBe(false);
    expect(serverMessageSchema.safeParse(envelope({ id: 'event-2', kind: 'engaged', attacker: 1, defender: 2,
      battleId: 'battle-1', frontId: 'front-1', x: 10, z: 20 })).success).toBe(true);
  });

});
