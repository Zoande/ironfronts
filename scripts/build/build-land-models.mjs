import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

/** BLENDER_PATH can select another installation; no Python packages are needed. */
export function buildLandModels(families = []) {
  const blender = process.env.BLENDER_PATH ?? [
    'C:/Program Files/Blender Foundation/Blender 5.1/blender.exe',
    '/Applications/Blender.app/Contents/MacOS/Blender',
  ].find(existsSync) ?? 'blender';
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const people = families.length ? families.filter(n => n === 'infantry' || n === 'militia') : ['infantry','militia'];
  const jobs = people.length ? [['people.py', people]] : [];
  jobs.push(['pack.py', families]);
  for (const [script,args] of jobs) {
    const result=spawnSync(blender,['--background','--threads','4','--python-exit-code','1','--python',path.join(root,'unit-art/source/engagement',script),'--',...args],
      {cwd:root,stdio:'inherit',windowsHide:true});
    if(result.error)throw result.error;
    if(result.status!==0)throw new Error(`${script} failed (${result.status})`);
  }
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url))buildLandModels(process.argv.slice(2));
