"""Replay both workers on identical captured pixels. The app truth is not opened here."""
import argparse
import base64
import gzip
import hashlib
import json
import platform
import struct
import sys
import time
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "dsh-pulse" / "visual"))
import track
from motion import MotionTracker


class Fixed:
    """The v3 worker closes on the first non-match, until a new selection."""
    def __init__(self, frame, box, timestamp):
        x, y, w, h = box
        self.anchor = frame[y:y+h, x:x+w].copy()
        self.core = track.core_rect(self.anchor)
        self.live = True

    def observe(self, frame, timestamp):
        if not self.live:
            return "needs_selection", None
        result = track.locate(frame, self.anchor, self.core).split()
        self.live = result[0] == "match"
        if not self.live:
            return result[0], None
        return "match", (int(result[1]), int(result[2]), self.anchor.shape[1], self.anchor.shape[0])


def frames(path, count):
    with gzip.open(path, "rb") as stream:
        for _ in range(count):
            header = struct.unpack("<6i", stream.read(24))
            if header != (352, 208, 0, 0, 0, 0):
                raise ValueError("unexpected size or selection leaked into pixels")
            data = stream.read(352 * 208 * 4)
            digest = base64.b64encode(hashlib.sha256(data).digest()).decode("ascii")
            image = np.frombuffer(data, np.uint8).reshape(208, 352, 4)
            yield "352x208/352x208:" + digest, cv2.cvtColor(image, cv2.COLOR_BGRA2BGR)
        if stream.read(1):
            raise ValueError("trailing frames")


def evaluate(folder, output):
    selections = json.loads((folder / "selection.json").read_text())
    freq = json.loads((folder / "capture.json").read_text())["meta"]["freq"]
    clock = [json.loads(line) for line in (folder / "clock.jsonl").read_text().splitlines()]
    if len(clock) != len(selections)*15:
        raise ValueError("incomplete sequence")
    methods = {"fixed": Fixed, "motion": MotionTracker}
    workers = {}
    with output.open("x", encoding="utf8") as log:
        for seq, (revision, frame) in enumerate(frames(folder/"pixels.gz", len(clock))):
            trial, i = divmod(seq, 15)
            if i == 0:
                workers.clear()
            box = selections[trial].get(str(i))
            at = clock[seq]["end"] / freq
            if revision != clock[seq]["revision"]:
                raise ValueError("pixel digest mismatch at " + str(seq))
            row = {"seq": seq, "revision": revision, "selection": box}
            order = list(methods) if seq % 2 == 0 else list(reversed(methods))
            frame.flags.writeable = False
            for name in order:
                start, cpu = time.perf_counter_ns(), time.process_time_ns()
                if box is not None:
                    workers[name] = methods[name](frame, box, at)
                status, found = workers[name].observe(frame, at)
                row[name] = {"status": status, "box": found, "ns": time.perf_counter_ns()-start,
                             "cpu": time.process_time_ns()-cpu}
            print(json.dumps(row, separators=(",", ":")), file=log)
    print(json.dumps({"frames": len(clock), "opencv": cv2.__version__, "numpy": np.__version__,
                      "python": platform.python_version(), "threads": cv2.getNumThreads()}))


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("folder", type=Path)
    cli.add_argument("output", type=Path)
    args = cli.parse_args()
    evaluate(args.folder, args.output)
