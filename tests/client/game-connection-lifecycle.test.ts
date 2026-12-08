import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameConnection } from '../../src/client/game-connection';
import { connectGame } from '../../src/client/auth-api';
import { AuthApiError } from '../../src/client/api-error';
import { ArmyMotionInterpolator } from '../../src/rendering/army-motion';
import { GAMEPLAY_MAX_PAYLOAD_BYTES, PROTOCOL_VERSION, clientMessageSchema } from '@ironfronts/protocol';
import type { ProjectedArmy } from '@ironfronts/protocol';
vi.mock('../../src/client/auth-api',()=>({connectGame:vi.fn()}));
class Socket extends EventTarget {
  static CONNECTING=0; static OPEN=1; static instances:Socket[]=[];
  readyState=0; sent:unknown[]=[];
  onSend?: (message: { type: string; commandId?: string; sentAt?: number }) => void;
  constructor(_url:string){super();Socket.instances.push(this);}
  send(text:string){const message=JSON.parse(text);this.sent.push(message);this.onSend?.(message);}
  close=vi.fn(()=>{this.readyState=3;this.dispatchEvent(new Event('close'));});
  serverClose(code: number, reason = '') {
    this.readyState=3;
    this.dispatchEvent(Object.assign(new Event('close'), { code, reason, wasClean: true }));
  }
  open(){this.readyState=1;this.dispatchEvent(new Event('open'));}
  message(data:unknown){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(data)}));}
}
const state = () => ({ simulationTick:0,viewerCountryId:1,startCamera:{x:0,z:0,distance:1},countries:{1:{id:1,name:'A',color:'#fff',controller:'player'}},
  provinceOwners:{},provinceBuildings:{},provinceActions:{},productionQueues:{},constructionQueues:{},rallyPoints:{},armies:{},ownCountry:null,relations:{} });
