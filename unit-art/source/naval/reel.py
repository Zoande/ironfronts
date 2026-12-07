"""Capture all five camera passes and assemble the in-game review reel.

python3 unit-art/source/naval/reel.py /tmp/naval-frames
Pass --use-frames to encode a previously captured set.
"""
import argparse
from pathlib import Path
import subprocess
import tempfile

source=Path(__file__).resolve().parent
repo=source.parents[2]
shots=[("transport","Naval transport",216),("destroyer","Destroyer",108),
       ("battleship","Battleship",108),("submarine","Submarine",108),("fleet","Fleet at map zoom",96)]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("frames",type=Path)
parser.add_argument("--use-frames",action="store_true")
args=parser.parse_args()
out=repo/"unit-art/assets/naval"
codec=["-c:v","libx264","-threads","2","-preset","slow","-crf","17","-pix_fmt","yuv420p"]
def ffmpeg(*args):
    subprocess.run(["ffmpeg","-v","error","-y",*args],check=True)

with tempfile.TemporaryDirectory() as working:
    temp=Path(working)
    parts=[]
    for family,label,count in shots:
        images=args.frames.resolve()/(family+"-frames")
        if not args.use_frames:
            subprocess.run(["node",source/"capture.mjs",family,images,str(count)],cwd=repo,check=True)
        for i in range(count):
            if not (images/f"{i:04d}.jpg").is_file():
                raise FileNotFoundError(images/f"{i:04d}.jpg")
        image_source=["-framerate","24","-i",images/"%04d.jpg","-frames:v",str(count)]
        if family=="transport":
            ffmpeg(*image_source,*codec,"-movflags","+faststart",out/family/"underway.mp4")
        title=f"drawtext=font=DejaVu Sans:text={label}:fontsize=21:fontcolor=white:x=30:y=h-45:box=1:boxborderw=8:boxcolor=black@0.45"
        ffmpeg(*image_source,"-vf",title,*codec,temp/(family+".mp4"))
        parts.append("file '"+family+".mp4'")
    (temp/"shots.txt").write_text("\n".join(parts)+"\n")
    ffmpeg("-f","concat","-safe","1","-i",temp/"shots.txt","-c","copy","-movflags","+faststart",out/"fleet.mp4")
