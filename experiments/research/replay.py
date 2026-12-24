"""Replay the frozen research heads on numeric input. No device, host or model API access."""
import argparse
from contextlib import contextmanager
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import tempfile

import numpy as np
import torch


HERE = Path(__file__).resolve().parent
BANK = json.loads((HERE / "models.lock.json").read_text(encoding="utf8"))
GAPS = np.arange(2, 9)


def check(ok, message):
    if not ok:
        raise ValueError(message)


@contextmanager
def pinned(root, family):
    # Import only the audited source bytes in a fresh directory, never arbitrary sibling modules.
    group = BANK[family]
    previous = Path.cwd()
    with tempfile.TemporaryDirectory(prefix="pulse-replay-") as folder:
        stage = Path(folder)
        modules = set()
        for entry, fingerprint in group["files"].items():
            source = root / group["source"] / entry
            check(source.is_file(), f"{family}: missing {entry}; restore the matching research set")
            check(source.stat().st_size <= 8000000, "file exceeds research replay budget")
            content = source.read_bytes()
            check(hashlib.sha256(content).hexdigest() == fingerprint, f"{family}: integrity mismatch for {entry}")
            target = stage / entry
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
            if target.suffix == ".py":
                modules.add(target.stem)
        check(not modules.intersection(sys.modules), "unexpected module collision; use -I -B")
        try:
            os.chdir(stage)
            sys.path.insert(0, folder)
            yield
        finally:
            sys.path.remove(folder)
            os.chdir(previous)
            for name in modules:
                sys.modules.pop(name, None)


def fixture():
    # Synthetic image, transient text and acoustic features; not a recording.
    frames = []
    for tick in range(64):
        phase = tick % 14
        rgb = np.full((32, 48, 3), 28, dtype=np.uint8)
        rgb[4:10, :2+3*phase] = [150, 180, 255]
        if phase < 3:
            rgb[13:21, 13:27] = [10, 190, 50]
        frames.append({"rgb": rgb.tolist(), "workMs": 4+tick%5,
                       "token": [int(phase == 12)]+[0]*9, "audio": [int(phase == 11) * .5]*8})
    return frames


def prepare(frames):
    check(type(frames) is list and len(frames) == 64, "expected a 64-tick replay at 16 ms spacing")
    check(all(type(row) is dict and set(row) <= {"rgb", "token", "audio", "workMs"} and "rgb" in row for row in frames),
          "only observed rgb, token, audio, workMs are accepted")
    def column(key, shape, default, limit):
        values = np.asarray([r.get(key, default) for r in frames])
        check(values.shape == (64, *shape) and values.dtype.kind in "iuf" and np.isfinite(values).all()
              and values.min() >= 0 and values.max() <= limit, f"bad {key} shape or range")
        if key == "rgb":
            check(values.dtype.kind in "iu", "RGB bytes required")
            return values.astype(np.uint8)
        return values.astype(np.float32)[None]
    rgb = column("rgb", (32, 48, 3), None, 255)
    visual = rgb.reshape(64, 4, 8, 4, 12, 3).mean((2, 4, 5)).reshape(1, 64, 16) / 255.
    return rgb, {"visual": visual.astype(np.float32), "token": column("token", (10,), [0]*10, 1),
                 "audio": column("audio", (8,), [0]*8, 1), "work": column("workMs", (), 0, 40)}


def restore(model, path):
    model.load_state_dict(torch.load(path, map_location="cpu", weights_only=True))
    return model.eval()


def valid_gap(at, index):
    left = 11-index
    return (at+GAPS+left*2 <= 63) & (at+GAPS+left*8 >= 63)


def feature(obs, at, previous, j):
    v = obs["visual"][0, at]
    diff = abs(v - obs["visual"][0, previous])
    dt = 16*(at-previous) if j else 80
    h = np.clip([dt/160, obs["work"][0, at]/40, diff.mean()*8, diff.max(), at/63, j/12,
                 4*(at/63-j/12), float(j == 0), min(1, dt/80), 1], -1, 1)
    return np.concatenate([obs["token"][0, at], v, obs["audio"][0, at], h]).astype(np.float32)


def schedule(model, obs):
    path, history = [0], []
    for j in range(12):
        at = path[-1]
        history.append(feature(obs, at, path[-2] if j else 0, j))
        q = model(torch.from_numpy(np.stack(history)[None]))[0][0, -1].numpy()
        check(q.shape == (7,) and np.isfinite(q).all(), "non-finite route")
        path.append(at + int(GAPS[np.argmin(np.where(valid_gap(at, j), q, np.inf))]))
    return path


