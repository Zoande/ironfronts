"""Check exported geometry, texture references, motion direction and loop seams."""
import json
import math
import struct
from pathlib import Path

root = Path(__file__).resolve().parents[2] / 'assets/land-armor'
for family, turns in [('artillery', 1), ('light-tank', 3), ('medium-tank', 4), ('heavy-tank', 5)]:
    counts = []
    for lod in range(3):
        data = (root/family/f'{family}-lod{lod}.glb').read_bytes()
        length = struct.unpack_from('<I', data, 12)[0]
        g = json.loads(data[20:20+length])
        def sample(i):
            a = g['accessors'][i]
            v = g['bufferViews'][a['bufferView']]
            n = {'VEC3':3, 'VEC4':4, 'MAT4':16}[a['type']]
            start = 28+length+v.get('byteOffset', 0)+a.get('byteOffset', 0)
            step = v.get('byteStride', 4*n)
            return [struct.unpack_from('<'+'f'*n, data, start+j*step) for j in range(a['count'])]
        assert all('bufferView' in im for im in g['images'])
        assert len(g['meshes']) == (2 if lod<2 else 1)
        body, = g['meshes'][0]['primitives']
        assert {'TEXCOORD_0','JOINTS_0','WEIGHTS_0'} <= body['attributes'].keys()
        # The live renderer samples LOD0's joint palette for every body mesh.
        skin = g['skins'][0]
        joints = [g['nodes'][n]['name'] for n in skin['joints']]
        binds = sample(skin['inverseBindMatrices'])
        if lod==0:
            near_joints, near_binds = joints, binds
        for index, name in enumerate(joints):
            if name.startswith(('Soot.','Dust.','Clod.')):
                continue
            assert near_joints[index]==name
            assert max(abs(x-y) for x,y in zip(near_binds[index],binds[index]))<.0001, (family,lod,name)
        counts.append(g['accessors'][body['indices']]['count']//3)
        assert {a['name'] for a in g['animations']} == {'Idle','Walk','Run','Retreat','Reverse'}
        for a in g['animations']:
            clip = a['name']
            wheels = []
            moving_pads = 0
            active = set()
            for ch in a['channels']:
                target = ch['target']
                path = target['path']
                bone = g['nodes'][target['node']]['name']
                values = sample(a['samplers'][ch['sampler']]['output'])
                assert all(math.isfinite(x) for v in values for x in v)
                left, right = values[0], values[-1]
                err = max(abs(x-y) for x,y in zip(left,right))
                if path == 'rotation':
                    err = min(err,max(abs(x+y) for x,y in zip(left,right)))
                assert err<.001, (family,lod,clip,bone,path,err)
                if bone.startswith(('Wheel.','Road.')) and path=='rotation':
                    # Every wheel pivots on X. Wrap each quaternion delta at the shortest arc.
                    phases = [2*math.atan2(q[0],q[3]) for q in values]
                    wheels.append(sum(math.remainder(y-x,math.tau) for x,y in zip(phases,phases[1:]))/math.tau)
                if family=='artillery' and clip=='Run' and bone.startswith(('Dust.','Clod.')) and path=='translation':
                    # In rig space the barrel points down Y and the trails point up Y.
                    assert min(v[1] for v in values)>.10
                    assert max(v[1] for v in values)>1.0
                    assert max(v[2] for v in values)<.27
                if bone.startswith('Shoe.') and path=='translation' and any(math.dist(v,left)>.1 for v in values):
                    moving_pads += 1
                if bone.startswith(('Soot.','Dust.','Clod.')) and path=='scale' and max(max(v) for v in values)>.01:
                    active.add(bone.split('.')[0])
            expect_turn = turns*(0 if clip=='Idle' else -1 if clip=='Reverse' else 1)
            if family=='artillery' or lod<2:
                assert wheels and all(abs(v-expect_turn)<.001 for v in wheels), (family,lod,clip,wheels)
            assert bool(moving_pads) == (family!='artillery' and lod<2 and clip!='Idle')
            expected = {'Dust','Clod'} if clip=='Run' else {'Soot'} if clip=='Retreat' and family!='artillery' else set()
            assert active == (expected if lod<2 else set()), (family,lod,clip,active)
    assert counts[0]>counts[1]>counts[2]
    print(f'{family}: {counts}; five seamless clips verified at each LOD')
