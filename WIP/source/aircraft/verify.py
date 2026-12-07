"""Validate packaged GLBs, LOD skin compatibility, control travel, and closed flight cycles."""
import json
from math import acos, degrees
from pathlib import Path
import struct

ROOT=Path(__file__).resolve().parents[2]/"assets/aircraft"
FAMILIES={"light-fighter":((3500,900,160),1,39,3),
          "medium-bomber":((5500,1400,260),2,28,4),
          "heavy-bomber":((8000,2000,380),4,21,5)}


def read(doc,binary,index):
    spec=doc["accessors"][index]
    view=doc["bufferViews"][spec["bufferView"]]
    components={"SCALAR":1,"VEC3":3,"VEC4":4,"MAT4":16}[spec["type"]]
    code={5121:"B",5123:"H",5125:"I",5126:"f"}[spec["componentType"]]
    fmt="<"+str(components)+code
    stride=view.get("byteStride",struct.calcsize(fmt))
    start=view.get("byteOffset",0)+spec.get("byteOffset",0)
    return [struct.unpack_from(fmt,binary,start+i*stride) for i in range(spec["count"])]


def rotation_distance(a,b):
    dot=min(1.,abs(sum(x*y for x,y in zip(a,b))))
    return degrees(2*acos(dot))


for family,(limits,engine_count,bank_angle,duration) in FAMILIES.items():
    first_skin=None
    for lod,limit in enumerate(limits):
        data=(ROOT/family/f"{family}-lod{lod}.glb").read_bytes()
        assert struct.unpack_from("<4sII",data)==(b"glTF",2,len(data))
        json_length=struct.unpack_from("<I",data,12)[0]
        doc=json.loads(data[20:20+json_length])
        binary=memoryview(data)[28+json_length:]
        assert len(doc["meshes"])==len(doc["materials"])==len(doc["skins"])==1
        assert len(doc["images"])==1 and "bufferView" in doc["images"][0]
        primitive,=doc["meshes"][0]["primitives"]
        attrs=primitive["attributes"]
        assert {"POSITION","NORMAL","TEXCOORD_0","WEIGHTS_0","JOINTS_0"}<=attrs.keys()
        tri=doc["accessors"][primitive["indices"]]["count"]//3
        assert 0<tri<=limit,(family,lod,tri)
        skin=doc["skins"][0]
        names=[doc["nodes"][i]["name"] for i in skin["joints"]]
        signature=(names,read(doc,binary,skin["inverseBindMatrices"]))
        if lod==0: first_skin=signature
        assert signature==first_skin
        prop_names=[n for n in names if n.startswith("Propeller.")]
        assert len(prop_names)==engine_count
        joints=read(doc,binary,attrs["JOINTS_0"])
        weights=read(doc,binary,attrs["WEIGHTS_0"])
        assert all(abs(sum(w)-1)<1e-5 for w in weights)
        weighted={names[j] for js,ws in zip(joints,weights) for j,w in zip(js,ws) if w>.01}
        assert set(prop_names+["Airframe"])<=weighted
        if lod<2: assert set(names)==weighted
        endpoints={}
        assert {a["name"] for a in doc["animations"]}=={"Cruise","BankLeft","BankRight"}
        for action in doc["animations"]:
            angle_tracks={}
            for c in action["channels"]:
                node=doc["nodes"][c["target"]["node"]]["name"]
                kind=c["target"]["path"]
                sampler=action["samplers"][c["sampler"]]
                track=read(doc,binary,sampler["output"])
                if kind=="rotation":
                    assert rotation_distance(track[0],track[-1])<.15,(family,node,action["name"])
                    angle_tracks[node]=track
                else:
                    assert max(abs(x-y) for x,y in zip(track[0],track[-1]))<1e-5
            for prop in prop_names:
                q=angle_tracks[prop]
                turns=sum(rotation_distance(a,b) for a,b in zip(q,q[1:]))/360
                assert abs(turns-{"light-fighter":8,"medium-bomber":9,"heavy-bomber":10}[family])<.02
            t=read(doc,binary,action["samplers"][0]["input"])
            assert abs(t[-1][0]-t[0][0]-duration)<.001
            if action["name"]!="Cruise":
                hull=angle_tracks["Airframe"]
                mid=hull[len(hull)//2]
                assert bank_angle-1 < rotation_distance(hull[0],mid) < bank_angle+2
                endpoints[action["name"]]=mid
                for role,minimum in [("Aileron.R",12),("Aileron.L",12),("Elevator.R",4),("Elevator.L",4)]:
                    track=angle_tracks[role]
                    assert max(rotation_distance(track[0],q) for q in track)>minimum
        assert rotation_distance(endpoints["BankLeft"],endpoints["BankRight"])>1.9*bank_angle
        print(f"{family:14} LOD {lod}: {tri:,} triangles; three closed clips; {engine_count} spinning propeller(s)")
