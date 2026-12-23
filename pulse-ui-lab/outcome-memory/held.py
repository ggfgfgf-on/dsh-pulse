"""Entry point for the held data: supply the missing alias hash to frozen decode.run."""
import hashlib,sys
from pathlib import Path
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
import decode

# Match the pre-registered binding.mjs and score.py encodings, without changing
# the sealed decoder or any source image, comparison, model or label.
decode.sha=lambda blob:hashlib.sha256(blob).hexdigest()
for name in sys.argv[1:]:
    assert name in ("first","second")
    lock=decode.read("seal")["files"]
    assert decode.sha((root/"decode.py").read_bytes())==lock["decode.py"]
    decode.run(name)
    ids=[row[0]["request"] for g in decode.read(name+"-inputs")["groups"] for row in g]
    assert len(ids)==len(set(ids))==384
    print("Unique request bindings",len(ids))
