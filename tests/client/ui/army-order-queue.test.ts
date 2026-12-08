import { describe, expect, it, vi } from 'vitest';
import { createSelection } from '../../../src/app/selection';
import { createSelectionViews } from '../../../src/app/selection-views';
import { RemoteGameSession, type GroupArmyCommand } from '../../../src/client/remote-session';
import type { WorldRenderer } from '../../../src/renderer';
import type { AudioManager } from '../../../src/audio/audio-manager';
import { createInitialState, createUiStore } from '../../../src/ui/ui-state';
import { chooseArmyUpgrade } from '../../../src/ui/army-upgrade-dialog';
import { showArmyDelayDialog } from '../../../src/ui/army-delay-dialog';
import { projectFor } from '../../../apps/game-server/src/projection';
import { army, fixture } from '../../helpers/simulation';
import { unitType } from '../../../src/game/units/unit-catalog';
import { initialTechnologyLevels } from '../../../src/game/technology';
import { applyCommand } from '../../../src/game/commands';
import type { GameCommand } from '../../../src/game/commands/types';
import { createTransportManifestation } from '../../../src/game/naval/transport';

vi.mock('../../../src/ui/army-upgrade-dialog', () => ({ chooseArmyUpgrade: vi.fn() }));
vi.mock('../../../src/ui/army-delay-dialog', () => ({ showArmyDelayDialog: vi.fn() }));

function setup() {
  const context = fixture();
  const { graph, state, world } = context;
  const nodeAt = (x: number, z: number) => graph.nodeX.findIndex((value, i) => value === x && graph.nodeZ[i] === z);
  state.armies.a = army('a', 1, 100, 100, nodeAt(100, 100), 'infantry', 2);
  state.armies.a.units[0].hp = 150;
  state.armies.b = army('b', 1, 100, 300, nodeAt(100, 300), 'infantry', 1);
  state.armies.b.units[0].hp = 50;
  state.armies.c = army('c', 1, 300, 100, nodeAt(300, 100), 'artillery', 1);
  state.armies.enemy = army('enemy', 2, 500, 100, nodeAt(500, 100), 'infantry', 1);
  state.relations['1:2'] = 'war';
  state.provinceOwners[13] = 2;
  state.countries[1].technologies = { ...initialTechnologyLevels(), infantry: 2, artillery: 2 };
  for (const resource of ['funds', 'food', 'metal', 'oil'] as const) state.countries[1].stockpile[resource] = 10_000;
  const hits: Record<number, string[]> = { 10: ['a'], 20: ['b'], 30: ['c'], 40: ['enemy'], 45: ['a', 'enemy'] };
  const submitArmyCommands = vi.fn(async (commands: readonly GroupArmyCommand[]) =>
    commands.map(() => ({ ok: true, reason: undefined as string | undefined })));
  const testSession = {
    state: projectFor(state, world, graph, 1),
    get ownCountry() { return this.state.ownCountry; },
    playerCountryId: 1, fresh: true,
    army(id: string) { return this.state.armies[id] ?? null; },
    ownsArmy(id: string) { return this.army(id)?.own ?? false; },
    ownsProvince: (id: number) => state.provinceOwners[id] === 1,
    describeProvince: RemoteGameSession.prototype.describeProvince,
    pendingForProvince: () => false,
    unit: unitType, pendingForArmy: () => false, speedFor: () => 1, serverNow: () => 0,
    submitArmyCommands,
    queueArmyOrder: vi.fn(() => ({ ok: true })),
    orderMove: vi.fn(() => ({ ok: true })),
    orderStop: vi.fn(), orderStance: vi.fn(),
    orderArmyDelay: vi.fn(async () => ({ ok: true })),
  };
  const renderer = {
    pickArmyAt: (x: number) => hits[x]?.[0] ?? null,
    pickArmiesAt: (x: number) => hits[x] ?? [],
    groundPointAt: (x: number) => x === 40 ? [500, 100] : x === 70 ? [300, 100] : [100, 300],
    provinceIdAtWorld: (x: number) => x === 500 ? 13 : 10,
    pickProvinceCenterAt: (x: number) => x === 40 ? 13 : null,
    provinceCenter: () => [500, 100], clearProvinceSelection: vi.fn(),
    provinceName: (id: number) => `Province ${id}`,
  } as unknown as WorldRenderer;
  const store = createUiStore(createInitialState());
  const notify = vi.fn(), cue = vi.fn();
  const session = testSession as unknown as RemoteGameSession;
  const select = createSelection(session, renderer, store, { playUiCue: cue } as unknown as AudioManager, notify, vi.fn(), new AbortController().signal);
  const click = (x: number, shift = false) => select.mapClick(x, 0, shift);
  const reproject = () => { testSession.state = projectFor(state, world, graph, 1); select.refreshArmy(); };
  return { context, select, click, reproject, store, testSession, submitArmyCommands, notify, cue };
}

