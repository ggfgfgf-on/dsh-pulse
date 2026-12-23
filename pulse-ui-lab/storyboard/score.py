"""Inspect the actual normalized attachment pixels, never the UI text or planned schedule."""
import base64,gzip,hashlib,io,json,re,sys
from pathlib import Path
from collections import Counter
import numpy as np
from PIL import Image

base=Path(__file__).resolve().parent
colors=[(38,60,82),(51,211,176),(255,183,65),(242,100,118),(116,159,255),(173,180,184)]
orthodox=[16,32,48,64,96,128]

def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def unpack(n):return (n>>16,(n>>8)&255,n&255)
def val(rgb):
    for i,color in enumerate(colors):
        if max(abs(x-y) for x,y in zip(rgb,color))<25:return i
    return -1
def pct(data):
    return dict(n=len(data),p50=round(float(np.median(data)),2),p95=round(float(np.percentile(data,95)),2),maximum=round(float(max(data)),2))
def picture(d):
    b=base64.b64decode(d["image"],validate=True)
    img=Image.open(io.BytesIO(b)).convert("RGB")
    assert img.size==(d["widthOut"],d["heightOut"])
    return img
def inspect_cells(sheet,zooms):
    image=picture(sheet);n=len(zooms);assert n==len(sheet["cells"])
    cols=n if n<=2 else 2 if n<=4 else 3;rows=(n+cols-1)//cols
    iw=int(min(1140/cols,(900/rows-42)*480/270));ih=int(iw*270/480)
    cw=max(260,iw)+12;ch=ih+42
    result=[]
    for j,z in enumerate(zooms):
        tile=picture(z);assert z["cells"]==[sheet["cells"][j]] and z["historical"] and tile.size==(480,270)
        x0=12+j%cols*cw+(cw-12-iw)//2;y0=44+j//cols*ch+30
        codes=[]
        for slot in range(7):
            x,y=(42,243) if slot==6 else (42+160*(slot%3),88+82*(slot//3))
            full=val(tile.getpixel((x,y)))
            sample=(round((x0+x*iw/480)*image.width/(cw*cols+12)),round((y0+y*ih/270)*image.height/(ch*rows+58)))
            packed=val(image.getpixel(sample));codes.append((packed,full))
        result.append((z["cells"][0],codes))
    return result

def analyze(name):
    assert re.fullmatch(r"[a-z]+[0-9]+",name)
    raw=base/(name+".json.gz");data=json.loads(gzip.decompress(raw.read_bytes()))
    if data["mode"]=="run":
        prior={}
        if name in ("paired01","paired02"):
            prior=json.loads((base.parent/"story-track/before08.json").read_bytes())
            prior.update(json.loads((base.parent/"story-detail/before07.json").read_bytes()))
        for path,digest in data["locked"].items():
            f=(base/path).resolve();assert f.is_relative_to(base.parents[1])
            # Newer plugin versions may change the live files; the 06 archive
            # must still validate every original source against its locked digest.
            key=path.removeprefix("../../dsh-pulse/")
            content=("\n".join(prior[key])+"\n").encode() if key in prior else f.read_bytes()
            if name=="paired01" and path=="../../dsh-pulse/authoring/story.js":
                # This run preceded a schema-description correction. Reconstruct only that line.
                change=json.loads((base/"schema06.json").read_bytes())
                content=content.replace(change["current"].encode(),change["previous"].encode())
            assert hashlib.sha256(content).hexdigest()==digest,path
    assert len(data["log"])==(2 if data["mode"]=="pilot" else 24)
    pairs={};rows=[];cost={};detail=[];decoy=Counter();delays=[]
    for r in data["log"]:
        active=r["on"];frames=r["frames"];on="story" if active else "base"
        hist=[s for s in frames if s["kind"]=="history"]
        preview=[s for s in frames if s["kind"]=="ordinary"]
        assert len(preview)>1 and bool(hist)==active
        key=r["seed"];events=r["marks"];assert len(events)==14
        identity=sorted((m["slot"],m["code"],m["duration"]) for m in events)
        if key in pairs:assert pairs[key][0]==identity and pairs[key][1]!=active
        else:pairs[key]=(identity,active)
        def note(k,v):cost.setdefault(on+"_"+k,[]).append(v)
        note("previewFrames",len(preview));note("previewCpuMs",max(s["cpu"] for s in frames)-min(s["cpu"] for s in frames))
        note("peakMiB",max(s["peak"] for s in frames)/1048576)
        for a,b in zip(preview,preview[1:]):note("previewGapMs",b["acquired"]-a["acquired"])
        cells=[]
        if active:
            sheet=r["sheet"];assert sheet["historical"] and not sheet["trimmed"] and len(hist)==sheet["count"]<=125
            note("frames",sheet["count"]);note("sheetKiB",len(base64.b64decode(sheet["image"]))/1024)
            if data["mode"]=="run":note("cacheKiB",r["cacheBytes"]/1024)
            note("readyMs",r["wall"]);note("fetchMs",r["fetchMs"]);note("tiles",len(sheet["cells"]))
            for z in r["zooms"]:note("zoomMs",z["ms"])
            for a,b in zip(hist,hist[1:]):note("historyGapMs",b["acquired"]-a["acquired"])
            cells=inspect_cells(sheet,r["zooms"])
            stamps=[c[0]["atMs"] for c in cells];assert stamps==sorted(set(stamps)) and len(stamps)<=6
            for cell,codes in cells:
                matches=[v for v in hist if abs(v["acquired"]-(r["origin"]+cell["atMs"]))<.006]
                assert len(matches)==1
                cell["actual"]=matches[0]["acquired"]
        for m in events:
            slot,code,start,end=m["slot"],m["code"],m["began"],m["ended"]
            assert start<end
            def seen(f):return start<=f["acquired"]<end and val(unpack(f["colors"][slot]))==code
            timely=any(seen(f) and f["completed"]<end for f in preview)
            wasLate=not timely and any(seen(f) for f in preview)
            cached=any(map(seen,hist))
            choices=[(c["cell"],v[slot]) for c,v in cells if start<=c["actual"]<end]
            packed=any(pair[0]==code for _,pair in choices);zoom=any(pair[1]==code for _,pair in choices)
            err=any(q in (1,2,3,4) and q!=code for _,pair in choices for q in pair)
            if slot==6:
                if active:decoy["n"]+=1;decoy["wrong"]+=int(err)
                continue
            if active and packed and not timely:delays.append(r["origin"]+r["wall"]-end)
            rows.append(dict(seed=key,active=active,span=m["duration"],timely=timely,late=wasLate,cached=cached,
                sheet=packed,zoom=zoom,wrong=err,extra=packed and not timely,
                missedCapture=not cached and not timely,notSelected=cached and not timely and not packed,
                slot=slot,code=code,window=[round(start-r["origin"],2),round(end-r["origin"],2)],
                cells=[j for j,pair in choices if pair[0]==code]))
    assert len(pairs)*2==len(data["log"])
    def stats(items):
        d={k:sum(int(r[k]) for r in items) for k in ("timely","late","cached","sheet","zoom","wrong","extra","missedCapture","notSelected")}
        d["n"]=len(items);d["union"]=d["timely"]+d["extra"]
        assert d["n"]==d["union"]+d["missedCapture"]+d["notSelected"]
        return d
    active=[r for r in rows if r["active"]];baseline=[r for r in rows if not r["active"]]
    assert len(active)==len(baseline)==len(pairs)*12
    version=base.parent/"story-detail/score06.py" if name=="paired02" else Path(__file__)
    out=dict(score=sha(version),raw=sha(raw),mode=data["mode"],pairs=len(pairs),stopMs=data["stopMs"],
        still=data["still"],negative=decoy,total=stats(active),short=stats([r for r in active if r["span"]<80]),
        baseline=dict(n=len(baseline),timely=sum(r["timely"] for r in baseline),short=sum(r["timely"] for r in baseline if r["span"]<80)),
        bySpan={str(k):stats([r for r in active if r["span"]==k]) for k in orthodox},
        timeAfterEndMs=pct(delays) if delays else None,metrics={k:pct(v) for k,v in cost.items()},rows=active)
    outFile=base/(name+"-score.json")
    if outFile.exists():
        expected=json.loads(outFile.read_bytes())
        if name in ("paired01","pilot01"):
            assert expected["score"]==sha(base/"scorer01.py")
            assert {k:v for k,v in expected.items() if k!="score"}=={k:v for k,v in out.items() if k!="score"}
        else:assert expected==out
    else:
        with outFile.open("x") as f:json.dump(out,f,indent=2)
    print(json.dumps({k:v for k,v in out.items() if k not in ("rows","metrics","bySpan")}))
if __name__=="__main__":analyze(sys.argv[1])
