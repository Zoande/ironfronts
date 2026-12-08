import { startArmyUpgrade } from './units/upgrades';
import { relationOf } from './game-state';
import { computeArmyVisibility } from './visibility';
import { ensureArmyNameOrigin, isNativeNavy } from './units/army';
import { unitType } from './units/unit-catalog';
import { issuePatrol } from './air/operations';
/** Authoritative gameplay command boundary and ownership gate. */

import { validateRally } from './commands/rally';
import type { QueuedArmyOrder } from './units/army';
import { startResearch } from './technology';
import type { SimContext } from './sim-context';
import { issueMoveOrder, issueStop } from './units/movement';
import { scheduleArmyDelays } from './movement/delay';
import { issueManualRetreat } from './combat';
import { queueUnit } from './production';
import { queueBuilding } from './construction';
import { cancelProvinceOrder } from './commands/cancel-province-order';
import { issueAttack } from './commands/attack';
import { issueSplit } from './commands/split';
import { issueStrike } from './strike';
import {
  declareWar, endAlliance, proposeDiplomacy, respondDiplomacy, sendDiplomaticMessage,
} from './diplomacy';
import { proposeResourceTrade, respondResourceTrade } from './trade';
import { cancelMarketOrder, fillMarketOrder, placeMarketOrder } from './economy/market';
import { proposeTreaty, respondTreaty } from './diplomacy/treaties';
import type { CommandResult, GameCommand } from './commands/types';

export type {
  AttackCommand, AttackTarget, BuildCommand, CommandResult,
  GameCommand, GameCommandType, MoveArmyCommand, ProduceCommand, RallyCommand,
  RetreatArmyCommand, SplitArmyCommand, StopArmyCommand, RenameArmyCommand, SetStanceCommand, DeclareWarCommand,
  EndAllianceCommand, ProposeDiplomacyCommand, RespondDiplomacyCommand,
  SendDiplomaticMessageCommand, StrikeCommand, ResearchCommand,
  MarketCommand, ProposeResourceTradeCommand, RespondResourceTradeCommand,
} from './commands/types';

function controlsArmy(ctx: SimContext, countryId: number, armyId: string): boolean {
  return ctx.state.armies[armyId]?.ownerCountryId === countryId;
}

function queuedCommand(armyId: string, countryId: number, order: QueuedArmyOrder): GameCommand {
  if (order.kind === 'move') return { type: 'moveArmy', armyId, countryId, x: order.x, z: order.z };
  return { type: 'attackArmy', armyId, countryId, target: order.kind === 'attackArmy'
    ? { kind: 'army', armyId: order.targetArmyId }
    : { kind: 'province', provinceId: order.provinceId, x: order.x, z: order.z } };
}

/** Dispatch through the same rules after arrival, without a browser driving the queue. */
export function advanceQueuedArmyOrders(ctx: SimContext): void {
  for (const army of Object.values(ctx.state.armies)) {
    if (army.upgrade || (army.status !== 'idle' && army.status !== 'atSea') || army.order || army.battleFrontIds?.length
      || army.air?.refuelRemaining || army.air?.mission || army.air?.queued || army.air?.groundOrder || !army.queuedOrders?.length) continue;
    const next = army.queuedOrders.shift()!;
    const result = applyImmediateCommand(ctx, queuedCommand(army.id, army.ownerCountryId, next));
    if (!result.ok) {
      army.queuedOrders = [];
      army.queuedOrderError = result.reason ?? 'Queued order could not be executed.';
    }
  }
}

