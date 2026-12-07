import type { BuildingId } from '../units/unit-types';
import type { ArmyStance } from '../units/army';
import type { DelayArmyOrder, DelaySchedule } from '../movement/delay-schedule';
import type { TechnologyBranch } from '../game-state';
import type { TradeLeg } from '../game-state';
import type { MarketResource, MarketSide } from '../economy/market-rules';
import type { TreatyTerms } from '../treaty-rules';

export interface MoveArmyCommand {
  readonly type: 'moveArmy';
  readonly enqueue?: boolean;
  readonly countryId: number;
  readonly armyId: string;
  readonly x: number;
  readonly z: number;
  readonly confirmedWarCountryIds?: readonly number[];
}

export type AttackTarget =
  | { readonly kind: 'province'; readonly provinceId: number; readonly x?: number; readonly z?: number }
  | { readonly kind: 'army'; readonly armyId: string };

export interface AttackCommand {
  readonly type: 'attackArmy';
  readonly enqueue?: boolean;
  readonly repeat?: boolean;
  readonly countryId: number;
  readonly armyId: string;
  readonly target: AttackTarget;
  readonly confirmedWarCountryIds?: readonly number[];
}

export interface RetreatArmyCommand {
  readonly type: 'retreatArmy';
  readonly countryId: number;
  readonly armyId: string;
  readonly x: number;
  readonly z: number;
}
export interface PatrolArmyCommand {
  readonly type: 'patrolArmy';
  readonly countryId: number;
  readonly armyId: string;
  readonly x: number;
  readonly z: number;
  readonly confirmedWarCountryIds?: readonly number[];
}

export type SplitArmyCommand = {
  readonly type: 'splitArmy';
  readonly countryId: number;
  readonly armyId: string;
  readonly groups: readonly { readonly typeId: string; readonly count: number }[];
  readonly confirmedWarCountryIds?: readonly number[];
} & (
  | { readonly x: number; readonly z: number; readonly attackTarget?: never }
  | { readonly attackTarget: AttackTarget; readonly x?: never; readonly z?: never }
);

export interface StopArmyCommand {
  readonly type: 'stopArmy';
  readonly countryId: number;
  readonly armyId: string;
}

export interface RenameArmyCommand {
  readonly type: 'renameArmy';
  readonly countryId: number;
  readonly armyId: string;
  readonly name: string;
}

export interface SetStanceCommand {
  readonly type: 'setStance';
  readonly countryId: number;
  readonly armyId: string;
  readonly stance: ArmyStance;
}

export interface ProduceCommand {
  readonly type: 'produce';
  readonly countryId: number;
  readonly provinceId: number;
  readonly unitTypeId: string;
}

export interface BuildCommand {
  readonly type: 'build';
  readonly countryId: number;
  readonly provinceId: number;
  readonly buildingId: BuildingId;
}

export interface CancelProvinceOrderCommand {
  readonly type: 'cancelProvinceOrder';
  readonly countryId: number;
  readonly provinceId: number;
  readonly queue: 'training' | 'construction';
  readonly orderId: string;
}

export interface ResearchCommand {
  readonly type: 'research';
  readonly countryId: number;
  readonly branch: TechnologyBranch;
}

export interface RallyCommand {
  readonly type: 'setRally';
  readonly countryId: number;
  readonly provinceId: number;
  readonly target: { readonly x: number; readonly z: number } | null;
}

export interface SendDiplomaticMessageCommand {
  readonly type: 'sendDiplomaticMessage';
  readonly countryId: number;
  readonly targetCountryId: number;
  readonly body: string;
}

export interface ProposeDiplomacyCommand {
  readonly type: 'proposeDiplomacy';
  readonly countryId: number;
  readonly targetCountryId: number;
  readonly proposal: 'alliance' | 'peace';
}

export interface RespondDiplomacyCommand {
  readonly type: 'respondDiplomacy';
  readonly countryId: number;
  readonly proposalId: string;
  readonly accept: boolean;
}

export interface DeclareWarCommand {
  readonly type: 'declareWar';
  readonly countryId: number;
  readonly targetCountryId: number;
}

export interface EndAllianceCommand {
  readonly type: 'endAlliance';
  readonly countryId: number;
  readonly targetCountryId: number;
}

export type MarketCommand = { readonly countryId: number } & (
  | { readonly type: 'marketPlaceOrder'; readonly side: MarketSide; readonly resource: MarketResource; readonly amount: number; readonly priceCents: number }
  | { readonly type: 'marketFillOrder'; readonly orderId: string; readonly amount: number }
  | { readonly type: 'marketCancelOrder'; readonly orderId: string }
);

export interface ProposeResourceTradeCommand {
  readonly type: 'proposeResourceTrade';
  readonly countryId: number;
  readonly targetCountryId: number;
  readonly offer: TradeLeg;
  readonly request: TradeLeg;
}

export interface RespondResourceTradeCommand {
  readonly type: 'respondResourceTrade';
  readonly countryId: number;
  readonly proposalId: string;
  readonly accept: boolean;
}

export type GameCommand =
  | MoveArmyCommand | AttackCommand | RetreatArmyCommand | SplitArmyCommand | PatrolArmyCommand
  | { readonly type: 'delayArmies'; readonly countryId: number;
    readonly armies: readonly DelayArmyOrder[]; readonly schedule: DelaySchedule }
  | { readonly type: 'upgradeArmy'; readonly countryId: number; readonly armyId: string; readonly quoteKey: string;
    readonly groups?: ReadonlyArray<{ typeId: string; count: number }> }
  | StopArmyCommand | RenameArmyCommand | SetStanceCommand | ProduceCommand | BuildCommand | ResearchCommand | RallyCommand
  | CancelProvinceOrderCommand
  | SendDiplomaticMessageCommand | ProposeDiplomacyCommand | RespondDiplomacyCommand
  | DeclareWarCommand | EndAllianceCommand | StrikeCommand
  | ({ readonly type: 'proposeTreaty'; readonly countryId: number; readonly targetCountryId: number; readonly amendId?: string } & TreatyTerms)
  | { readonly type: 'respondTreaty'; readonly countryId: number; readonly treatyId: string; readonly action: 'accept' | 'reject' | 'withdraw' | 'cancel' }
  | MarketCommand | ProposeResourceTradeCommand | RespondResourceTradeCommand;

export type GameCommandType = GameCommand['type'];

export interface StrikeCommand {
  readonly type: 'strike';
  readonly countryId: number;
  readonly provinceId: number;
  readonly x: number;
  readonly z: number;
}

export interface CommandResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly orderId?: string;
  readonly armyId?: string;
  /** Delay batches report the outcome of every requested army, including skips. */
  readonly armyResults?: readonly { armyId: string; ok: boolean; reason?: string }[];
  readonly nodes?: number;
  readonly requiredWarCountryIds?: readonly number[];
  /** Set by a successful `strike` so `GameSession` can raise the combat event. */
  readonly strike?: {
    readonly attacker: number;
    readonly defender: number;
    readonly provinceId: number;
    readonly x: number;
    readonly z: number;
  };
}
