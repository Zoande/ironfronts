import { describe, expect, it } from 'vitest';
import { fixture, army } from '../helpers/simulation';
import { initialTechnologyLevels, stepTechnology } from '../../src/game/technology';
import { BUILDINGS, queueBuilding, stepConstruction } from '../../src/game/construction';
import { unitType, UNIT_TYPES } from '../../src/game/units/unit-catalog';
import { armyCamouflageLevel, makeGroup } from '../../src/game/units/army';
import { computeArmyVisibility } from '../../src/game/visibility';
import { observeArmies } from '../../src/game/ai/observations';
import { stepCombat } from '../../src/game/combat';
import { applyCommand } from '../../src/game/commands';
import { stepMovement } from '../../src/game/units/movement';
import { mergeCoLocatedFormations } from '../../src/game/units/formation-merging';
import { navalLaunchPoint, waterRoute, clearWaterSegment } from '../../src/game/naval/navigation';
import { queueUnit, stepProduction, producibleUnits } from '../../src/game/production';
import { parseGameState } from '../../src/game/state-schema';
import { projectArmyView } from '../../src/game/player-view';
import { validateWorldState } from '../../src/game/state/state-invariants';
import { createTransportManifestation, transportHp, syncCargoFromTransport } from '../../src/game/naval/transport';

function setup() {
  const c = fixture();
  Object.assign(c.world, {provinceAt: (x:number,z:number) => x < 600 && z >= 0 && z < 1000 ? 10 : -1});
  Object.assign(c.world, {provinces: c.world.provinces.map((p,i)=>i===0?{...p,coastal:true}:p)});
  Object.assign(c.state, {fogOfWar:true});
  c.state.relations['1:2'] = 'war';
  c.state.countries[1].technologies = initialTechnologyLevels('unlocked');
  return c;
}
function ship(id: string, owner: number, x: number, type: string) {
  return {...army(id,owner,x,100,0,type,1),status:'atSea' as const};
}

