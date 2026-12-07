"""Caption the 16 fps WebGPU capture. Pass the frames directory and desired MP4 path."""
from pathlib import Path
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

directory = Path(sys.argv[1])
captions = [
    ('Field airbase', 'Three aircraft families'),
    ('Takeoff', 'Light fighter'),
    ('Banked patrol', 'Heavy bomber'),
    ('Underway', 'Cruiser'),
    ('Road movement', 'Anti-air and airplane truck'),
    ('Road movement', 'Heavy tank'),
]
font_dir = Path('/usr/share/fonts/truetype/dejavu')
title = ImageFont.truetype(str(font_dir/'DejaVuSans.ttf'), 17)
detail = ImageFont.truetype(str(font_dir/'DejaVuSans.ttf'), 14)
encoder = subprocess.Popen([
    'ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24',
    '-s','720x450','-r','16','-i','-','-c:v','libx264','-threads','3',
    '-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',sys.argv[2]
], stdin=subprocess.PIPE)
try:
    for frame_index in range(48*len(captions)):
        frame=Image.new('RGB',(720,450),'#272e29')
        with Image.open(directory/f'{frame_index:03}.jpg') as shot:
            frame.paste(shot,(0,0))
        left,right=captions[frame_index//48]
        text=ImageDraw.Draw(frame)
        text.text((16,428),left,font=title,fill='#f4ecda',anchor='lm')
        text.text((704,428),right,font=detail,fill='#d4d7c6',anchor='rm')
        encoder.stdin.write(frame.tobytes())
finally:
    encoder.stdin.close()
if encoder.wait():
    raise RuntimeError('The roster capture could not be encoded')
