import { z } from 'zod';
import { PROTOCOL_VERSION } from './version';
import { MAX_DELAY_ARMIES_PER_COMMAND, MAX_DELAY_BATCH_PARTS } from './limits';
import { SIMULATION_SPEED_TRACKS } from '../../../src/game/session/simulation-speeds';
import { TECHNOLOGY_BRANCHES } from '../../../src/game/technology-branches';
import { BUILDING_IDS } from '../../../src/game/building-ids';
import { MAX_ARMY_WAIT_MS } from '../../../src/game/movement/delay-schedule';
import { treatyIdSchema, treatyTermsSchema } from '../../../src/game/treaty-schema';
import { marketAmountSchema, marketOrderIdSchema, marketPriceSchema, marketResourceSchema, marketSideSchema } from '../../../src/game/economy/market-schema';

const confirmedWars = z.array(z.number().int().positive()).optional();
const attackTargetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('province'), provinceId: z.number().int().nonnegative(),
    x: z.number().finite().optional(), z: z.number().finite().optional(),
  }),
  z.object({ kind: z.literal('army'), armyId: z.string().min(1) }),
]);

export const commandPayloadSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('moveArmy'), armyId: z.string(), x: z.number().finite(), z: z.number().finite(), confirmedWarCountryIds: confirmedWars, enqueue: z.boolean().optional() }),
  z.object({ type: z.literal('attackArmy'), armyId: z.string(), target: attackTargetSchema, confirmedWarCountryIds: confirmedWars,
    enqueue: z.boolean().optional(), repeat: z.boolean().optional() }),
  z.object({ type: z.literal('patrolArmy'), armyId: z.string(), x: z.number().finite(), z: z.number().finite(), confirmedWarCountryIds: confirmedWars }),
  z.object({
    type: z.literal('delayArmies'),
    batch: z.object({ id: z.string().min(1).max(100), index: z.number().int().min(0).max(MAX_DELAY_BATCH_PARTS - 1),
      total: z.number().int().min(2).max(MAX_DELAY_BATCH_PARTS) }).refine(batch => batch.index < batch.total,
      'Delay part index must be smaller than its part count.').optional(),
    armies: z.array(z.object({ armyId: z.string().min(1).max(100), orderSerial: z.number().int().nonnegative() }))
      .min(1).max(MAX_DELAY_ARMIES_PER_COMMAND),
    schedule: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('offset'), waitMs: z.number().int().min(0).max(MAX_ARMY_WAIT_MS) }),
      z.object({ kind: z.literal('arrival'), arrivalEpochMs: z.number().int().positive() }),
      z.object({ kind: z.literal('resume') }),
    ]),
  }),
  z.object({ type: z.literal('retreatArmy'), armyId: z.string(), x: z.number().finite(), z: z.number().finite() }),
  z.object({
    type: z.literal('splitArmy'), armyId: z.string(),
    groups: z.array(z.object({ typeId: z.string(), count: z.number().int().nonnegative() })).min(1),
    x: z.number().finite().optional(), z: z.number().finite().optional(), attackTarget: attackTargetSchema.optional(),
    confirmedWarCountryIds: confirmedWars,
  }).refine(command => command.attackTarget
    ? command.x === undefined && command.z === undefined
    : command.x !== undefined && command.z !== undefined, 'Choose one destination or attack target.'),
  z.object({ type: z.literal('upgradeArmy'), armyId: z.string(), quoteKey: z.string().min(1).max(8192),
    groups: z.array(z.object({ typeId: z.string(), count: z.number().int().positive() })).min(1).optional() }),
  z.object({ type: z.literal('stopArmy'), armyId: z.string() }),
  z.object({ type: z.literal('renameArmy'), armyId: z.string(), name: z.string().trim().min(1).max(24) }),
  z.object({
    type: z.literal('setStance'), armyId: z.string(),
    stance: z.enum(['attack', 'attack-defend', 'defend', 'defend-retreat', 'retreat']),
  }),
  z.object({ type: z.literal('produce'), provinceId: z.number().int().nonnegative(), unitTypeId: z.string() }),
  z.object({ type: z.literal('build'), provinceId: z.number().int().nonnegative(), buildingId: z.enum(BUILDING_IDS) }),
  z.object({
    type: z.literal('cancelProvinceOrder'), provinceId: z.number().int().nonnegative(),
    queue: z.enum(['training', 'construction']), orderId: z.string().min(1).max(100),
  }),
  z.object({ type: z.literal('research'), branch: z.enum(TECHNOLOGY_BRANCHES) }),
  z.object({ type: z.literal('setRally'), provinceId: z.number().int().nonnegative(), target: z.object({ x: z.number().finite(), z: z.number().finite() }).nullable() }),
  z.object({
    type: z.literal('sendDiplomaticMessage'),
    targetCountryId: z.number().int().positive(),
    body: z.string().min(1).max(500),
  }),
  z.object({ type: z.literal('declareWar'), targetCountryId: z.number().int().positive() }),
  treatyTermsSchema.extend({ type: z.literal('proposeTreaty'), targetCountryId: z.number().int().positive(), amendId: treatyIdSchema.optional() }),
  z.object({ type: z.literal('respondTreaty'), treatyId: treatyIdSchema, action: z.enum(['accept', 'reject', 'withdraw', 'cancel']) }),
  z.object({
    type: z.literal('strike'), provinceId: z.number().int().nonnegative(),
    x: z.number().finite(), z: z.number().finite(),
  }),
  z.object({
    type: z.literal('marketPlaceOrder'), side: marketSideSchema, resource: marketResourceSchema,
    amount: marketAmountSchema, priceCents: marketPriceSchema,
  }),
  z.object({ type: z.literal('marketFillOrder'), orderId: marketOrderIdSchema, amount: marketAmountSchema }),
  z.object({ type: z.literal('marketCancelOrder'), orderId: marketOrderIdSchema }),
  z.object({
    type: z.literal('respondResourceTrade'), proposalId: z.string().min(1).max(100), accept: z.boolean(),
  }),
]);
export type CommandPayload = z.infer<typeof commandPayloadSchema>;
export type MarketCommandPayload = Extract<CommandPayload, { type: 'marketPlaceOrder' | 'marketFillOrder' | 'marketCancelOrder' }>;
export type TreatyCommandPayload = Extract<CommandPayload, { type: 'proposeTreaty' | 'respondTreaty' }>;
export type ProvinceQueueKind = Extract<CommandPayload, { type: 'cancelProvinceOrder' }>['queue'];

