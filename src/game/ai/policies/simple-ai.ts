/**
 * Strategic AI coordinator. The order here is significant because each policy
 * reads the state left by earlier policies. All mutations go through commands.
 */
import type { SimContext } from '../../sim-context';
import { aiMemory, assess, indexArmies, indexProvinces } from '../assessment';
import { defendCities, reinforceThreatenedFronts, retreatBrokenStack } from './defense';
import { buildMilitaryFacilities, developIndustry, produceUnits } from './economy';
import { assault, concentrate, mobilise, recaptureLostTerritory, strategicStrike } from './offense';
import { negotiate } from './diplomacy';
import { commandAirForces, developAirForces } from './air-warfare';
import { chooseAiResearch } from '../../technology';
import type { AiChecks } from '../schedule';

export { stepAiEconomy } from './economy';

export function stepAi(
  session: SimContext, due?: ReadonlyMap<number, AiChecks>, allowMilitaryOrders = true,
): void {
  const state = session.state;
  const aiCountries = Object.values(state.countries).filter((c) => c.controller === 'ai'
    && (due === undefined || due.has(c.id)));
  if (aiCountries.length === 0) return;

  const memory = aiMemory(state);
  const armiesByOwner = indexArmies(state);
  const provincesByOwner = indexProvinces(session);

  for (const country of aiCountries) {
    const checks = due?.get(country.id) ?? { economy: true };
    const situation = assess(session, memory, country.id, armiesByOwner, provincesByOwner);
    const ownWings = (armiesByOwner.get(country.id) ?? []).filter(army => army.air);
    const enemies = [...situation.enemyIds].flatMap(id => armiesByOwner.get(id) ?? []);
    if (allowMilitaryOrders) {
      commandAirForces(session, situation, ownWings, enemies);
      retreatBrokenStack(session, situation);
      defendCities(session, situation);
    }
    if (checks.economy) {
      developIndustry(session, situation);
      developAirForces(session, situation, enemies);
      produceUnits(session, situation);
      buildMilitaryFacilities(session, situation);
    }
    chooseAiResearch(country);
    if (!situation.atWar) continue;
    if (allowMilitaryOrders) {
      mobilise(session, memory, situation);
      reinforceThreatenedFronts(session, situation);
      if (!recaptureLostTerritory(session, situation)) {
        concentrate(session, memory, situation);
        assault(session, memory, situation);
      }
      strategicStrike(session, memory, situation);
    }
    negotiate(session, situation);
  }
}
