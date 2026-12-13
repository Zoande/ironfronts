import { buildingStudy, createBuildingPortrait } from './building-portraits';
import { createModelGallery, type GallerySeries } from './model-gallery';
import { collection } from '../../unit-art/collection/catalog';
import { damagePerMinute, formatDamageRate } from './combat-format';
import { createIcon, RESOURCE_ICON } from './icons';
import { createRankInsignia, catalogueLevel } from './rank-insignia';
import { createUnitPortrait, unitFamilyId, UNIT_ROLE_NOTE } from './unit-portraits';
import { realSecondsForHours, type SimulationSpeedTrack } from '../game/session/simulation-speeds';
import { formatEta } from './shell/dom';
import { transportType } from '../game/naval/transport';
import { FACILITY_IDS, type BuildingId } from '../game/building-ids';
import { FORT_CAMOUFLAGE_LEVELS, FORT_DEFENSE_MULTIPLIERS, RECRUITMENT_MANPOWER_MULTIPLIERS } from '../game/building-effects';
import { INDUSTRY_BONUSES } from '../game/economy/industry';
import { AIRBASE_REFUEL_HOURS } from '../game/air/bases';
import { GAME_PACE } from '../game/session/pacing';
import { bindWindowDrag } from './window-drag';

type CatalogRecord = Record<string, unknown>;

const BUILDING_DESCRIPTION: Record<BuildingId, string> = {
  barracks: 'Trains infantry and militia. Higher tiers train them faster.',
  tankPlant: 'Produces reconnaissance vehicles and tanks in cities. Higher tiers train them faster.',
  ordnance: 'Trains artillery and anti-air units. Higher tiers train them faster.',
  airbase: 'Launches, lands, and refuels aircraft in non-city provinces. Higher levels shorten refuelling and are available without research.',
  aircraftFactory: 'Produces aircraft in cities. Higher levels speed up production. The runway provides Level 1 Airbase service at every factory level.',
  shipyard: 'Builds warships faster at higher tiers. Requires a city with navigable sea access.',
  missileSite: 'Stores strategic warheads and enables long-range strikes.',
  industry: 'Increases local funds and resource production in cities, up to level 5.',
  recruitmentOffice: 'Increases local manpower production. Available in any owned province without research.',
  fort: 'Boosts defensive fire from land armies positioned at the center of the province they control. From level 3, stationary garrisons appear as unidentified contacts until scouts identify them or the garrison fires.',
};
const BUILDING_UNLOCKS: Partial<Record<BuildingId, readonly [string, string][]>> = {
  aircraftFactory: [['light-fighter', 'Light Fighter'], ['medium-bomber', 'Medium Bomber'], ['heavy-bomber', 'Heavy Bomber'], ['naval-bomber', 'Naval Bomber']],
  barracks: [['infantry', 'Infantry'], ['militia', 'Militia']],
  tankPlant: [['armored-car', 'Armored car'], ['light-tank', 'Light tank'], ['medium-tank', 'Medium tank'], ['heavy-tank', 'Heavy tank']],
  ordnance: [['artillery', 'Artillery'], ['anti-air', 'Anti-Air']],
  shipyard: [['battleship', 'Battleship'], ['destroyer', 'Destroyer'], ['cruiser', 'Cruiser'], ['submarine', 'Submarine']],
};

export function buildingBonuses(id: BuildingId, tier: number): string[] {
  if (FACILITY_IDS.some(facility => facility === id)) {
    return [`×${GAME_PACE.training.facilityWorkRateByLevel[tier] ?? 1} unit production`];
  }
  if (id === 'industry') {
    const bonus = INDUSTRY_BONUSES[tier];
    return bonus ? [`+${bonus.resource}% output`, `+${bonus.funds}% funds`] : [];
  }
  if (id === 'recruitmentOffice') {
    return [`×${RECRUITMENT_MANPOWER_MULTIPLIERS[tier] ?? 1} local manpower`];
  }
  if (id === 'fort') {
    const bonus = Math.round(((FORT_DEFENSE_MULTIPLIERS[tier] ?? 1) - 1) * 100);
    const camo = FORT_CAMOUFLAGE_LEVELS[tier] ?? 0;
    return [`+${bonus}% defensive fire`, ...(camo ? [`Camo level ${camo}`] : [])];
  }
  return [];
}

