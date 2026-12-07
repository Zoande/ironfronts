import {describe,expect,it} from 'vitest';
import {loadWorld} from '../../apps/game-server/src/world-loader';
import {GameRuntime} from '../../apps/game-server/src/runtime';
import { PHYSICAL_RESOURCES } from '../../src/game/economy/resources';
import { computeUpkeep } from '../../src/game/economy/shortages';
import {buildOptions} from '../../src/game/construction';

describe('compiled campaign opening economies',()=>{
 it('repairs a legacy campaign once while preserving seats, progress, armies and conquered land',async()=>{
  const {world}=await loadWorld('public/world');const rt=new GameRuntime(world);
  const country=rt.lobby().countries.find(c=>c.startingCities>=5)!;
  expect(rt.join('campaign-qa',country.id).ok).toBe(true);
  const snapshot=rt.snapshot();snapshot.state.clock.gameTimeHours=14*24;
  const original=world.provinces.filter(p=>!p.urban&&world.provinceOwner(p.id)===country.id).sort((a,b)=>a.id-b.id);
  for(const p of original)snapshot.state.provinceEconomies![p.id].resource=undefined;
  const captor=Object.keys(snapshot.state.countries).map(Number).find(id=>id!==country.id)!;
  snapshot.state.provinceOwners[original[0].id]=captor;
  const resources=structuredClone(snapshot.state.countries[country.id].stockpile);
  const restored=new GameRuntime(world,snapshot);
  expect(restored.seat('campaign-qa')).toBe(country.id);
  expect(restored.session.gameTimeHours).toBe(14*24);
  expect(Object.keys(restored.session.state.armies)).toEqual(Object.keys(snapshot.state.armies));
  expect(restored.session.state.countries[country.id].stockpile).toEqual(resources);
  expect(restored.session.state.provinceOwners[original[0].id]).toBe(captor);
  const migrated=structuredClone(restored.session.state.provinceEconomies);
  const again=new GameRuntime(world,restored.snapshot());
  expect(again.session.state.provinceEconomies).toEqual(migrated);
 },30000);

 it.each(['public/world','public/europe'])('seeds every province with one resource and makes opening Industry affordable in cities in %s',async directory=>{
  const {world}=await loadWorld(directory);const rt=new GameRuntime(world);
  const countries=rt.lobby().countries.filter(c=>c.startingCities>=5);
  expect(countries.length).toBeGreaterThan(0);
  const openingUpkeep = computeUpkeep(rt.session.state);
  for (const country of rt.lobby().countries) {
    const owned = world.provinces.filter(p => world.provinceOwner(p.id) === country.id);
    const produced = new Set(owned.map(p => {
      const economy = rt.session.state.provinceEconomies![p.id];
      expect(economy.baseProduction.funds).toBeGreaterThan(0);
      expect(economy.baseProduction.manpower).toBeGreaterThan(0);
      expect(PHYSICAL_RESOURCES.filter(resource => economy.baseProduction[resource] > 0)).toEqual([economy.resource]);
      return economy.resource;
    }));
    expect(produced.size).toBe(Math.min(owned.length, PHYSICAL_RESOURCES.length));
    const { income } = rt.session.state.countries[country.id];
    const upkeep = openingUpkeep.get(country.id)!;
    for (const resource of ['funds', 'food', 'metal', 'oil'] as const) {
      expect(income[resource], `${country.name} opening ${resource} upkeep`).toBeGreaterThanOrEqual(upkeep[resource]);
    }
    expect(PHYSICAL_RESOURCES.filter(resource => income[resource] > 0)).toHaveLength(produced.size);
    const city = owned.find(province => province.urban);
    if (city) {
      expect(buildOptions(rt.session, city.id, country.id).find(option => option.id === 'industry'),
        `${country.name} opening industry`).toMatchObject({ affordable: true, targetTier: 1 });
    }
    const rural = owned.find(province => !province.urban);
    if (rural) {
      expect(buildOptions(rt.session, rural.id, country.id).find(option => option.id === 'industry'))
        .toMatchObject({ affordable: false, reason: 'Industry can only be built in a city.' });
    }
  }
 },30000);
});
