import { describe, expect, it } from 'vitest';
import { inferLegacyTechnologyLevels, initialTechnologyLevels, startResearch, stepTechnology, TECHNOLOGY_HOURS_BY_LEVEL, technologyCost } from '../../src/game/technology';
import { producibleUnits, queueUnit, stepProduction, unitProductionWorkRate } from '../../src/game/production';
import { DEFAULT_SIMULATION_SPEEDS } from '../../src/game/session/simulation-speeds';
import { armyUpgradeQuote, stepArmyUpgrades } from '../../src/game/units/upgrades';
import { BASE_UNIT_IDS, UNIT_TYPE_BY_ID, unitType } from '../../src/game/units/unit-catalog';
import { parseGameState } from '../../src/game/state-schema';
import { army, fixture } from '../helpers/simulation';

describe('technology progression', () => {
  it('starts every branch at level I, charges immediately, and permits two projects', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    Object.assign(country.stockpile, { funds: 10_000, food: 10_000, metal: 10_000, oil: 10_000 });
    const infantryCost = technologyCost('infantry', 2);
    expect(startResearch(country, 'infantry')).toMatchObject({ ok: true });
    expect(country.researchSlots?.[0]).toMatchObject({ branch: 'infantry', targetLevel: 2, totalHours: 6 });
    expect(country.stockpile.funds).toBe(10_000 - infantryCost.funds!);
    expect(startResearch(country, 'mediumTank')).toMatchObject({ ok: true });
    expect(country.researchSlots?.[1]).toMatchObject({ branch: 'mediumTank', targetLevel: 2 });
    expect(startResearch(country, 'barracks')).toMatchObject({ ok: false, reason: 'Both research slots are occupied.' });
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
    expect(startResearch(country, 'barracks')).toMatchObject({ ok: true });

    stepTechnology(ctx.state.countries, 3);
    expect(country.researchSlots?.map((slot) => slot?.progressHours)).toEqual([3, 3]);
    stepTechnology(ctx.state.countries, 3);
    expect(country.technologies).toMatchObject({ infantry: 2, barracks: 2, tankPlant: 1, ordnance: 1, shipyard: 1 });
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
    const baseMinutes = [15, 45, 90, 180, 360, 720, 1_440, 2_400];
    const facilityBoosts = [1, 1.5, 2, 3, 4, 6, 10, 16];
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
    const eighth = UNIT_TYPE_BY_ID.get('medium-tank-l8')!;
    expect(first.buildTimeHours).toBe(1.25);
    expect(eighth.buildTimeHours).toBeGreaterThanOrEqual(72);
    expect(eighth.maxHp).toBeGreaterThan(first.maxHp * 2);
    expect(eighth.attack.heavy).toBeGreaterThan(first.attack.heavy * 2);
    expect(eighth.buildCost.funds).toBe(first.buildCost.funds! * 4);
  });


  it.each(BASE_UNIT_IDS)('scales %s firepower, equipment costs, and manpower separately', (id) => {
    const base = unitType(id);
    const [maxLevel, damage, cost, manpower] = id === 'militia' ? [4, 2.5, 1.75, 1.12]
      : id === 'armored-car' ? [5, 3.25, 2, 1.16] : [8, base.domain === 'air' ? 2.2 : 6, 4, 1.3];
    const max = unitType(`${id}-l${maxLevel}`);
    for (const key of ['soft', 'light', 'heavy', 'ship', 'submarine'] as const) {
      expect(Math.abs(max.attack[key]! - base.attack[key]! * damage)).toBeLessThan(0.0051);
      expect(Math.abs(max.defense[key]! - base.defense[key]! * damage)).toBeLessThan(0.0051);
    }
    if (base.domain === 'air') {
      expect(max.attack.aircraft).toBeCloseTo(base.attack.aircraft! * damage);
      expect(max.maxHp).toBeCloseTo(base.maxHp * 3.6);
      expect(max.speed).toBeCloseTo(base.speed * 1.32);
      expect(max.operationalRadius).toBeCloseTo(base.operationalRadius! * 1.35);
      expect(max.buildWork).toBe(base.buildWork * 8);
    }
    if (base.airDefense !== undefined) expect(max.airDefense).toBeGreaterThan(base.airDefense);
    if (base.airDamage !== undefined) expect(max.airDamage).toBe(base.airDamage * 3);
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

  it('caps trained and refitted militia at IV and armored cars at V', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    country.technologies = { ...initialTechnologyLevels(), infantry: 8, militia: 4, armoredCar: 5 };
    Object.assign(country.stockpile, { funds: 10_000, manpower: 1_000, food: 1_000, metal: 1_000, oil: 1_000 });
    Object.assign(ctx.state.provinceBuildings[10], { barracks: 1, tankPlant: 1 });
    expect(producibleUnits(ctx, 10, 1)).toEqual(expect.arrayContaining(['infantry-l8', 'militia-l4', 'armored-car-l5']));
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

  it('caps legacy shared research for armored cars without limiting artillery', () => {
    const ctx = fixture();
    const country = ctx.state.countries[1];
    Object.assign(country, {
      technologies: { infantry: 8, armoredCar: 3, artillery: 6 },
      researchSlots: [{ branch: 'hybrid', targetLevel: 7, progressHours: 39, totalHours: 40 }, null],
    });
    const restored = parseGameState(ctx.state);
    stepTechnology(restored.countries, 1);
    expect(restored.countries[1].technologies).toMatchObject({ infantry: 8, armoredCar: 5, artillery: 7 });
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
    expect(restored.countries[1].technologies).toMatchObject({ infantry: 8, armoredCar: 5 });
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
      unitTypeId: 'militia-l4', totalWork: 20, progressWork: 5, paidCost: { funds: 700 },
    });
  });

  it('restores old paid training at its original work and refund cost', () => {
    const ctx = fixture();
    ctx.state.productionQueues[10] = [
      { id: 'ord-1', unitTypeId: 'infantry-l8', ownerCountryId: 1, totalWork: 72, progressWork: 15 },
      { id: 'ord-2', unitTypeId: 'infantry-l8', ownerCountryId: 1, totalWork: 80, progressWork: 0,
        paidCost: { funds: 1_400, manpower: 58.5, food: 140 } },
    ];
    const [legacy, recorded] = parseGameState(ctx.state).productionQueues[10];
    expect(legacy).toMatchObject({ totalWork: 72, progressWork: 15, paidCost: { funds: 2_824.5 } });
    expect(recorded).toMatchObject({ totalWork: 80, paidCost: { funds: 1_400, manpower: 58.5 } });
  });

  it('infers legacy technology floors from buildings, units, and missile prerequisites', () => {
    const ctx = fixture();
    ctx.state.provinceBuildings[10] = { barracks: 5, tankPlant: 3, ordnance: 2, missileSite: 1 };
    ctx.state.armies.legacyArmor = army('legacyArmor', 1, 100, 100, 0, 'medium-tank-l6', 1);

    expect(inferLegacyTechnologyLevels(ctx.state, 1)).toEqual({
      ...initialTechnologyLevels('unlocked'),
      barracks: 5, tankPlant: 3, ordnance: 2,
      artillery: 8, armoredCar: 5,
      mediumTank: 6,
    });
  });

  it('uses inferred floors only when an old save has no technology ledger', () => {
    const ctx = fixture();
    ctx.state.provinceBuildings[10] = { barracks: 4, tankPlant: 0, ordnance: 0, missileSite: 0 };
    delete ctx.state.countries[1].technologies;

    const migrated = parseGameState(structuredClone(ctx.state));
    expect(migrated.countries[1].technologies?.barracks).toBe(4);

    ctx.state.countries[1].technologies = {
      ...initialTechnologyLevels(), barracks: 2,
    };
    const existingLedger = parseGameState(structuredClone(ctx.state));
    expect(existingLedger.countries[1].technologies?.barracks).toBe(2);
  });

  it('carries paid Military Facilities research into its three original facilities', () => {
    const ctx = fixture();
    Object.assign(ctx.state.countries[1], {
      technologies: { infantry: 1, training: 2, hybrid: 1, armored: 1, navy: 1 },
      researchSlots: [{ branch: 'training', targetLevel: 3, progressHours: 9, totalHours: 10 }, null],
    });
    const restored = parseGameState(ctx.state);
    const country = restored.countries[1];
    expect(country.technologies).toMatchObject({ barracks: 2, tankPlant: 2, ordnance: 2, shipyard: 1 });
    expect(country.researchSlots?.[0]).toMatchObject({ progressHours: 9, legacyFacilityUnlock: true });
    expect(startResearch(country, 'tankPlant').ok).toBe(false);
    stepTechnology(restored.countries, 1);
    expect(country.technologies).toMatchObject({ barracks: 3, tankPlant: 3, ordnance: 3, shipyard: 1 });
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
