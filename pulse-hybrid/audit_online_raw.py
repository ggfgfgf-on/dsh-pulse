"""Recompute online event timing from the raw UI QPC log and original pane pixels."""
from pathlib import Path
import base64,csv,gzip,json
import numpy as np
from PIL import Image
R=Path("runs/main");truth=[json.loads(x) for x in (R/"scenarios.jsonl").read_text(encoding="utf-8").splitlines()];trials=[json.loads(x) for x in gzip.open(R/"camera.jsonl.gz","rt",encoding="ascii")];saved=json.loads((R/"result.json").read_text(encoding="utf-8"))
paint={};shotlog={};actions=[];records={"F":0,"S":0,"A":0,"B":0,"E":0}
with (R/"ui.csv").open(encoding="ascii") as stream:
 for row in csv.reader(stream):
  kind=row[0];records[kind]+=1
  if kind=="F":paint[(int(row[1]),int(row[2]))]=float(row[4])
  elif kind=="S":shotlog[(int(row[1]),int(row[2]))]=(int(row[3]),float(row[4]),float(row[5]))
  elif kind=="A":actions.append(dict(trial=int(row[1]),shot=int(row[2]),tick=int(row[3]),handler=float(row[4]),paint=float(row[5])))
assert len(trials)==len(truth)==records["B"]==576 and records["E"]==0
assert len(paint)==576*65 and len(shotlog)==12384 and len(actions)==2427
actionsByTrialShot={}
for a in actions:actionsByTrialShot.setdefault((a["trial"],a["shot"]),[]).append(a)
def pixelCue(rgb):
    region=rgb[13:22,12:28].astype(np.int16)
    return bool((((region[:,:,1]>135)&((region[:,:,1]-region[:,:,0])>48))).sum()>=3)
events=[];pixelChecks=0;blackFrames=0;dropFrames=0;late=0
for i,(meta,trial) in enumerate(zip(truth,trials)):
    assert i==meta["trial"]==trial["trial"] and meta["arm"]==trial["arm"]
    assert all(abs(paint[(i,t)]-trial["paints"][t])<1e-5 for t in range(65))
    for s in trial["samples"]:
        tick=int(s["tick"]);shot=int(s["shot"]);frame=shotlog[(i,shot)]
        assert frame[0]==tick and abs(frame[1]-s["cap"])<1e-5 and abs(frame[2]-s["done"])<1e-5
        late+=int(tick!=s["target"]);raw=base64.b64decode(s["raw"],validate=True) if s["raw"]!="-" else b""
        mask=meta["maskOnset"]<=tick<meta["maskOnset"]+meta["maskDuration"]
        if meta["condition"]=="dropout" and mask:assert not raw;dropFrames+=1
        if raw:
            rgb=np.asarray(Image.frombytes("RGBA",(48,32),raw,"raw","BGRA").convert("RGB"))
            assert pixelCue(rgb)==s["lamp"],(i,shot);pixelChecks+=1
            if meta["condition"]=="blackout" and mask:
                assert len(np.unique(rgb.reshape(-1,3),axis=0))<=3 and not pixelCue(rgb);blackFrames+=1
    for start,end in meta["events"]:
        start=int(start);end=int(end);onset=paint[(i,start)];finish=paint[(i,end)];valid=[];green=[];candidates=[]
        for s in trial["samples"]:
            tick=int(s["tick"])
            if not start<=tick<end or s["raw"]=="-":continue
            mask=meta["maskOnset"]<=tick<meta["maskOnset"]+meta["maskDuration"]
            if mask and meta["condition"] in ("blackout","dropout"):continue
            valid.append(s);raw=base64.b64decode(s["raw"],validate=True);rgb=np.asarray(Image.frombytes("RGBA",(48,32),raw,"raw","BGRA").convert("RGB"))
            if pixelCue(rgb):
                green.append(s)
                if s["ack"] is not None and onset<=paint[(i,tick)]<=s["cap"]<=s["ack"]["handler"]<finish:candidates.append(s)
        hit=min(candidates,key=lambda s:s["ack"]["handler"]) if candidates else None
        events.append(dict(trial=i,arm=trial["arm"],group=meta["group"],condition=meta["condition"],start=start,end=end,onset=onset,finish=finish,
            validFrameOpportunity=bool(valid),greenCueObserved=bool(green),greenFrames=len(green),hit=hit is not None,latency=hit["ack"]["handler"]-onset if hit else None,
            cost=(hit["ack"]["handler"]-onset) if hit else 300.,sampleShot=hit["shot"] if hit else None))
expected=sum(len(rs) for rs in saved["events"].values());assert len(events)==expected==3432
for arm,result in saved["arms"].items():
    rows=[x for x in events if x["arm"]==arm];hit=[x for x in rows if x["hit"]];cost=np.mean([x["cost"] for x in rows]);
    assert len(hit)==result["hits"] and abs(cost-result["costMs"])<1e-7,(arm,len(hit),result["hits"],cost,result["costMs"])
    print(arm,"events",len(rows),"hits",len(hit),"valid-frame misses",sum(x["validFrameOpportunity"] and not x["hit"] for x in rows),
        "green-cue misses",sum(x["greenCueObserved"] and not x["hit"] for x in rows),
        "hitBy50",sum(x["latency"]<=50 for x in hit),"latencyP50/P95",(np.percentile([x["latency"] for x in hit],[50,95]).round(2).tolist() if hit else None),
        "meanCost",round(float(cost),3))
summary={}
for arm in saved["arms"]:
    rows=[x for x in events if x["arm"]==arm];hit=[x for x in rows if x["hit"]];summary[arm]=dict(n=len(rows),hits=len(hit),misses=len(rows)-len(hit),meanCost=float(np.mean([x["cost"] for x in rows])),
        opportunity=int(sum(x["validFrameOpportunity"] for x in rows)),greenOpportunity=int(sum(x["greenCueObserved"] for x in rows)),
        missDespiteValidFrame=int(sum(x["validFrameOpportunity"] and not x["hit"] for x in rows)),missDespiteGreen=int(sum(x["greenCueObserved"] and not x["hit"] for x in rows)),
        falseOutside=int(sum(1 for a in actions if trials[a["trial"]]["arm"]==arm and not any(a["trial"]==x["trial"] and x["onset"]<=a["handler"]<x["finish"] for x in rows))),
        latencyP50=float(np.percentile([x["latency"] for x in hit],50)) if hit else None,latencyP95=float(np.percentile([x["latency"] for x in hit],95)) if hit else None)
out=dict(events=len(events),trials=len(trials),winFrames=len(paint),samples=len(shotlog),rawPixelsChecked=pixelChecks,blackPaneFrames=blackFrames,dropoutUnavailableSamples=dropFrames,lateTicks=late,uiLogRecords=records,arm=summary)
(R/"online-raw-audit.json").write_text(json.dumps(out,indent=2),encoding="utf-8");print("INDEPENDENT QPC/PIXEL REPLAY PASS",json.dumps(out,indent=1))