"""Independent raw-signal audit. Decode native captures directly, do not call score event builders."""
from pathlib import Path
import gzip,struct,base64,json,hashlib,numpy as np,torch
from PIL import Image
from controller import make_cases
P=json.loads(Path("protocol.json").read_text(encoding="utf-8"));T=64;MS=np.arange(64)*16
sha=lambda f:hashlib.sha256(Path(f).read_bytes()).hexdigest()
def raw_capture(path,layout=None):
    batches=[]
    with gzip.open(path,"rb") as src:
        def get(fmt):
            n=struct.calcsize("<"+fmt);b=src.read(n);assert len(b)==n;return struct.unpack("<"+fmt,b)
        groups=get("i")[0]
        for gid in range(groups):
            head=get("13i");_,mode,style,maskStart,pa,pb,change,pulse,phase0,l0,l1,l2,l3=head
            duration=[0,l1,l2,l3];frames=[];events=[]
            while True:
                tag=get("B")[0]
                if tag==0:break
                if tag==1:events.append([get("d")[0],1040.])
                elif tag==2:events[-1][1]=get("d")[0]
                else:
                    assert tag==3;start,done,phase,period=get("4d");buf=src.read(96*64*4);assert len(buf)==96*64*4
                    # OpenCV/Win32 Format32bppArgb is BGRA; convert to display RGB.
                    pix=np.asarray(Image.frombytes("RGBA",(96,64),buf,"raw","BGRA").convert("RGB"));frames.append((start,done,pix,phase,period))
            endtime=np.asarray([f[1] for f in frames]);assert np.all(np.diff(endtime)>0)
            views=[]
            for lane in range(4):
                row=lane//2*32;col=lane%2*48;hits=[]
                for tm in MS:
                    ix=np.searchsorted(endtime,tm,side="right")-1
                    if ix<0:hits.append(False);continue
                    start,done,pix,_,_=frames[ix];x=col+24;y=row+19;rr,gg,bb=map(int,pix[y,x])
                    hits.append((gg>135 and gg-rr>48) and (start>=maskStart or tm<maskStart))
                eventsOut=[]
                for start,end in events:
                    if start>1008:continue
                    vis=[]
                    for tick,tm in enumerate(MS):
                        ix=np.searchsorted(endtime,tm,side="right")-1
                        if ix<0:vis.append(False);continue
                        frameStart,_,pix,_,_=frames[ix];y=row+19;x=col+24;rr,gg,bb=map(int,pix[y,x])
                        detected=gg>135 and gg-rr>48
                        unavailable=(lane==3 or lane==2) and maskStart<=tm<maskStart+duration[lane]
                        vis.append(bool(detected and frameStart>=start and tm<end and not unavailable))
                    eventsOut.append((start,end,np.asarray(vis,bool)))
                views.append(dict(group=gid,mode=mode,style=style,lane=lane,kind=["clear","stripe","blackout","dropout"][lane],duration=duration[lane],events=eventsOut,frames=frames))
            # Matched cue timestamps must remain aligned across lanes; indicator loss is localized.
            for ix in range(4):
                assert [(a,b) for a,b,_ in views[ix]["events"]]==[(a,b) for a,b,_ in views[0]["events"]]
            batches.append(views)
    return batches

def check(split,path,archive):
    groups=raw_capture(path);npz=np.load(archive,allow_pickle=False);results=[];paths=0;scored=0;visibility=[]
    policyNames=sorted({k.rsplit("_",2)[0] for k in npz.files if k.endswith("_0_path")});expected=json.loads(Path(f"output/{split}.json").read_text())
    for policy in policyNames:
        curves=[]
        for seedIndex in range(3):
            p=npz[f"{policy}_{seedIndex}_path"].astype(np.int64);assert p.shape==(len(groups)*4,13) and (p[:,0]==0).all() and (p[:,-1]==63).all() and ((np.diff(p)>=2)&(np.diff(p)<=8)).all()
            delay=[];miss=[];rowIndex=0
            for g in groups:
                for view in g:
                    pathTicks=p[rowIndex];rowIndex+=1
                    for start,end,visible in view["events"]:
                        if start>1008:continue
                        found=next((tick*16-start for tick in pathTicks if visible[tick]),300.);delay.append(found);miss.append(found==300);scored+=1
            key=f"{policy}_{seedIndex}"
            assert np.allclose(delay,npz[f"{key}_cost"]) and np.array_equal(miss,npz[f"{key}_miss"]),(split,key,np.nanmax(np.abs(np.asarray(delay)-npz[f"{key}_cost"])))
            curves.append(float(np.mean(delay)));paths+=len(p)
        assert abs(np.mean(curves)-expected["summary"][policy]["all"]["cost"])<1e-6
        results.append(dict(policy=policy,seedCosts=curves,mean=float(np.mean(curves))))
    for g in groups:
        for lane in range(4):visibility.append(dict(group=g[lane]["group"],lane=g[lane]["kind"],events=sum(v.any() for _,_,v in g[lane]["events"])))
    return dict(split=split,rawGroups=len(groups),paths=paths,eventEvaluations=scored,visibility=visibility,policies=results,archive=sha(archive))

