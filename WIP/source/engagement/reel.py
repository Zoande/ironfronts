"""Combine the two WebGPU captures with a caption below the gameplay frame."""
from pathlib import Path
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

infantry, armor, destination = map(Path, sys.argv[1:4])
font_dir = Path('/usr/share/fonts/truetype/dejavu')
title = ImageFont.truetype(str(font_dir/'DejaVuSans.ttf'), 19)
label = ImageFont.truetype(str(font_dir/'DejaVuSans.ttf'), 14)
width, height = 864, 540
encoder = subprocess.Popen([
    'ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24',
    '-s',f'{width}x{height}','-r','20','-i','-','-c:v','libx264','-preset','medium',
    '-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',str(destination)
], stdin=subprocess.PIPE)
try:
    for folder, count in [(infantry,350),(armor,105)]:
        for i in range(count):
            with Image.open(folder/f'{i:04d}.jpg') as shot:
                frame=Image.new('RGB',(width,height),'#242c24')
                frame.paste(shot,(0,0))
            t=i/20
            if folder == armor:
                caption='Armor slows into contact' if t<2.8 else 'Vehicle engagement'
                detail='Armored cars and tanks'
            else:
                caption=('Road approach' if t<3.2 else 'Infantry places cover' if t<5.8 else
                         'Centers make contact' if t<7.7 else 'Fire and shifting ground' if t<12.4 else
                         'Withdrawal and regrouping')
                detail='Infantry and militia'
            draw=ImageDraw.Draw(frame)
            draw.text((18,512),caption,font=title,fill='#f5f0df',anchor='lm')
            draw.text((width-18,512),detail,font=label,fill='#d3d5bc',anchor='rm')
            encoder.stdin.write(frame.tobytes())
finally:
    encoder.stdin.close()
if encoder.wait():raise RuntimeError('Could not encode the engagement')
