import { designNumber, type Design } from '../../unit-art/collection/catalog';
import { carve } from '../../unit-art/collection/workshop';
import { campaignAtlas, fetchCampaignModel, proxySource, uploadCampaignModel,
  type ActorSource, type LandModel } from './land-model';
import type { ModelRequest, ModelResult } from './model-worker';

/** Number keys reflect projected designs only. Never fetch a dossier for
 * a group that was filtered out of the player's projection. */
interface Entry {
  proxy?: LandModel;
  detail?: LandModel;
  last: number;
  retryAfter?: number;
}

export class ModelStream {
  private atlas?: GPUTexture;
  private entries = new Map<number,Entry>();
  private active = new Map<number,AbortController>();
  private completed: ModelResult[] = [];
  private worker?: Worker;
  private noWorker = false;
  private closed = false;
  private bytes = 0;
  private stamp = 0;

  constructor(private device: GPUDevice, private layout: GPUBindGroupLayout) {}

  async ready() {
    this.atlas=await campaignAtlas(this.device);
  }

  get statistics() {
    let details=0,proxies=0;
    for(const entry of this.entries.values()){
      if(entry.detail) details++;
      if(entry.proxy) proxies++;
    }
    return {details,proxies,bytes:this.bytes,decoding:this.active.size,upload:this.completed.length};
  }

  private finish=(message:ModelResult)=>{
    if(this.closed || !this.active.delete(message.index)) return;
    if(!message.source) {
      const entry=this.entries.get(message.index);
      if(entry) entry.retryAfter=performance.now()+20_000;
      console.warn('Campaign model unavailable, keeping its local silhouette',message.error);
      return;
    }
    this.completed.push(message);
  };

  private post(message: ModelRequest) { this.worker?.postMessage(message); }

  private workerLost=()=>{
    this.worker?.terminate();
    this.worker=undefined;
    this.noWorker=true;
    this.active.clear();
  };

  private request(design: Design) {
    const {index}=design;
    const controller=new AbortController();
    this.active.set(index,controller);
    if(!this.worker && !this.noWorker) {
      try {
        this.worker=new Worker(new URL('./model-worker.ts',import.meta.url),{type:'module',name:'Campaign miniatures'});
        this.worker.onmessage=(event:MessageEvent<ModelResult>)=>this.finish(event.data);
        this.worker.onerror=this.workerLost;
        this.worker.onmessageerror=this.workerLost;
      } catch {
        this.noWorker=true;
      }
    }
    if(this.worker) this.post({index});
    else void fetchCampaignModel(design,controller.signal).then(source=>{
      if(!controller.signal.aborted) this.finish({index,source});
    },error=>{
      if(!controller.signal.aborted) this.finish({index,error:String(error)});
    });
  }

  /** Process at most one full GPU upload per frame. A selected group gets
   * priority, even when moving through a crowded terminal. Keep warm
   * neighbors until the byte budget calls for eviction. */
  update(wanted: ReadonlyMap<number,number>, budget: number): void {
    if(!this.atlas || this.closed) return;
    this.stamp++;
    const now=performance.now();
    for (const [index,controller] of this.active) {
      if(wanted.has(index)) continue;
      controller.abort();
      this.post({index,cancel:true});
      this.active.delete(index);
    }
    const priority = [...wanted.keys()].sort((a,b)=>wanted.get(b)!-wanted.get(a)!);
    let remaining=budget;
    const need:number[]=[];
    for(const index of priority) {
      const entry=this.entries.get(index) ?? {last:this.stamp};
      entry.last=this.stamp;
      this.entries.set(index,entry);
      if(entry.detail) remaining-=entry.detail.bytes;
      else if((entry.retryAfter??0)<now && remaining>0) need.push(index);
    }
    const first=need.find(index=>this.completed.some(v=>v.index===index));
    const complete=this.completed.findIndex(v=>v.index===first);
    if(complete!==-1) {
      const {index,source}=this.completed.splice(complete,1)[0];
      if(source) this.install(index,source);
    }
    this.completed=this.completed.filter(v=>wanted.has(v.index));
    for(const index of need) {
      if(this.active.size+this.completed.length>=2) break;
      if(this.entries.get(index)?.detail || this.active.has(index) || this.completed.some(v=>v.index===index)) continue;
      const design=designNumber(index);
      if(design) this.request(design);
    }
    if (this.bytes>budget) {
      const oldest=[...this.entries.entries()].sort(([i,a],[j,b])=>a.last-b.last ||
        (wanted.get(i)??0)-(wanted.get(j)??0));
      for(const [index,entry] of oldest) {
        if(this.bytes<=budget) break;
        // An overfull working set keeps local silhouettes. Cool down requests
        // for its least important entries to avoid constant re-downloading.
        if(entry.detail) {
          this.bytes-=entry.detail.bytes;
          entry.detail.dispose();
          entry.detail=undefined;
          if(entry.last===this.stamp) entry.retryAfter=now+8000;
        }
        if(entry.proxy && entry.last!==this.stamp) {
          this.bytes-=entry.proxy.bytes;
          entry.proxy.dispose();
          entry.proxy=undefined;
        }
        if(!entry.proxy && entry.last!==this.stamp && !this.active.has(index)) this.entries.delete(index);
      }
    }
  }

  private install(index:number,source:ActorSource) {
    const entry=this.entries.get(index)!;
    const model=uploadCampaignModel(this.device,this.layout,this.atlas!,designNumber(index)!,source);
    if(entry.proxy) {
      this.bytes-=entry.proxy.bytes;
      entry.proxy.dispose();
      entry.proxy=undefined;
    }
    this.bytes+=model.bytes;
    entry.detail=model;
    entry.last=this.stamp;
  }

  visible(design: Design): LandModel | undefined {
    if(!this.atlas || this.closed) return;
    const {index}=design;
    const entry:Entry=this.entries.get(index) ?? {last:this.stamp};
    entry.last=this.stamp;
    if(entry.detail) return entry.detail;
    if(!entry.proxy) {
      entry.proxy=uploadCampaignModel(this.device,this.layout,this.atlas,design,proxySource(carve(design,2)));
      this.bytes+=entry.proxy.bytes;
      this.entries.set(index,entry);
    }
    return entry.proxy;
  }

  loaded(index:number) {
    const entry=this.entries.get(index);
    return entry?.detail ?? entry?.proxy;
  }

  dispose() {
    this.closed=true;
    this.worker?.terminate();
    for(const c of this.active.values()) c.abort();
    this.active.clear();
    this.completed=[];
    for (const entry of this.entries.values()){
      entry.detail?.dispose();
      entry.proxy?.dispose();
    }
    this.entries.clear();
    this.bytes=0;
  }
}
