"""Local non-text visual anchor. Only BGRA frames and the first user/model rectangle enter."""
import struct
import sys

import cv2
import numpy as np

cv2.setNumThreads(1)
HEADER = struct.Struct("<6i")


def core_rect(anchor):
    """Remove only uniform padding around a textured glyph, retaining its outline."""
    h, w = anchor.shape[:2]
    rim = np.concatenate((anchor[0], anchor[-1], anchor[:, 0], anchor[:, -1]))
    if np.ptp(rim, axis=0).max() > 12:
        return 0, 0, w, h
    bg = tuple(int(c) for c in rim[0])
    mask = cv2.inRange(cv2.absdiff(anchor, bg), (0, 0, 0), (16, 16, 16))
    x, y, cw, ch = cv2.boundingRect(cv2.bitwise_not(mask))
    if min(cw, ch) < 10 or cw * ch < 0.18 * w * h:
        return 0, 0, w, h
    return x, y, cw, ch


def locate(frame, anchor, core):
    h, w = anchor.shape[:2]
    ox, oy, cw, ch = core
    glyph = anchor[oy:oy+ch, ox:ox+cw]
    # Search all occurrences of the glyph, including ones near the boundary.
    scores = cv2.matchTemplate(frame, glyph, cv2.TM_CCOEFF_NORMED)
    if not np.isfinite(scores).all():
        return "invalid"
    _, best, _, (x, y) = cv2.minMaxLoc(scores)
    if best < 0.90:
        return "lost"
    dx, dy = max(2, cw // 3), max(2, ch // 3)
    scores[max(0, y-dy):y+dy+1, max(0, x-dx):x+dx+1] = -1
    if cv2.minMaxLoc(scores)[1] >= min(0.84, best - 0.10):
        return "ambiguous"
    x, y = x-ox, y-oy
    if x < 0 or y < 0 or x+w > frame.shape[1] or y+h > frame.shape[0]:
        return "lost"
    diff = cv2.absdiff(frame[y+oy:y+oy+ch, x+ox:x+ox+cw], glyph)
    if max(cv2.mean(diff)[:3]) > 14 or np.count_nonzero(diff.max(axis=2) > 48) > 0.09*cw*ch:
        return "changed"
    return f"match {x} {y}"


def run(stream):
    anchor = None
    while True:
        header = stream.read(HEADER.size)
        if not header:
            return
        width, height, x, y, w, h = HEADER.unpack(header)
        if not (20 <= width <= 1440 and 20 <= height <= 960):
            raise ValueError("bad frame")
        raw = stream.read(width * height * 4)
        frame = cv2.cvtColor(np.frombuffer(raw, np.uint8).reshape(height, width, 4), cv2.COLOR_BGRA2BGR)
        if anchor is None:
            if not (12 <= w <= 384 and 12 <= h <= 384 and 0 <= x <= width-w and 0 <= y <= height-h):
                raise ValueError("bad selection")
            anchor = frame[y:y+h, x:x+w].copy()
            if max(cv2.meanStdDev(anchor)[1].flat) < 14:
                print("flat", flush=True)
                return
            core = core_rect(anchor)
        answer = locate(frame, anchor, core)
        print(answer, flush=True)
        if not answer.startswith("match "):
            return


if __name__ == "__main__":
    run(sys.stdin.buffer)
