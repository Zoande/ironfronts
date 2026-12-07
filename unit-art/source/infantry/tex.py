from PIL import Image
import numpy as np,re,ast
from pathlib import Path
w=(Path(__file__).resolve().parents[1] / 'infantry')
D=ast.literal_eval(re.search(r'^palette=(.*)$',(w/'make.py').read_text(),re.M)[1]);rng=np.random.default_rng(116)
T=64; yy,xx=np.mgrid[:T,:T]; im=np.zeros((4*T,8*T,3),np.uint8)
for i,(k,h) in enumerate(D.items()):
    c=np.array(bytes.fromhex(h) and list(bytes.fromhex(h)))
    fabric=k in ['jacket','shade','edge','bag','flap','wool','peak','gaiter','trouser','fold','scarf','scarf2']
    delta=(rng.normal(0,2.4,(T,T))+np.cos((xx+yy)//2*np.pi)*1.5+np.sin((xx-yy)*.73)*1.4) if fabric else rng.normal(0,.8,(T,T))
    if k=='wood':delta+=np.sin(yy*.7+np.cos(xx*.18))*4
    a,b=3-i//8,i%8;im[a*T:(a+1)*T,b*T:(b+1)*T]=np.clip(c+delta[:,:,None],0,255)
Image.fromarray(im).save(w/'weave.png')