export function applyCommand(ctx: SimContext, command: GameCommand): CommandResult {
  if ('armyId' in command && !controlsArmy(ctx, command.countryId, command.armyId)) {
    return { ok: false, reason: 'Not your army.' };
  }
  if ('armyId' in command && ctx.state.armies[command.armyId]?.upgrade
    && !['renameArmy', 'setStance'].includes(command.type)) return { ok: false, reason: 'This army cannot receive orders until its upgrade completes.' };
  if ((command.type === 'moveArmy' || command.type === 'attackArmy') && command.enqueue) {
    const army = ctx.state.armies[command.armyId];
    if ((army.queuedOrders?.length ?? 0) >= 32) return { ok: false, reason: 'Order queue is full (32 orders).' };
    let order: QueuedArmyOrder;
    if (command.type === 'moveArmy') order = { kind: 'move', x: command.x, z: command.z };
    else if (command.target.kind === 'army') {
      const target = ctx.state.armies[command.target.armyId];
      if (!target) return { ok: false, reason: 'No valid hostile force.' };
      // Prevent an impossible queued attack from silently clearing the rest
      // of the queue only when it eventually reaches the front.
      if (target.ownerCountryId === army.ownerCountryId) {
        return { ok: false, reason: 'That is one of your own forces.' };
      }
      const visibility = computeArmyVisibility(ctx.state, ctx.world, army.ownerCountryId).get(target.id);
      if (!visibility || visibility === 'hidden') return { ok: false, reason: 'No valid hostile force.' };
      if (relationOf(ctx.state, army.ownerCountryId, target.ownerCountryId) === 'allied') {
        return { ok: false, reason: 'That is an allied force.' };
      }
      order = { kind: 'attackArmy', targetArmyId: command.target.armyId };
    } else {
      if (isNativeNavy(army)) return { ok: false, reason: 'Fleets cannot capture land. Select an enemy force to bombard.' };
      if (army.units.length && army.units.every((group) => unitType(group.typeId).category === 'artillery')) {
        return { ok: false, reason: 'Artillery-only armies must select an enemy currently in range.' };
      }
      const provinceId = command.target.provinceId;
      const province = ctx.world.provinces.find(p => p.id === provinceId);
      if (!province) return { ok: false, reason: 'Unknown province.' };
      if ((command.target.x === undefined) !== (command.target.z === undefined)) {
        return { ok: false, reason: 'Attack point is incomplete.' };
      }
      if (command.target.x !== undefined && command.target.z !== undefined
        && ctx.world.provinceAt(command.target.x, command.target.z) !== provinceId) {
        return { ok: false, reason: 'Attack point does not belong to that province.' };
      }
      const ownerId = ctx.state.provinceOwners[provinceId] ?? 0;
      if (ownerId === army.ownerCountryId) {
        return { ok: false, reason: 'You already hold that province — move there instead.' };
      }
      if (ownerId > 0 && relationOf(ctx.state, army.ownerCountryId, ownerId) === 'allied') {
        return { ok: false, reason: 'That province belongs to an ally — move there instead.' };
      }
      order = { kind: 'attackProvince', provinceId: province.id,
        x: command.target.x ?? province.center[0], z: command.target.z ?? province.center[1] };
    }
    if ('x' in order && (!Number.isFinite(order.x) || !Number.isFinite(order.z)
      || order.x < 0 || order.x > ctx.world.width || order.z < 0 || order.z > ctx.world.height)) {
      return { ok: false, reason: 'Target is outside the world.' };
    }
    if ((army.status === 'idle' || army.status === 'atSea') && !army.order && !army.queuedOrders?.length
      && !army.air?.mission && !army.air?.queued && !army.air?.groundOrder && !army.air?.refuelRemaining) {
      const result = applyImmediateCommand(ctx, { ...command, enqueue: false });
      if (result.ok) army.queuedOrderError = null;
      return result;
    }
    (army.queuedOrders ??= []).push(order);
    army.queuedOrderError = null;
    return { ok: true };
  }
  const result = applyImmediateCommand(ctx, command);
  if (result.ok && 'armyId' in command
    && ['moveArmy','attackArmy','patrolArmy','stopArmy','retreatArmy','splitArmy'].includes(command.type)) {
    const army = ctx.state.armies[command.armyId];
    if (army) { army.queuedOrders = []; army.queuedOrderError = null; }
  }
  return result;
}

