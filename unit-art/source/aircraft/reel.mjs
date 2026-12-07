/** npm ci in this directory, then node reel.mjs [output.mp4]. Requires Chromium and FFmpeg. */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve,dirname,sep } from 'node:path';

const here=dirname(fileURLToPath(import.meta.url));
const root=resolve(here,'../../..');
const output=process.argv[2] ?? resolve(root,'unit-art/assets/aircraft/flight-study.mp4');
const path='/unit-art/source/aircraft/';
const origin='http://aircraft.test';
const browser=await chromium.launch({executablePath:process.env.IRONFRONTS_BROWSER ?? '/usr/bin/chromium',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
let encoder;
try{
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route(origin+'/**',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/'){
      await route.fulfill({contentType:'text/html',body:`<!doctype html><script type="importmap">{"imports":{"three":"${path}node_modules/three/build/three.module.js","three/addons/":"${path}node_modules/three/examples/jsm/"}}</script>`});
      return;
    }
    const asset=resolve(root,'.'+decodeURIComponent(url.pathname));
    if(!asset.startsWith(root+sep+'unit-art'+sep)){await route.abort();return;}
    await route.fulfill({body:await readFile(asset),contentType:asset.endsWith('.glb')?'model/gltf-binary':'text/javascript'});
  });
  await page.goto(origin);
  await page.evaluate(async path=>{const {makeStudy}=await import(path+'flight.mjs');window.frame=await makeStudy();},path);
  encoder=spawn('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','image2pipe','-vcodec','mjpeg','-framerate','24',
    '-i','pipe:0','-an','-c:v','libx264','-preset','medium','-crf','17','-threads','2','-pix_fmt','yuv420p','-movflags','+faststart',output],
    {stdio:['pipe','ignore','inherit']});
  const done=once(encoder,'close');
  let elapsed=0;
  for(let index=0;index<4;index++){
    const cycle=[3,4,5,4][index];
    const shots=index===3?[['Cruise',3]]:[['Cruise',cycle],['BankLeft',cycle],['BankRight',cycle]];
    for(const [clip,seconds] of shots){
      for(let f=0;f<seconds*24;f++){
        const frame=await page.evaluate(args=>window.frame(...args),[index,clip,f/24,elapsed]);
        if(!encoder.stdin.write(Buffer.from(frame,'base64')))await once(encoder.stdin,'drain');
        elapsed+=1/24;
      }
    }
    console.log('Recorded',index+1,'of four shots');
  }
  encoder.stdin.end();
  const [code]=await done;
  if(code!==0 || errors.length)throw Error('Film encode failed: '+[code,...errors].join(', '));
}finally{
  if(encoder && encoder.exitCode===null)encoder.kill();
  await browser.close();
}
