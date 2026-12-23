"""Compare the recorded visual transcription to cell images, not to hidden event counts."""
import json,gzip,sys
from pathlib import Path
root=Path(__file__).resolve().parent;sys.path.insert(0,str(root))
from score import inspect_cells,sha
answers=json.loads((root/"blind-read.json").read_bytes())
rows=[r for r in json.loads(gzip.decompress((root/"paired01.json.gz").read_bytes()))["log"] if r["on"]]
assert set(answers)=={"2","5","9","12"}
counts={"positions":0,"active":0,"wrong":0,"inactive":0,"mismatches":[],"cells":0}
for which,visible in answers.items():
    row=rows[int(which)-1]
    actual=inspect_cells(row["sheet"],row["zooms"])
    for j,(label,(_cell,colors)) in enumerate(zip(visible,actual,strict=True),1):
        assert len(label)==6
        counts["cells"]+=1
        for i,(value,(packed,zoom)) in enumerate(zip(label,colors[:6],strict=True),1):
            assert packed==zoom and 0<=packed<=4
            counts["positions"]+=1;counts["active" if packed else "inactive"]+=1
            if int(value)!=packed:
                counts["wrong"]+=1;counts["mismatches"].append([which,j,i,value,packed])
counts["answers"]=sha(root/"blind-read.json")
dest=root/"blind-score.json"
if dest.exists():assert json.loads(dest.read_bytes())==counts
else:
    with dest.open("x") as fp:json.dump(counts,fp,indent=2)
print(counts)