def image_path(kind, eye, model, rgb, obs):
    path, images, clocks = [0], [], []
    for j in range(12):
        at = path[-1]
        dt = (at-path[-2])*16 if j else 0
        image = rgb[at]
        images.append(image)
        contrast = float(np.ptp(image[:12].astype(float))) / 255
        clocks.append([dt/160, obs["work"][0, at]/32, 1., contrast])
        z = eye.encode(torch.from_numpy(np.stack(images)[None]))
        clock = torch.tensor([clocks], dtype=torch.float32)
        if kind == "vision":
            # Infer speed from past phase estimates, never from the synthetic period.
            seen = eye.heads(z, clock[..., :2])[0][0].numpy()
            phase = float(seen[-1])
            rates = (np.diff(seen)%1.) / (np.diff(path)*.016)
            supported = rates[(rates >= 2) & (rates <= 10)]
            if len(supported) < 3:
                desired = (63-at)/(12-j)
                path.append(at + int(GAPS[np.argmin(np.where(valid_gap(at, j), abs(GAPS-desired), np.inf))]))
                continue
            rate = float(np.median(supported[-4:]))
        else:
            out = model(z, clock)
            if kind == "world":
                vx, vy = out["vec"][0, -1, 0].tolist()
                phase = math.atan2(vy, vx)/(2*math.pi)
                rate = float(out["freq"][0, -1])*1000
            else:
                phase, rate = float(out["phase"][0, -1]), float(out["rate"][0, -1])
        check(math.isfinite(phase+rate) and rate > 0, "invalid cycle estimate")
        desired = ((1.-phase)%1.)*1000/rate/16
        if contrast < .03 or not 2 <= desired <= 8:
            desired = (63-at)/(12-j)
        path.append(at + int(GAPS[np.argmin(np.where(valid_gap(at, j), abs(GAPS-desired), np.inf))]))
    return path


def hybrid_path(models, rgb, obs):
    from stream import Tracker, following
    tracker = Tracker("hybrid", models)
    path = [0]
    for index in range(12):
        at = path[-1]
        contrast = float(np.std(rgb[at, :12].astype(float))) / 40
        stamp = at*16
        out = tracker.step(rgb[at], contrast, stamp, stamp-float(obs["work"][0, at]))
        check(all(math.isfinite(out[k]) for k in ("phase", "rate", "variance", "risk")), "invalid hybrid state")
        path.append(int(following("hybrid", index, at, out)))
    return path


def load_family(name):
    params = [p for p in BANK[name]["files"] if p.endswith(".pt")]
    if name == "temporal":
        from model import Duplex
        tasks = {}
        for path in params:
            label = path.split("/")[1].split("-")[0]
            model = restore(Duplex(label), path)
            prefix = {"ltc64":"N09", "cfc64":"N09", "gdn64":"N10"}.get(label, "N11")
            tasks[prefix+"-"+label] = lambda rgb, obs, m=model: schedule(m, obs)
        return tasks
    if name == "sync":
        from dual import Hier
        model = restore(Hier(2), params[0])
        return {"N12-sync": lambda rgb, obs: schedule(model, obs)}
    if name == "gate":
        from gate import Gate, route, nets
        experts = nets(17)
        model = restore(Gate(), next(p for p in params if p.startswith("run/")))
        return {"N13-gate": lambda rgb, obs: route(obs, experts, "gate", model)["path"][0].tolist()}
    if name == "value":
        from value import policy, nets, load_nets
        experts, learners = nets(17), load_nets(17)
        return {"N14-value": lambda rgb, obs: policy(obs, experts, "uncertain", learners)["path"][0].tolist()}
    if name == "hybrid":
        from stream import models
        bank = models(17)
        return {"N21-hybrid": lambda rgb, obs: hybrid_path(bank, rgb, obs)}
    from vision import Vision
    eye = restore(Vision("resnet-ltc-gdn"), params[0])
    if name == "vision":
        return {"N16-vision": lambda rgb, obs: image_path(name, eye, None, rgb, obs)}
    if name == "world":
        from world_model import StateNet
        head = restore(StateNet("resnet-gru"), params[1])
        key = "N17-world"
    else:
        from filter_model import FilterNet
        head = restore(FilterNet("neural-kalman-gdn"), params[1])
        key = "N20-filter"
    return {key: lambda rgb, obs: image_path(name, eye, head, rgb, obs)}


def validate(path):
    check(len(path)==13 and path[0]==0 and path[-1]==63 and all(2<=b-a<=8 for a,b in zip(path,path[1:])),
          "invalid observation schedule")


@torch.inference_mode()
def replay(options):
    source = options.root.resolve()
    if options.input:
        check(options.input.stat().st_size <= 2000000, "input exceeds replay budget")
        frames = json.loads(options.input.read_text(encoding="utf8"))
    else:
        frames = fixture()
    sample = prepare(frames)
    rgb, obs = sample
    altered = rgb.copy(), {k: x.copy() for k, x in obs.items()}
    altered[0][32:] = 255-altered[0][32:]
    for field, values in altered[1].items():
        values[:, 32:] = (40 if field=="work" else 1)-values[:, 32:]
    results = {}
    for name in ([options.family] if options.family else BANK):
        with pinned(source, name):
            for label, run in load_family(name).items():
                first, second = run(*sample), run(*altered)
                validate(first);validate(second)
                # The first choice reaching the altered suffix is made using prefix data.
                cutoff = next(i for i, tick in enumerate(first) if tick>=32)
                check(first[:cutoff+1] == second[:cutoff+1], label+": later input changed the prefix")
                results[label] = {"ticks": first, "prefixDecisionsChecked": cutoff}
    return {"origin":"provided" if options.input else "synthetic", "seed":17, "tickMs":16,
            "readsPerRoute":13, "live":False, "routes":results}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=HERE.parents[2], help="parent directory of pulse-* research folders")
    parser.add_argument("--family", choices=BANK)
    parser.add_argument("--input", type=Path, help="explicit 64-frame feature sequence (JSON); defaults to synthetic")
    options = parser.parse_args()
    check(sys.flags.isolated and sys.dont_write_bytecode, "use python -I -B")
    torch.set_num_threads(1)
    torch.manual_seed(17)
    print(json.dumps(replay(options), allow_nan=False))
