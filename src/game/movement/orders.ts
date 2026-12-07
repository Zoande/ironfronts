import { issueAircraftMove, stopAirOperations } from '../air/operations';
import type { SimContext } from '../sim-context';
import { ensureArmyRuntimeState, type MoveOrder } from '../units/army';
import { occupiedEdge } from './position';
import { issueSurfaceMoveOrder, type ExactMoveGoal, type MoveOrderResult } from './surface-orders';

export { installOrder, type ExactMoveGoal, type MoveOrderResult } from './surface-orders';

/** Dispatch movement by the formation’s current manifestation. */
export function issueMoveOrder(
  session: SimContext, armyId: string, destX: number, destZ: number,
  intent: 'move' | 'attack' = 'move', target?: MoveOrder['target'],
  confirmedWarCountryIds: readonly number[] = [],
  forcedWarCountryIds: readonly number[] = [],
  exactGoal?: ExactMoveGoal,
): MoveOrderResult {
  const army = session.state.armies[armyId];
  if (!army) return { ok: false, reason: 'No such army.' };
  if (army.air?.stranded) return { ok: false, reason: 'These aircraft trucks have no nearby road access.' };
  if (army.air && army.air.mode !== 'truck') {
    if (army.upgrade) return { ok: false, reason: 'Army is upgrading.' };
    return issueAircraftMove(session, army, destX, destZ, confirmedWarCountryIds);
  }
  return issueSurfaceMoveOrder(session, army, destX, destZ, intent, target,
    confirmedWarCountryIds, forcedWarCountryIds, exactGoal);
}

export function issueStop(session: SimContext, armyId: string): boolean {
  const army = session.state.armies[armyId];
  if (!army) return false;
  ensureArmyRuntimeState(army);
  if (army.upgrade || army.status === 'engaged' || army.status === 'retreating'
    || army.status === 'embarking' || army.status === 'disembarking') return false;
  if (army.air && army.air.mode !== 'truck') return stopAirOperations(army);
  army.airDefenseTargetArmyId = undefined;
  if (army.air) army.air.truckBaseId = undefined;
  army.airfieldStop = undefined;
  if (army.status === 'atSea') {
    army.order = null;
    army.suspendedOrder = null;
    army.navalRoute = [];
    army.navalLandingNodeId = undefined;
    army.navalTargetArmyId = null;
    if (army.artillery) {
      army.artillery.targetArmyId = null;
      army.artillery.manualTarget = false;
    }
    return true;
  }
  army.edge = occupiedEdge(session, army);
  army.order = null;
  army.suspendedOrder = null;


  if (army.status === 'moving') army.status = 'idle';
  return true;
}
