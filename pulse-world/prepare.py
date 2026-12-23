from pathlib import Path
import json,shutil,hashlib
cfg=json.loads(Path("protocol.json").read_text())
Path("weights").mkdir(exist_ok=True)
for p in cfg["weights"]:
    src=Path("../pulse-vision")/p["source"];dst=Path(f"weights/encoder-{p['seed']}.pt")
    assert hashlib.sha256(src.read_bytes()).hexdigest()==p["sha"] and not dst.exists()
    shutil.copyfile(src,dst);print(dst,dst.stat().st_size)