describe('army selection and order queue', () => {
  it('links army and province flag views to their foreign player owner', () => {
    const { click, context, reproject, store, testSession } = setup();
    const { projectSelectedProvince } = createSelectionViews(testSession as unknown as RemoteGameSession);
    click(10);
    expect(store.get().selectedArmy?.diplomacyCountryId).toBeUndefined();
    click(40);
    expect(store.get().selectedArmy?.diplomacyCountryId).toBe(2);
    expect(projectSelectedProvince(13, 'Border province', 'Plains').diplomacyCountryId).toBe(2);

    context.state.countries[2].controller = 'ai';
    reproject();
    expect(store.get().selectedArmy?.diplomacyCountryId).toBeUndefined();
    expect(projectSelectedProvince(13, 'Border province', 'Plains').diplomacyCountryId).toBeUndefined();
  });

  it('reports Delay eligibility and locks the live dialog to the original orders and selection', async () => {
    const { click, select, store, testSession, context, reproject } = setup();
    click(10);
    expect(store.get().selectedArmy).toMatchObject({ canDelay: false, delayDisabledReason: 'Issue a movement order first.' });
    expect(applyCommand(context, { type: 'moveArmy', armyId: 'a', x: 300, z: 100, countryId: 1 }).ok).toBe(true);
    reproject();
    click(20, true);
    click(30, true);
    expect(store.get().selectedArmy).toMatchObject({ canDelay: true });
    select.handleArmyCommand('delay');
    const modal = vi.mocked(showArmyDelayDialog).mock.lastCall![0];
    expect(modal.read().rows).toMatchObject([{ id: 'a', travelMs: expect.any(Number) },
      { id: 'b', reason: 'Issue a movement order first.' }, { id: 'c', reason: 'Issue a movement order first.' }]);
    const orderSerial = modal.read().rows[0].orderSerial!;
    await modal.submit([{ armyId: 'a', orderSerial }], { kind: 'offset', waitMs: 0 });
    expect(testSession.orderArmyDelay).toHaveBeenCalledWith([{ armyId: 'a', orderSerial }], { kind: 'offset', waitMs: 0 }, modal.signal);
    expect(applyCommand(context, { type: 'moveArmy', armyId: 'a', x: 400, z: 100, countryId: 1 }).ok).toBe(true);
    delete context.state.armies.b;
    reproject();
    expect(modal.signal.aborted).toBe(false);
    expect(modal.read().rows[0].reason).toMatch(/Movement order changed/);
    expect(modal.read().rows[1].reason).toMatch(/no longer available/);
    testSession.fresh = false;
    expect(modal.read().rows[0].reason).toMatch(/game server/);
    click(30);
    expect(modal.signal.aborted).toBe(true);
  });

  it('cancels the delay dispatch lifetime when its dialog closes without cancelling a later dialog', () => {
    const { click, select, context, reproject } = setup();
    click(10);
    expect(applyCommand(context, { type: 'moveArmy', armyId: 'a', x: 300, z: 100, countryId: 1 }).ok).toBe(true);
    reproject();
    select.handleArmyCommand('delay');
    const first = vi.mocked(showArmyDelayDialog).mock.lastCall![0];
    expect(first.signal.aborted).toBe(false);
    first.onDismiss?.();
    expect(first.signal.aborted).toBe(true);
    select.handleArmyCommand('delay');
    const second = vi.mocked(showArmyDelayDialog).mock.lastCall![0];
    expect(second.signal.aborted).toBe(false);
    first.onDismiss?.();
    expect(second.signal.aborted).toBe(false);
    second.onDismiss?.();
    expect(second.signal.aborted).toBe(true);
  });

  it('toggles three owned armies, preserves overlap cycling and province selection, and inspects foreigners individually', () => {
    const { click, select, store } = setup();
    expect(click(10)).toBe(true);
    expect(store.get().selectedArmy).toMatchObject({ id: 'a' });
    click(20, true);
    click(30, true);
    expect([...select.selectedArmyIds]).toEqual(['a', 'b', 'c']);
    click(40, true);
    expect([...select.selectedArmyIds]).toEqual(['a', 'b', 'c']);
    click(20, true);
    expect([...select.selectedArmyIds]).toEqual(['a', 'c']);
    click(10);
    expect(store.get().selectedArmy).toMatchObject({ id: 'a' });
    expect(click(10)).toBe(false); // The renderer can now select the province underneath.
    click(45);
    click(45);
    expect(store.get().selectedArmy).toMatchObject({ id: 'enemy', own: false });
    click(20, true);
    expect([...select.selectedArmyIds]).toEqual(['b']);
    select.onKey({ key: 'Escape' } as KeyboardEvent);
    expect(store.get().selectedArmy).toBeNull();
  });

  it('sums HP, troops and base damage, weights composition and restores the original panel after losses', () => {
    const { click, select, store, testSession } = setup();
    testSession.state.armies.b.status = 'moving';
    testSession.state.armies.b.composition = { ...testSession.state.armies.b.composition!, stance: 'defend' };
    click(10);
    click(20, true);
    click(30, true);
    const group = store.get().selectedArmy;
    expect(group).toMatchObject({ kind: 'group', name: '3 armies selected', hp: 270, maxHp: 370,
      troopCount: 4, shipCount: 0, unitCount: 4, activity: 'Mixed activities', mixedStance: true,
      canSplit: false, canRetreat: false });
    expect(group).not.toHaveProperty('id');
    expect(group?.health).toBeCloseTo(270 / 370);
    expect(group?.groups?.find(g => g.typeId === 'infantry')).toMatchObject({ count: 3, health: 2 / 3 });
    expect(group?.attack?.soft).toBeCloseTo(3 * unitType('infantry').attack.soft + unitType('artillery').attack.soft);
    expect(group?.supply).toBeUndefined();
    expect(group?.arrivalSeconds).toBeUndefined();
    delete testSession.state.armies.b; // Destroyed or absorbed into a merge.
    testSession.state.armies.c.own = false;
    select.pruneArmies();
    expect([...select.selectedArmyIds]).toEqual(['a']);
    expect(store.get().selectedArmy).toMatchObject({ id: 'a' });
    select.handleArmyCommand('deselect');
    expect(store.get().selectedArmy).toBeNull();
  });

  it('queues armed Shift-clicks for single and grouped armies, and exits targeting after an immediate order', async () => {
    const { click, select, testSession, submitArmyCommands } = setup();
    click(10);
    select.handleArmyCommand('move');
    click(70, true);
    expect(testSession.queueArmyOrder).toHaveBeenCalledWith('a', { kind: 'move', x: 300, z: 100 });
    expect(select.targetingMode).toBe('move');
    click(70);
    expect(testSession.orderMove).toHaveBeenCalledWith('a', 300, 100, 'move');
    click(20, true);
    click(30, true);
    select.handleArmyCommand('move');
    click(20, true); // Even a click directly over selected B is an order.
    click(70, true);
    expect([...select.selectedArmyIds]).toEqual(['a', 'b', 'c']);
    expect(select.targetingMode).toBe('move');
    click(70);
    expect(select.targetingMode).toBeNull();
    await vi.waitFor(() => expect(submitArmyCommands).toHaveBeenCalledTimes(3));
    const batches = submitArmyCommands.mock.calls.map(([commands]) => commands);
    expect(batches.map(batch => batch.map(order => order.armyId))).toEqual(Array(3).fill(['a', 'b', 'c']));
    expect(batches[0]).toContainEqual({ type: 'moveArmy', armyId: 'b', x: 100, z: 300, enqueue: true });
    expect(batches[2]).toContainEqual({ type: 'moveArmy', armyId: 'c', x: 300, z: 100, enqueue: false });
  });

  it('issues a replacement route from the convoy command strip while underway', () => {
    const { click, context, reproject, select, store, testSession } = setup();
    const convoy = context.state.armies.b;
    convoy.status = 'atSea';
    convoy.transport = createTransportManifestation(convoy, 2);
    convoy.order = { path: [], destX: 100, destZ: 200, edgeProgress: 10, intent: 'move' };
    reproject();
    click(20);
    expect(store.get().selectedArmy).toMatchObject({ canMove: true, canStop: true, canSplit: false });
    select.handleArmyCommand('move');
    click(70);
    expect(testSession.orderMove).toHaveBeenCalledWith('b', 300, 100, 'move');
  });

  it('counts transport hulls alongside ships and ground troops without treating cargo as a second formation', () => {
    const { click, context, reproject, store } = setup();
    const convoy = context.state.armies.b;
    convoy.status = 'atSea';
    convoy.transport = createTransportManifestation(convoy, 2);
    const fleet = context.state.armies.c;
    fleet.status = 'atSea';
    fleet.units = army('navy', 1, 0, 0, 0, 'destroyer', 1).units;
    reproject();
    click(10); click(20, true); click(30, true);
    expect(store.get().selectedArmy).toMatchObject({
      troopCount: 2, shipCount: 2, unitCount: 4,
      groups: [{ typeId: 'infantry', count: 2 }, { typeId: 'transport-l2', count: 1 }, { typeId: 'destroyer', count: 1 }],
    });
  });

  it('keeps Shift-based army attack queueing for a single battery', () => {
    const { click, select, testSession } = setup();
    click(30);
    select.handleArmyCommand('attack');
    click(40, true);
    expect(select.targetingMode).toBe('attack');
    expect(testSession.queueArmyOrder).toHaveBeenCalledWith('c', { kind: 'attackArmy', targetArmyId: 'enemy' });
  });

  it('chooses province attacks for land troops and army attacks for batteries and fleets at the same city', async () => {
    const { click, select, testSession, submitArmyCommands } = setup();
    const fleet = testSession.state.armies.b;
    fleet.status = 'atSea';
    fleet.composition = { ...fleet.composition!, domain: 'naval', groups: [{ typeId: 'battleship', count: 1, health: 1 }] };
    click(10);
    click(20, true);
    click(30, true);
    select.handleArmyCommand('attack');
    click(40, true);
    expect(select.targetingMode).toBe('attack');
    await vi.waitFor(() => expect(submitArmyCommands).toHaveBeenCalled());
    expect(submitArmyCommands.mock.calls[0][0]).toEqual([
      { type: 'attackArmy', armyId: 'a', enqueue: true, target: { kind: 'province', provinceId: 13, x: 500, z: 100 } },
      { type: 'attackArmy', armyId: 'b', enqueue: true, target: { kind: 'army', armyId: 'enemy' } },
      { type: 'attackArmy', armyId: 'c', enqueue: true, target: { kind: 'army', armyId: 'enemy' } },
    ]);
  });

  it('routes each army independently and consolidates feedback for mixed eligibility', async () => {
    const { click, select, context, testSession, submitArmyCommands, notify, cue } = setup();
    const destination = [300, 100] as const;
    testSession.state.armies.c.upgrade = { remainingHours: 1, totalHours: 1 };
    submitArmyCommands.mockImplementation(async commands => commands.map(command => {
      const result = applyCommand(context, { ...command, countryId: 1 } as GameCommand);
      return { ok: result.ok, reason: result.reason };
    }));
    click(10); click(20, true); click(30, true);
    cue.mockClear();
    select.handleArmyCommand('move');
    click(70);
    await vi.waitFor(() => expect(notify).toHaveBeenCalledWith('warning', 'Move issued · 2 armies', '1 skipped. Some armies are upgrading.'));
    expect(cue).toHaveBeenCalledTimes(1);
    const orders = ['a', 'b'].map(id => context.state.armies[id].order!);
    expect(orders[0].path).not.toEqual(orders[1].path);
    for (const order of orders) expect([order.destX, order.destZ]).toEqual(destination);
    expect(context.state.armies.c.order).toBeNull();
  });

  it('sends independent stops and stances and keeps each chosen refit attached to its quote', async () => {
    const { click, select, testSession, submitArmyCommands } = setup();
    for (const id of ['a', 'b']) testSession.state.armies[id].moveOrder = { x: 300, z: 100 };
    click(10); click(20, true); click(30, true);
    select.handleArmyCommand('split');
    select.handleArmyCommand('retreat');
    expect(select.targetingMode).toBeNull();
    select.handleArmyCommand('stop');
    select.handleArmyCommand('stance-defend');
    vi.mocked(chooseArmyUpgrade).mockResolvedValue(new Map([
      ['a', [{ typeId: 'infantry', count: 1 }]],
      ['b', [{ typeId: 'infantry', count: 1 }]],
    ]));
    select.handleArmyCommand('upgrade');
    await vi.waitFor(() => expect(submitArmyCommands).toHaveBeenCalledTimes(3));
    expect(submitArmyCommands.mock.calls[0][0]).toEqual(['a', 'b'].map(armyId => ({ type: 'stopArmy', armyId })));
    expect(submitArmyCommands.mock.calls[1][0]).toEqual(['a', 'b', 'c'].map(armyId => ({ type: 'setStance', armyId, stance: 'defend' })));
    expect(submitArmyCommands.mock.calls[2][0]).toEqual(['a', 'b'].map(armyId => ({
      type: 'upgradeArmy', armyId, quoteKey: testSession.state.armies[armyId].upgradeQuote?.key,
      groups: [{ typeId: 'infantry', count: 1 }],
    })));
  });

  it('discards an upgrade dialog result if selection changes while the dialog is open', async () => {
    const { click, select, submitArmyCommands } = setup();
    let accept!: (allocation: Map<string, { typeId: string; count: number }[]>) => void;
    vi.mocked(chooseArmyUpgrade).mockImplementationOnce(() => new Promise(resolve => { accept = resolve; }));
    click(10); click(20, true);
    select.handleArmyCommand('upgrade');
    const previous = vi.mocked(chooseArmyUpgrade).mock.calls.at(-1)![0];
    click(30);
    expect(previous.signal.aborted).toBe(true);
    accept(new Map([['a', [{ typeId: 'infantry', count: 1 }]]]));
    await Promise.resolve();
    expect(submitArmyCommands).not.toHaveBeenCalled();
  });
});
