"""Check the self-contained review GLBs, their loop endpoints and sampler ranges."""
import json,struct,math
from pathlib import Path
src=(Path(__file__).resolve().parents[2] / 'assets' / 'motion')
for u in ('militia','infantry'):
 b=(src/(u+'.glb')).read_bytes();js=struct.unpack_from('<I',b,12)[0];g=json.loads(b[20:20+js]);base=28+js
 def values(i):
    a=g['accessors'][i];v=g['bufferViews'][a['bufferView']];pos=base+v.get('byteOffset',0)+a.get('byteOffset',0)
    n={'SCALAR':1,'VEC3':3,'VEC4':4}[a['type']];assert a['componentType']==5126
    step=v.get('byteStride',4*n);return [struct.unpack_from('<'+'f'*n,b,pos+j*step) for j in range(a['count'])]
 assert len(g['animations'])==4 and {a['name'] for a in g['animations']}=={'Idle','Walk','Retreat','HurriedWalk'}
 for a in g['animations']:
    dur=0;worst=0
    for ch in a['channels']:
        sm=a['samplers'][ch['sampler']];times=values(sm['input']);vs=values(sm['output']);assert len(times)==len(vs)
        assert all(t[0]<=s[0] for t,s in zip(times,times[1:]))
        assert all(math.isfinite(x) for v in vs for x in v)
        x,y=vs[0],vs[-1];delta=max(abs(l-r) for l,r in zip(x,y))
        if ch['target']['path']=='rotation':delta=min(delta,max(abs(l+r) for l,r in zip(x,y)))
        worst=max(worst,delta);dur=max(dur,times[-1][0])
    assert worst<.0002,(u,a['name'],worst)
    print(u,a['name'],round(dur,3),'seconds; endpoint error',round(worst,7))
