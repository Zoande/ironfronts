"""Pack only body geometry and the near animation palette for the campaign renderer."""
import json
import math
import struct
import sys
from pathlib import Path

root=Path(__file__).resolve().parents[3]
assets=root/'unit-art/assets'
out=root/'public/models/land'
families={
    'armored-car':('armored-car/utility','armored-car',3.49),
    'scout-car':('armored-car','armored-car',3.05),
    'tank':('land-armor/medium-tank','medium-tank',8.67),
    'light-tank':('land-armor/light-tank','light-tank',6.97),
    'artillery':('land-armor/artillery','artillery',4.02),
    'heavy-tank':('land-armor/heavy-tank','heavy-tank',10.39),
    **{n:('land-armor/'+n,n,3.205) for n in ('airplane-truck','anti-air','airbase')},
    **{n:('aircraft/'+n,n,1) for n in ('light-fighter','medium-bomber','heavy-bomber','naval-bomber')},
    **{n:('naval/'+n,n,1) for n in ('transport','battleship','destroyer','submarine','cruiser')},
}
def read(p):
    data=p.read_bytes();n=struct.unpack_from('<I',data,12)[0]
    return json.loads(data[20:20+n]),data[28+n:]
def publish(family,lod,source):
    g,raw=read(source)
    if family=='naval-bomber' and lod==0:
        paint=next(image for image in g['images'] if image['name']=='maritime-paint')
        view=g['bufferViews'][paint['bufferView']]
        start=view.get('byteOffset',0)
        (out/'naval-bomber-color.png').write_bytes(raw[start:start+view['byteLength']])
    mesh=g['meshes'][0];prim=mesh['primitives'][0];prim.pop('material',None)
    g['meshes']=[mesh]
    for node in g['nodes']:
        if node.get('mesh',0)>0:
            node.pop('skin',None);node.pop('mesh')
    for key in ('textures','samplers','images','materials'):
        g.pop(key,None)
    if lod:g.pop('animations',None)
    if not lod and family in ('armored-car','scout-car','tank','light-tank','artillery','heavy-tank','anti-air'):
        raw=bytearray(raw)
        def floats(values,shape):
            raw.extend(bytes(-len(raw)%4));offset=len(raw)
            for row in values:raw.extend(struct.pack('<'+'f'*len(row),*row))
            view=len(g['bufferViews']);g['bufferViews'].append({'buffer':0,'byteOffset':offset,'byteLength':len(raw)-offset})
            acc=len(g['accessors']);g['accessors'].append({'bufferView':view,'componentType':5126,'count':len(values),'type':shape,
                'min':[min(col) for col in zip(*values)],'max':[max(col) for col in zip(*values)]})
            return acc
        node=next(i for i,n in enumerate(g['nodes']) if n.get('name') in ('Hull','Carriage'))
        for action,times,angles in [('Fire',[0,.14,.18,.27,.39,1],[0,0,-.041,.014,0,0]),
                                    ('Death',[0,.22,.59,1],[0,.06,.22,.25])]:
            samples=[(math.sin(a/2),0,0,math.cos(a/2)) for a in angles]
            sm={'input':floats([(t,) for t in times],'SCALAR'),'output':floats(samples,'VEC4'),'interpolation':'LINEAR'}
            g['animations'].append({'name':action,'samplers':[sm],
                'channels':[{'sampler':0,'target':{'node':node,'path':'rotation'}}]})
    used=set(prim['attributes'].values())|{prim['indices'],g['skins'][0]['inverseBindMatrices']}
    for anim in g.get('animations',[]):
        pairs=[(ch,anim['samplers'][ch['sampler']]) for ch in anim['channels']
               if not g['nodes'][ch['target']['node']]['name'].startswith(('Soot.','Dust.','Clod.'))]
        anim['channels']=[];anim['samplers']=[]
        for ch,sm in pairs:
            ch['sampler']=len(anim['samplers']);anim['channels'].append(ch);anim['samplers'].append(sm)
            used.update([sm['input'],sm['output']])
    accessors=[g['accessors'][i] for i in sorted(used)]
    ids={old:i for i,old in enumerate(sorted(used))}
    prim['attributes']={k:ids[v] for k,v in prim['attributes'].items()};prim['indices']=ids[prim['indices']]
    g['skins'][0]['inverseBindMatrices']=ids[g['skins'][0]['inverseBindMatrices']]
    for anim in g.get('animations',[]):
        for sm in anim['samplers']:
            sm['input']=ids[sm['input']];sm['output']=ids[sm['output']]
    views=[];mapped={};blob=bytearray()
    for acc in accessors:
        old=acc['bufferView']
        if old not in mapped:
            v=g['bufferViews'][old].copy();start=v.get('byteOffset',0);v['byteOffset']=len(blob)
            blob.extend(raw[start:start+v['byteLength']]);blob.extend(bytes(-len(blob)%4))
            mapped[old]=len(views);views.append(v)
        acc['bufferView']=mapped[old]
    g.update(accessors=accessors,bufferViews=views,buffers=[{'byteLength':len(blob)}])
    meta=json.dumps(g,separators=(',',':')).encode();meta+=b' '*(-len(meta)%4)
    path=out/f'{family}-lod{lod}.glb'
    path.write_bytes(struct.pack('<III',0x46546c67,2,28+len(meta)+len(blob))+struct.pack('<II',len(meta),0x4e4f534a)+meta+struct.pack('<II',len(blob),0x004e4942)+blob)
    return accessors[prim['indices']]['count']//3

args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
for name in args or [*families,'infantry','militia']:
    config=families.get(name)
    counts=[]
    for lod in range(3):
        path=assets/config[0]/f'{config[1]}-lod{lod}.glb' if config else out/f'{name}-lod{lod}.glb'
        counts.append(publish(name,lod,path))
    defaults={
        'cruiser':(.72,5,[0,2.4,15.8]), 'anti-air':(1.7,3.205,[0,2.95,2.1]),
        'airplane-truck':(1.4,3.205,[0,0,0]), 'heavy-tank':(2,10.39,[0,2.1,3.60]),
        'airbase':(1.38,1,[0,0,0]), 'light-fighter':(.70,1,[0,0,0]),
        'naval-bomber':(.48,1,[0,0,0]), 'medium-bomber':(.56,1,[0,0,0]), 'heavy-bomber':(.48,1,[0,0,0]),
    }
    template='armored-car' if name=='scout-car' else name
    if name in defaults:
        scale,stride,muzzle=defaults[name]
        prior={'scale':scale,'stride':stride,'muzzle':muzzle}
    else:
        prior=json.loads((out/f'{template}.json').read_text())
    stride=config[2] if config and not config[0].startswith('naval') else prior['stride']
    meta={'scale':prior['scale'],'stride':stride,'muzzle':prior['muzzle'],'kind':name,
          'lods':[{'lod':i,'triangles':n} for i,n in enumerate(counts)]}
    if name in ('tank','light-tank','artillery','scout-car','armored-car'):
        meta['muzzle']={'tank':[0,1.74,2.85],'light-tank':[0,1.4,2.08],'artillery':[0,1.68,2.4],
                        'scout-car':[0,1.92,1.65],'armored-car':[0,1.9,1.35]}[name]
    (out/f'{name}.json').write_text(json.dumps(meta,indent=2)+'\n')
