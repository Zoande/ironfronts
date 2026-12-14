/** Validate every authored transfer point, both before construction and
 * with every available plot at its highest tier. Run after building maps. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FACILITY_ORDER, maxFacilityTier, SITE_STRIDE, siteOffset } from '../../unit-art/scene/plots.ts';
import { collectMapNavigation } from '../../src/graphics/map-navigation.ts';
import { GroundClearance } from '../../src/rendering/ground-clearance.ts';
import { NavalModelWater } from '../../src/rendering/naval-model-placement.ts';
import { gameplayProvinceId } from '../../src/rendering/picking.ts';
import { RiverChannels } from '../../src/rendering/river-channels.ts';
import { civilianGates, locateBerth } from '../../src/rendering/scenery/berths.ts';
import { CampaignDistricts } from '../../src/rendering/scenery/districts.ts';
import { groundBuildings } from '../../src/rendering/scenery/foundation.ts';
import { boardingLane, shorePoint } from '../../src/rendering/shore-transfer.ts';
import { sampleElevation, sampleWrappedField } from '../../src/rendering/world-sampling.ts';

const selected = process.argv[2];
if (selected) assert(['world','europe'].includes(selected));
for (const map of selected ? [selected] : ['world','europe']) {
  const root='public/'+map+'/', scene=root+'hydrology/';
  const manifest=JSON.parse(readFileSync(scene+'world.json','utf8'));
  const {world,fields}=manifest;
  function read(path,Type=Float32Array) {
    const data=readFileSync(path);
    return new Type(data.buffer,data.byteOffset,data.byteLength/Type.BYTES_PER_ELEMENT);
  }
  const width=world.wrapX ? world.width : 0;
  const ids=read(root+'province-ids.u16',Uint16Array);
  const centers=JSON.parse(readFileSync(root+'province-details.json','utf8')).provinces.map(p=>p.center);
  const {ports}=collectMapNavigation(read(root+'connections.f32'),centers,world);
  assert(ports.length);
  const heights=read(scene+'height.f32'), coast=read(scene+'coast.rg8',Uint8Array);
  const height=(x,z)=>sampleElevation(heights,fields.height,world.width,world.height,x,z);
  const land=(x,z)=>gameplayProvinceId(sampleWrappedField(ids,fields.provinceIds,world.width,world.height,x,z));
  const channels=new RiverChannels(read(scene+'channels.f32'),width);
  const water=new NavalModelWater(world,fields.coast,coast,channels);
  const sites=read(scene+'sites.f32'), props={};
  for (const layer of ['building','tree','lamp','barrier','sign']) {
    const data=read(scene+layer+'s.f32');
    props[layer+'Buffer']=data.byteLength===data.buffer.byteLength ? data.buffer : data.slice().buffer;
  }
  const districts=new CampaignDistricts(manifest,sites,height,props);
  const grounded=groundBuildings(props.buildingBuffer,height,false);
  const gates=civilianGates(new Float32Array(props.buildingBuffer),grounded);
  const ground=new GroundClearance(world,fields.coast,coast,new Float32Array(props.treeBuffer),grounded,districts.hidden);
  const terrain={width,height,land,space:(...args)=>ground.clearDeck(...args),
    clear:(x,z,yaw,kind)=>ground.clear(x,z,yaw,kind)};
  for(const built of [false,true]) {
    if(built) {
      const orders={};
      for(let id=0;id<sites.length/SITE_STRIDE/FACILITY_ORDER.length;id++){
        for(const type of FACILITY_ORDER) if(sites[siteOffset(id,type)+3]>0) {
          (orders[id]??={})[type]=maxFacilityTier(type);
        }
      }
      districts.update(orders,{});
      ground.setFacilities(districts.pack().data);
    }
    const yards=[...districts.lots].filter(l=>l.type==='shipyard');
    const missing=[];
    let rivers=0, islands=0, maxGrade=0;
    for(const port of ports) {
      const site=locateBerth(port,true,[],terrain,water,gates,districts.hidden.buildings,yards);
      if(!site){missing.push([port.x,port.z]);continue;}
      const {x,z}=site.berth;
      const end=shorePoint(site,site.length,0);
      assert(Math.hypot(end.x-x,end.z-z)<.001);
      if(site.platform)islands++;
      if(site.waterLevel!==undefined){
        const channel=channels.nearest(site.berth,.1);
        assert(channel && Math.abs(channel.y-site.waterLevel)<.01);
        rivers++;
      } else {
        assert(site.sheltered ? water.fitsMooring(x,z,site.heading) : water.fitsHull(x,z,14.5));
      }
      // Include the neutral hull used when level has not been disclosed.
      for(let refit=0;refit<=5;refit++) {
        const {ramp,shore,deck}=boardingLane(site,refit);
        assert(ramp>4.5);
        maxGrade=Math.max(maxGrade,Math.abs(shore-deck)/ramp);
      }
    }
    console.log(map,built?'built':'initial',{ports:ports.length,rivers,islands,maxGrade,missing:missing.length});
    assert.deepEqual(missing,[]);
    assert(maxGrade<.34);
  }
}
