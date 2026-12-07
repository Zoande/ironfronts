import type { RemoteGameSession } from '../client/remote-session';
import { PHASE_LABELS } from '../game/phase';
import { researchProjectLabel, TECHNOLOGY_BRANCHES } from '../game/technology';
import type { PlayerProfileView } from '../ui/state/player-profile';
import type { UiStore } from '../ui/ui-state';
import { diplomacyRelation } from './diplomacy-presentation';

type ProfileSession = Pick<RemoteGameSession, 'state' | 'playerCountryId' | 'ownCountry' | 'fresh'>;

export function projectPlayerProfile(session: ProfileSession, countryId: number): PlayerProfileView | null {
  const { state } = session;
  const country = state.countries[countryId];
  if (!country) return null;
  const own = countryId === session.playerCountryId;
  const profile: PlayerProfileView = {
    country, own, relation: diplomacyRelation(session, countryId), campaign: state.campaignProfile, fresh: session.fresh,
  };
  if (!own || !state.ownCountry) return profile;

  let landUnits = 0, navalUnits = 0, formations = 0, hp = 0, maxHp = 0, supply = 0, supplyCapacity = 0;
  for (const army of Object.values(state.armies)) {
    if (!army.own || army.ownerCountryId !== countryId || !army.composition) continue;
    const composition = army.composition;
    // Transport hulls manifest the embarked units. Count the cargo as land forces once.
    if (composition.domain === 'naval' && !composition.transport) navalUnits += composition.unitCount;
    else landUnits += composition.unitCount;
    formations++;
    hp += composition.hp;
    maxHp += composition.maxHp;
    if (army.supply && army.supply.capacity > 0) {
      supply += army.supply.current;
      supplyCapacity += army.supply.capacity;
    }
  }
  profile.military = {
    landUnits, navalUnits, formations, condition: maxHp > 0 ? hp / maxHp : null,
    supply: supplyCapacity > 0 ? supply / supplyCapacity : null,
  };
  const national = session.ownCountry;
  profile.development = {
    phase: PHASE_LABELS[national.phase as keyof typeof PHASE_LABELS] ?? null,
    industryCapacity: national.industryCapacity,
    advancedBranches: TECHNOLOGY_BRANCHES.filter(branch => (national.technologies?.[branch] ?? 1) > 1).length,
    totalBranches: TECHNOLOGY_BRANCHES.length,
    research: (national.researchSlots ?? []).flatMap(project =>
      project ? [`${researchProjectLabel(project)} · Level ${project.targetLevel}`] : []),
  };
  return profile;
}

export function createPlayerProfilePresentation(session: RemoteGameSession, store: UiStore) {
  const close = (): void => store.patch({ playerProfile: null });
  const open = (countryId: number): boolean => {
    if (countryId !== session.playerCountryId && store.get().activeSidePanel !== 'diplomacy') return false;
    const profile = projectPlayerProfile(session, countryId);
    if (!profile) return false;
    store.patch({ playerProfile: profile });
    return true;
  };
  const refresh = (): void => {
    const current = store.get().playerProfile;
    if (!current) return;
    store.patch({ playerProfile: projectPlayerProfile(session, current.country.id) ?? { ...current, fresh: false } });
  };
  return { close, open, refresh };
}
