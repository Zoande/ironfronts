"""Lay out the four Blender portraits at one orthographic scale."""
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
assets=Path(__file__).resolve().parents[2]/'assets/land-armor'
unit_specs=[('artillery','Field artillery'),('light-tank','Light tank'),
            ('medium-tank','Medium tank'),('heavy-tank','Heavy tank')]
w,h=1120,804
out=Image.new('RGB',(w,h),'#eeece3')
draw=ImageDraw.Draw(out)
def font(family,size):
    return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVu'+family+'.ttf',size)
ink='#263329'
draw.text((26,14),'Ironfronts',font=font('Sans',15),fill='#52604e')
draw.text((24,35),'Field artillery and tanks',font=font('Serif',34),fill=ink)
for i,(folder,label) in enumerate(unit_specs):
    im=Image.open(assets/folder/'portrait.png').convert('RGB')
    x=20+(i%2)*552;y=91+(i//2)*349
    tile=im.resize((528,334),Image.Resampling.LANCZOS).crop((0,18,528,316))
    out.paste(tile,(x,y))
    draw.text((x+1,y+304),label,font=font('Sans',20),fill=ink)
out.save(assets/'lineup.jpg',quality=92,optimize=True)
