"""Launch an explicit GGUF on loopback for one local experiment, no cloud calls."""
import contextlib, hashlib, json, os, secrets, socket, subprocess, tempfile, sys,time, http.client
from pathlib import Path
ROOT=Path(__file__).resolve().parent
cfg=json.loads((ROOT/"sources.json").read_text(encoding="utf-8-sig"))
def hashfile(p):
    with open(p,"rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def ms():return time.perf_counter_ns()/1000000
@contextlib.contextmanager
def serving(tmp):
    model=Path(os.environ.get("PULSE_QWEN",ROOT.parent/"pulse-sync"/"qwen.gguf"));binary=Path(os.environ.get("PULSE_LLAMA",ROOT.parent/"llama-cpp"/"llama-server.exe"))
    assert hashfile(model)==cfg["model"]["sha256"]
    with socket.socket() as r:r.bind(("127.0.0.1",0));port=r.getsockname()[1]
    key=secrets.token_hex(24);auth=Path(tmp)/"secret";auth.write_text(key+"\n",encoding="ascii")
    command=[str(binary),"-m",str(model),"--host","127.0.0.1","--port",str(port),"--api-key-file",str(auth),"--offline","--no-slots","--no-ui","--no-mmproj","-c","4096","-np","4","-t","4","-ngl","99"]
    with (Path(tmp)/"srv.log").open("wb") as log:
        proc=subprocess.Popen(command,stdin=subprocess.DEVNULL,stdout=log,stderr=log,cwd=str(binary.parent))
        try:
            for _ in range(150):
                if proc.poll() is not None:raise RuntimeError((Path(tmp)/"srv.log").read_text(errors="ignore").replace(key,"***")[-1200:])
                try:
                    c=http.client.HTTPConnection("127.0.0.1",port,timeout=1);c.request("GET","/health",headers={"Authorization":"Bearer "+key});resp=c.getresponse();resp.read();c.close()
                    if resp.status==200:break
                except OSError:pass
                time.sleep(.18)
            else:raise TimeoutError("local server start")
            yield port,key
        finally:
            if proc.poll() is None:
                proc.terminate()
                try:proc.wait(4)
                except subprocess.TimeoutExpired:proc.kill();proc.wait(4)
def stream(route,digit,verb,serial,onstart=lambda:None,onend=lambda:None,onaction=lambda:None):
    port,key=route
    # Digit is a known test annotation, no ASR; the server receives only a synthetic text task.
    text=f"For demo {serial}, output one plain command for control {digit} and a short status. Start with {verb}."
    body=dict(prompt=text,max_tokens=16,n_predict=16,temperature=0,seed=10000+serial,stream=True,cache_prompt=False,
        grammar='root ::= ("press" | "scroll" | "refresh" | "focus") " " [0-9] " ready" " for" " next" " frame"')
    con=http.client.HTTPConnection("127.0.0.1",port,timeout=4)
    chunks=[];done=False;action=None
    try:
        start=ms();con.request("POST","/completion",json.dumps(body),{"Content-Type":"application/json","Authorization":"Bearer "+key})
        res=con.getresponse()
        if res.status!=200:raise ValueError((res.status,res.read(350)))
        for data in res:
            at=ms()
            if not data.startswith(b"data:"):continue
            line=data[5:].strip()
            if line==b"[DONE]":done=True;break
            obj=json.loads(line);s=obj.get("content","")
            if s:
                if not chunks:onstart()
                chunks.append([at,s])
                if action is None and __import__("re").search(r"^(press|focus|scroll|refresh) [0-9]", "".join(v for _,v in chunks)):
                    action=at;onaction()
            if obj.get("stop"):done=True;break
        if not chunks or not done or action is None:raise RuntimeError("no completion")
        end=ms();onend();return dict(start=start,end=end,chunks=chunks,action=action)
    finally:con.close()
if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="ps-smoke-") as tmp,serving(tmp) as route:
        for i in range(4):
            x=stream(route,i,"press",i);print(round(x["end"]-x["start"],1),[(round(t-x["start"],1),s) for t,s in x["chunks"]],flush=True)
