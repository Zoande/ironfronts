import type { ProjectedArmy } from '@ironfronts/protocol';
import type { ArmyStackView, CombinedArmyView } from '../ui/ui-state';

type Groups = NonNullable<ArmyStackView['groups']>;
const damageClasses = ['soft', 'light', 'heavy', 'ship', 'submarine'] as const;

/** Ship hulls replace embarked troops in the on-map combat composition. */
export function combineArmyViews(
  armies: readonly ProjectedArmy[], views: readonly ArmyStackView[], canSetStance: boolean,
): CombinedArmyView {
  const first = views[0];
  const hp = views.reduce((sum, view) => sum + (view.hp ?? 0), 0);
  const maxHp = views.reduce((sum, view) => sum + (view.maxHp ?? 0), 0);
  const groups = new Map<string, Groups[number]>();
  const emptyProfile = { soft: 0, light: 0, heavy: 0, ship: 0, submarine: 0 };
  // Accumulate catalogue profiles only. Live damage can share fronts or targets
  // across stacks and is never added into this view.
  const totals = { attack: { ...emptyProfile }, defense: { ...emptyProfile } };
  let troopCount = 0, shipCount = 0;
  for (const [index, view] of views.entries()) {
    const transport = armies[index].composition?.transport;
    if (view.domain === 'naval') shipCount += view.unitCount;
    else troopCount += view.unitCount;
    const composition = transport ? [{
      typeId: transport.level > 1 ? `transport-l${transport.level}` : 'transport',
      label: `Convoy Level ${transport.level}`, count: transport.shipCount, health: transport.health,
    }] : view.groups ?? [];
    for (const group of composition) {
      const previous = groups.get(group.typeId);
      if (!previous) groups.set(group.typeId, group);
      else {
        const count = previous.count + group.count;
        groups.set(group.typeId, { ...previous, count,
          health: (previous.health * previous.count + group.health * group.count) / count });
      }
    }
    for (const role of ['attack', 'defense'] as const) {
      for (const key of damageClasses) totals[role][key] += view[role]?.[key] ?? 0;
    }
  }
  const mixedStance = views.some(view => view.stance !== first.stance);
  const sharedActivity = views.every(view => view.activity === first.activity);
  const delayed = views.filter(view => view.activityKind === 'delayed').length;
  const moving = views.filter(view => view.combat === 'moving'
    || (view.activityKind === 'atSea' && view.moveOrder)).length;
  const other = views.length - delayed - moving;
  const arrivalTimes = armies.map(army => army.arrival && army.arrival.sampledAtEpochMs + army.arrival.remainingMs);
  const arrivals = arrivalTimes.filter((epoch): epoch is number => epoch !== undefined);
  const sharedArrival = delayed && arrivals.length === armies.length && Math.max(...arrivals) - Math.min(...arrivals) <= 1_000
    ? Math.max(...arrivals) : undefined;
  return {
    kind: 'group', armyIds: armies.map(army => army.id),
    name: `${armies.length} armies selected`,
    own: true, selected: true, identified: true,
    country: first.country, countryColor: first.countryColor, ownerUsername: first.ownerUsername,
    unitCount: troopCount + shipCount, troopCount, shipCount,
    hp, maxHp, health: maxHp > 0 ? hp / maxHp : 0, strength: Math.min(1, (troopCount + shipCount) / 12),
    groups: [...groups.values()],
    ...totals, combatSpeed: first.combatSpeed,
    combat: views.every(view => view.combat === first.combat) ? first.combat : 'idle',
    activity: delayed === views.length ? 'Delayed' : delayed
      ? [`${delayed} delayed`, moving && `${moving} moving`, other && `${other} other`].filter(Boolean).join(' · ')
      : sharedActivity ? first.activity : views.every(view => view.upgrading) ? 'Upgrading' : 'Mixed activities',
    activityKind: delayed ? 'delayed' : sharedActivity ? first.activityKind : 'holding',
    delayActive: views.some(view => view.delayActive),
    delayedArrivalEpochMs: sharedArrival,
    stance: mixedStance ? undefined : first.stance, mixedStance, canSetStance,
    targetingMode: first.targetingMode,
    canMove: views.some(view => view.canMove),
    canAttack: views.some(view => view.canAttack),
    canStop: views.some(view => view.canStop),
    canDelay: views.some(view => view.canDelay),
    delayDisabledReason: views.every(view => view.delayDisabledReason === first.delayDisabledReason)
      ? first.delayDisabledReason : 'No selected army has movement that can be delayed.',
    canUpgrade: views.some(view => view.canUpgrade),
    canRetreat: false, canSplit: false,
  };
}