function applyImmediateCommand(ctx: SimContext, command: GameCommand): CommandResult {
  if ('armyId' in command && !controlsArmy(ctx, command.countryId, command.armyId)) {
    return { ok: false, reason: 'Not your army.' };
  }
  switch (command.type) {
    case 'delayArmies':
      return scheduleArmyDelays(ctx, command.countryId, command.armies, command.schedule);
    case 'upgradeArmy':
      return startArmyUpgrade(ctx, ctx.state.armies[command.armyId], command.quoteKey, command.groups);
    case 'moveArmy':
      return issueMoveOrder(
        ctx, command.armyId, command.x, command.z, 'move',
        { kind: 'position', x: command.x, z: command.z }, command.confirmedWarCountryIds,
        [ctx.state.provinceOwners[ctx.world.provinceAt(command.x, command.z)] ?? 0],
      );
    case 'attackArmy':
      return issueAttack(ctx, command);
    case 'patrolArmy':
      return issuePatrol(ctx, ctx.state.armies[command.armyId], command.x, command.z, command.confirmedWarCountryIds);
    case 'retreatArmy':
      return issueManualRetreat(ctx, command.armyId, command.x, command.z);
    case 'splitArmy':
      return issueSplit(ctx, command);
    case 'stopArmy':
      return issueStop(ctx, command.armyId)
        ? { ok: true } : { ok: false, reason: 'Army cannot stop now.' };
    case 'renameArmy': {
      const name = command.name.trim();
      if (!name || name.length > 24) return { ok: false, reason: 'Army names must be 1 to 24 characters.' };
      const army = ctx.state.armies[command.armyId]!;
      if (army.name !== name || ensureArmyNameOrigin(army).kind !== 'custom') {
        army.nameOrigin = { kind: 'custom', namedAtEpochMs: ctx.wallTimeMs ?? Date.now(), armyId: army.id };
      }
      army.name = name;
      return { ok: true };
    }
    case 'setStance':
      ctx.state.armies[command.armyId]!.stance = command.stance;
      return { ok: true };
    case 'produce':
      if (ctx.state.provinceOwners[command.provinceId] !== command.countryId) {
        return { ok: false, reason: 'Not your province.' };
      }
      return queueUnit(ctx, command.provinceId, command.unitTypeId, command.countryId);
    case 'build':
      if (ctx.state.provinceOwners[command.provinceId] !== command.countryId) {
        return { ok: false, reason: 'Not your province.' };
      }
      return queueBuilding(ctx, command.provinceId, command.buildingId, command.countryId);
    case 'cancelProvinceOrder':
      return cancelProvinceOrder(ctx, command);
    case 'research':
      return startResearch(ctx.state.countries[command.countryId], command.branch);
    case 'setRally': {
      if (ctx.state.provinceOwners[command.provinceId] !== command.countryId) {
        return { ok: false, reason: 'Not your province.' };
      }
      if (command.target) {
        // Reject a rally the produced unit could never march to — otherwise it
        // spawns and silently ignores the order. Same reachability test the
        // spawn uses: the province's node and the rally node must share a
        // road-graph component.
        const result = validateRally(ctx, command.countryId, command.provinceId, command.target);
        if (!result.ok) return result;
      }
      if (command.target) ctx.state.rallyPoints[command.provinceId] = { ...command.target };
      else delete ctx.state.rallyPoints[command.provinceId];
      return { ok: true };
    }
    case 'sendDiplomaticMessage':
      return sendDiplomaticMessage(ctx.state, command.countryId, command.targetCountryId, command.body);
    case 'proposeDiplomacy':
      return proposeDiplomacy(ctx.state, command.countryId, command.targetCountryId, command.proposal);
    case 'respondDiplomacy':
      return respondDiplomacy(ctx.state, command.countryId, command.proposalId, command.accept);
    case 'declareWar':
      return declareWar(ctx.state, command.countryId, command.targetCountryId);
    case 'endAlliance':
      return endAlliance(ctx.state, command.countryId, command.targetCountryId);
    case 'strike':
      return issueStrike(ctx, command);
    case 'proposeTreaty':
      return proposeTreaty(ctx, command.countryId, command.targetCountryId,
        { name: command.name, articles: command.articles, kind: command.kind, durationDays: command.durationDays }, command.amendId);
    case 'respondTreaty':
      return respondTreaty(ctx, command.countryId, command.treatyId, command.action);
    case 'marketPlaceOrder':
      return placeMarketOrder(ctx.state, command.countryId, command.side, command.resource, command.amount, command.priceCents);
    case 'marketFillOrder':
      return fillMarketOrder(ctx.state, command.countryId, command.orderId, command.amount);
    case 'marketCancelOrder':
      return cancelMarketOrder(ctx.state, command.countryId, command.orderId);
    case 'proposeResourceTrade':
      return proposeResourceTrade(ctx.state, command.countryId, command.targetCountryId, command.offer, command.request);
    case 'respondResourceTrade':
      return respondResourceTrade(ctx.state, command.countryId, command.proposalId, command.accept);
  }
}
