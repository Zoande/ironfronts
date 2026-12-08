"""Write the coastal review MP4, keeping the legend below the gameplay frame."""
from pathlib import Path
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

source, output = map(Path, sys.argv[1:3])
shots = sorted(source.glob('*.jpg'))
if len(shots) != 316:
    raise ValueError(f'Expected the complete 316-frame replay, found {len(shots)}')
font_path = '/usr/share/fonts/truetype/dejavu'
title = ImageFont.truetype(f'{font_path}/DejaVuSans.ttf', 18)
small = ImageFont.truetype(f'{font_path}/DejaVuSans.ttf', 13)
output.parent.mkdir(parents=True, exist_ok=True)
encoder = subprocess.Popen([
    'ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
    '-s', '768x478', '-r', '15', '-i', '-', '-c:v', 'libx264', '-preset', 'medium',
    '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(output),
], stdin=subprocess.PIPE)
try:
    for i, shot in enumerate(shots):
        with Image.open(shot) as im:
            frame = Image.new('RGB', (768, 478), '#242b25')
            frame.paste(im, (0, 0))
        time = i / 15
        caption = ('Campaign view' if time < 3 else 'March along the bank' if time < 5 else 'Round the bend' if time < 9
                   else 'Deploy at the road' if time < 11 else 'Hold the line' if time < 15
                   else 'Turn back to the road' if time < 20 else 'Halt and regroup')
        pen = ImageDraw.Draw(frame)
        pen.text((17, 455), caption, font=title, fill='#f1eddd', anchor='lm')
        pen.text((751, 455), 'Infantry  /  Medium tank  /  Field artillery',
                 font=small, fill='#c9d0bc', anchor='rm')
        encoder.stdin.write(frame.tobytes())
finally:
    encoder.stdin.close()
if encoder.wait():
    raise RuntimeError('MP4 encoding failed')
