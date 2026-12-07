from pathlib import Path
import ast,re
m=(Path(__file__).resolve().parents[1] / 'militia');w=(Path(__file__).resolve().parents[1] / 'infantry')
s=(m/'make.py').read_text().replace('Militia','Infantry').replace('militia','infantry')
p=ast.literal_eval(re.search(r'^palette=(.*)$',s,re.M)[1]);p.update(jacket='60694e',edge='788063',shade='444d3f',trouser='777564',fold='605f51',skin='a67657',skinlight='bc8d6a',lip='825949',ear='955f49',hair='393329',bag='8c805b',flap='a1936e',gaiter='4e473c',hide='564535',steel='4c5a4f',rim='39493e',web='a39c77',blanket='74796e')
s=re.sub(r'^palette=.*$',lambda _: 'palette='+repr(p),s,flags=re.M)
s=s.replace("('R',-.135,.054),('L',.151,-.073)","('R',-.115,.158),('L',.121,-.152)")
s=s.replace("    for i in range(3):\n        z=.202+i*.049","    for i in range(1):\n        z=.348")
s=s.replace("[(x+dx,y,z,.067,.072),(x+dx,y,z+.011,.069,.073)],'fold'","[(x+dx*.7,y,z,.077,.081),(x+dx*.7,y,z+.021,.080,.084)],'boot'")
s=s.replace("(.016,-.148,.825)","(.016,-.148,.889)").replace("(0,0,.814,.203,.146),(0,.003,.826,.208,.15)","(0,0,.866,.195,.144),(0,.003,.879,.203,.152)")
s=s[:s.index("loft('Knotted neckerchief'")]+"""loft('Buttoned stand collar',[(0,-.049,1.44,.103,.091),(0,-.055,1.47,.098,.097),(0,-.060,1.51,.086,.087)],'jacket',14)
"""+s[s.index('for s in [-1,1]:\n    patch(\'Folded collar'):];s=s[:s.index("for s in [-1,1]:\n    patch('Trim moustache'")]+s[s.index("patch('Mouth'"):]
s=s[:s.index('# Slouched wool cap')]+(w/'helmet.py').read_text()+s[s.index('from mathutils import Matrix'):]
s=s[:s.index('# Broad canvas satchel')]+(w/'equipment.py').read_text()+s[s.index('# Sleeves shaped'):]
# A raised diagonal carry gives standard infantry a taller, narrower silhouette.
s=s.replace('# Sleeves shaped',"""pivot=Vector((-.124,-.237,1.166))
turn=Matrix.Rotation(-.50,3,'Y')
def carried(point):return pivot+turn@(Vector(point)-pivot)+Vector((.003,-.012,-.045))
# Sleeves shaped""")
s=s.replace('    bones[side+\'Arm\']=(sh,el',"""    el+=Vector((.009 if side=='R' else -.06,-.02,.022 if side=='R' else .067))
    wr=carried(wr);hand=carried(hand)
    bones[side+'Arm']=(sh,el""")
s=s.replace("def gunpt(x,dy=0,dz=0):return (x,-.26-.16*x+dy,1.22+.39*x+dz)","def gunpt(x,dy=0,dz=0):return carried((x,-.26-.16*x+dy,1.22+.39*x+dz))")
s=s.replace("bones['Weapon']=((-.12,-.239,1.175),(.27,-.31,1.325),'RHand')","bones['Weapon']=(carried((-.12,-.239,1.175)),carried((.27,-.31,1.325)),'RHand')")
rev=(m/'revision.py').read_text()
adjust=rev[:rev.index('# A shaped scarf knot')]+rev[rev.index('# Follow the legacy'):];adjust=adjust.replace(".825",".889")
s=s.replace("exec((work/'revision.py').read_text() if rev>=2 else '')",adjust+"\nif rev>=2:exec((work/'refine.py').read_text())")
s=s.replace("Matrix.Rotation(.09,3,'Z')","Matrix.Rotation(-.11,3,'Z')")
s=s.replace('(.035,-.01,.944)','(0,-.01,.95)').replace('2.16,620','2.21,620')
(w/'make.py').write_text(s)
(w/'tex.py').write_text((m/'tex.py').read_text().replace('/militia','/infantry'))
