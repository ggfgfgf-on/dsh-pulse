"""Score delivered native regions without reading the printed ticket number."""
from pathlib import Path
from collections import Counter,defaultdict
import gzip,json,hashlib,base64,sys,io,re
import numpy as np
from PIL import Image

base=Path(__file__).resolve().parent
digest=lambda b:hashlib.sha256(b).hexdigest()
def read(path):return json.loads(path.read_bytes())
def image(value):
    content=base64.b64decode(value["png"],validate=True)
    im=Image.open(io.BytesIO(content)).convert("RGB")
    assert list(im.size)==value["size"] and value["historical"]
    return im

def verify(row):
    # Read the 27-bit physical check strip. The text above it is scored separately.
    seen=[];errors=added=uncertain=0;times=[];boundaries=0
    sheet=row["sheet"];image(sheet)
    cells=sheet["cells"];actual=row["events"]
    for z in row["zooms"]:
        assert z["source"]==sheet["source"] and image(z).size==(1024,568)
    assert len(cells)==len(row["zooms"]) and len(actual)==2
    assert [c["cell"] for c in cells]==list(range(1,len(cells)+1))
    assert [c["atMs"] for c in cells]==sorted({c["atMs"] for c in cells})
    for c in row["crops"]:
        tile=image(c);l,t,r,b=c["pixelBox"]
        assert (r-l,b-t)==tile.size and c["source"]==sheet["source"]
        assert [int(np.floor(1.44*c["region"][0])),int(np.floor(.8*c["region"][1])),int(np.ceil(1.44*c["region"][2])),int(np.ceil(.8*c["region"][3]))]==[l,t,r,b]
        current=c["cells"][0];assert current==cells[current["cell"]-1] and current["hasDetail"]
        slot=int(t>300);y=194+262*slot+124-t
        entry=next(e for e in actual if e["index"]==slot)
        window=(current["atMs"],current["readyMs"])
        overlaps=window[0]<entry["end"] and window[1]>=entry["shown"]
        if overlaps and not (window[0]>=entry["shown"] and window[1]<entry["end"]):boundaries+=1
        bits=[tile.getpixel((808+4*k-l,y)) for k in range(27)]
        times.append(c["ms"])
        if all(v==(35,56,79) for v in bits):continue
        if not all(v in [(0,0,0),(255,255,255)] for v in bits):uncertain+=1;continue
        value=sum((v==(0,0,0))<<k for k,v in enumerate(bits))
        if value!=entry["token"]:errors+=1;continue
        if not overlaps:added+=1;continue
        seen.append((slot,current["cell"]))
    return dict(preserved=len(set(slot for slot,_ in seen)),valid=seen,wrong=errors,unreadable=uncertain,
                timeConflict=added,boundaryFrames=boundaries,cropMs=times)

def evaluate(name):
    assert re.fullmatch("[a-z]+[0-9]+",name)
    archive=base/(name+".json.gz");source=json.loads(gzip.decompress(archive.read_bytes()))
    assert source["mode"]=="run" and len(source["log"])==32
    first=name=="series01"
    frozen=read(base.parent/"story-track/source07.json") if name in ("series01","series02") else {}
    if first:frozen.update(read(base/"source-series01.json"))
    for key,expected in source["locked"].items():
        path=(base/key).resolve();assert path.is_relative_to(base.parents[1])
        content=("\n".join(frozen[key])+"\n").encode() if key in frozen else path.read_bytes()
        assert digest(content)==expected,key
    labels=Counter(r["kind"] for r in source["log"]);assert len(labels)==8 and set(labels.values())=={4}
    outputs=[];groups=defaultdict(Counter);cost=defaultdict(list)
    for r in source["log"]:
        kind=r["kind"];group=groups[kind];row=verify(r);s=r["sheet"]
        group["trials"]+=1;detail=kind not in ("plain","audioOnly");audio=kind not in ("plain","silentGrant")
        assert bool(s.get("audio"))==audio and bool(s.get("detail"))==detail
        assert not s["trimmed"];assert all(v["source"]==s["source"] for v in r["zooms"]+r["crops"])
        for key in ("preserved","wrong","timeConflict","unreadable","boundaryFrames"):group[key]+=row[key]
        if detail:
            assert (s["detail"]["width"],s["detail"]["height"])==(1440,800)
            group["targets"]+=2;group["omitted"]+=s["detail"]["omitted"];group["crops"]+=len(r["crops"])
            cost["detailMiB"].append(s["detail"]["bytes"]/1048576);cost["cropMs"].extend(row.pop("cropMs"))
        else:assert not r["crops"] and not any(c["hasDetail"] for c in s["cells"])
        if audio:
            a=s["audio"];assert a["scope"]=="process-tree" and a["toleranceMs"]==80
            assert a["coverage"]["complete"]==(a["status"]!="incomplete")
            group[a["status"]+"Clips"]+=1;group["events"]+=len(a["events"])
            row["audio"]=a["events"]
            for index,e in enumerate(a["events"]):
                if not first:assert set(e)=={"id","startMs","endMs","relation","cells"}
                near=[c["cell"] for c in s["cells"] if abs(c["atMs"]-e["startMs"])<=80]
                assert near==e["cells"] and 0<=e["startMs"]<e["endMs"]<=2000.01
                assert e["relation"]==("ambiguous" if len(near)>1 else "near" if near else "unpaired")
                group[e["relation"]]+=1
                if kind in ("aligned","early","audioOnly","late"):
                    # The fixture emits two ordered pulses. Do not require audio content in model output.
                    slot=(0 if abs(e["peakHz"]-1000)<70 else 1 if abs(e["peakHz"]-1500)<70 else -1) if first else (index if len(a["events"])==2 else -1)
                    if slot<0:group["wrongTone"]+=1;continue
                    if near and detail:
                        if not any(q==slot and cell in near for q,cell in row["valid"]):group["noMatchingRegion"]+=1
                    cost[kind+"_lag"].append(e["startMs"]-next(m["shown"] for m in r["events"] if m["index"]==slot))
        groupKey="appDetail" if audio and detail else "soloDetail" if detail else "app" if audio else "plain"
        data=r["timings"];cpu=[x["cpu"] for x in data]
        cost[groupKey+"_cpu"].append(max(cpu)-min(cpu))
        for series in ("story","preview"):
            times=[x["at"] for x in data if x["kind"]==series]
            if series=="story":assert len(times)==s["count"]
            cost[groupKey+"_"+series+"Gap"].extend(np.diff(times))
        cost[groupKey+"_frames"].append(s["count"]);cost[groupKey+"_elapsed"].append(r["elapsed"])
        outputs.append({"kind":kind,"seed":r["seed"],**row})
    metrics={k:dict(n=len(v),p50=round(float(np.median(v)),3),p95=round(float(np.percentile(v,95)),3)) for k,v in cost.items()}
    scorer=("\n".join(frozen["score.py"])+"\n").encode() if frozen else Path(__file__).read_bytes()
    result=dict(source=digest(archive.read_bytes()),scorer=digest(scorer),groups=groups,
        timing=metrics,stopMs=source["stopMs"],rows=outputs)
    target=base/(name+"-score.json")
    if target.exists():assert read(target)==json.loads(json.dumps(result))
    else:
        with target.open("x") as f:json.dump(result,f,indent=2)
    print(json.dumps(groups))

if __name__=="__main__":evaluate(sys.argv[1])
