"""Export one paired, synthetic static image for direct comparison. No new capture."""
import gzip
import hashlib
import sys
from pathlib import Path

import cv2
import numpy as np

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from score import BYTES,WIDTH,HEIGHT,load,rows,sha,require


def export(folder,output):
    info=load(folder/"manifest.json")
    for name,value in info["files"].items():
        require(sha(folder/name)==value,"missing or changed "+name)
    journal=rows(folder/"app.jsonl")
    with gzip.open(folder/"raw.gz","rb") as pixels:
        for index,trial in enumerate(rows(folder/"events.jsonl")):
            a=journal[index]
            source=(trial["stream"]["events"] if info["profile"]!="pw" else
                    [x for x in trial["readers"]["pw"] if x.get("digest")])
            for sample in source:
                raw=pixels.read(BYTES)
                if a["scene"]!="static" or sample["digest"]!=a["draws"][0]["digest"]:
                    continue
                require(hashlib.sha256(raw).hexdigest()==sample["digest"],"incorrect pixels")
                require(cv2.imwrite(str(output),np.frombuffer(raw,dtype=np.uint8).reshape(HEIGHT,WIDTH,4)),"write")
                return (a["epoch"],a["seed"],sample["digest"])
    raise ValueError("no static sample")


if __name__=="__main__":
    poll=Path(sys.argv[1])
    wake=Path(sys.argv[2])
    evidence=[export(path,wake/(name+".png")) for path,name in
              [(poll/"pw","pw"),(poll/"wgc","wgc"),(wake,"event")]]
    require(len(set(evidence))==1,"unpaired samples")
    print(evidence[0])
