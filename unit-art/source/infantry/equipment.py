bone='Chest'
def pouch(name,cx,cy,cz,rx,ry,h,body='bag',lid='flap'):
    loft(name,[(cx,cy,cz-h/2,rx*.83,ry*.87),(cx,cy,cz-h*.40,rx,ry),(cx,cy,cz+h*.38,rx,ry),(cx,cy,cz+h*.5,rx*.91,ry*.94)],body,12,.42)
    loft(name+' • flap',[(cx,cy,cz+h*.17,rx*1.014,ry*1.02),(cx,cy,cz+h*.38,rx*1.035,ry*1.038),(cx,cy,cz+h*.5+.005,rx*.93,ry*.96)],lid,12,.43)
pouch('Square infantry pack',0,.180,1.26,.19,.102,.41)
# A horizontal blanket roll sits across the pack; bands visibly compress the rolled ends.
h=1.505
tube('Bedroll', [((x,.181,h),rz,ry) for x,rz,ry in [(-.238,.057,.062),(-.22,.079,.081),(-.174,.08,.08),(-.144,.071,.074),(0,.086,.084),(.144,.071,.074),(.17,.08,.08),(.221,.078,.081),(.238,.061,.064)]],'blanket',14)
for sign in [-1,1]:
    x=sign*.142
    tube('Bedroll keeper',[((x-.013,.181,h),.075,.079),((x+.013,.181,h),.075,.079)],'hide',14)
    # Sewn yoke wraps over each shoulder and onto the rectangular bag.
    tape('Webbing brace',[(sign*.138,.259,1.30),(sign*.14,.25,1.44),(sign*.143,.097,1.482),(sign*.147,-.008,1.494),(sign*.145,-.113,1.46),(sign*.125,-.168,1.376),(sign*.10,-.18,1.294),(sign*.081,-.158,1.155),(sign*.076,-.145,1.047)],.038,'web')
    tape('Strap slide',[(sign*.118,-.175,1.356),(sign*.117,-.178,1.343)],.047,'brass')
    tape('Backpack reinforcement',[(sign*.124,.28,1.426),(sign*.124,.289,1.35),(sign*.128,.287,1.19),(sign*.125,.28,1.085)],.022,'hide')
    # Fold-over double belt cases, each divided by a broad seam.
    x=sign*.15
    pouch('Double web belt case',x,-.116,1.04,.076,.064,.109,'bag','flap')
    tape('Pouch piping',[(x,-.182,1.009),(x,-.182,1.084)],.011,'seam')
    tape('Pouch tab',[(x+sign*.036,-.184,1.07),(x+sign*.036,-.184,1.024)],.015,'hide')
# Oval canteen and rectangular lid keep the right hip heavier than the left.
oval('Enamel canteen',(-.195,.078,.972),(.068,.070,.104),'steel',12,5)
loft('Canteen stopper',[(-.195,.078,1.061,.026,.025),(-.195,.078,1.083,.024,.024)],'peak',9)
