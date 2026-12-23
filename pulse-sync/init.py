from pathlib import Path
import json,hashlib,shutil
p=Path("start");p.mkdir(exist_ok=True)
for key,conf in json.loads(Path("lineage.json").read_text()).items():
    src=Path("../pulse-duplex/study")/conf["source"]
    assert hashlib.sha256(src.read_bytes()).hexdigest()==conf["sha256"]
    dst=p/(key+".pt");assert not dst.exists(); shutil.copyfile(src,dst)
    assert hashlib.sha256(dst.read_bytes()).hexdigest()==conf["sha256"]
    print(dst.name,dst.stat().st_size)
