"""Check the exact accessors and animation palettes consumed by the game importer."""
import json
from pathlib import Path
import struct

ROOT=Path(__file__).resolve().parents[2]/"assets/naval"
BUDGETS={"transport":(4000,1100,220),"destroyer":(6000,1500,300),
         "battleship":(10000,2500,480),"submarine":(3000,800,160)}
CLIPS={"Idle","Walk","Reverse","Fire","Reload","Deploy","Death","Run"}


def accessor(doc,binary,i,fmt):
    spec=doc["accessors"][i]
    view=doc["bufferViews"][spec["bufferView"]]
    start=view.get("byteOffset",0)+spec.get("byteOffset",0)
    stride=view.get("byteStride",struct.calcsize(fmt))
    return [struct.unpack_from(fmt,binary,start+j*stride) for j in range(spec["count"])]


for family,limits in BUDGETS.items():
    reference=None
    for lod,limit in enumerate(limits):
        data=(ROOT/family/f"{family}-lod{lod}.glb").read_bytes()
        assert struct.unpack_from("<4sII",data)==(b"glTF",2,len(data))
        json_length=struct.unpack_from("<I",data,12)[0]
        doc=json.loads(data[20:20+json_length])
        binary=memoryview(data)[28+json_length:]
        assert len(doc["meshes"])==1 and len(doc["meshes"][0]["primitives"])==1
        primitive=doc["meshes"][0]["primitives"][0]
        attrs=primitive["attributes"]
        assert {"POSITION","NORMAL","TEXCOORD_0","JOINTS_0","WEIGHTS_0"} <= attrs.keys()
        triangles=doc["accessors"][primitive["indices"]]["count"]//3
        assert 0<triangles<=limit,(family,lod,triangles,limit)
        assert not doc.get("images"),"Game GLBs should reuse the resident material array"
        assert {a["name"] for a in doc["animations"]}==CLIPS
        skin=doc["skins"][0]
        joint_names=[doc["nodes"][i]["name"] for i in skin["joints"]]
        palette=(joint_names,accessor(doc,binary,skin["inverseBindMatrices"],"<16f"))
        if reference is None:
            reference=palette
        assert palette==reference, "The renderer binds the near palette at every distance"
        assert {"Hull","Screw","Muzzle"}<=set(joint_names)
        weights=accessor(doc,binary,attrs["WEIGHTS_0"],"<4f")
        assert all(abs(sum(w)-1)<1e-5 for w in weights)
        for clip in ("Walk","Reverse"):
            action=next(a for a in doc["animations"] if a["name"]==clip)
            screw=skin["joints"][joint_names.index("Screw")]
            channel=next(c for c in action["channels"] if c["target"]=={"node":screw,"path":"rotation"})
            rotations=accessor(doc,binary,action["samplers"][channel["sampler"]]["output"],"<4f")
            dot=lambda a,b:abs(sum(x*y for x,y in zip(a,b)))
            assert dot(rotations[0],rotations[-1])>.999, "Propeller cycle does not close"
            assert min(dot(rotations[0],q) for q in rotations)<.15, "Missing propeller rotation"
        print(f"{family:12} LOD {lod}: {triangles:5} triangles, {len(joint_names)} joints")
