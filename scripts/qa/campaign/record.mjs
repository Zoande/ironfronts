import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Fixed-rate capture is independent of headless rendering speed. Advancing
 * the presenter and camera on every tick permits sparse contact sheets to
 * exercise the same movement as a full recording. */
export async function record(page, out, report, names) {
  const fps = Number(process.env.IRONFRONTS_FPS ?? 24);
  const stride = Number(process.env.IRONFRONTS_STRIDE ?? 1);
  if (!Number.isInteger(fps) || fps < 20 || fps > 120 || !Number.isInteger(stride) || stride < 1)
    throw Error('Use an integer FPS of 20–120 and a positive integer stride');
  if (report.map !== 'world' || report.startup.backend !== 'webgpu') throw Error('The reel uses World at War in WebGPU');
  const shots = await page.evaluate(async () => {
    const { takes, startTake } = await import('/scripts/qa/campaign/timeline.mjs');
    window.startTake = (name, fps) => { window.nextFrame = startTake(window.renderer, name, fps); };
    return Object.fromEntries(Object.entries(takes).map(([name,t])=>[name,t.duration]));
  });
  const sequence = names.length ? names : Object.keys(shots);
  if (sequence.some(name => !(name in shots))) throw Error('Choose from ' + Object.keys(shots).join(', '));
  report.recording = { fps, stride, sequence };
  for (const name of sequence) {
    const dir = join(out,name);
    await mkdir(dir,{recursive:true});
    const frames = Math.round(fps*shots[name]);
    const samples = [];
    await page.evaluate(([name,fps]) => window.startTake(name,fps),[name,fps]);
    for (let frame=0; frame<frames; frame+=stride) {
      const sample = await page.evaluate(i=>window.nextFrame(i),frame);
      samples.push({ frame, ...sample });
      await page.screenshot({path:join(dir,String(frame).padStart(5,'0')+'.jpg'), quality:96});
      if (frame % (fps*2) === 0) console.log(name, frame+'/'+frames, sample.models, Math.round(sample.ms)+'ms');
      if (report.errors.length) throw Error(report.errors[0]);
    }
    report.shots[name] = { frames, samples };
    await writeFile(join(dir,'samples.json'), JSON.stringify(samples));
    console.log(name, samples.length, 'images captured');
  }
}
