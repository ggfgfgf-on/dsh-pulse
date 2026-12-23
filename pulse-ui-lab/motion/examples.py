"""Optional gallery from saved *synthetic* pixels and measurements. Requires Pillow."""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from replay import frames


def draw(folder):
    def load(file):
        return [json.loads(s) for s in (folder/file).read_text().splitlines()]
    app, tracks = load("app.jsonl"), load("tracks.jsonl")
    rows = [("zoom", 2, [0, 3, 7, 10]), ("impostor", 1, [3, 4, 5, 9]),
            ("cross", 0, [3, 4, 7, 11]), ("cover", 2, [4, 5, 8, 11])]
    indices = {}
    canvas = Image.new("RGB", (1456, 1072), "#0c1524")
    draw = ImageDraw.Draw(canvas)
    font = ImageFont.truetype("msyh.ttc", 17)
    bold = ImageFont.truetype("msyhbd.ttc", 20)
    draw.text((16,14), "PULSE    /    无字动态对照  01", font=bold, fill="white")
    draw.text((1040,16), "橙色    原固定模板", font=font, fill="#ff9c4b")
    draw.text((1254,16), "青色    时序候选", font=font, fill="#50e8ff")
    titles={"zoom":"目标缩放", "cover":"遮挡与重选", "impostor":"同形替身", "cross":"相似图形交叉"}
    labels={"match":"已定位", "jump":"跳变，撤框", "ambiguous":"歧义，撤框",
            "lost":"丢失，撤框", "needs_selection":"等待重选"}
    for n,(kind,glyph,steps) in enumerate(rows):
        first=next(k for k,a in enumerate(app) if a["kind"]==kind and a["glyph"]==glyph)
        top=53+n*253
        draw.text((16,top),titles[kind],font=bold,fill="white")
        for j,step in enumerate(steps):
            k=first+step
            indices[k]=(16+360*j, top+33)
            x,y=indices[k]
            entry=tracks[k]
            label=labels.get(entry["motion"]["status"],"未定位")
            if kind=="cover" and step==11 and label=="已定位":label="重选后恢复"
            draw.text((x+196,y-30), f"{step:02d}   "+label,
                      font=font,fill="#a7cde6")
    for k,(rev,image) in enumerate(frames(folder/"pixels.gz",len(app))):
        if k not in indices: continue
        assert rev==app[k]["revision"]==tracks[k]["revision"]
        tile=Image.fromarray(image[:,:,::-1])
        lines=ImageDraw.Draw(tile)
        for name,color,pad in [("fixed","#ff8e26",4),("motion","#00cdea",1)]:
            box=tracks[k][name]["box"]
            if box:
                x,y,w,h=box
                lines.rectangle((x-pad,y-pad,x+w-1+pad,y+h-1+pad),outline=color,width=2)
        canvas.paste(tile,indices[k])
    canvas.save(folder/"examples.png")


if __name__=="__main__":
    draw(Path(sys.argv[1]))
