"""Read the exported glTF binary clips and verify wheel travel, state-specific effects and LODs."""
from pathlib import Path
import math,json,struct
root=Path(__file__).resolve().parents[2]/'assets/armored-car'
for folder in [root/'utility',root]:
    counts=[]
    for lod in range(3):
        data=(folder/f'armored-car-lod{lod}.glb').read_bytes()
        size=struct.unpack_from('<I',data,12)[0];g=json.loads(data[20:20+size]);base=28+size
        def values(i):
            a=g['accessors'][i];v=g['bufferViews'][a['bufferView']]
            n={'SCALAR':1,'VEC3':3,'VEC4':4}[a['type']]
            start=base+v.get('byteOffset',0)+a.get('byteOffset',0);step=v.get('byteStride',4*n)
            return [struct.unpack_from('<'+'f'*n,data,start+j*step) for j in range(a['count'])]
        assert len(g['meshes'])==(2 if lod<2 else 1)
        p=g['meshes'][0]['primitives'];assert len(p)==1 and 'JOINTS_0' in p[0]['attributes']
        counts.append(g['accessors'][p[0]['indices']]['count']//3)
        assert set(a['name'] for a in g['animations'])=={'Idle','Walk','Run','Retreat','Reverse'}
        for a in g['animations']:
            wheels={};fx={};n=a['name']
            for ch in a['channels']:
                target=ch['target'];path=target['path'];bone=g['nodes'][target['node']]['name'];sm=a['samplers'][ch['sampler']]
                vals=values(sm['output']);assert all(math.isfinite(x) for v in vals for x in v)
                first,last=vals[0],vals[-1];dist=max(abs(x-y) for x,y in zip(first,last))
                if path=='rotation':dist=min(dist,max(abs(x+y) for x,y in zip(first,last)))
                assert dist<.001,(bone,n,dist)
                if bone.startswith('Wheel.') and path=='rotation':
                    turn=sum(2*math.acos(min(1,abs(sum(x*y for x,y in zip(v,q))))) for v,q in zip(vals,vals[1:]))
                    wheels[bone]=turn/math.tau
                if path=='scale' and bone.startswith(('Soot.','Dust.','Clod.')):fx[bone]=max(max(v) for v in vals)
            expected={'Idle':0,'Walk':1,'Run':2,'Retreat':1,'Reverse':1}[n]
            assert len(wheels)==4 and all(abs(x-expected)<.025 for x in wheels.values()),(n,wheels)
            if lod<2:
                for prefix,state in [('Soot.','Retreat'),('Clod.','Run'),('Dust.','Run')]:
                    active=[v for k,v in fx.items() if k.startswith(prefix)]
                    # The exporter can omit a constant rest-scale track. Active ones must be present.
                    if n==state:assert active and min(active)>.04,(n,prefix,active)
                    else:assert not active or max(active)<.001,(n,prefix,active)
        print(folder.name,lod,counts[-1],'triangles; five motion clips checked')
    assert counts[0]>counts[1]>counts[2]