function n(record: CatalogRecord, key: string): number { return Number(record[key] ?? 0); }
function object(record: CatalogRecord, key: string): Record<string, number> {
  return (record[key] ?? {}) as Record<string, number>;
}
function section(title: string, ...children: Node[]): HTMLElement {
  const result = document.createElement('section');
  result.className = 'ifg-dossier__section';
  const heading = document.createElement('h3'); heading.textContent = title;
  result.append(heading, ...children); return result;
}
function stat(label: string, value: string): HTMLElement {
  const row = document.createElement('span'); row.className = 'ifg-dossier__stat';
  row.append(Object.assign(document.createElement('small'), { textContent: label }), Object.assign(document.createElement('b'), { textContent: value }));
  return row;
}
function costs(value: Record<string, number>, multiplier = 1): HTMLElement {
  const row = document.createElement('div'); row.className = 'ifg-dossier__costs';
  for (const [resource, amount] of Object.entries(value)) {
    const icon = RESOURCE_ICON[resource as keyof typeof RESOURCE_ICON];
    if (!icon || amount <= 0) continue;
    const item = document.createElement('span'); item.append(createIcon(icon), Object.assign(document.createElement('b'), { textContent: (amount * multiplier).toLocaleString() })); row.append(item);
  }
  if (!row.childElementCount) row.textContent = 'No resource cost';
  return row;
}

export interface CatalogDossier {
  readonly element: HTMLElement;
  readonly isOpen: () => boolean;
  openUnit(typeId: string): void;
  openBuilding(id: string, level?: number): void;
  refreshSpeed(): void;
  close(): void;
}

