"""Bounded local pass over one authorized history. No screen or host access."""
import base64
import json
import math
from pathlib import Path
import sys

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from competition import PoseMotion

cv2.setNumThreads(1)
MAX_GAP = 90


def scaled_size(width, height):
    scale = min(1.0, 384 / width, 256 / height)
    return round(width * scale), round(height * scale)


def trace(frames, dimensions, region, check_gap=True,continuous=False):
    width, height = dimensions
    w, h = scaled_size(width, height)
    if continuous:
        from fluid_patch import FluidPatch
        scale=min(1.,640/width,400/height);w,h=round(width*scale),round(height*scale)
    l, t, r, b = [round(n * extent / 1000) for n, extent in zip(region, (w, h, w, h))]
    if not (0 <= l < r <= w and 0 <= t < b <= h and min(r-l, b-t) >= 12):
        return {"reason":"small", "boxes":[]}
    boxes = []
    tracker = None
    previous = None
    for row in frames:
        at = row["atMs"]
        if not math.isfinite(at) or not 0 <= at <= 2000 or (previous is not None and at <= previous):
            return {"reason":"order", "boxes":boxes}
        if check_gap and previous is not None and at-previous > MAX_GAP:
            return {"reason":"gap", "boxes":boxes}
        previous = at
        jpg = np.frombuffer(base64.b64decode(row["jpeg"], validate=True), dtype=np.uint8)
        image = cv2.imdecode(jpg, cv2.IMREAD_COLOR)
        if image is None or image.shape[:2] != (height, width):
            return {"reason":"geometry", "boxes":boxes}
        if (w, h) != dimensions:
            image = cv2.resize(image, (w, h), interpolation=cv2.INTER_AREA)
        if tracker is None:
            try:
                tracker = (FluidPatch if continuous else PoseMotion)(image, (l, t, r-l, b-t), at/1000)
            except ValueError:
                return {"reason":"flat", "boxes":[]}
        reason, box = tracker.observe(image, at/1000)
        if box is None:
            return {"reason":reason, "boxes":boxes}
        x, y, bw, bh = box
        boxes.append([round(n*1000/extent) for n,extent in zip((x,y,x+bw,y+bh),(w,h,w,h))])
    return {"reason":"end", "boxes":boxes}


if __name__ == "__main__":
    header = json.loads(sys.stdin.buffer.readline(1024))
    dimensions = (header["width"], header["height"])
    if not (1 <= header["count"] <= 125 and 20 <= dimensions[0] <= 1024 and 20 <= dimensions[1] <= 720):
        raise ValueError("history dimensions")
    def incoming():
        for _ in range(header["count"]):
            yield json.loads(sys.stdin.buffer.readline(2000000))
    stream = incoming()
    answer = trace(stream, dimensions, header["region"],continuous=header.get("motion") is True)
    # Drain the bounded input even after an early veto, so a short trajectory
    # cannot turn into an EPIPE and get reported as an engine failure.
    for _ in stream:
        pass
    print(json.dumps(answer, separators=(",", ":")))