function handshake(socket: Socket, revision=0, debugEnabled=false, capabilities: string[] = [],
  armies: Record<string, ProjectedArmy> = {}) {
  socket.open();
  socket.message({type:'hello',gameId:'world-at-war-2',gameVersion:'world-at-war@4',protocolVersion:PROTOCOL_VERSION,capabilities,
    world:{version:'12',hash:'a'.repeat(64),assetBaseUrl:'http://world',artifactHashes:{}},countryId:1,debugEnabled});
  socket.message({type:'baseline',revision,state:{ ...state(), armies },catalogs:{units:[],buildings:[]},clock:{gameStartedAtEpochMs:0,gameEpochMs:0,serverEpochMs:0,speed:1,generation:0,utcOffsetMinutes:120}});
}
beforeEach(()=>{
  vi.useFakeTimers();vi.stubGlobal('window',globalThis);vi.stubGlobal('WebSocket',Socket);Socket.instances=[];
  vi.mocked(connectGame).mockClear();
  vi.mocked(connectGame).mockResolvedValue({protocolVersion:PROTOCOL_VERSION,websocketUrl:'ws://localhost',ticket:'ticket'} as Awaited<ReturnType<typeof connectGame>>);
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
describe('connection handshake cleanup',()=>{
  it('refreshes once for the previous protocol without opening a socket', async () => {
    vi.setSystemTime(1_790_000_000_000);
    const location = {
      href: 'https://ironfronts.test/?campaign=europe#orders',
      replace: vi.fn((href: string) => { location.href = href; }),
    };
    vi.stubGlobal('location', location);
    const previousVersion = PROTOCOL_VERSION - 1;
    vi.mocked(connectGame).mockResolvedValue({ protocolVersion: previousVersion, websocketUrl: 'ws://localhost', ticket: 'ticket' } as Awaited<ReturnType<typeof connectGame>>);

    await expect(GameConnection.open()).rejects.toThrow('Updating the game client');
    await expect(GameConnection.open()).rejects.toThrow('The game client and server are on different versions');
    expect(location.replace).toHaveBeenCalledExactlyOnceWith(
      'https://ironfronts.test/?campaign=europe&_clientRefresh=1790000000000#orders',
    );
    expect(Socket.instances).toHaveLength(0);
    expect(clientMessageSchema.safeParse({ type: 'authenticate', protocolVersion: previousVersion, ticket: 'ticket' }).success).toBe(false);
  });
  it('presents server movement independently of browser wall-clock skew and never rewinds time on a pong',async()=>{
    let monotonic=0;
    const time=vi.spyOn(performance,'now').mockImplementation(()=>monotonic);
    try {
      const opened=GameConnection.open();await Promise.resolve();handshake(Socket.instances[0]);
      const connection=await opened;
      Socket.instances[0].message({type:'pong',sentAt:0,serverEpochMs:100000});
      monotonic=500;
      const leg={targetX:100,targetZ:0,durationMs:10000,sampledAtEpochMs:100000};
      for(const skew of [-60000,60000]) {
        vi.setSystemTime(skew);
        expect(new ArmyMotionInterpolator().sample('a',0,0,leg,connection.serverNow(),1000).x).toBeCloseTo(3);
      }
      Socket.instances[0].message({type:'pong',sentAt:500,serverEpochMs:99900});
      expect(connection.serverNow()).toBe(100500);
      monotonic=1600;expect(connection.serverNow()).toBe(101000);
      connection.close();
    } finally { time.mockRestore(); }
  });
  it('rejects and closes a socket when the baseline times out',async()=>{
    const result=GameConnection.open().catch(error=>error);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await result).message).toMatch(/timed out/);
    expect(Socket.instances[0].close).toHaveBeenCalled();
  });
  it('rejects malformed nested protocol data immediately',async()=>{
    const result=GameConnection.open().catch(error=>error);await Promise.resolve();
    Socket.instances[0].message({type:'baseline',revision:1,state:{armies:{a:{x:'invalid'}}}});
    expect((await result).message).toMatch(/Invalid response/);
    expect(Socket.instances[0].close).toHaveBeenCalledWith(1002,'Invalid server message');
  });
  it('rejects a socket closed before the battlefield arrives',async()=>{
    const result=GameConnection.open().catch(error=>error);await Promise.resolve();Socket.instances[0].close();
    expect((await result).message).toMatch(/before the battlefield/);
  });
  it('cancels a pending handshake without starting reconnect timers',async()=>{
    const connection=new GameConnection();
    const result=(connection as unknown as {connect():Promise<void>}).connect().catch(error=>error);
    await Promise.resolve();connection.close();await result;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(Socket.instances).toHaveLength(1);expect(connection.status).toBe('closed');
  });
  it('reconnects through a fresh ticket and installs a replacement baseline',async()=>{
    const opened=GameConnection.open(); await Promise.resolve();
    handshake(Socket.instances[0],2);
    const connection=await opened;
    expect(connection.baselineGeneration).toBe(1);
    Socket.instances[0].close();
    await vi.advanceTimersByTimeAsync(1_000); await Promise.resolve();
    expect(Socket.instances).toHaveLength(2);
    const wait = { scheduledAtEpochMs: 1_000, resumeAtEpochMs: 61_000 };
    const delayed: ProjectedArmy = {
      id: 'a', name: 'Army', x: 101, z: 100, own: true, ownerCountryId: 1, ownerName: 'A', ownerColor: '#fff',
      status: 'moving', contact: 'visible', composition: null, moveOrder: { x: 300, z: 100 },
      movementDelay: { orderSerial: 9, wait }, arrival: { travelRemainingMs: 100_000, remainingMs: 160_000, sampledAtEpochMs: 1_000 },
    };
    handshake(Socket.instances[1],7,false,[],{ a: delayed });
    await Promise.resolve();
    expect(connectGame).toHaveBeenCalledTimes(2);
    expect(connection.status).toBe('ready');
    expect(connection.revision).toBe(7);
    expect(connection.baselineGeneration).toBe(2);
    expect(connection.state.armies.a).toMatchObject({ x: delayed.x, movementDelay: { wait } });
    expect(connection.state.armies.a.motion).toBeUndefined();
    connection.close();
  });
  it('stops reconnecting when the descriptor confirms the login expired', async () => {
    const opened=GameConnection.open(); await Promise.resolve(); handshake(Socket.instances[0]);
    const connection=await opened;
    vi.mocked(connectGame).mockRejectedValue(new AuthApiError('Authentication required.',401));
    Socket.instances[0].serverClose(1006);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(connectGame).toHaveBeenCalledTimes(2);
    expect(connection.status).toBe('closed');
    expect(connection.failureReason).toContain('sign in again');
    expect(vi.getTimerCount()).toBe(0);
  });
  it('honors Retry-After and retries a temporary outage with a new ticket', async () => {
    const opened=GameConnection.open(); await Promise.resolve(); handshake(Socket.instances[0]);
    const connection=await opened;
    vi.mocked(connectGame).mockRejectedValueOnce(new AuthApiError('Temporarily unavailable.',503,5_000));
    Socket.instances[0].serverClose(1013,'Session verification unavailable');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(connectGame).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(connectGame).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(connectGame).toHaveBeenCalledTimes(3);
    handshake(Socket.instances[1]);
    expect(connection.status).toBe('ready');
    connection.close();
  });
  it('backs off repeated failures instead of polling every 2.5 seconds forever', async () => {
    const random=vi.spyOn(Math,'random').mockReturnValue(0);
    try {
      const opened=GameConnection.open(); await Promise.resolve(); handshake(Socket.instances[0]);
      const connection=await opened;
      vi.mocked(connectGame).mockRejectedValue(new TypeError('network down'));
      Socket.instances[0].serverClose(1006);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(vi.mocked(connectGame).mock.calls.length).toBeLessThan(10);
      expect(connection.status).toBe('disconnected');
      connection.close();
    } finally { random.mockRestore(); }
  });
  it('does not retry a revoked gameplay session', async () => {
    const opened=GameConnection.open(); await Promise.resolve(); handshake(Socket.instances[0]);
    const connection=await opened;
    Socket.instances[0].serverClose(4401,'Session ended');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(connectGame).toHaveBeenCalledTimes(1);
    expect(connection.status).toBe('closed');
    expect(connection.failureReason).toContain('sign in again');
  });
  it('aborts an in-progress descriptor request when closed', async () => {
    vi.mocked(connectGame).mockImplementation((_gameId,signal)=>new Promise((_,reject)=>{
      signal?.addEventListener('abort',()=>reject(new DOMException('Cancelled','AbortError')),{once:true});
    }));
    const connection=new GameConnection();
    const result=(connection as unknown as {connect():Promise<void>}).connect().catch(error=>error);
    connection.close();
    expect((await result).name).toBe('AbortError');
    expect(Socket.instances).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('exposes debug access only when the authenticated hello grants it',async()=>{
    const opened=GameConnection.open(); await Promise.resolve();
    handshake(Socket.instances[0],0,true);
    const connection=await opened;
    expect(connection.debugEnabled).toBe(true);
    connection.close();

    const ordinaryOpened=GameConnection.open(); await Promise.resolve();
    handshake(Socket.instances[1],0,false);
    const ordinary=await ordinaryOpened;
    expect(ordinary.debugEnabled).toBe(false);
    ordinary.close();
  });
  it('refreshes track-speed controls from deltas and resync baselines without repeated speed broadcasts', async () => {
    const opened=GameConnection.open(); await Promise.resolve(); handshake(Socket.instances[0]);
    const connection=await opened;
    const changed=vi.fn(); connection.addEventListener('dev-sim-speed',changed);
    const speeds={movement:1,training:1,construction:1,combat:1,research:4,resources:1};
    const timeline={elapsedSeconds:1,speed:1,speeds,sampledAtEpochMs:1,generation:0};
    Socket.instances[0].message({type:'delta',fromRevision:0,revision:1,
      delta:{changed:{timeline},upserts:{},removals:{},redactions:[]},events:[]});
    expect(changed).toHaveBeenCalledOnce();
    Socket.instances[0].message({type:'delta',fromRevision:1,revision:2,
      delta:{changed:{timeline:{...timeline,elapsedSeconds:2,sampledAtEpochMs:2}},upserts:{},removals:{},redactions:[]},events:[]});
    expect(changed).toHaveBeenCalledOnce();
    Socket.instances[0].message({type:'delta',fromRevision:8,revision:9,
      delta:{changed:{},upserts:{},removals:{},redactions:[]},events:[]});
    expect(connection.status).toBe('resyncing');
    Socket.instances[0].message({type:'baseline',revision:9,
      state:{...state(),timeline:{...timeline,speed:3,speeds:{...speeds,research:6}}},
      catalogs:{units:[],buildings:[]},
      clock:{gameStartedAtEpochMs:0,gameEpochMs:0,serverEpochMs:0,speed:1,generation:0,utcOffsetMinutes:120}});
    expect(connection.status).toBe('ready');
    expect(connection.devSimSpeed).toBe(3);
    expect(changed).toHaveBeenCalledTimes(2);
    connection.close();
  });
  it('requests one baseline for a revision gap and closes if resync stalls',async()=>{
    const opened=GameConnection.open(); await Promise.resolve(); handshake(Socket.instances[0],2);
    const connection=await opened;
    Socket.instances[0].message({type:'delta',fromRevision:1,revision:3,
      delta:{changed:{},upserts:{},removals:{},redactions:[]},events:[]});
    expect(connection.status).toBe('resyncing');
    expect(Socket.instances[0].sent.filter((message)=>message && (message as {type?:string}).type==='resync')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(Socket.instances[0].close).toHaveBeenCalledWith(4000,'Resync timeout');
    connection.close();
  });
  it('accepts commands during a brief inbound lull while the authenticated socket remains open',async()=>{
    const opened=GameConnection.open(); await Promise.resolve(); handshake(Socket.instances[0],2);
    const connection=await opened;
    const result=vi.fn();
    await vi.advanceTimersByTimeAsync(6_000);
    connection.command({type:'stopArmy',armyId:'a'},result);
    expect(Socket.instances[0].sent.some((message) =>
      message && (message as {type?:string}).type === 'command')).toBe(true);
    expect(result).not.toHaveBeenCalled();
    connection.close();
  });
  it('uploads queued and live diagnostics only when the server advertises support',async()=>{
    const opened=GameConnection.open(); await Promise.resolve();
    handshake(Socket.instances[0],2,false,['client-diagnostics']);
    const connection=await opened;
    connection.reportDiagnostic('warn','test_browser_warning',{revision:2});
    await vi.advanceTimersByTimeAsync(3_000);
    const diagnostics=Socket.instances[0].sent.filter((message)=>
      message && (message as {type?:string}).type==='clientDiagnostic') as Array<{event?:string}>;
    expect(diagnostics.some((message)=>message.event==='connection_attempt_started')).toBe(true);
    expect(diagnostics.some((message)=>message.event==='test_browser_warning')).toBe(true);
    connection.reportDiagnostic('warn','large_optional_diagnostic',Object.fromEntries(
      Array.from({length:30},(_,index)=>[`field-${index}`,'\u0000'.repeat(1_000)])));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(Socket.instances[0].sent.every(message=>new TextEncoder().encode(JSON.stringify(message)).byteLength<=GAMEPLAY_MAX_PAYLOAD_BYTES)).toBe(true);
    connection.close();
  });
  it('keeps telemetry from a previous connection identifiable and isolates diagnostic send failures', async () => {
    const opened=GameConnection.open(); await Promise.resolve();
    handshake(Socket.instances[0],0,false,['client-diagnostics']);
    const connection=await opened;
    connection.reportDiagnostic('warn','test_browser_warning');
    Socket.instances[0].serverClose(1006);
    await vi.advanceTimersByTimeAsync(1_000);
    handshake(Socket.instances[1],0,false,['client-diagnostics']);
    await vi.advanceTimersByTimeAsync(4_000);
    const diagnostics=Socket.instances[1].sent.filter(message=>(message as {type:string}).type==='clientDiagnostic') as
      Array<{event:string;fields:{connectionAttempt:number;eventSequence:number;browserSessionId:string}}>;
    expect(diagnostics.find(message=>message.event==='test_browser_warning')?.fields.connectionAttempt).toBe(1);
    expect(diagnostics.find(message=>message.event==='connection_attempt_started')?.fields.connectionAttempt).toBe(2);
    Socket.instances[1].onSend=message=>{if(message.type==='clientDiagnostic')throw new Error('socket closing');};
    expect(()=>connection.reportDiagnostic('warn','test_browser_warning')).not.toThrow();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(connection.status).toBe('ready');
    connection.close();
  });
  it('paces a large selection with diagnostics and starts each ACK deadline only after transmission',async()=>{
    const opened=GameConnection.open(); await Promise.resolve();
    handshake(Socket.instances[0],0,false,['client-diagnostics']);
    const connection=await opened;
    const socket=Socket.instances[0];
    const transmitted:Array<{type:string;at:number}>=[];
    socket.onSend=message=>{
      transmitted.push({type:message.type,at:performance.now()});
      if(message.type==='command') queueMicrotask(()=>socket.message({type:'commandAck',commandId:message.commandId,ok:true,appliedRevision:0}));
      if(message.type==='ping') socket.message({type:'pong',sentAt:message.sentAt,serverEpochMs:performance.now()});
    };
    const results=Array.from({length:600},()=>vi.fn());
    results.forEach((result,index)=>connection.command({type:'stopArmy',armyId:`army-${index}`},result));
    expect(transmitted.filter(message=>message.type==='command')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(45_000);
    expect(transmitted.filter(message=>message.type==='command')).toHaveLength(600);
    expect(results.every(result=>result.mock.calls.length===1 && result.mock.calls[0][0]===true)).toBe(true);
    for(const message of transmitted) {
      expect(transmitted.filter(candidate=>candidate.at>=message.at && candidate.at<message.at+10_000).length).toBeLessThan(240);
    }
    expect(socket.close).not.toHaveBeenCalled();
    expect(connection.status).toBe('ready');
    connection.close();
  });
  it('cancels unsent orders while retaining the outcome of an already transmitted order',async()=>{
    const opened=GameConnection.open();await Promise.resolve();handshake(Socket.instances[0]);
    const connection=await opened;
    const socket=Socket.instances[0];
    const lifetime=new AbortController();
    const results=Array.from({length:5},()=>vi.fn());
    const ids=results.map((result,index)=>connection.command({type:'stopArmy',armyId:`army-${index}`},result,lifetime.signal));
    lifetime.abort();
    socket.message({type:'commandAck',commandId:ids[0],ok:true});
    await vi.advanceTimersByTimeAsync(1_000);
    expect(socket.sent.filter(message=>(message as {type:string}).type==='command')).toHaveLength(1);
    expect(results[0].mock.calls[0][0]).toBe(true);
    expect(results.slice(1).every(result=>result.mock.calls[0][0]===false && /not|before/.test(result.mock.calls[0][1]))).toBe(true);
    connection.close();
  });
  it('does not replay unsent commands after a disconnect and rejects oversized messages locally',async()=>{
    const opened=GameConnection.open();await Promise.resolve();handshake(Socket.instances[0]);
    const connection=await opened;
    const sent=vi.fn(),queued=vi.fn(),oversized=vi.fn();
    connection.command({type:'stopArmy',armyId:'a'},sent);
    connection.command({type:'stopArmy',armyId:'b'},queued);
    connection.command({type:'stopArmy',armyId:'x'.repeat(40_000)},oversized);
    await Promise.resolve();
    expect(oversized).toHaveBeenCalledWith(false,expect.stringContaining('too large'));
    Socket.instances[0].close();
    expect(queued).toHaveBeenCalledWith(false,expect.stringContaining('not sent'));
    expect(sent).toHaveBeenCalledWith(false,expect.stringContaining('unknown'));
    await vi.advanceTimersByTimeAsync(1_000);handshake(Socket.instances[1]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(Socket.instances[1].sent.some(message=>(message as {type:string}).type==='command')).toBe(false);
    connection.close();
  });
});
