import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import type { WorldManifest } from '../../src/rendering/types';
import { sampleElevation, BridgeDecks } from '../../src/rendering/world-sampling';

it.each(['world','europe'])('supports passing units across every graded bridge on %s', async campaign => {
  const path = 'public/' + campaign + '/hydrology/';
  const m = JSON.parse(await readFile(path + 'world.json','utf8')) as WorldManifest;
  const {width:w, height:h} = m.world;
  const {width,height} = m.fields.navigation;
  const floats = async (name:string) => {
    const data = await readFile(path+name);
    return new Float32Array(data.buffer, data.byteOffset, data.byteLength/4);
  };
  const nav = await readFile(path+m.fields.navigation.url);
  const surface = await floats(m.fields.height.url);
  const p = await floats(m.buffers.roadVertices.url);
  const decks = new BridgeDecks(width,height);
  for (let i=0; i<nav.length; i+=4) if (nav[i]>128) decks.include(nav,i/4);
  const errors:number[] = [];
  const stride = m.buffers.roadVertices.stride;
  for (let i=0; i+stride<p.length; i+=stride) {
    // A cross section has a pair of opposing vertices before the arches.
    if (p[i+8] !== 2 || p[i+7] !== 0 || p[i+stride+7] !== 1) continue;
    const x = (p[i]+p[i+stride])/2;
    const y = (p[i+1]+p[i+stride+1])/2 - .125;
    const z = (p[i+2]+p[i+stride+2])/2;
    const base = Math.max(.73,sampleElevation(surface,m.fields.height,w,h,x,z));
    errors.push(Math.abs(base + decks.lift(x/w,z/h) - y));
  }
  const spans = m.terrain.bridgeSpans!;
  expect(spans.length).toBeGreaterThan(0);
  expect(errors.length).toBe(spans.reduce((sum,s)=>sum+s.to-s.from+1,0));
  expect(errors.reduce((sum,d)=>sum+d,0)/errors.length).toBeLessThan(.035);
  expect(Math.max(...errors)).toBeLessThan(.26);
}, 20_000);
