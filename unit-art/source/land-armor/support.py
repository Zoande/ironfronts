"""Small wheeled campaign pieces, built against the same axle and hull rig as the tanks."""
from models import Model, OLIVE, GREEN, KHAKI, METAL, RUBBER, DARK, CREAM, LINEN, SEAM
from math import cos, sin, tau

def vehicle(name, lod):
    s = Model(lod)
    transport = name == 'airplane-truck'
    axles = (-1.9, .92, 1.90) if transport else (-1.45, 1.28)
    width = .96 if transport else 1.13
    radius = .51
    s.joint('Hull', (0, 0, .8))
    s.box((0, .10, .64), (width*1.35, 5.80 if transport else 4.12, .23), DARK)
    for axle, y in enumerate(axles):
        key = f'Axle.{axle}'
        s.joint(key, (0,y,radius))
        s.wheels[key] = 1
        for sign in (-1,1):
            x = sign*width
            outer = x + sign*.16
            n = (18, 12, 8)[lod]
            s.tube((x-sign*.16,y,radius),(outer,y,radius),radius,RUBBER,n)
            s.tube((outer,y,radius),(outer+sign*.055,y,radius),.28,OLIVE,n)
            if lod==0:
                for i in range(6):
                    a=tau*i/6
                    yy=y+cos(a)*.19
                    z=radius+sin(a)*.19
                    s.tube((outer+sign*.05,yy,z),(outer+sign*.075,yy,z),.035,METAL,5)
    s.group='Hull'
    if transport:
        # Rounded bonnet, glazed two-place cab, red-brown timber pockets and open bed.
        s.plate([(.86,.78,-2.87,-1.40,.11,.14),(1.54,.66,-2.72,-1.34,.12,.17)],GREEN)
        s.box((0,-2.78,1.19),(1.00,.04,.45),SEAM)
        s.box((0,-1.07,1.19),(1.93,1.12,.76),GREEN)
        s.plate([(1.56,.94,-1.64,-.50,.09,.08),(2.19,.84,-1.53,-.52,.11,.08)],10)
        s.box((0,-1.03,2.22),(1.93,1.20,.10),OLIVE)
        s.box((0,1.24,1.01),(2.18,3.54,.22),KHAKI)
        for side in (-1,1):
            s.box((side*1.04,1.29,1.31),(.10,3.42,.43),KHAKI)
            # Upright wing panels transported lengthwise, with contrasting tip bands.
            x=side*.51
            for y in (.16,2.40):
                s.box((x,y,1.36),(.44,.16,.47),OLIVE)
            profile=[(-.39,1.54),(-.05,2.43),(2.45,2.19),(3.00,1.87),(3.04,1.62)]
            s.loft([[(x+dx,y,z) for y,z in profile] for dx in (-.09,.09)],LINEN)
            for y,z in ((.33,2.30),(2.29,2.14)):
                s.box((x,y,(1.54+z)/2),(.204,.085,z-1.54),SEAM)
        if lod<2:
            for x in (-.68,.68):
                s.box((x,-2.77,1.44),(.22,.10,.19),CREAM)
            s.box((0,-1.60,1.87),(.055,.075,.59),GREEN)
    else:
        # Low open platform, rotating octagonal tub and a pair of upswept silhouettes.
        s.plate([(.78,1.02,-2.08,1.99,.22,.28),(1.21,1.14,-1.91,1.85,.29,.26)],OLIVE)
        s.joint('Turret',(0,.12,1.19),'Hull')
        s.tube((0,.12,1.19),(0,.12,1.51),.83,DARK,(16,10,8)[lod])
        s.plate([(1.49,.97,-.78,1.12,.25,.23),(1.97,.80,-.69,1.00,.23,.21)],GREEN)
        s.joint('Gun',(0,-.20,1.83),'Turret')
        for side in (-1,1):
            x=side*.33
            s.tube((x,.34,1.66),(x,-.80,2.23),.19,METAL,(12,8,6)[lod])
            s.tube((x,-.68,2.17),(x,-2.02,2.90),.092,DARK,(10,6,5)[lod])
            s.tube((x,-1.90,2.83),(x,-2.10,2.95),.12,METAL,(10,6,5)[lod])
            s.box((side*.67,-.29,2.00),(.12,.77,.53),OLIVE)
        s.joint('Muzzle',(0,-2.10,2.95),'Gun')
        s.group='Hull'
        if lod<2:
            for side in (-1,1):
                s.box((side*.82,1.42,1.38),(.41,.54,.27),KHAKI)
    return s
