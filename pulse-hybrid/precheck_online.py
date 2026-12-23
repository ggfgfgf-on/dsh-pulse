"""Post-pilot integrity gate. No tuning or model promotion occurs here."""
from pathlib import Path
import gzip,json,base64,hashlib
from collections import Counter
import numpy as np
from stream import setup, parity, P, sha, LOCK
from freeze_sources import verify,CORE
def main():
    folder=Path(P["pilotFolder"]);lock=verify(folder);assert lock["pilot"]
    dispatch=[x.split() for x in (folder/"dispatch.txt").read_text().splitlines()]
    assert all(len(x)==2 and x[0] in P["arms"] and int(x[1]) in P["seeds"] for x in dispatch)
    labels=[json.loads(s) for s in (folder/"scenarios.jsonl").read_text(encoding="utf-8").splitlines()]
    with gzip.open(folder/"camera.jsonl.gz","rt",encoding="ascii") as inp:trials=[json.loads(line) for line in inp]
    assert len(trials)==len(labels)==len(dispatch)==P["smokeGroups"]*len(P["arms"])*len(P["conditions"])
    blackout=dropout=lit=ackCount=hybridCount=0;armCount=Counter();visible=Counter();delayed=0;maxLate=0;hybridDelta=0
    for t,meta,assignment in zip(trials,labels,dispatch):
        assert t["trial"]==meta["trial"] and t["arm"]==assignment[0] and int(assignment[1])==meta["modelSeed"]==t["modelSeed"]
        samples=t["samples"];armCount[t["arm"]]+=1;assert len(samples)==(64 if t["arm"]=="dense" else P["obs"])
        path=np.asarray([x["target"] for x in samples]);assert path[0]==0 and path[-1]==63
        if t["arm"]=="dense":assert np.all(np.diff(path)==1)
        elif t["arm"]=="uniform-cadence":assert np.array_equal(path,np.rint(np.linspace(0,63,13)))
        else:assert np.all((np.diff(path)>=2)&(np.diff(path)<=8))
        assert len(t["paints"])==65 and np.all(np.diff(t["paints"])>=0)
        for idx,o in enumerate(samples):
            tick=o["tick"];target=o["target"];valid=o["raw"]!="-";inside=meta["maskOnset"]<=tick<meta["maskOnset"]+meta["maskDuration"]
            assert o["shot"]==idx and target<=tick<=64 and o["request"]<=o["cap"]<=o["done"]<=o["arrival"]<=o["decoded"]<=o["computed"]<=o["decision"]
            assert valid == (tick<64 and not (meta["condition"]=="dropout" and inside))
            expected_lamp=any(a<=tick<b for a,b in meta["events"]) and not (inside and meta["condition"] in ("blackout","dropout"))
            assert expected_lamp==o["lamp"],(t["trial"],tick)
            if tick!=target:delayed+=1;maxLate=max(maxLate,tick-target)
            if meta["condition"]=="dropout" and inside:assert not valid;dropout+=1
            if valid:
                buf=base64.b64decode(o["raw"],validate=True);assert len(buf)==48*32*4
                rgb=np.frombuffer(buf,np.uint8).reshape(32,48,4)[:,:,2::-1].copy();region=rgb[13:22,12:28].astype(np.int16);lamp=bool(np.count_nonzero((region[:,:,1]>135)&((region[:,:,1]-region[:,:,0])>48))>=3)
                assert lamp==o["lamp"]
                if meta["condition"]=="blackout" and inside:
                    assert len(np.unique(rgb.reshape(-1,3),axis=0))<=3 and not lamp,(t["trial"],tick);blackout+=1
                if lamp:lit+=1
            if o["ack"] is not None:
                ackCount+=1;ack=o["ack"];assert ack["sampleShot"]==idx and o["lamp"] and o["decision"]<=ack["handler"]<=ack["paint"]<=ack["returned"]
            if t["arm"]=="hybrid":
                hybridCount+=1;pred=o["prediction"];assert np.isfinite(pred["phase"]) and np.isfinite(pred["rate"]) and 0<=pred["risk"]<=1
                if not pred["evidence"]:assert pred["gain"]==[0.,0.]
    assert blackout>0 and dropout>0 and lit>0 and ackCount>0 and hybridCount>0
    modelCheck=parity(setup());assert modelCheck["maxAbsoluteDelta"]<.0001
    from analyze_online import analyze
    report=analyze(folder)
    assert report["trials"]==len(trials) and report["receipts"]==ackCount
    proof=dict(ok=True,pilotLock=sha(folder/"lock.json"),code={f:sha(f) for f in CORE},trials=len(trials),arms=dict(armCount),blackoutFrames=blackout,dropoutFrames=dropout,visibleCueFrames=lit,acknowledgements=ackCount,hybridSamples=hybridCount,lateCaptureTicks=delayed,maxTickLag=maxLate,parity=modelCheck)
    (folder/"precheck.json").write_text(json.dumps(proof,indent=2),encoding="utf-8");print(json.dumps(proof,indent=2),flush=True)
if __name__=="__main__":main()