export function createCatalogDossier(
  unit: (id: string) => CatalogRecord | undefined,
  building: (id: string) => CatalogRecord | undefined,
  speedFor: (track: SimulationSpeedTrack) => number = () => 1,
): CatalogDossier {
  const overlay = document.createElement('div'); overlay.className = 'ifg-dossier'; overlay.hidden = true;
  overlay.setAttribute('role', 'dialog'); overlay.setAttribute('aria-modal', 'true');
  const card = document.createElement('article'); card.className = 'ifg-dossier__card';
  const head = document.createElement('header'); head.className = 'ifg-dossier__head';
  const title = document.createElement('h2');
  const close = document.createElement('button'); close.type = 'button'; close.className = 'ifg-dossier__close'; close.setAttribute('aria-label', 'Close information'); close.append(createIcon('close'));
  head.append(title, close); const body = document.createElement('div'); body.className = 'ifg-dossier__body'; card.append(head, body); overlay.append(card);
  bindWindowDrag(card, head);
  let gallery: ReturnType<typeof createModelGallery> | undefined;
  const shut = (): void => {
    overlay.hidden = true;
    gallery?.close();
    reopen = undefined;
  };
  close.onclick = shut; overlay.onclick = (event) => { if (event.target === overlay) shut(); };
  const speedKey = (): string => [speedFor('movement'), speedFor('training'), speedFor('construction'), speedFor('combat'), speedFor('resources')].join('|');
  let presentedSpeeds = '';
  let reopen: (() => void) | undefined;

  const hero = (series: GallerySeries, fallback: () => HTMLElement): HTMLElement => {
    const { level, category, name, subjects } = series;
    if (subjects.some(row => row.level === level)) {
      gallery ??= createModelGallery();
      return gallery.render(series);
    }
    gallery?.close();
    const subtitle = `${category} · Level ${level}`;
    const visual = fallback();
    const result = document.createElement('div'); result.className = 'ifg-dossier__hero';
    const art = document.createElement('span'); art.className = 'ifg-dossier__visual'; art.append(visual, createRankInsignia(level, 'ifg-dossier__rank'));
    const copy = document.createElement('span'); copy.append(Object.assign(document.createElement('strong'), { textContent: name }), Object.assign(document.createElement('small'), { textContent: subtitle }));
    result.append(art, copy); return result;
  };
  const designs = (family: string) => collection
    .filter(row => row.family === family && row.level && !row.packed && (family === 'transport' || unit(row.id)))
    .map(({ id, level }) => ({ id, level }));
  const openTransport = (typeId: string): void => {
    const level = catalogueLevel(typeId);
    const transport = transportType(level);
    title.textContent = 'Transport information';
    overlay.setAttribute('aria-label', 'Transport information');
    const overview = document.createElement('div'); overview.className = 'ifg-dossier__stats';
    overview.append(
      stat('Hitpoints per ship', String(transport.maxHp)),
      stat('Speed per hour', (transport.speed * speedFor('movement')).toLocaleString()),
      stat('View range', `${transport.visionInner} / ${transport.visionOuter}`),
    );
    const description = document.createElement('p');
    description.textContent = `${UNIT_ROLE_NOTE.transport} Transports form automatically when a land army embarks.`;
    body.replaceChildren(hero({
      family: 'transport', name: 'Transport', category: 'Convoy', level, subjects: designs('transport'),
      figures(row) {
        const ship = transportType(row.level);
        return {
          'Hitpoints per ship': String(ship.maxHp),
          'Speed per hour': (ship.speed * speedFor('movement')).toLocaleString(),
          'View range': `${ship.visionInner} / ${ship.visionOuter}`,
        };
      },
      select: row => openTransport(row.id),
    }, () => createUnitPortrait(typeId, 'Transport')),
      section('Transport overview', overview), section('Description', description));
    overlay.hidden = false;
    presentedSpeeds = speedKey();
    reopen = () => openTransport(typeId);
  };
  const openUnit = (typeId: string): void => {
    if (unitFamilyId(typeId) === 'transport') return openTransport(typeId);
    const data = unit(typeId); if (!data) return;
    const level = catalogueLevel(typeId, n(data, 'level') || undefined); const name = String(data.name ?? typeId); const family = String(data.baseId ?? unitFamilyId(typeId));
    title.textContent = 'Unit information'; overlay.setAttribute('aria-label', `${name} information`);
    const attack = object(data, 'attack'); const defense = object(data, 'defense');
    const camouflage = n(data, 'camouflageLevel');
    const reveal = n(data, 'revealLevel');
    const overview = document.createElement('div'); overview.className = 'ifg-dossier__stats';
    overview.append(
      stat('Hitpoints', String(n(data, 'maxHp'))),
      stat('Speed per hour', (n(data, 'speed') * speedFor('movement')).toLocaleString()),
      stat('View range', `${n(data, 'visionInner')} / ${n(data, 'visionOuter')}`),
      stat('Attack range', String(n(data, 'engagementRange'))),
      stat('Base training time', formatEta(realSecondsForHours(n(data, 'buildWork'), speedFor('training')))),
      stat('Armor', String(data.armorClass ?? 'soft')),
      ...(camouflage > 0 ? [stat('Camouflage level', String(camouflage))] : []),
      ...(reveal > 0 ? [stat('Reveal level', String(reveal))] : []),
    );
    if (data.airDefense !== undefined) overview.append(stat('Air defense per attack', String(data.airDefense)));
    if (data.airRange) overview.append(stat('Anti-air range', String(data.airRange)),
      stat('Anti-air damage /min', formatDamageRate(damagePerMinute(n(data, 'airDamage'), speedFor('combat')))));
    const combat = document.createElement('table'); combat.className = 'ifg-dossier__combat';
    const aerial = data.domain === 'air';
    combat.innerHTML = aerial
      ? '<thead><tr><th>Target</th><th>Attack per pass</th><th>Defence per pass</th></tr></thead>'
      : '<thead><tr><th>Target</th><th>Attack /min</th><th>Defence /min</th></tr></thead>';
    if (aerial) overview.append(stat('Operational radius', String(data.operationalRadius)));
    const tbody = document.createElement('tbody');
    const combatSpeed = speedFor('combat');
    const targets = [['soft', 'Unarmored'], ['light', 'Light armor'], ['heavy', 'Heavy armor'], ['ship', 'Surface ship'], ['submarine', 'Submarine']];
    if (aerial) targets.push(['aircraft', 'Aircraft']);
    for (const [key, label] of targets) {
      const tr = document.createElement('tr');
      const attackRate = formatDamageRate(aerial ? attack[key] ?? 0 : damagePerMinute(attack[key] ?? 0, combatSpeed));
      const defenseRate = formatDamageRate(aerial ? defense[key] ?? 0 : damagePerMinute(defense[key] ?? 0, combatSpeed));
      tr.append(Object.assign(document.createElement('th'), { textContent: label }),
        Object.assign(document.createElement('td'), { textContent: attackRate }),
        Object.assign(document.createElement('td'), { textContent: defenseRate }));
      tbody.append(tr);
    }
    combat.append(tbody);
    const hourlyUpkeep = Object.fromEntries(Object.entries(object(data, 'upkeep')).map(([key, amount]) => [key.replace(/PerHour$/, ''), amount]));
    const upkeep = costs(hourlyUpkeep, speedFor('resources'));
    upkeep.prepend(Object.assign(document.createElement('small'), { textContent: 'Hourly upkeep' }));
    body.replaceChildren(hero({
      family, name: name.replace(/ Level [1-8]$/, ''), category: String(data.category ?? 'Unit'), level,
      subjects: designs(family),
      figures(row) {
        const entry = unit(row.id)!;
        const values: Record<string, string> = {
          Hitpoints: String(n(entry, 'maxHp')),
          'Speed per hour': (n(entry, 'speed') * speedFor('movement')).toLocaleString(),
          'View range': `${n(entry, 'visionInner')} / ${n(entry, 'visionOuter')}`,
          'Base training': formatEta(realSecondsForHours(n(entry, 'buildWork'), speedFor('training'))),
        };
        if (aerial) values['Operational radius'] = String(entry.operationalRadius);
        return values;
      },
      select: row => openUnit(row.id),
    }, () => createUnitPortrait(typeId, name)),
      section('Unit overview', overview), section('Description', Object.assign(document.createElement('p'), { textContent: UNIT_ROLE_NOTE[family] ?? 'A field unit in the national order of battle.' })),
      section('Combat statistics', combat), section('Production cost', costs(object(data, 'buildCost')), upkeep));
    overlay.hidden = false;
    presentedSpeeds = speedKey();
    reopen = () => openUnit(typeId);
  };
  const openBuilding = (rawId: string, explicitLevel?: number): void => {
    const id = rawId as BuildingId; const data = building(id); if (!data) return;
    const level = catalogueLevel(id, explicitLevel); const name = String(data.label ?? id);
    const tiers = (data.tiers ?? []) as Array<{ cost?: Record<string, number>; work?: number }>; const tier = tiers[level - 1] ?? tiers[0] ?? {};
    title.textContent = 'Building information'; overlay.setAttribute('aria-label', `${name} information`);
    const overview = document.createElement('div'); overview.className = 'ifg-dossier__stats';
    const buildHours = Number(tier.work ?? data.buildWork ?? 0);
    overview.append(stat('Type', String(data.kind ?? 'structure')), stat('Level', String(level)),
      stat('Construction time', formatEta(realSecondsForHours(buildHours, speedFor('construction')))));
    if (id === 'airbase' || id === 'aircraftFactory') {
      const runwayLevel = id === 'aircraftFactory' ? 1 : level;
      const refuelHours = AIRBASE_REFUEL_HOURS[runwayLevel] ?? AIRBASE_REFUEL_HOURS[1];
      overview.append(stat('Refuelling time', formatEta(realSecondsForHours(refuelHours, speedFor('combat')))));
    }
    const unlockGrid = document.createElement('div'); unlockGrid.className = 'ifg-dossier__unlocks';
    for (const [family, label] of BUILDING_UNLOCKS[id] ?? []) {
      const tile = document.createElement('button'); tile.type = 'button';
      tile.append(createUnitPortrait(family, label), Object.assign(document.createElement('b'), { textContent: label }));
      tile.onclick = () => openUnit(family); unlockGrid.append(tile);
    }
    const bonuses = buildingBonuses(id, level);
    const capability = document.createElement('p');
    capability.textContent = bonuses.join(' · ');
    body.replaceChildren(hero({
      family: id, name, category: 'Structure', level,
      subjects: tiers.flatMap((_, i) => {
        const key = buildingStudy(id, i+1);
        return key ? [{ id: key, facility: id, level: i+1 }] : [];
      }),
      figures(row) {
        const recipe = tiers[row.level-1];
        const values: Record<string, string> = {
          Construction: formatEta(realSecondsForHours(recipe.work ?? 0, speedFor('construction'))),
          Funds: (recipe.cost?.funds ?? 0).toLocaleString(),
        };
        if (id === 'airbase') values.Refuelling = formatEta(realSecondsForHours(AIRBASE_REFUEL_HOURS[row.level], speedFor('combat')));
        const effect = buildingBonuses(id, row.level);
        if (effect.length) values.Effect = effect.join(' · ');
        return values;
      },
      select: row => openBuilding(id, row.level),
    }, () => createBuildingPortrait(id, level, name)),
      section('Description', Object.assign(document.createElement('p'), { textContent: BUILDING_DESCRIPTION[id] ?? 'A strategic provincial structure.' })),
      section('Attributes', overview),
      ...(unlockGrid.childElementCount ? [section('Trains', unlockGrid)] : []),
      ...(bonuses.length ? [section('Level bonuses', capability)] : []),
      section('Construction cost', costs(tier.cost ?? object(data, 'cost'))));
    overlay.hidden = false;
    presentedSpeeds = speedKey();
    reopen = () => openBuilding(rawId, explicitLevel);
  };
  return {
    element: overlay, isOpen: () => !overlay.hidden, openUnit, openBuilding, close: shut,
    refreshSpeed() {
      if (overlay.hidden || speedKey() === presentedSpeeds) return;
      const scrollTop = body.scrollTop;
      reopen?.();
      body.scrollTop = scrollTop;
    },
  };
}
