/** Feed the very same unit and facility meshes to a small Blender light stage. */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { collection } from './catalog.ts';
import { FACILITY_ORDER, FACILITY_SIZE } from '../scene/plots.ts';
import { maxFacilityTier, facilityMesh } from '../../src/rendering/scenery/facilities.ts';
import { scenerySwatches } from '../../src/shaders/scenery-materials.ts';

const directory=process.env.IRONFRONTS_CARDS??'public/models/cards';
const names=process.argv.slice(2);
const allow=(id,family)=>!names.length || names.includes(id) || names.includes(family);
const units=collection.filter(d=>allow(d.id,d.family));
mkdirSync('artifacts',{recursive:true});
mkdirSync(directory,{recursive:true});
const tmp=mkdtempSync('artifacts/light-stage-');
try {
  const subjects=units.map(d=>({id:d.id,family:d.family,packed:d.packed}));
  for(const type of FACILITY_ORDER){
    for(let tier=1;tier<=maxFacilityTier(type);tier++){
      const id=type+'-t'+tier;
      if(!allow(id,type))continue;
      const mesh=facilityMesh({type,tier,stage:0},0);
      const {vertices,indices}=mesh;
      const file=id+'.json';
      writeFileSync(join(tmp,file),JSON.stringify({size:FACILITY_SIZE[type],
        vertices:Array.from(vertices),indices:Array.from(indices),palette:Object.values(scenerySwatches)}));
      subjects.push({id,family:type,file});
    }
  }
  if(!subjects.length || names.some(name=>!subjects.some(d=>d.id===name || d.family===name))) {
    throw Error('No matching model: '+names.join(' '));
  }
  writeFileSync(join(tmp,'subjects.json'),JSON.stringify(subjects));
  const result=spawnSync(process.env.BLENDER??'blender',[
    '--background','--factory-startup','--python-exit-code','1',
    '--python','unit-art/collection/cards.py','--',tmp,directory,
    process.env.IRONFRONTS_CARD_SIZE??'448',process.env.IRONFRONTS_CARD_SAMPLES??'36',
  ],{stdio:'inherit',env:{...process.env, BLENDER_USER_RESOURCES:join(process.cwd(),tmp,'blender')}});
  if(result.status!==0)throw result.error??Error('Portrait render failed');
  console.log(subjects.length+' portraits in '+directory);
} finally {
  rmSync(tmp,{recursive:true,force:true});
}
