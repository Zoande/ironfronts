"""Grass-edge field strip, ribbed barrel-roof hangar, apron and glazed control tower."""
from math import cos, sin, pi
from models import Model, OLIVE, METAL, DARK, CREAM, LINEN, SEAM
def field(lod):
    s=Model(lod)
    s.joint('Hull',(0,0,0))
    s.box((0,0,.065),(3.8,17.4,.13),SEAM)
    s.box((3.45,1.67,.07),(3.38,6.45,.14),METAL)
    for y in range(-7,8,2):
        s.box((0,y,.145),(.12,1,.028),LINEN)
    if lod<2:
        for side in (-1,1):
            for x in (-1.36,-.92,-.48,.48,.92,1.36):
                s.box((x,side*7.84,.145),(.13,.74,.03),CREAM)
    x=3.68
    s.box((x,2.52,.62),(2.93,3.8,.99),OLIVE)
    steps=(12,8,4)[lod]
    def arch(y,r,z):
        return [(x+cos(i*pi/steps)*r,y,z+sin(i*pi/steps)*r*.69) for i in range(steps+1)]
    s.loft([arch(.51,1.57,1.06),arch(4.53,1.57,1.06)],OLIVE)
    if lod<2:
        for y in (.60,1.37,2.14,2.91,3.68,4.45):
            s.loft([arch(y,1.596,1.06),arch(y+.055,1.596,1.06)],METAL)
    s.box((x,.57,.72),(2.20,.08,1.01),SEAM)
    s.box((x,.52,.73),(.051,.06,1.02),LINEN)
    s.box((3.15,-2.14,1.04),(1.08,1.12,1.82),LINEN)
    s.box((3.15,-2.14,1.99),(1.62,1.54,.18),METAL)
    s.box((3.15,-2.14,2.36),(1.38,1.31,.65),10)
    s.box((3.15,-2.14,2.74),(1.66,1.57,.14),OLIVE)
    if lod<2:
        for dx in (-.64,0,.64):
            s.box((3.15+dx,-2.80,2.35),(.059,.04,.68),CREAM)
        s.tube((3.15,-2.14,2.80),(3.15,-2.14,3.58),.033,METAL,5)
    return s
