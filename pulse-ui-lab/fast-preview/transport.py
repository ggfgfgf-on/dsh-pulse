"""Request/reply latency for identical images, with bounded pipe or one owned shared slot."""
from pathlib import Path
import time,sys,json,random,base64,struct,gzip,hashlib,subprocess,statistics
from multiprocessing import shared_memory
base=Path(__file__).resolve().parent;visual=base.parents[1]/"dsh-pulse/visual"
sys.path.insert(0,str(visual))
clock=time.perf_counter_ns
def send(pipe,data):
    pipe.write(struct.pack("<I",len(data)));pipe.write(data);pipe.flush()
def recv(pipe):
    n=struct.unpack("<I",pipe.read(4))[0]
    if n>1300000:raise ValueError("oversize")
    data=pipe.read(n);assert len(data)==n;return data
def worker():
    from find_targets import Finder,cv2,np
    cv2.ocl.setUseOpenCL(False)
    inp,out=sys.stdin.buffer,sys.stdout.buffer;send(out,b"ready")
    while True:
        cfg=json.loads(recv(inp));mode=cfg["mode"]
        if mode=="close":break
        mem=shared_memory.SharedMemory(name=cfg["slot"]) if mode=="shared" else None
        try:
            tracker=Finder(cfg["terms"]);send(out,b"begin")
            for i in range(cfg["count"]):
                packet=recv(inp);timecode=struct.unpack_from("<d",packet)[0];body=memoryview(packet)[8:]
                if mode=="jpeg":frame=cv2.imdecode(np.frombuffer(base64.b64decode(body,validate=True),np.uint8),cv2.IMREAD_COLOR)
                elif mode=="binary":frame=cv2.imdecode(np.frombuffer(body,np.uint8),cv2.IMREAD_COLOR)
                else:frame=np.ndarray((288,480,3),np.uint8,buffer=mem.buf if mem else body)
                decision=tracker.step(frame,timecode);del frame;decision.pop("memory",None)
                send(out,json.dumps(decision,separators=(",",":"),sort_keys=True).encode())
            del tracker,body,packet,decision
        finally:
            if mem:mem.close()
def read(name):return json.loads((base/name).read_bytes())
def run():
    import cv2,numpy as np
    cv2.setNumThreads(1);cv2.ocl.setUseOpenCL(False)
    cfg=read("plan.json");rounds=cfg["bootstrap"];source=base.parent/"visual-discovery"
    files=json.loads((source/"final-capture.json").read_bytes());runs=[];primary={}
    red=dict(color="red",shape="circle");blue=dict(color="blue",shape="square");green=dict(color="green",shape="circle")
    for file in files:
        k=file["index"]
        if k not in (0,1,2):continue
        data=(source/file["file"]).read_bytes();assert hashlib.sha256(data).hexdigest()==file["hash"]
        row=json.loads(gzip.decompress(data))["record"][0];pages=[]
        for f in row["frames"]:
            jpeg=base64.b64decode(f["jpeg"]);pix=cv2.imdecode(np.frombuffer(jpeg,np.uint8),1)
            pages.append((struct.pack("<d",f["acquired"]-row["origin"]),jpeg,pix.tobytes()))
        runs.append(([ [red,blue,green],[blue,red],[red,green] ][k],pages))
    modes=["jpeg","binary","raw","shared"];trials=[];starts=[];checks=[];cold=[]
    mem=shared_memory.SharedMemory(create=True,size=480*288*3)
    try:
        for trial in range(rounds):
            start=clock();p=subprocess.Popen([sys.executable,"-I","-u","-B",__file__,"child"],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
            try:
                assert recv(p.stdout)==b"ready";starts.append((clock()-start)/1e6)
                random.Random(260800+trial).shuffle(modes)
                for mode in modes:
                    bytes_sent=0;calls=[];init=[];digest=hashlib.sha256()
                    for terms,pages in runs:
                        stamp=clock();send(p.stdin,json.dumps(dict(mode=mode,count=len(pages),terms=terms,slot=mem.name if mode=="shared" else None)).encode());assert recv(p.stdout)==b"begin"
                        for j,(at,jpeg,raw) in enumerate(pages):
                            t=clock()
                            if mode=="shared":mem.buf[:]=raw;packet=at
                            else:packet=at+({"binary":jpeg,"raw":raw}.get(mode) or base64.b64encode(jpeg))
                            send(p.stdin,packet);reply=recv(p.stdout);end=clock()
                            calls.append((end-t)/1e6);bytes_sent+=len(packet)+4;digest.update(reply)
                            if not j:
                                init.append((end-stamp)/1e6)
                                if mode==modes[0] and terms==runs[0][0]:cold.append((end-start)/1e6)
                    checks.append(digest.hexdigest());trials.append(dict(round=trial,mode=mode,frames=len(calls),pipe=bytes_sent,first=init,values=calls))
                send(p.stdin,b'{"mode":"close"}');assert p.wait(timeout=5)==0
            finally:
                if p.poll() is None:p.kill();p.wait(timeout=4)
                p.stdin.close();p.stdout.close()
    finally:mem.close();mem.unlink()
    assert len(set(checks))==1
    def pct(a):return np.percentile(a,[50,95,100]).round(5).tolist()
    for mode in modes:
        rows=[t for t in trials if t["mode"]==mode]
        primary[mode]=dict(bytes=round(rows[0]["pipe"]/rows[0]["frames"],1),cost=pct([x for r in rows for x in r["values"]]),first=pct([x for r in rows for x in r["first"]]),n=sum(r["frames"] for r in rows))
    doc=dict(cold=pct(cold),launch=pct(starts),summary=primary,digest=checks[0],rounds=rounds,coldFirst=cold,starts=starts,trials=trials)
    print(doc["cold"],doc["launch"],primary,len(set(checks)))
    if "record" in sys.argv:
        with (base/"transport.json").open("x") as f:json.dump(doc,f,indent=1,allow_nan=False)
if __name__=="__main__":
    if "child" in sys.argv:worker()
    else:run()
