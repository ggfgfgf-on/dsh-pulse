"""Local, opt-in YAMNet. Only `setup` accesses the network. PCM never goes to stdout."""
import hashlib
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parents[2] / ".pulse-audio"
asset = root / "yamnet.tflite"
url = "https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite"
digest = "4d8b4a53282dc83ef04e3e7dbc4fbc98082e34e44ed798e16c3a0cdd4c584faf"


def verify(data):
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("unexpected YAMNet model")
    return data


def setup():
    import urllib.request
    root.mkdir(exist_ok=True)
    if not asset.exists():
        with urllib.request.urlopen(url, timeout=18) as res:
            model = verify(res.read(4200000))
        with asset.open("xb") as out:
            out.write(model)
    verify(asset.read_bytes())
    if not (root / "ai_edge_litert").exists():
        subprocess.run([sys.executable,"-I","-B","-m","pip","install","--target",str(root),
                        "--no-deps","--only-binary=:all:","--disable-pip-version-check","--retries","1",
                        "--timeout","20","ai-edge-litert==2.1.5"],check=True,timeout=110)


def load():
    sys.path.insert(0, str(root))
    import numpy as np
    from ai_edge_litert.interpreter import Interpreter
    data = verify(asset.read_bytes())
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        labels = archive.read("yamnet_label_list.txt").decode("utf-8-sig").splitlines()
    engine = Interpreter(model_content=data, num_threads=1)
    engine.allocate_tensors()
    x, = engine.get_input_details()
    y, = engine.get_output_details()
    size = int(np.prod(x["shape"]))
    if size != 15600 or np.prod(y["shape"]) != len(labels) or len(labels) != 521:
        raise ValueError("changed YAMNet contract")

    def predict(pcm,baseline=False):
        samples = np.frombuffer(pcm,dtype="<i2").astype(np.float32) / 32768.
        scores = []
        # Evaluate overlapping windows, including the final partial stride.
        for end in sorted(set([len(samples), *range(size,len(samples),7800)])):
            wave = samples[max(0,end-size):end]
            if len(wave) < size:
                wave = np.pad(wave,(0,size-len(wave)))
            engine.set_tensor(x["index"],wave.reshape(x["shape"]))
            engine.invoke()
            scores.append(engine.get_tensor(y["index"]).reshape(-1).copy())
        p = np.max(scores,axis=0)
        # A short transient can be surrounded by quiet windows. Silence is a
        # clip-level description only when every window is quiet.
        if not baseline and len(scores)>1:
            quiet=labels.index("Silence")
            p[quiet]=min(row[quiet] for row in scores)
        return [{"label":labels[i],"score":round(float(p[i]),5)} for i in np.argsort(-p)[:5]]
    return predict


if __name__ == "__main__":
    if sys.argv[1:] == ["setup"]:
        setup()
        print(load()(bytes(31200)))
    elif sys.argv[1:] == ["serve"]:
        predict = load()
        print("ready",flush=True)
        while header := sys.stdin.buffer.read(4):
            n, = struct.unpack("<I",header)
            if n < 2 or n > 96000 or n % 2:
                raise ValueError("invalid PCM size")
            raw = sys.stdin.buffer.read(n)
            if len(raw) != n: break
            print(json.dumps(predict(raw),allow_nan=False),flush=True)
            del raw
    else:
        raise SystemExit("usage: python -I -B audio_model.py setup|serve")
