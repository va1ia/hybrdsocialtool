"""Sample the original HYBRD renderer into padded browser animation masks.
Usage: python3 scripts/prepare-logo-animation.py /path/to/original/source/render.py
"""
from pathlib import Path
from PIL import Image
import json, math, sys
source=Path(sys.argv[1]).resolve()
code=source.read_text().replace('FR.mkdir(exist_ok=True);OUT.mkdir(exist_ok=True)','')
scope={'__file__':str(source),'__name__':'hybrd_asset_reader'}
exec(compile(code,str(source),'exec'),scope)
original=json.loads(source.with_name('manifest.json').read_text())
out=Path(__file__).resolve().parents[1]/'public/assets/logo-animation'
fps=30; last=math.ceil(original['freezeEnd']*fps); tile=512
bounds=[]
for i in range(last+1):
    box=scope['frame'](i/fps).getchannel('A').getbbox()
    if box: bounds.append(box)
# Use all motion frames, not just the final settled frame, plus filter padding.
box=(min(b[0] for b in bounds)-32,min(b[1] for b in bounds)-32,max(b[2] for b in bounds)+32,max(b[3] for b in bounds)+32)
scale=min((tile-8)/(box[2]-box[0]),(tile-8)/(box[3]-box[1]))
w=round((box[2]-box[0])*scale); h=round((box[3]-box[1])*scale)
left=(tile-w)//2;top=(tile-h)//2
settled=original['crop']
final={'x':left+(settled[0]-box[0])*scale,'y':top+(settled[1]-box[1])*scale,'width':(settled[2]-settled[0])*scale,'height':(settled[3]-settled[1])*scale}
for page in range(2):
    start=page*64;end=min(last+1,start+64)
    atlas=Image.new('RGBA',(tile*8,tile*math.ceil((end-start)/8)))
    for i in range(start,end):
        frame=scope['frame'](i/fps).crop(box).resize((w,h),Image.Resampling.LANCZOS)
        mask=Image.new('RGBA',frame.size,'white');mask.putalpha(frame.getchannel('A'))
        atlas.alpha_composite(mask,(((i-start)%8)*tile+left,((i-start)//8)*tile+top))
    atlas.save(out/f'mask-{page}.png',optimize=True)
    print(f'Prepared padded motion frames {start}-{end-1}',flush=True)
metadata={'fps':fps,'lastFrame':last,'duration':last/fps,'tileSize':tile,'frameWidth':tile,'frameHeight':tile,'columns':8,'framesPerSheet':64,'sheets':['mask-0.png','mask-1.png'],'settledBounds':final,'motionCrop':box,'source':'Hybrid-Studio black/white alpha animation','revision':'drop-v2'}
(out/'manifest.json').write_text(json.dumps(metadata,indent=2)+'\n')
# Verify no visible alpha touches an atlas cell's boundary.
for i in range(last+1):
    sheet=Image.open(out/f'mask-{i//64}.png')
    x=(i%64)%8*tile;y=(i%64)//8*tile
    b=sheet.crop((x,y,x+tile,y+tile)).getchannel('A').getbbox()
    assert b is None or min(b[0],b[1],tile-b[2],tile-b[3])>=3,(i,b)
print('Verified transparent safety margins on every frame.',flush=True)
