"""Encode campaign frames with a caption strip outside the game viewport."""
from pathlib import Path
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

scenario, source, output = sys.argv[1:4]
source, output = Path(source), Path(output)
scenes = {
    'combat': [(0, 'Tank at the road', 'Ground engagement'), (3, 'Acquire the second position', 'Ground engagement'),
               (8.55, 'Cruiser underway', 'Coastal bombardment'), (14, 'Battery tracks the overflight', 'Air interception'),
               (20, 'Bomber crosses the destroyer', 'Water impact')],
    'quay': [(0, 'Load at the quay', 'Infantry, tank and aircraft truck'), (6, 'Pass the headland', 'Transport underway'),
             (12, 'Unload onto the shore road', 'Infantry, tank and aircraft truck')]
}
total = {'combat':300, 'quay':216}[scenario]
shots = [source/f'{i:04d}.jpg' for i in range(total)]
if not all(p.is_file() for p in shots):
    raise ValueError('Missing source frames')
font_file = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
large, small = ImageFont.truetype(font_file,17), ImageFont.truetype(font_file,13)
output.parent.mkdir(parents=True,exist_ok=True)
args = ['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','720x446',
        '-r','12','-i','-','-c:v','libx264','-preset','medium','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',str(output)]
with subprocess.Popen(args,stdin=subprocess.PIPE) as encoder:
    for i, shot in enumerate(shots):
        with Image.open(shot) as im:
            frame=Image.new('RGB',(720,446),'#202a2b')
            frame.paste(im,(0,0))
        _,label,subtitle=next(row for row in reversed(scenes[scenario]) if i/12>=row[0])
        draw=ImageDraw.Draw(frame)
        draw.text((16,425),label,fill='#f1eddd',font=large,anchor='lm')
        draw.text((704,425),subtitle,fill='#bfccca',font=small,anchor='rm')
        encoder.stdin.write(frame.tobytes())
    encoder.stdin.close()
    if encoder.wait():raise RuntimeError('Encoding failed')