export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('authenticate'), protocolVersion: z.literal(PROTOCOL_VERSION), ticket: z.string().min(1) }),
  z.object({ type: z.literal('command'), commandId: z.string().min(1).max(100), command: commandPayloadSchema }),
  z.object({ type: z.literal('resync'), afterRevision: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal('cancelArmyDelayBatch'), batchId: z.string().min(1).max(100) }),
  // Dev/test only — the server ignores this in production regardless of who
  // sends it (see gameplay-gateway.ts). Not a gameplay command: it changes
  // the whole server's simulation pace for every connected player, so it is
  // never wrapped in the commandId-acked command envelope above.
  z.object({ type: z.literal('devUnlockDebug'), password: z.string().min(1).max(256) }),
  z.object({ type: z.literal('devSetClock'), epochMs: z.number().finite().min(-8.64e15).max(8.64e15) }),
  z.object({ type: z.literal('ping'), sentAt: z.number().finite() }),
  z.object({
    type: z.literal('clientDiagnostic'),
    level: z.enum(['debug', 'info', 'warn', 'error']),
    event: z.string().min(1).max(80),
    clientEpochMs: z.number().finite(),
    fields: z.record(z.string().max(80), z.union([
      z.string().max(1_000), z.number().finite(), z.boolean(), z.null(),
    ])).optional(),
  }),
  z.object({ type: z.literal('devSetSimSpeed'), multiplier: z.number().finite().min(1).max(10_000),
    track: z.enum(SIMULATION_SPEED_TRACKS).optional() }),
  z.object({ type: z.literal('devLinkClockTimezone'), timeZone: z.string().min(1).max(100) }),
  z.object({ type: z.literal('devSetWeather'), mode: z.enum(['automatic', 'forced-clear', 'forced-rain']) }),
  z.object({ type: z.literal('devCheatBuild'), provinceId: z.number().int().nonnegative(),
    buildingId: z.enum(BUILDING_IDS),
    level: z.number().int().min(1).max(8) }),
  z.object({ type: z.literal('devCheatSpawnUnit'), provinceId: z.number().int().nonnegative(),
    countryId: z.number().int().positive(), unitTypeId: z.string().min(1).max(50) }),
  z.object({ type: z.literal('devCheatGiveResource'), countryId: z.number().int().positive(),
    resource: z.enum(['funds', 'manpower', 'food', 'stone', 'metal', 'oil']),
    amount: z.number().finite().positive().max(1_000_000_000) }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;