sourceTrain=torch.load("raw/test.pt",map_location="cpu",weights_only=False);sourceCache=np.load("cache/test-17.npz",allow_pickle=False)
assert len(sourceTrain)==P["testGroups"];assert sourceCache["sourceHash"].shape==()
rawEvents=sum(len(row["events"]) for row in sourceTrain);assert rawEvents>0
externalAudit=check("external","external.gz","output/external.npz")
baseCache=np.load("cache/test-17.npz",allow_pickle=False);cache={k:baseCache[k] for k in baseCache.files};testCases=make_cases(cache,"test")
with np.load("output/test.npz",allow_pickle=False) as npz:
    names=sorted({k.rsplit("_",2)[0] for k in npz.files if k.endswith("_0_path")});checked=0;eventsN=0
    for name in names:
        for seedIndex in range(3):
            path=npz[f"{name}_{seedIndex}_path"].astype(np.int64);delay=[];miss=[]
            assert path.shape==(len(testCases["group"]),13) and (path[:,0]==0).all() and (path[:,-1]==63).all()
            assert np.isin(np.diff(path,axis=1),P["gaps"]).all()
            if name=="uniform-cadence":assert (path==np.rint(np.linspace(0,63,13))).all()
            for i in range(len(path)):
                group=int(testCases["group"][i]);mech=int(testCases["mechanism"][i]);duration=int(testCases["duration"][i]);onset=int(testCases["onset"][i]);avail=testCases["available"][i].copy();
                if mech==2:avail&=~((np.arange(64)>=onset)&(np.arange(64)<onset+duration))
                for start,end in np.asarray(sourceTrain[group]["events"]):
                    if start>63:continue
                    truth=np.zeros(64,bool);truth[int(start):int(end)]=avail[int(start):int(end)];tickPath=path[i];value=next((tick*16-int(start)*16 for tick in tickPath if truth[tick]),300.);delay.append(value);miss.append(value==300);eventsN+=1
            key=f"{name}_{seedIndex}";assert np.allclose(delay,npz[f"{key}_cost"]) and np.array_equal(miss,npz[f"{key}_miss"]),(name,seedIndex);checked+=len(path)
expected_names = set(P["models"]) | {"uniform", "uniform-cadence", "prior08", "visual-holdover", "freeze"}
assert set(names) == {x["policy"] for x in externalAudit["policies"]} == expected_names
copies = len(expected_names) * len(P["seeds"])
grid = len(P["mechanisms"]) * len(P["durations"])
assert checked == len(sourceTrain) * grid * copies == len(testCases["group"]) * copies
assert eventsN == rawEvents * grid * copies
assert externalAudit["paths"] == P["externalGroups"] * 4 * copies
assert externalAudit["eventEvaluations"] == json.loads(Path("output/external.json").read_text())["events"] * copies
result={"testPaths":checked,"syntheticEvents":eventsN,"external":externalAudit};Path("output/audit_raw.json").write_text(json.dumps(result,indent=2,default=lambda x:int(x) if isinstance(x,np.integer) else float(x) if isinstance(x,np.floating) else x.tolist() if isinstance(x,np.ndarray) else x),encoding="utf8");print(json.dumps({"testPaths":checked,"syntheticEvents":eventsN,"externalPaths":externalAudit["paths"],"externalEvents":externalAudit["eventEvaluations"]}))
