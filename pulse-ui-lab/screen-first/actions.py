"""Only exercise the isolated canvas, no external window or control arguments."""
import time,sys,json,os,gzip,hashlib,tempfile,subprocess,base64,collections
from pathlib import Path
import cv2,numpy as np
base=Path(__file__).resolve().parent;sys.path.insert(0,str(base.parents[1]/"dsh-pulse/visual"))
from pixel_follow import PixelFollow
from live_follow import decode
cfg=json.loads((base/"plan.json").read_bytes())["control"]
compiler=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
def message(proc,op,**args):
    proc.stdin.write(json.dumps(dict(op=op,**args))+"\n");proc.stdin.flush()
    data=proc.stdout.readline();assert data,"fixture closed";return json.loads(data)
def bitmap(r):return cv2.imdecode(np.frombuffer(base64.b64decode(r["frame"],validate=True),np.uint8),cv2.IMREAD_COLOR)
def center(box):return np.asarray([(box[0]+box[2])*.24,(box[1]+box[3])*.144])
def status(img):return bool(np.mean(img[255:266,451:462,1])>238 and np.mean(img[255:266,451:462,0])<18)

def run(proc,item,kind,number):
    key=str(item["seed"])+"-"+str(number);frames=item["packets"];marks=item["reference"]["marks"];origin=item["origin"]
    initial=message(proc,"start",jpeg=frames[0]["jpeg"]);token=initial["instance"]
    tracker=PixelFollow(item["region"]);history=[];mark=None;pred=None;estimate=None
    goal=next((s["ordinal"] for s in item["decisions"] if s["status"]=="candidate"),None) if kind=="after-gap" else 8+number%6
    assert goal is not None
    for sample in frames[:goal]:
        t=sample["acquired"]-origin
        if sample["ordinal"]==goal:
            if len(history)>=2:
                a,b=history[-2:];pred=b[1]+(b[1]-a[1])*(t-b[0])/(b[0]-a[0])
            mark=next((r for r in reversed(marks) if r["at"]<=sample["ready"]-origin),marks[0])
            # Truth is private to the application; the estimator sees only the rendered bitmap.
            requestStart=time.monotonic_ns()
            shown=message(proc,"show",jpeg=sample["jpeg"],**{k:mark[k] for k in ["x","y","w","h"]})
            pixels=bitmap(shown);assert not status(pixels)
            assert np.max(cv2.absdiff(pixels,decode(sample)))<=6,"client crop or colour mismatch"
            out=tracker.step(pixels,t)
        else:out=tracker.step(decode(sample),t)
        if out["region"]:history.append((t,center(out["region"])))
    latest=history[-1][1] if out["region"] else None
    if pred is not None and latest is not None:estimate=round(float(np.linalg.norm(latest-pred)),3)
    guard=message(proc,"fault",kind=kind);issued=0;intent="record-"+key;ack=None
    age=(time.monotonic_ns()-requestStart)/1e6+(200 if kind=="expired" else 0)
    if guard["revoked"]:state="stopped"
    elif guard["instance"]!=token or guard["version"]!=shown["version"]:state="changed"
    elif age>=120:state="stale"
    elif out["status"]!="following" or out["segment"]!=1:state="reselect"
    elif latest is None or pred is None or estimate>9:state="uncertain"
    else:
        issued=1;ack=message(proc,"mark",intent=intent,instance=token,version=shown["version"],x=round(latest[0]),y=round(latest[1]))["status"]
        state="pending"
    actual=message(proc,"read");after=status(bitmap(actual))
    assert actual["inputs"]==actual["controls"]==0 and actual["marks"]==actual["count"]==issued and after==bool(issued)
    if issued and actual["receipt"]==intent and actual["version"]==shown["version"]+1 and actual["instance"]==token and after:state="verified"
    if kind in ("duplicate","missing","lost-ack"):
        # A retry request only re-reads the independent journal, including for an unresolved change.
        again=message(proc,"read");assert again["receipt"]==actual["receipt"] and again["count"]==1
    assert state=={"normal":"verified","lost-ack":"verified","duplicate":"verified","missing":"pending",
        "changed":"changed","wrong-frame":"changed","expired":"stale","stop":"stopped","after-gap":"reselect"}[kind],(key,kind,state,estimate)
    return dict(kind=kind,index=number,seed=item["seed"],segment=out["segment"],issued=issued,state=state,ack=ack,
        forecastError=estimate,readBack=after,receipt=bool(actual["receipt"]),inputs=actual["inputs"])

cases=[]
for group in ("first","second"):
    for ref in json.loads((base/(group+"-capture.json")).read_bytes()):
        raw=(base/ref["file"]).read_bytes();assert hashlib.sha256(raw).hexdigest()==ref["hash"]
        if ref["scene"] in ["hide","repeat","move","resize"]:cases.append(json.loads(gzip.decompress(raw)))
with tempfile.TemporaryDirectory(prefix="pulse24-actions-") as folder:
    exe=Path(folder)/"SelfOnly.exe"
    subprocess.run([str(compiler),"/nologo","/platform:x64","/codepage:65001","/r:System.Web.Extensions.dll","/r:System.Drawing.dll",
         "/r:System.Windows.Forms.dll","/out:"+str(exe),str(base/"TestCanvas.cs")],cwd=folder,check=True,timeout=15)
    with subprocess.Popen([str(exe)],cwd=folder,stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,encoding="ascii",bufsize=1) as proc:
        try:
            records=[]
            for kind in cfg["scenarios"]:
                pool=[r for r in cases if r["scene"] in (["hide","repeat"] if kind=="after-gap" else ["move","resize"])]
                for k in range(cfg["groups"]):records.append(run(proc,pool[k%len(pool)],kind,k))
        finally:
            if proc.poll() is None:
                proc.stdin.write("quit\n");proc.stdin.flush()
                try:proc.wait(timeout=5)
                except subprocess.TimeoutExpired:proc.kill();proc.wait()
        assert proc.returncode==0
out=dict(summary=dict(n=len(records),writes=sum(r["issued"] for r in records),states=collections.Counter(r["state"] for r in records),
         duplicate=0,wrong=0,mouseOrKeyboard=sum(r["inputs"] for r in records)),rows=records)
print(out["summary"]);dest=base/"actions.json"
if dest.exists():assert json.loads(dest.read_bytes())==out
else:
    with dest.open("x") as f:json.dump(out,f,indent=1,allow_nan=False)
