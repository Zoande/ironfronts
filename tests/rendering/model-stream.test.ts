import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelStream } from '../../src/rendering/model-stream';
import { designFor } from '../../unit-art/collection/catalog';
import type { ModelRequest, ModelResult } from '../../src/rendering/model-worker';
import type { ActorSource } from '../../src/rendering/land-model';

vi.mock('../../src/rendering/land-model',()=>({
  campaignAtlas: async()=>({}),
  proxySource:()=>({proxy:true}),
  uploadCampaignModel:(_d:unknown,_l:unknown,_t:unknown,_design:unknown,data:{proxy?:boolean})=>({
    dispose:vi.fn(),bytes:data.proxy ? 1:10,lods:data.proxy ? [1] : [1,2,3],
  }),
}));

class WorkerStub {
  static latest:WorkerStub;
  terminate=vi.fn();
  messages:ModelRequest[]=[];
  onmessage!: (event:{data:ModelResult})=>void;
  constructor(){ WorkerStub.latest=this; }
  postMessage(message:ModelRequest){ this.messages.push(message); }
  done(index:number){ this.onmessage({data:{index,source:{} as ActorSource}}); }
}

afterEach(()=>vi.unstubAllGlobals());

describe('campaign model working set',()=>{
  const units=['armored-car','transport','armored-car-l3'].map(id=>designFor(id)!);
  const [a,b,c]=units.map(d=>d.index);
  it('limits concurrent requests, promotes selection, uploads one at a time and frees old meshes',async()=>{
    vi.stubGlobal('Worker',WorkerStub);
    const stream=new ModelStream({} as GPUDevice,{} as GPUBindGroupLayout);
    await stream.ready();
    expect(stream.statistics).toMatchObject({decoding:0,bytes:0});
    const wanted=new Map([[a,1],[b,2],[c,10001]]);
    stream.update(wanted,33);
    const worker=WorkerStub.latest;
    expect(worker.messages.map(m=>m.index)).toEqual([c,b]);
    const proxies=units.map(d=>stream.visible(d)!);
    worker.done(b);
    worker.done(c);
    stream.update(wanted,33);
    expect(proxies[2].dispose).toHaveBeenCalledOnce();
    expect(stream.statistics).toMatchObject({decoding:1,details:1,proxies:2,upload:1,bytes:12});
    expect(worker.messages.at(-1)).toEqual({index:a});
    stream.update(wanted,33);
    const first=stream.loaded(c);
    expect(first?.lods.length).toBe(3);
    stream.update(new Map([[b,9]]),11);
    expect(first?.dispose).toHaveBeenCalledOnce();
    expect(worker.messages.at(-1)).toEqual({index:a,cancel:true});
    worker.done(a);
    expect(stream.statistics.bytes).toBeLessThanOrEqual(11);
    expect(stream.statistics.upload).toBe(0);
    expect(stream.loaded(b)?.lods.length).toBe(3);
    stream.dispose();
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(stream.statistics.bytes).toBe(0);
  });

  it('keeps a local mesh available when a download fails and backs off before retrying',async()=>{
    vi.stubGlobal('Worker',WorkerStub);
    const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
    const stream=new ModelStream({} as GPUDevice,{} as GPUBindGroupLayout);
    await stream.ready();
    const wanted=new Map([[a,1]]);
    stream.update(wanted,33);
    const proxy=stream.visible(units[0]);
    WorkerStub.latest.onmessage({data:{index:a,error:'connection lost'}});
    stream.update(wanted,33);
    expect(stream.loaded(a)).toBe(proxy);
    expect(WorkerStub.latest.messages).toHaveLength(1);
    expect(warn).toHaveBeenCalledOnce();
    stream.dispose();
    warn.mockRestore();
  });
});
