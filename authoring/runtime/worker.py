"""Local, bounded streaming worker. Standard input: a single observed sample at a time."""
import base64, ctypes, json, math, os, sys, time
from pathlib import Path

def send(**packet):
    print(json.dumps(packet,allow_nan=False,separators=(",",":")),flush=True)

# Defining a ctypes structure per sample creates cyclic type metadata. Keep one layout.
if os.name=="nt":
    class Counters(ctypes.Structure):
        _fields_=[("size",ctypes.c_uint32),("faults",ctypes.c_uint32)]+[("m"+str(i),ctypes.c_size_t) for i in range(8)]

def rss_mib():
    if os.name!="nt":
        import resource
        return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss/(1024**2 if sys.platform=="darwin" else 1024),1)
    stats=Counters();stats.size=ctypes.sizeof(stats)
    if not ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.c_void_p(-1),ctypes.byref(stats),stats.size):
        raise RuntimeError("working set unavailable")
    return round(stats.m1/1024**2,1)

def process():
    if len(sys.argv)!=4 or not sys.flags.isolated or not sys.dont_write_bytecode or not __debug__:return 2
    pack=Path(sys.argv[1]).resolve();route=sys.argv[2];device=sys.argv[3]
    stage=Path.cwd().resolve()
    if not stage.name.startswith("pulse-runtime-") or any(stage.iterdir()):return 2
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    try:
        from engine import Unavailable,torch,np,require
        from automatic import AUTO,sampling_model
    except ImportError:
        send(type="failed",reason="dependencies");return 3
    torch.set_num_threads(1);torch.set_num_interop_threads(1)
    def budget():
        rss=rss_mib();gpu=round(torch.cuda.memory_reserved()/1024**2,1) if device=="cuda" else 0
        require(0<rss<=1536 and 0<=gpu<=256,"resources")
        return {"rss":rss,"gpu":gpu}
    try:
        with sampling_model(pack,route,stage,device) as model:
            # Warm up convolutions, recurrent layers and first allocations, then discard all synthetic state.
            if route in AUTO:model.warm()
            else:
                for i in range(12):
                    model.step(i*80,3,grid=np.linspace(.1,.9,16),rgb=np.full((32,48,3),i,np.uint8))
            model.reset();last=0
            send(type="ready",route=route,device=device,**budget())
            while True:
                line=sys.stdin.buffer.readline(8193)
                if not line:break
                require(len(line)<=8192 and line.endswith(b"\n"))
                packet=json.loads(line)
                if packet=={"reset":True}:model.reset();continue
                key="rgb" if model.pixels else "grid"
                require(type(packet) is dict and set(packet)=={"id","at","work",key})
                ticket=packet["id"];require(type(ticket) is int and last<ticket<=2**53-1);last=ticket
                require(all(type(packet[k]) in (int,float) and math.isfinite(packet[k]) for k in ("at","work")))
                start=time.perf_counter_ns()
                if model.pixels:
                    b=packet[key];require(type(b) is str and len(b)==6144)
                    image=np.frombuffer(base64.b64decode(b,validate=True),dtype=np.uint8).copy().reshape(32,48,3)
                    response=model.step(packet["at"],packet["work"],rgb=image);del b,image
                else:
                    grid=packet[key];require(type(grid) is list and len(grid)==16 and all(type(x) in (int,float) for x in grid))
                    response=model.step(packet["at"],packet["work"],grid=grid);del grid
                del line,packet
                duration=round((time.perf_counter_ns()-start)/1e6,4)
                if route in AUTO:model.report_cost(duration)
                send(type="result",id=ticket,**response,ms=duration,**budget())
    except Unavailable as e:
        send(type="failed",reason=str(e));return 4
    except (MemoryError,torch.cuda.OutOfMemoryError):
        send(type="failed",reason="resources");return 5
    return 0

if __name__=="__main__":
    try:code=process()
    except Exception:
        send(type="failed",reason="engine");code=6
    sys.exit(code)
