"""Draw measured boxes over synthetic images, never over the matcher input. Requires Pillow."""
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw

root = Path(__file__).resolve().parent.parent / "results" / "canvas-v3"
manifest = json.loads((root / "manifest.json").read_text(encoding="utf8"))
events = json.loads((root / "events.json").read_text(encoding="utf8"))
canvas = Image.new("RGB", (1304, 1112), "#475468")
for col, phase in enumerate(("seed", "move")):
    results = [e for e in events if e["kind"] == "result" and e["point"] == phase]
    for row, hit in enumerate(results[:3]):
        file = root / f"{phase}-{row}.png"
        assert hashlib.sha256(file.read_bytes()).hexdigest() == manifest["samples"][file.name]
        assert hit["stage"] == "tracking" and hit["observed"]
        with Image.open(file) as image:
            assert image.size == (640, 360)
            tile = image.convert("RGB")
        x, y = hit["x"], hit["y"]
        ImageDraw.Draw(tile).rectangle((x, y, x + hit["w"] - 1, y + hit["h"] - 1),
                                       outline="#ff5e26", width=3)
        canvas.paste(tile, (8 + 648*col, 8 + 368*row))
canvas.save(root / "examples.png")