describe('native fleet and stealth rules', () => {
  it('gives every troop all five damage classes and scales camouflage and reveal through each family’s last level', () => {
    for (const type of UNIT_TYPES) for (const profile of [type.attack,type.defense]) for (const armor of ['soft','light','heavy','ship','submarine'] as const) expect(profile[armor],`${type.id}/${armor}`).toBeGreaterThanOrEqual(0);
    for (const type of UNIT_TYPES) {
      if ((type.baseId !== 'light-fighter' || type.level === 1) && type.baseId !== 'armored-car' && type.baseId !== 'destroyer') expect(type).not.toHaveProperty('revealLevel');
      if (type.baseId !== 'militia' && type.baseId !== 'submarine') expect(type).not.toHaveProperty('camouflageLevel');
    }
    for (let level=1;level<=8;level++) {
      const suffix=level===1?'':`-l${level}`;
      expect(unitType(`submarine${suffix}`).camouflageLevel).toBe(level);
      if (level <= 4) expect(unitType(`militia${suffix}`).camouflageLevel).toBe(level);
      expect(unitType(`destroyer${suffix}`).revealLevel).toBe(level);
      if (level <= 5) expect(unitType(`armored-car${suffix}`).revealLevel).toBe(level);
    }
  });

  it('reduces battleship fire against land armor classes by 30% through Level VI', () => {
    const expected = { soft: 175, light: 157.5, heavy: 140, ship: 225, submarine: 15 };
    const scaled = { soft: 700, light: 630, heavy: 560, ship: 900, submarine: 60 };
    expect(unitType('battleship')).toMatchObject({ attack: expected, defense: expected });
    expect(unitType('battleship-l6')).toMatchObject({ attack: scaled, defense: scaled });
  });

  it('hides camouflage on owned land, reveals only matching levels inside detector vision, and expires firing reveals', () => {
    const c=setup();
    c.state.armies.m=army('m',2,300,100,1,'militia-l2',1);
    c.state.armies.r=army('r',1,100,100,0,'armored-car',1);
    expect(computeArmyVisibility(c.state,c.world,1).get('m')).toBe('hidden');
    c.state.armies.r.units[0]={typeId:'armored-car-l2',count:1,hp:unitType('armored-car-l2').maxHp,experience:0};
    expect(computeArmyVisibility(c.state,c.world,1).get('m')).not.toBe('hidden');
    c.state.armies.r.x=1000;
    expect(computeArmyVisibility(c.state,c.world,1).get('m')).toBe('hidden');
    c.state.armies.m.revealedUntilHours=1;
    expect(computeArmyVisibility(c.state,c.world,1).get('m')).toBe('visible');
    c.state.clock.gameTimeHours=1;
    expect(computeArmyVisibility(c.state,c.world,1).get('m')).toBe('hidden');
  });

  it('lets a moving submarine pass, then ambushes from a stop and reveals both exchanges', () => {
    const c = setup();
    const sub = c.state.armies.s = ship('s', 1, 650, 'submarine');
    const battleship = c.state.armies.b = ship('b', 2, 720, 'battleship');
    expect(applyCommand(c, { type: 'moveArmy', countryId: 1, armyId: sub.id, x: 850, z: 100 }).ok).toBe(true);
    stepMovement(c, 3);
    stepCombat(c, 0.1);
    expect(sub.x).toBe(850);
    expect(battleship.units[0].hp).toBe(700);
    expect(sub.units[0].hp).toBe(170);

    expect(applyCommand(c, { type: 'moveArmy', countryId: 2, armyId: battleship.id, x: 930, z: 100 }).ok).toBe(true);
    stepMovement(c, 3);
    expect(battleship.x).toBe(824);
    stepCombat(c, 0.1);
    expect(battleship.units[0].hp).toBeLessThan(700);
    expect(sub.units[0].hp).toBeLessThan(170);
    expect(computeArmyVisibility(c.state, c.world, 2).get('s')).not.toBe('hidden');
  });

  it('passes an undetecting ship while pursuing its assigned target', () => {
    const c = setup();
    const sub = c.state.armies.s = ship('s', 1, 650, 'submarine');
    const screen = c.state.armies.screen = ship('screen', 2, 700, 'battleship');
    const target = c.state.armies.target = ship('target', 2, 800, 'battleship');
    expect(applyCommand(c, { type: 'attackArmy', countryId: 1, armyId: sub.id, target: { kind: 'army', armyId: target.id } }).ok).toBe(true);
    stepMovement(c, 3);
    stepCombat(c, 0.1);
    expect(screen.units[0].hp).toBe(700);
    expect(target.units[0].hp).toBeLessThan(700);
    expect(sub.navalCombatTargetArmyId).toBe(target.id);
  });

  it.each([
    ['submarine', true],
    ['submarine-l2', false],
  ])('intercepts a moving %s only if the destroyer can detect it', (type, intercepts) => {
    const c = setup();
    const destroyer = c.state.armies.d = ship('d', 1, 700, 'destroyer');
    const sub = c.state.armies.s = ship('s', 2, 650, type);
    expect(applyCommand(c, { type: 'moveArmy', countryId: 2, armyId: sub.id, x: 800, z: 100 }).ok).toBe(true);
    stepMovement(c, 3);
    stepCombat(c, 0.1);
    expect(sub.x).toBe(intercepts ? 674 : 800);
    expect(sub.units[0].hp < unitType(type).maxHp).toBe(intercepts);
    expect(destroyer.units[0].hp < 300).toBe(intercepts);
  });

  it('keeps a mixed fleet in normal contact combat', () => {
    const c = setup();
    const mixed = c.state.armies.mixed = ship('mixed', 1, 700, 'submarine');
    mixed.units.push(makeGroup('battleship', 1));
    const enemy = c.state.armies.enemy = ship('enemy', 2, 720, 'battleship');
    expect(applyCommand(c, { type: 'moveArmy', countryId: 1, armyId: mixed.id, x: 830, z: 100 }).ok).toBe(true);
    stepCombat(c, 0.1);
    expect(enemy.units[0].hp).toBeLessThan(700);
    expect(mixed.navalCombatTargetArmyId).toBe(enemy.id);
  });

  it('restricts coastal duels to normal contact distance and allows artillery versus ships', () => {
    const c=setup();c.state.armies.a=army('a',1,590,100,0,'infantry',1);c.state.armies.d=ship('d',2,620,'destroyer');
    stepCombat(c,.01);expect(c.state.armies.a.units[0].hp).toBe(100);
    c.state.armies.d.x=614;stepCombat(c,.01);expect(c.state.armies.a.units[0].hp).toBeLessThan(100);expect(c.state.armies.d.units[0].hp).toBeLessThan(300);
    c.state.armies.a=army('a',1,590,100,0,'artillery',1);c.state.armies.d.x=700;
    const hp=c.state.armies.d.units[0].hp;stepCombat(c,.01);expect(c.state.armies.d.units[0].hp).toBeLessThan(hp);
  });

  it('lets battleships bombard outside destroyer contact range without double firing at close range', () => {
    const c=setup();c.state.armies.b=ship('b',1,700,'battleship');c.state.armies.d=ship('d',2,800,'destroyer');
    stepCombat(c,.1);expect(c.state.armies.d.units[0].hp).toBeLessThan(300);expect(c.state.armies.b.units[0].hp).toBe(700);
    const near=setup();near.state.armies.b=ship('b',1,700,'battleship');near.state.armies.d=ship('d',2,720,'destroyer');
    stepCombat(near,.1);expect(near.state.armies.d.units[0].hp).toBeCloseTo(300-unitType('battleship').defense.ship!*.1);
  });

  it('lets a mixed fleet manually bombard a city garrison while another enemy is at contact range', () => {
    const c = setup();
    const fleet = ship('fleet', 1, 675, 'battleship');
    fleet.units.push(makeGroup('destroyer', 1));
    const escort = ship('escort', 2, 695, 'destroyer');
    const garrison = army('garrison', 2, 575, 100, 0, 'infantry', 1);
    c.state.armies = { fleet, escort, garrison };
    const attack = applyCommand(c, { type: 'attackArmy', countryId: 1, armyId: fleet.id,
      target: { kind: 'army', armyId: garrison.id } });
    expect(attack.ok).toBe(true);
    stepCombat(c, .01);
    expect(fleet.artillery?.targetArmyId).toBe(garrison.id);
    expect(garrison.units[0].hp).toBeLessThan(100);
    expect(escort.units[0].hp).toBe(300);
  });

  it('damages fragile convoy hulls instead of applying land troop hit points at sea', () => {
    const c=setup();const transport=army('t',2,720,100,0,'medium-tank',1);transport.transport=createTransportManifestation(transport,1);transport.status='atSea';
    c.state.armies.t=transport;c.state.armies.d=ship('d',1,700,'destroyer');
    stepCombat(c,.02);
    expect(transportHp(transport.transport!)).toBeCloseTo(100-unitType('destroyer').defense.ship!*.02);
    expect(transport.units[0].hp).toBeCloseTo(transportHp(transport.transport!)/100*190);
  });

  it.each([[3, 7, 3], [15, 5, 10]])(
    'keeps %i battleships and %i transports in the target pool while using the best firing line',
    (battleships, transports, firingBattleships) => {
      const ctx = setup();
      const fleet = army('fleet', 1, 700, 100, 0, 'infantry', transports);
      fleet.status = 'atSea';
      fleet.transport = createTransportManifestation(fleet, 1);
      const battleLine = makeGroup('battleship', battleships);
      fleet.units.push(battleLine);
      const enemy = ship('enemy', 2, 720, 'battleship');
      fleet.navalTargetArmyId = enemy.id;
      ctx.state.armies = { fleet, enemy };
      const battleship = unitType('battleship');
      const battleshipHp = battleLine.hp;
      const transportsHp = transportHp(fleet.transport);
      const hp = battleshipHp + transportsHp;
      const hours = 0.01;

      stepCombat(ctx, hours);

      expect(battleship.maxHp - enemy.units[0].hp).toBeCloseTo(
        battleship.attack.ship! * Math.sqrt(firingBattleships) * hours,
      );
      expect(battleshipHp - battleLine.hp).toBeCloseTo(battleship.defense.ship! * hours * battleshipHp / hp);
      expect(transportsHp - transportHp(fleet.transport)).toBeCloseTo(battleship.defense.ship! * hours * transportsHp / hp);
    },
  );

  it('keeps reserved transport hulls coherent when artillery hits troops during embarkation', () => {
    const c=setup();const embarking=army('t',2,590,100,0,'infantry',1);
    embarking.transport=createTransportManifestation(embarking,1);embarking.status='embarking';
    embarking.navalCrossing={fromNodeId:0,toNodeId:1,hoursRemaining:.5};
    c.state.armies.t=embarking;c.state.armies.b=ship('b',1,700,'battleship');
    stepCombat(c,.01);
    expect(embarking.units[0].hp).toBeLessThan(100);
    expect(transportHp(embarking.transport!)).toBeCloseTo(embarking.units[0].hp);
    expect(()=>parseGameState(c.state)).not.toThrow();
  });

  it('escorts seven transports with three battleships and lands only the detached cargo', () => {
    const c = setup();
    const fleet = ship('fleet', 1, 715, 'battleship');
    fleet.units = [makeGroup('battleship', 3)];
    const convoy = army('convoy', 1, 715, 100, 0, 'infantry', 7);
    convoy.status = 'atSea';
    convoy.transport = createTransportManifestation(convoy, 1);
    convoy.transport.cargo[0].shipHp[0] = 50;
    syncCargoFromTransport(convoy);
    c.state.armies = { fleet, convoy };

    expect(applyCommand(c, { type: 'moveArmy', countryId: 1, armyId: 'fleet', x: 700, z: 100 }).ok).toBe(true);
    expect(applyCommand(c, { type: 'moveArmy', countryId: 1, armyId: 'convoy', x: 700, z: 100 }).ok).toBe(true);
    stepMovement(c, 1);
    expect(Object.keys(c.state.armies)).toEqual(['fleet']);
    expect(fleet.units.map(group => [group.typeId, group.count])).toEqual([['battleship', 3], ['infantry', 7]]);
    expect(fleet.transport?.cargo[0].shipHp).toEqual([50, 100, 100, 100, 100, 100, 100]);
    expect(projectArmyView(c.state, c.world, 1, fleet.id)?.composition).toMatchObject({
      domain: 'naval', unitCount: 10, hp: 2750, maxHp: 2800, transport: { shipCount: 7, hp: 650 },
    });
    validateWorldState({ ...c, state: parseGameState(c.state) });

    const enemy = ship('enemy', 2, 710, 'destroyer');
    c.state.armies.enemy = enemy;
    stepCombat(c, 0.02);
    expect(fleet.units[0].hp).toBeLessThan(2100);
    expect(transportHp(fleet.transport!)).toBeLessThan(650);
    expect(enemy.units[0].hp).toBeLessThan(300);
    delete c.state.armies.enemy;
    const cargoHp = fleet.units[1].hp;

    const land = { x: 300, z: 100 };
    expect(applyCommand(c, { type: 'moveArmy', countryId: 1, armyId: fleet.id, ...land }).ok).toBe(false);
    const split = applyCommand(c, { type: 'splitArmy', countryId: 1, armyId: fleet.id,
      groups: [{ typeId: 'infantry', count: 7 }], ...land });
    expect(split.ok).toBe(true);
    expect(fleet.transport).toBeNull();
    expect(fleet.units.map(group => group.typeId)).toEqual(['battleship']);
    // Reconnect on the offshore portion of the landing order.
    const restored = { ...c, state: parseGameState(c.state) };
    validateWorldState(restored);
    const landing = restored.state.armies[split.armyId!];
    for (let step = 0; step < 30 && landing.order; step += 1) stepMovement(restored, 1);
    expect(landing).toMatchObject({ ...land, status: 'idle', transport: null,
      units: [{ typeId: 'infantry', count: 7, hp: cargoHp }] });
    expect(restored.state.armies.fleet).toMatchObject({ x: 700, status: 'atSea' });
    validateWorldState(restored);
  });

  it('lands troops when the coastal destination snaps back to the port node', () => {
    const c = setup();
    const provinces = c.world.provinces.map(province => province.id === 10
      ? { ...province, center: [550, 100] as const } : province);
    Object.assign(c.world, { provinces });
    const convoy = army('convoy', 1, 715, 100, 0, 'infantry', 2);
    convoy.status = 'atSea';
    convoy.transport = createTransportManifestation(convoy, 1);
    c.state.armies = { convoy };
    expect(applyCommand(c, { type: 'moveArmy', countryId: 1, armyId: convoy.id, x: 510, z: 110 }).ok).toBe(true);
    expect(convoy.order?.path).toEqual([]);
    for (let step = 0; step < 15 && convoy.order; step += 1) stepMovement(c, 1);
    expect(convoy).toMatchObject({ status: 'idle', x: 500, z: 100, order: null, transport: null });
    expect(convoy.units[0].count).toBe(2);
  });

  it('routes fleets around islands, preserves water-only paths on reload, and rejects inland destinations', () => {
    const c=setup();Object.assign(c.world,{provinceAt:(x:number,z:number)=>x>850&&x<1050&&z<250?10:-1});
    const start={x:750,z:100}, goal={x:1150,z:100};
    const route=waterRoute(c.world,start,goal);expect(route?.length).toBeGreaterThan(1);
    let previous=start;for(const point of route!){expect(clearWaterSegment(c.world,previous,point)).toBe(true);previous=point;}
    c.state.armies.d=ship('d',1,start.x,'destroyer');
    expect(applyCommand(c,{type:'moveArmy',countryId:1,armyId:'d',...goal}).ok).toBe(true);
    stepMovement(c,.1);expect(c.world.provinceAt(c.state.armies.d.x,c.state.armies.d.z)).toBeLessThan(0);
    Object.assign(c.state,parseGameState(JSON.parse(JSON.stringify(c.state))));validateWorldState(c);
    expect(c.state.armies.d.transport).toBeNull();expect(c.state.armies.d.navalRoute?.length).toBeGreaterThan(0);
    expect(applyCommand(c,{type:'moveArmy',countryId:1,armyId:'d',x:950,z:100}).ok).toBe(false);
  });

  it('merges colocated submarines and surface warships after they stop', () => {
    const c=setup();c.state.armies.b=ship('b',1,700,'battleship');c.state.armies.s=ship('s',1,720,'submarine');
    expect(applyCommand(c,{type:'moveArmy',countryId:1,armyId:'s',x:700,z:100}).ok).toBe(true);
    stepMovement(c,1);
    expect(Object.keys(c.state.armies)).toHaveLength(1);
    c.state.armies.d=ship('d',1,720,'destroyer');
    expect(applyCommand(c,{type:'moveArmy',countryId:1,armyId:'d',x:700,z:100}).ok).toBe(true);
    stepMovement(c,1);
    expect(Object.keys(c.state.armies)).toHaveLength(1);
    expect(c.state.armies.b.units.map(g=>g.typeId)).toEqual(['battleship', 'submarine', 'destroyer']);
    expect(armyCamouflageLevel(c.state.armies.b)).toBe(0);
  });

  it('automatically merges militia with infantry and hides militia from scouts below its reveal level', () => {
    const base = fixture();
    const c = { ...base, state: { ...base.state, fogOfWar: true } };
    c.state.armies.i = army('i', 1, 300, 100, 1, 'infantry', 5);
    c.state.armies.m = army('m', 1, 100, 100, 0, 'militia-l2', 3);
    expect(applyCommand(c, { type: 'moveArmy', countryId: 1, armyId: 'm', x: 300, z: 100 }).ok).toBe(true);
    stepMovement(c,10);
    expect(Object.keys(c.state.armies)).toEqual(['i']);
    expect(c.state.armies.i.units.map(group => [group.typeId, group.count])).toEqual([['infantry', 5], ['militia-l2', 3]]);
    c.state.armies.scout = army('scout', 2, 330, 100, 1, 'infantry', 1);
    const scouted = () => projectArmyView(c.state, c.world, 2, 'i')?.composition;
    expect(scouted()).toMatchObject({ unitCount: 5, hp: 500, maxHp: 500, groups: [{ typeId: 'infantry', count: 5 }] });
    expect(observeArmies(c.state, c.world, 2).find(force => force.id === 'i')?.units)
      .toEqual([{ typeId: 'infantry', count: 5, hp: 500 }]);
    expect(projectArmyView(c.state, c.world, 1, 'i')?.composition?.unitCount).toBe(8);
    c.state.armies.scout.units = [makeGroup('armored-car', 1)];
    expect(scouted()?.unitCount).toBe(5);
    c.state.armies.scout.units = [makeGroup('armored-car-l2', 1)];
    expect(scouted()?.groups).toMatchObject([{ typeId: 'infantry', count: 5 }, { typeId: 'militia-l2', count: 3 }]);
  });

  it('scouts each submarine tier separately in a fleet with a battleship and transports', () => {
    const c = setup();
    const convoy = { ...army('convoy', 1, 700, 100, 0, 'infantry', 2), status: 'atSea' as const };
    c.state.armies = {
      fleet: ship('fleet', 1, 700, 'battleship'),
      convoy: { ...convoy, transport: createTransportManifestation(convoy, 1) },
      low: ship('low', 1, 700, 'submarine'),
      high: ship('high', 1, 700, 'submarine-l2'),
    };
    mergeCoLocatedFormations(c);
    expect(Object.keys(c.state.armies)).toEqual(['fleet']);
    expect(c.state.armies.fleet.units).toHaveLength(4);
    c.state.armies.scout = ship('scout', 2, 740, 'destroyer');
    const scouted = () => projectArmyView(c.state, c.world, 2, 'fleet')?.composition;
    expect(scouted()).toMatchObject({ unitCount: 4, hp: 1070, maxHp: 1070, transport: { shipCount: 2 },
      groups: [{ typeId: 'battleship' }, { typeId: 'infantry' }, { typeId: 'submarine' }] });
    c.state.armies.scout.units = [makeGroup('battleship', 1)];
    expect(scouted()).toMatchObject({ unitCount: 3, hp: 900, maxHp: 900,
      groups: [{ typeId: 'battleship' }, { typeId: 'infantry' }] });
    c.state.armies.scout.units = [makeGroup('destroyer-l2', 1)];
    expect(scouted()?.unitCount).toBe(5);
  });

  it('joins a newly produced submarine to the fleet at the same launch point', () => {
    const c=setup();c.state.provinceBuildings[10].shipyard=1;
    for(const key of Object.keys(c.state.countries[1].stockpile)) (c.state.countries[1].stockpile as unknown as Record<string,number>)[key]=100000;
    expect(queueUnit(c,10,'battleship',1).ok).toBe(true);stepProduction(c,7);
    expect(queueUnit(c,10,'submarine',1).ok).toBe(true);stepProduction(c,4);
    expect(Object.keys(c.state.armies)).toHaveLength(1);
    expect(Object.values(c.state.armies)[0].units).toHaveLength(2);
  });

  it('requires a finished coastal Shipyard to train warships and launches them into water', () => {
    const c=setup();c.state.provinceBuildings[10].ordnance=1;
    for(const key of Object.keys(c.state.countries[1].stockpile)) (c.state.countries[1].stockpile as unknown as Record<string,number>)[key]=100000;
    expect(navalLaunchPoint(c.world,10)).not.toBeNull();
    expect(queueUnit(c, 10, 'destroyer', 1)).toMatchObject({ ok: false, reason: expect.stringContaining('Shipyard') });
    expect(queueBuilding(c, 11, 'shipyard', 1)).toMatchObject({ ok: false, reason: expect.stringContaining('sea access') });
    expect(queueBuilding(c, 10, 'shipyard', 1).ok).toBe(true);
    expect(producibleUnits(c, 10, 1)).not.toContain('destroyer');
    stepConstruction(c, BUILDINGS.shipyard.tiers[0].work);
    expect(queueBuilding(c, 10, 'shipyard', 1).ok).toBe(true);
    expect(producibleUnits(c,10,1)).toContain('destroyer');
    expect(producibleUnits(c,11,1)).not.toContain('destroyer');
    expect(queueUnit(c,11,'destroyer',1).ok).toBe(false);
    expect(queueUnit(c,10,'destroyer',1).ok).toBe(true);
    // A paid order from a save without a Shipyard waits until one is available.
    delete c.state.provinceBuildings[10].shipyard;
    expect(stepProduction(c, 4)).toHaveLength(0);
    expect(c.state.productionQueues[10][0].progressWork).toBe(0);
    c.state.provinceBuildings[10].shipyard = 1;
    const done=stepProduction(c,4);expect(done).toHaveLength(1);
    const fleet=c.state.armies[done[0].armyId];expect(fleet.status).toBe('atSea');expect(c.world.provinceAt(fleet.x,fleet.z)).toBeLessThan(0);
    stepConstruction(c, BUILDINGS.shipyard.tiers[1].work);
    expect(c.state.provinceBuildings[10].shipyard).toBe(2);
    Object.assign(c.state,parseGameState(c.state));validateWorldState(c);
  });

  it('advances battleship and destroyer unlocks through separate research branches', () => {
    const c = setup();
    c.state.provinceBuildings[10].shipyard = 2;
    Object.assign(c.state.countries[1].stockpile, { funds: 20_000, manpower: 1_000, food: 20_000, metal: 20_000, oil: 20_000 });
    expect(applyCommand(c, { type: 'research', countryId: 1, branch: 'battleship' }).ok).toBe(true);
    stepTechnology(c.state.countries, 6);
    const ships = () => producibleUnits(c, 10, 1).filter(id => /^(battleship|destroyer|submarine)/.test(id));
    expect(ships()).toEqual(['battleship-l2', 'destroyer', 'submarine']);
    expect(applyCommand(c, { type: 'research', countryId: 1, branch: 'destroyer' }).ok).toBe(true);
    stepTechnology(c.state.countries, 6);
    expect(ships()).toEqual(['battleship-l2', 'destroyer-l2', 'submarine']);
    c.state.provinceBuildings[10].shipyard = 1;
    expect(ships()).toEqual(['battleship-l2', 'destroyer-l2', 'submarine']);
    expect(queueUnit(c, 10, 'destroyer', 1).ok).toBe(false);
    expect(queueUnit(c, 10, 'destroyer-l2', 1).ok).toBe(true);
  });

  it('requires submarine research separately from Transport Ships', () => {
    const c = setup();
    const country = c.state.countries[1];
    country.technologies = initialTechnologyLevels();
    c.state.provinceBuildings[10].shipyard = 1;
    Object.assign(country.stockpile, { funds: 2_500, manpower: 1_000, metal: 500, oil: 100 });
    expect(queueUnit(c, 10, 'submarine', 1)).toMatchObject({ ok: false, reason: 'Requires Submarines Level 1.' });
    expect(applyCommand(c, { type: 'research', countryId: 1, branch: 'navy' }).ok).toBe(true);
    stepTechnology(c.state.countries, 1);
    expect(producibleUnits(c, 10, 1)).not.toContain('submarine');
    expect(applyCommand(c, { type: 'research', countryId: 1, branch: 'submarine' }).ok).toBe(true);
    stepTechnology(c.state.countries, 0.25);
    expect(producibleUnits(c, 10, 1)).toContain('submarine');
    expect(queueUnit(c, 10, 'submarine', 1).ok).toBe(true);
  });
});
