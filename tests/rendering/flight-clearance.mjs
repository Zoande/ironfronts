/**
 * Stress the final approach and climb-out over a fully built campaign.
 * Run after both world builds with
 * npm run check:flight-clearance [-- world|europe]
 *
 * This is a conservative envelope check, not a triangle collision test.
 * It exercises the interpolated legs on the client between packet arrivals.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FACILITY_ORDER, maxFacilityTier, SITE_STRIDE, siteOffset } from '../../unit-art/scene/plots.ts';
import { CampaignDistricts } from '../../src/rendering/scenery/districts.ts';
import { groundBuildings } from '../../src/rendering/scenery/foundation.ts';
import { GroundClearance } from '../../src/rendering/ground-clearance.ts';
import { sampleElevation } from '../../src/rendering/world-sampling.ts';
import { FlightMotion, visibleFlight } from '../../src/rendering/flight-motion.ts';

const spans = JSON.parse(readFileSync('unit-art/collection/overhead-spans.json','utf8'));
const plans = [
  { family: 'light-fighter', kind: 14, interval: .2 },
  { family: 'naval-bomber', kind: 19, interval: .24 },
  { family: 'medium-bomber', kind: 15, interval: .32 },
  { family: 'heavy-bomber', kind: 16, interval: .4 },
];
const selected = process.argv[2];
if (selected) assert(['world','europe'].includes(selected));

for (const map of selected ? [selected] : ['world','europe']) {
  const root = 'public/' + map + '/hydrology/';
  const manifest = JSON.parse(readFileSync(root+'world.json','utf8'));
  const { world, fields } = manifest;
  function floats(name) {
    const data = readFileSync(root+name+'.f32');
    return new Float32Array(data.buffer, data.byteOffset, data.byteLength/4);
  }
  const sites = floats('sites'), heights = floats('height');
  const terrain = (x,z) => sampleElevation(heights,fields.height,world.width,world.height,x,z);
  const props = {};
  for (const layer of ['building','tree','lamp','barrier','sign']) {
    const data = floats(layer+'s');
    props[layer+'Buffer'] = data.byteLength===data.buffer.byteLength ? data.buffer : data.slice().buffer;
  }
  const districts = new CampaignDistricts(manifest,sites,terrain,props);
  // No nav or collision queries against the coast are needed for flight.
  const scene = new GroundClearance(world,fields.coast,new Uint8Array(),new Float32Array(props.treeBuffer),
    groundBuildings(props.buildingBuffer,terrain,false),districts.hidden);
  const orders = {};
  for (let id=0;id<sites.length/SITE_STRIDE/FACILITY_ORDER.length;id++) {
    for (const type of FACILITY_ORDER) if (sites[siteOffset(id,type)+3]>0) {
      (orders[id]??={})[type]=maxFacilityTier(type);
    }
  }
  districts.update(orders,{});
  scene.setFacilities(districts.pack().data);
  const strips = [...districts.lots].filter(l => l.type==='airbase' || l.type==='aircraftFactory');
  assert.equal(strips.length, Object.keys(orders).length);
  assert(strips.length);
  const obstruction = (x,z,r,lot) => scene.flightFloor(x,z,r,terrain,lot?.rect);
  const width = world.wrapX ? world.width : 0;
  let failures = 0;
  for (const { family, kind, interval } of plans) {
    const radius = Math.max(...Object.entries(spans).filter(([id])=>id.startsWith(family))
      .map(([,s]) => Math.max(s[2],s[3])));
    assert(radius>0);
    for (const inbound of [true,false]) {
      const collisions = [];
      let samples = 0;
      for (const lot of strips) {
        const motion = new FlightMotion(), { x, z, c, s } = lot.rect;
        const plan = { width, terrain, obstruction, lot, holding: false,
          bearing:lot.yaw+Math.PI*.5, speed:7, phase:.562, firstStand:0, stands:1 };
        let worst;
        const first = inbound ? -Math.ceil(4.6/interval) : -1;
        const last = (inbound ? .8 : 7.6)/interval;
        for (let i=first;i<=last;i++) {
          const t = i*interval, airborne = inbound ? t<0 : t>=0;
          const u = x+(airborne?7*t:0)*c, v = z+(airborne?7*t:0)*s;
          const center = { x:u, z:v, targetX:u+c*3.5, targetZ:v+s*3.5, remainingMs:airborne?500:0 };
          const leg = motion.follow('wing',0,kind,{ ...plan, now:t, clock:t, center, airborne,
            mission:airborne ? (inbound?'return':'patrol') : undefined, eta:inbound?-t:20-t });
          for (let n=0;n<5;n++) {
            const at = t+n*interval/5;
            const a = visibleFlight(leg,at);
            assert(Number.isFinite(a.x+a.y+a.z+a.flying+a.size));
            const along = ((a.x-x)*c+(a.z-z)*s)/lot.scale;
            const cross = ((a.z-z)*c-(a.x-x)*s)/lot.scale;
            if (!a.flying || (Math.abs(along)<24 && Math.abs(cross)<10)) continue;
            const overlap = obstruction(a.x,a.z,a.size*radius,lot)-a.y;
            samples++;
            if (overlap>.12 && (!worst || overlap>worst.overlap)) {
              worst = { province:lot.provinceId, scale:lot.scale, at, overlap };
            }
          }
        }
        if (worst) collisions.push(worst);
      }
      console.log(map,family,inbound?'arrival':'departure',strips.length,'sites,',samples,'samples,',collisions.length,'flagged');
      if (collisions.length) console.log(collisions.sort((a,b)=>b.overlap-a.overlap).slice(0,5));
      failures += collisions.length;
    }
  }
  assert.equal(failures,0,'Check flight clearances on '+map);
}
