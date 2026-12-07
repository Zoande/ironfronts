"""Compose the angled portraits and common-scale plan views from studio.py."""
import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("stills",type=Path)
args=parser.parse_args()
out=Path(__file__).resolve().parents[2]/"assets/aircraft/aircraft-study.png"
paper=(242,240,230)
ink=(34,47,45)
subtle=(77,88,82)
rule=(177,184,167)
sheet=Image.new("RGB",(1536,868),paper)
draw=ImageDraw.Draw(sheet)

def font(size,serif=False):
    family="DejaVuSerif.ttf" if serif else "DejaVuSans.ttf"
    return ImageFont.truetype(family,size)

def place(path,cx,cy,width,height=None):
    image=Image.open(path).convert("RGBA")
    image=image.crop(image.getchannel("A").getbbox())
    factor=width/image.width if height is None else min(width/image.width,height/image.height)
    image=image.resize((round(image.width*factor),round(image.height*factor)),Image.Resampling.LANCZOS)
    sheet.paste(image,(round(cx-image.width/2),round(cy-image.height/2)),image)

draw.text((49,32),"I R O N F R O N T S",font=font(17),fill=subtle)
draw.text((46,56),"Aircraft miniatures",font=font(52,True),fill=ink)
draw.line((49,134,1487,134),fill=rule,width=2)
models=[("light-fighter","Light fighter","Single engine",11.9),
        ("medium-bomber","Medium bomber","Twin engines",19.2),
        ("heavy-bomber","Heavy bomber","Four engines",29.4)]
for i,(family,title,note,span) in enumerate(models):
    cx=(i+.5)*512
    draw.text((cx,160),title,font=font(32,True),fill=ink,anchor="mt")
    draw.text((cx,202),note,font=font(17),fill=subtle,anchor="mt")
    place(args.stills/(family+"-quarter.png"),cx,360,447,253)
    place(args.stills/(family+"-plan.png"),cx,694,span*12.95)
draw.line((49,510,1487,510),fill=rule)
draw.text((49,530),"Plan views at a common scale",font=font(22),fill=ink)
sheet.save(out,optimize=True)
