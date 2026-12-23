from pathlib import Path
import sys,json,hashlib
root=Path(__file__).resolve().parent;sys.path.insert(0,str(root))
from project import load,save,pins,readtrial,digest
from audit_vision import check,combine
def verify():
    meta=load("feedback-capture");pins(meta["hashes"]);rows=[]
    p=load("pixels-feedback");g=load("verdicts-feedback")
    for i,(ref,seq,grade) in enumerate(zip(meta["pairs"],p,g,strict=True)):
        raw=readtrial(ref);assert raw["index"]==i and raw["seed"]==52901 and raw["mode"]==ref["mode"]==seq["mode"]==grade["mode"]
        row=check(raw,seq["frames"],grade["frames"],"feedback")
        assert "同窗记录相符 %d 帧。"%row["counts"]["matched"] in raw["last"]["text"]
        if i in (6,7,9,11):assert "可补充该外观" not in raw["stats"] and not raw["final"]["scene"]["advice"]
        if i==8:assert raw["final"]["status"]=="inactive"
        rows.append(row)
    out=combine(rows);assert out["n"]==12 and out["counts"]["wrong"]==0 and out["counts"]["alarms"]==1 and out["counts"]["changed"]==4
    old=load("pipe");new=load("pipe-release")
    for a,b in zip(old,new,strict=True):
        assert {k:v for k,v in a.items() if k!="packets"}=={k:v for k,v in b.items() if k!="packets"}
    assert len(new)==12
    out["pipeTrials"]=len(new);out["receipts"]=len(rows)
    originals=load("captured-sources");kit=load("package-info")["hashes"]
    for path,oldCode in originals.items():
        data=(root/path).read_bytes();assert kit[path.split("dsh-pulse-github/")[1]]==digest(data)!=digest(oldCode.encode("utf8"))
        if path.endswith("/acoustics.js"):assert data==oldCode.replace("degrees:round(-Math.asin(best.shift/max)*180/Math.PI)","degrees:best.shift===0?0:round(-Math.asin(best.shift/max)*180/Math.PI)",1).encode("utf8")
    save("feedback-audit",out);print(out)
if __name__=="__main__":verify()
