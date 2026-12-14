import { describe, expect, it } from 'vitest';
import { inferLegacyTechnologyLevels, initialTechnologyLevels, startResearch, stepTechnology, TECHNOLOGY_HOURS_BY_LEVEL, technologyCost } from '../../src/game/technology';
import { producibleUnits, queueUnit, stepProduction, unitProductionWorkRate } from '../../src/game/production';
import { DEFAULT_SIMULATION_SPEEDS } from '../../src/game/session/simulation-speeds';
import { armyUpgradeQuote, stepArmyUpgrades } from '../../src/game/units/upgrades';
import { BASE_UNIT_IDS, UNIT_TYPE_BY_ID, unitLevelCap, unitType } from '../../src/game/units/unit-catalog';
import { technologyLevelCap, type TechnologyBranch } from '../../src/game/technology-branches';
import { countryTransportLevel, transportType, TRANSPORT_TYPES } from '../../src/game/naval/transport';
import { parseGameState } from '../../src/game/state-schema';
import { army, fixture } from '../helpers/simulation';

describe('technology progression', () => {
  it('charges immediately and permits two troop research projects', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    Object.assign(country.stockpile, { funds: 10_000, food: 10_000, metal: 10_000, oil: 10_000 });
    const infantryCost = technologyCost('infantry', 2);
    expect(startResearch(country, 'infantry')).toMatchObject({ ok: true });
    expect(country.researchSlots?.[0]).toMatchObject({ branch: 'infantry', targetLevel: 2, totalHours: 6 });
    expect(country.stockpile.funds).toBe(10_000 - infantryCost.funds!);
    expect(startResearch(country, 'mediumTank')).toMatchObject({ ok: true });
    expect(country.researchSlots?.[1]).toMatchObject({ branch: 'mediumTank', targetLevel: 2 });
    expect(startResearch(country, 'lightTank')).toMatchObject({ ok: false, reason: 'Both research slots are occupied.' });
  });

  it('completes on game time and caps the final project at two days', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    Object.assign(country.stockpile, { funds: 10_000, food: 10_000, metal: 10_000, oil: 10_000 });
    startResearch(country, 'infantry');
    stepTechnology(ctx.state.countries, 5.9);
    expect(country.technologies?.infantry).toBe(1);
    stepTechnology(ctx.state.countries, 0.1);
    expect(country.technologies?.infantry).toBe(2);
    expect(country.researchSlots?.[0]).toBeNull();
    expect(TECHNOLOGY_HOURS_BY_LEVEL[8]).toBe(48);
  });

  it('advances both research slots concurrently', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    Object.assign(country.stockpile, { funds: 10_000, food: 10_000, metal: 10_000, oil: 10_000 });
    expect(startResearch(country, 'infantry')).toMatchObject({ ok: true });
    expect(startResearch(country, 'lightTank')).toMatchObject({ ok: true });

    stepTechnology(ctx.state.countries, 3);
    expect(country.researchSlots?.map((slot) => slot?.progressHours)).toEqual([3, 3]);
    stepTechnology(ctx.state.countries, 3);
    expect(country.technologies).toMatchObject({ infantry: 2, lightTank: 2 });
    expect(country.researchSlots).toEqual([null, null]);
  });

  it('does not charge anything when the immediate cost cannot be paid', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    Object.assign(country.stockpile, { funds: 0, food: 0, metal: 0, oil: 0 });
    const before = { ...country.stockpile };

    expect(startResearch(country, 'infantry')).toMatchObject({
      ok: false, reason: 'Insufficient resources for this research.',
    });
    expect(country.stockpile).toEqual(before);
    expect(country.researchSlots).toEqual([null, null]);
  });

  it('trains only the highest researched level in a Level I Barracks', () => {
    const ctx = fixture();
    Object.assign(ctx.state.countries[1].stockpile, { funds: 1_000_000, manpower: 1_000_000, food: 1_000_000, metal: 1_000_000, oil: 1_000_000 });
    ctx.state.countries[1].technologies = { ...initialTechnologyLevels(), infantry: 4 };
    ctx.state.provinceBuildings[10].barracks = 1;
    expect(producibleUnits(ctx, 10, 1).filter(id => id.startsWith('infantry'))).toEqual(['infantry-l4']);
    expect(queueUnit(ctx, 10, 'infantry-l3', 1)).toMatchObject({ ok: false, reason: 'Only the highest unlocked level may be trained.' });
    expect(queueUnit(ctx, 10, 'infantry-l5', 1)).toMatchObject({ ok: false });
    expect(queueUnit(ctx, 10, 'infantry-l4', 1)).toMatchObject({ ok: true });
    ctx.state.countries[1].technologies.infantry = 5;
    expect(stepProduction(ctx, 100)).toMatchObject([{ unitTypeId: 'infantry-l4' }]);
  });

  it('applies each infantry and Barracks multiplier to the 15-minute Level I baseline', () => {
    const ctx = fixture();
    const baseMinutes = [15, 45, 90, 180, 360, 720, 1_440];
    const facilityBoosts = [1, 2, 4, 10, 16];
    for (const [index, boost] of facilityBoosts.entries()) {
      ctx.state.provinceBuildings[10].barracks = index + 1;
      for (const [unitIndex, minutes] of baseMinutes.entries()) {
        const id = unitIndex === 0 ? 'infantry' : `infantry-l${unitIndex + 1}`;
        const hours = unitType(id).buildWork / unitProductionWorkRate(ctx, 10, id)
          / DEFAULT_SIMULATION_SPEEDS.training;
        expect(hours * 60).toBeCloseTo(minutes / boost, 10);
      }
    }
  });

  it('makes advanced variants materially stronger and slower to train', () => {
    const first = UNIT_TYPE_BY_ID.get('medium-tank')!;
    const last = unitType('medium-tank-l7');
    expect(first.buildTimeHours).toBe(1.25);
    expect(last.buildTimeHours).toBeGreaterThanOrEqual(72);
    expect(last.maxHp).toBeGreaterThan(first.maxHp * 1.9);
    expect(last.attack.heavy).toBeGreaterThan(first.attack.heavy * 2);
    expect(last.buildCost.funds).toBe(first.buildCost.funds! * 3.25);
  });


  it.each(BASE_UNIT_IDS)('scales %s firepower, equipment costs, and manpower separately', (id) => {
    const base = unitType(id);
    const maxLevel = unitLevelCap(id);
    const damage = base.domain === 'air' ? [0, 1, 1.15, 1.3, 1.45, 1.65, 1.8, 2, 2.2][maxLevel]
      : [0, 1, 1.5, 2, 2.5, 3.25, 4, 5, 6][maxLevel];
    const cost = [0, 1, 1.25, 1.5, 1.75, 2, 2.5, 3.25, 4][maxLevel];
    const manpower = [0, 1, 1.04, 1.08, 1.12, 1.16, 1.2, 1.25, 1.3][maxLevel];
    const max = unitType(`${id}-l${maxLevel}`);
    for (const key of ['soft', 'light', 'heavy', 'ship', 'submarine'] as const) {
      expect(Math.abs(max.attack[key]! - base.attack[key]! * damage)).toBeLessThan(0.0051);
      expect(Math.abs(max.defense[key]! - base.defense[key]! * damage)).toBeLessThan(0.0051);
    }
    if (base.domain === 'air') {
      expect(max.attack.aircraft).toBeCloseTo(base.attack.aircraft! * damage);
      expect(max.maxHp).toBeCloseTo(base.maxHp * (maxLevel === 4 ? 2 : 3.6));
      expect(max.speed).toBeGreaterThan(base.speed);
      expect(max.operationalRadius).toBeGreaterThan(base.operationalRadius!);
      expect(max.buildWork).toBe(base.buildWork * (maxLevel === 4 ? 3 : 8));
    }
    if (base.airDefense !== undefined) expect(max.airDefense).toBeGreaterThan(base.airDefense);
    if (base.airDamage !== undefined) expect(max.airDamage).toBeCloseTo(base.airDamage * 2.3);
    for (const [resource, value] of Object.entries(base.buildCost)) {
      expect(max.buildCost[resource as keyof typeof max.buildCost])
        .toBeCloseTo(value * (resource === 'manpower' ? manpower : cost), 2);
    }
    for (let level = 2; level < maxLevel; level++) {
      const current = unitType(`${id}-l${level}`);
      const next = unitType(`${id}-l${level + 1}`);
      expect(next.attack.soft).toBeGreaterThan(current.attack.soft);
      expect(next.buildCost.funds!).toBeGreaterThan(current.buildCost.funds!);
      expect(next.buildCost.manpower!).toBeGreaterThan(current.buildCost.manpower!);
    }
  });

  it.each([
    ['infantry', 'infantry', 7], ['militia', 'militia', 4], ['armoredCar', 'armored-car', 5],
    ['artillery', 'artillery', 6], ['antiAir', 'anti-air', 6], ['lightTank', 'light-tank', 6],
    ['mediumTank', 'medium-tank', 7], ['heavyTank', 'heavy-tank', 7], ['battleship', 'battleship', 6],
    ['cruiser', 'cruiser', 6], ['destroyer', 'destroyer', 8], ['submarine', 'submarine', 8],
    ['lightFighter', 'light-fighter', 8], ['mediumBomber', 'medium-bomber', 4],
    ['heavyBomber', 'heavy-bomber', 8], ['navalBomber', 'naval-bomber', 8],
  ] satisfies Array<[TechnologyBranch, string, number]>)('caps %s research and the %s roster at Level %d', (branch, family, cap) => {
    const { state } = fixture();
    const country = state.countries[1];
    country.technologies = { ...initialTechnologyLevels(), [branch]: cap };
    expect(technologyLevelCap(branch)).toBe(cap);
    expect(unitLevelCap(family)).toBe(cap);
    expect(UNIT_TYPE_BY_ID.has(`${family}-l${cap}`)).toBe(true);
    expect(UNIT_TYPE_BY_ID.has(`${family}-l${cap + 1}`)).toBe(false);
    expect(startResearch(country, branch)).toMatchObject({ ok: false, reason: 'Maximum technology level reached.' });
  });

  it('caps both transport research and convoy hulls at Level V', () => {
    const { state } = fixture();
    const country = state.countries[1];
    country.technologies = { ...initialTechnologyLevels(), navy: 5 };
    expect(TRANSPORT_TYPES).toHaveLength(5);
    expect(transportType(5)).toMatchObject({ level: 5, maxHp: 190 });
    expect(transportType(8)).toBe(transportType(5));
    expect(countryTransportLevel(country)).toBe(5);
    expect(startResearch(country, 'navy')).toMatchObject({ ok: false, reason: 'Maximum technology level reached.' });
  });

  it('loads advanced convoys and research at current caps without restoring damage', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    country.technologies = { ...initialTechnologyLevels(), navy: 8, infantry: 8, battleship: 8, mediumBomber: 7 };
    country.researchSlots = [
      { branch: 'mediumBomber', targetLevel: 8, progressHours: 6, totalHours: 48 },
      { branch: 'submarine', targetLevel: 8, progressHours: 5, totalHours: 48 },
    ];
    const convoy = ctx.state.armies.convoy = army('convoy', 1, 100, 100, 0, 'infantry', 1);
    convoy.status = 'atSea';
    convoy.units = [{ typeId: 'infantry-l8', count: 2, hp: 318, experience: 2 }];
    convoy.transport = { kind: 'transport', hpScale: 10, level: 8,
      cargo: [{ cargoTypeId: 'infantry-l8', shipHp: [150, 300] }] };

    const restored = parseGameState(ctx.state);
    expect(restored.countries[1].technologies).toMatchObject({ navy: 5, infantry: 7, battleship: 6, mediumBomber: 4 });
    expect(restored.countries[1].researchSlots).toMatchObject([null, { branch: 'submarine', progressHours: 5 }]);
    expect(restored.countries[1].stockpile.funds).toBe(country.stockpile.funds + technologyCost('mediumBomber', 8).funds!);
    expect(restored.armies.convoy.units).toEqual([{ typeId: 'infantry-l7', count: 2, hp: 294, experience: 2 }]);
    expect(restored.armies.convoy.transport).toMatchObject({ level: 5,
      cargo: [{ cargoTypeId: 'infantry-l7', shipHp: [95, 190] }] });
    expect(parseGameState(restored)).toEqual(restored);
  });

  it('caps trained and refitted militia at IV and armored cars at V', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    country.technologies = { ...initialTechnologyLevels(), infantry: 7, militia: 4, armoredCar: 5 };
    Object.assign(country.stockpile, { funds: 10_000, manpower: 1_000, food: 1_000, metal: 1_000, oil: 1_000 });
    Object.assign(ctx.state.provinceBuildings[10], { barracks: 1, tankPlant: 1 });
    expect(producibleUnits(ctx, 10, 1)).toEqual(expect.arrayContaining(['infantry-l7', 'militia-l4', 'armored-car-l5']));
    for (const [family, max] of [['militia', 4], ['armored-car', 5]] as const) {
      expect(queueUnit(ctx, 10, `${family}-l${max}`, 1).ok).toBe(true);
      expect(queueUnit(ctx, 10, `${family}-l${max - 1}`, 1).ok).toBe(false);
      for (let level = max + 1; level <= 8; level++) {
        const id = `${family}-l${level}`;
        expect(UNIT_TYPE_BY_ID.has(id)).toBe(false);
        expect(queueUnit(ctx, 10, id, 1).ok).toBe(false);
      }
    }
    const stack = army('mixed', 1, 100, 100, 0, 'militia', 1);
    stack.units.push(...army('recon', 1, 100, 100, 0, 'armored-car', 1).units);
    expect(armyUpgradeQuote(ctx, stack).entries.map(entry => entry.targetTypeId))
      .toEqual(['militia-l4', 'armored-car-l5']);
    expect(startResearch(country, 'armoredCar')).toMatchObject({ ok: false, reason: 'Maximum technology level reached.' });
    expect(startResearch(country, 'militia')).toMatchObject({ ok: false, reason: 'Maximum technology level reached.' });
  });

  it('applies separate caps when completing legacy shared ground research', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    Object.assign(country, {
      technologies: { infantry: 8, armoredCar: 3, artillery: 5 },
      researchSlots: [{ branch: 'hybrid', targetLevel: 6, progressHours: 31, totalHours: 32 }, null],
    });
    const restored = parseGameState(ctx.state);
    stepTechnology(restored.countries, 1);
    expect(restored.countries[1].technologies).toMatchObject({ infantry: 7, armoredCar: 5, artillery: 6 });
  });

  it('migrates capped units, transport cargo, paid orders, refits and research from saved campaigns', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    Object.assign(country, {
      technologies: { ...initialTechnologyLevels(), infantry: 8, armoredCar: 6 },
      researchSlots: [{ branch: 'armoredCar', targetLevel: 7, progressHours: 3, totalHours: 40 }, null],
    });
    const originalFunds = country.stockpile.funds;
    const convoy = ctx.state.armies.convoy = army('convoy', 1, 100, 100, 0, 'militia-l4', 1);
    convoy.units[0].experience = 3;
    convoy.units.push({ typeId: 'militia-l8', count: 2, hp: 159, experience: 6 });
    convoy.status = 'atSea';
    convoy.transport = { kind: 'transport', level: 1, cargo: [
      { cargoTypeId: 'militia-l4', shipHp: [10] },
      { cargoTypeId: 'militia-l8', shipHp: [5, 5] },
    ] };
    const recon = ctx.state.armies.recon = army('recon', 1, 300, 100, 1, 'armored-car-l2', 1);
    recon.units.push({ typeId: 'armored-car-l6', count: 1, hp: 81, experience: 0 });
    recon.upgrade = { totalHours: 5, remainingHours: 3, entries: [
      { typeId: 'armored-car-l2', targetTypeId: 'armored-car-l8', count: 1 },
      { typeId: 'armored-car-l6', targetTypeId: 'armored-car-l8', count: 1 },
    ] };
    ctx.state.productionQueues[10] = [{
      id: 'ord-1', unitTypeId: 'militia-l8', ownerCountryId: 1, totalWork: 20, progressWork: 5,
      paidCost: { funds: 700, manpower: 29.25, food: 70 },
    }];

    const restored = parseGameState(parseGameState(ctx.state));
    expect(restored.countries[1].stockpile.funds).toBe(originalFunds + technologyCost('armoredCar', 7).funds!);
    expect(restored.countries[1].technologies).toMatchObject({ infantry: 7, armoredCar: 5 });
    expect(restored.countries[1].researchSlots).toEqual([null, null]);
    expect(restored.armies.convoy.units).toEqual([{ typeId: 'militia-l4', count: 3, hp: 222, experience: 5 }]);
    expect(restored.armies.convoy.transport?.cargo).toEqual([{ cargoTypeId: 'militia-l4', shipHp: [100, 50, 50] }]);
    expect(restored.armies.recon.upgrade).toMatchObject({ remainingHours: 3, entries: [
      { typeId: 'armored-car-l2', targetTypeId: 'armored-car-l5', count: 1 },
    ] });
    expect(restored.armies.recon.units[1].hp).toBeCloseTo(unitType('armored-car-l5').maxHp / 2);
    stepArmyUpgrades({ state: restored }, 3);
    expect(restored.armies.recon.units).toMatchObject([{ typeId: 'armored-car-l5', count: 2 }]);
    expect(restored.productionQueues[10][0]).toMatchObject({
      unitTypeId: 'militia-l4', totalWork: unitType('militia-l4').buildWork,
      progressWork: unitType('militia-l4').buildWork * .25, paidCost: { funds: 700 },
    });
  });

  it('restores old paid training at its original work and refund cost', () => {
    const ctx = fixture();
    ctx.state.productionQueues[10] = [
      { id: 'ord-1', unitTypeId: 'infantry-l7', ownerCountryId: 1, totalWork: 72, progressWork: 15 },
      { id: 'ord-2', unitTypeId: 'infantry-l7', ownerCountryId: 1, totalWork: 80, progressWork: 0,
        paidCost: { funds: 1_400, manpower: 58.5, food: 140 } },
    ];
    const [legacy, recorded] = parseGameState(ctx.state).productionQueues[10];
    expect(legacy).toMatchObject({ totalWork: 72, progressWork: 15, paidCost: { funds: 2_303 } });
    expect(recorded).toMatchObject({ totalWork: 80, paidCost: { funds: 1_400, manpower: 58.5 } });
  });

  it('infers legacy unit research from owned units and historical prerequisites', () => {
    const ctx = fixture();
    ctx.state.provinceBuildings[10] = { barracks: 5, tankPlant: 3, ordnance: 2, missileSite: 1 };
    ctx.state.armies.legacyArmor = army('legacyArmor', 1, 100, 100, 0, 'medium-tank-l6', 1);

    expect(inferLegacyTechnologyLevels(ctx.state, 1)).toEqual({
      ...initialTechnologyLevels('unlocked'),
      artillery: 6, armoredCar: 5,
      mediumTank: 6,
    });
  });

  it('uses inferred unit levels only when an old save has no technology ledger', () => {
    const ctx = fixture();
    ctx.state.armies.legacyArmor = army('legacyArmor', 1, 100, 100, 0, 'medium-tank-l6', 1);
    delete ctx.state.countries[1].technologies;
    expect(parseGameState(ctx.state).countries[1].technologies?.mediumTank).toBe(6);

    ctx.state.countries[1].technologies = { ...initialTechnologyLevels(), mediumTank: 2 };
    expect(parseGameState(ctx.state).countries[1].technologies?.mediumTank).toBe(2);
  });

  it('grants saved campaigns Transport Ships Level I and refunds redundant research once', () => {
    const { state } = fixture();
    const country = state.countries[1];
    country.technologies = { ...initialTechnologyLevels(), navy: 0 };
    country.researchSlots = [
      { branch: 'navy', targetLevel: 1, progressHours: 0.5, totalHours: 1 },
      { branch: 'submarine', targetLevel: 1, progressHours: 0.1, totalHours: 0.25 },
    ];
    const before = { ...country.stockpile };
    const restored = parseGameState(state);
    const migrated = restored.countries[1];
    expect(migrated.technologies).toMatchObject({ navy: 1, battleship: 0, destroyer: 0, submarine: 0 });
    expect(migrated.stockpile).toMatchObject({ funds: before.funds + 200, metal: before.metal + 40 });
    expect(migrated.researchSlots).toEqual([null, country.researchSlots[1]]);
    expect(parseGameState(restored).countries[1].stockpile).toEqual(migrated.stockpile);

    migrated.technologies!.navy = 3;
    migrated.researchSlots![0] = { branch: 'navy', targetLevel: 4, progressHours: 1, totalHours: 16 };
    const upgraded = parseGameState(restored).countries[1];
    expect(upgraded.technologies?.navy).toBe(3);
    expect(upgraded.researchSlots).toEqual(migrated.researchSlots);
  });

  it('refunds retired facility research once and preserves ongoing unit research', () => {
    const ctx = fixture();
    const before = ctx.state.countries[1].stockpile;
    Object.assign(ctx.state.countries[1], {
      technologies: { infantry: 1, training: 2, hybrid: 1, armored: 1, navy: 1 },
      researchSlots: [
        { branch: 'training', targetLevel: 3, progressHours: 9, totalHours: 10 },
        { branch: 'infantry', targetLevel: 2, progressHours: 3, totalHours: 6 },
      ],
    });
    const country = parseGameState(parseGameState(ctx.state)).countries[1];
    expect(country.technologies).not.toHaveProperty('training');
    expect(country.researchSlots?.[0]).toBeNull();
    expect(country.researchSlots?.[1]).toMatchObject({ branch: 'infantry', progressHours: 3 });
    expect(country.stockpile.funds).toBe(before.funds + 180);
    expect(country.stockpile.food).toBe(before.food + 40);
    expect(country.stockpile.metal).toBe(before.metal + 20);
  });

  it('keeps independent ground research and carries shared projects through consecutive saves', () => {
    const ctx = fixture();
    Object.assign(ctx.state.countries[1], {
      technologies: { infantry: 1, armored: 3, hybrid: 4 },
      researchSlots: [
        { branch: 'armored', targetLevel: 4, progressHours: 9, totalHours: 16 },
        { branch: 'hybrid', targetLevel: 5, progressHours: 20, totalHours: 24 },
      ],
    });
    const country = parseGameState(parseGameState(ctx.state)).countries[1];
    expect(country.technologies).toMatchObject({
      lightTank: 3, mediumTank: 3, heavyTank: 1, armoredCar: 4, artillery: 4,
    });
    expect(startResearch(country, 'lightTank').ok).toBe(false);
    stepTechnology({ 1: country }, 7);
    expect(country.technologies).toMatchObject({
      lightTank: 4, mediumTank: 4, heavyTank: 1, armoredCar: 5, artillery: 5,
    });
    Object.assign(country.stockpile, { funds: 10_000, food: 10_000, metal: 10_000, oil: 10_000 });
    expect(startResearch(country, 'lightTank').ok).toBe(true);
    stepTechnology({ 1: country }, 24);
    expect(country.technologies).toMatchObject({ lightTank: 5, mediumTank: 4, heavyTank: 1 });
  });

  it('carries shared naval levels and paid research forward when restoring a campaign', () => {
    const ctx = fixture();
    Object.assign(ctx.state.countries[1], {
      technologies: { infantry: 1, training: 3, hybrid: 1, armored: 1, navy: 3 },
      researchSlots: [{ branch: 'navy', targetLevel: 4, progressHours: 9, totalHours: 16 }, null],
    });
    const restored = parseGameState(ctx.state);
    const country = restored.countries[1];
    expect(country.technologies).toMatchObject({ navy: 3, battleship: 3, destroyer: 3, submarine: 3 });
    expect(country.researchSlots?.[0]).toMatchObject({ progressHours: 9, legacyFleetUnlock: true, legacyUnitUnlock: 'submarine' });
    expect(startResearch(country, 'destroyer').ok).toBe(false);
    stepTechnology(restored.countries, 7);
    expect(country.technologies).toMatchObject({ navy: 4, battleship: 4, destroyer: 4, submarine: 4 });
    country.technologies!.battleship = 5;
    expect(parseGameState(restored).countries[1].technologies).toMatchObject({ navy: 4, battleship: 5, destroyer: 4 });
  });

  it('preserves paid legacy naval projects for branches that still support the level', () => {
    const { state } = fixture();
    Object.assign(state.countries[1], {
      technologies: { infantry: 1, navy: 7 },
      researchSlots: [{ branch: 'navy', targetLevel: 8, progressHours: 47, totalHours: 48 }, null],
    });
    const restored = parseGameState(state);
    expect(restored.countries[1].researchSlots?.[0]).toMatchObject({
      branch: 'destroyer', targetLevel: 8, progressHours: 47,
    });
    stepTechnology(restored.countries, 1);
    expect(restored.countries[1].technologies).toMatchObject({ navy: 5, battleship: 6, destroyer: 8, submarine: 8 });
  });

  it('carries paid Infantry Doctrine research forward for legacy militia', () => {
    const { state } = fixture();
    const { militia: _oldMilitia, ...oldLevels } = initialTechnologyLevels('unlocked');
    Object.assign(state.countries[1], {
      technologies: { ...oldLevels, infantry: 3 },
      researchSlots: [{ branch: 'infantry', targetLevel: 4, progressHours: 15, totalHours: 16 }, null],
    });
    const restored = parseGameState(state);
    const country = restored.countries[1];
    expect(country.technologies?.militia).toBe(3);
    expect(country.researchSlots?.[0]).toMatchObject({ legacyUnitUnlock: 'militia' });
    expect(startResearch(country, 'militia').ok).toBe(false);
    stepTechnology(restored.countries, 1);
    expect(country.technologies).toMatchObject({ infantry: 4, militia: 4 });
  });
});
