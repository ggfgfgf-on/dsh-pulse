"""Verify identical decisions with the actual capture editions. No live window or input."""
from pathlib import Path
import gzip,json,hashlib,subprocess,sys,tempfile
base=Path(__file__).resolve().parent
def load(name):return json.loads((base/(name+".json")).read_bytes())
def sha(raw):return hashlib.sha256(raw).hexdigest()
plan=load("plan");snap=load("capture-version");ocr={r["file"]:r for r in load("ocr")}
queries=subprocess.check_output(["node","--input-type=module","-e",'import {parseFind} from "../../dsh-pulse/authoring/find.js";import {readFileSync} from "node:fs";const p=JSON.parse(readFileSync("plan.json"));console.log(JSON.stringify(p.cases.map(([k,s])=>parseFind("follow find "+s).terms)))'],cwd=base,timeout=8)
descriptors=json.loads(queries);counts={}
with tempfile.TemporaryDirectory(prefix="pulse25-restore-") as tmp:
    for group in ("first","second","echo","final"):
        final=group=="final";lock="final-lock" if final else "live-lock";registry=load(lock)
        for name in ("find_targets.py","live_follow.py","fluid_patch.py"):
            source="../../dsh-pulse/visual/"+name
            raw=("\n".join(snap[source])+"\n").encode() if not final and source in snap else (base/source).read_bytes()
            if source in registry:assert sha(raw)==registry[source]
            (Path(tmp)/name).write_bytes(raw)
        feedback=checked=stop=0
        for item in load(group+"-capture"):
            file=item["file"];packet=(base/file).read_bytes();assert sha(packet)==item["hash"]
            data=json.loads(gzip.decompress(packet));i=data["index"];memory=None
            terms=descriptors[i] if i<12 else descriptors[11] if i==16 else descriptors[6]
            for z in data["record"]:
                args=dict(queries=[{"glyph":True} if "text" in q else q for q in terms],previous=memory)
                inputs=[args];original=z["frames"][0];decisions={q["ordinal"]:q for q in z["out"]}
                matches=ocr[file]["used"] if file in ocr else None
                if matches is not None and len(matches)!=1:
                    assert not decisions and z["last"][0] in ("textTwin","missing","textMissing");stop+=1;continue
                for f in z["frames"]:
                    if matches is not None and f["ordinal"]<min(decisions):continue
                    frame=dict(at=f["acquired"]-z["origin"],**{k:f[k] for k in ("width","height","jpeg")})
                    if matches and len(inputs)==1:frame["seed"]={**{k:original[k] for k in ("width","height","jpeg")},"hit":matches[0]}
                    inputs.append(frame)
                raw="".join(json.dumps(d,separators=(",",":"))+"\n" for d in inputs).encode()
                out=subprocess.check_output([sys.executable,"-I","-B",str(Path(tmp)/"find_targets.py")],input=raw,timeout=12).splitlines()
                assert out[0]==b"ready"
                records=[json.loads(r) for r in out[1:]];assert records
                if not memory:memory=records[0].get("memory")
                if records[-1]["status"]=="stopped":
                    assert records.pop()["reason"]==z["last"][0];stop+=1
                assert len(records)==len(decisions),(file,len(records),len(decisions))
                for captured,replay in zip(decisions.values(),records):
                    assert captured["targets"]==replay["targets"],(file,captured["ordinal"])
                    feedback+=1;checked+=len(replay["targets"])
        counts[group]=dict(feedback=feedback,numbered=checked,refusals=stop);print(group,counts[group],flush=True)
if (base/"replay.json").exists():assert counts==load("replay")
else:
    with (base/"replay.json").open("x") as f:json.dump(counts,f,indent=1)
