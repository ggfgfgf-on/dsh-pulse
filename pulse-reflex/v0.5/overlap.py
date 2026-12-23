import sys, pathlib, time, json, hashlib, random
import numpy as np
sys.path.insert(0, str(pathlib.Path('.deps').resolve()))
import vizdoom as v
cfg=pathlib.Path(v.scenarios_path)/'basic.cfg'
def game(seed):
    g=v.DoomGame()
    g.load_config(str(cfg))
    g.set_window_visible(False)
    g.set_sound_enabled(False)
    g.set_seed(seed)
    g.set_screen_format(v.ScreenFormat.GRAY8)
    g.init()
    return g
g=game(1701)
try:
    hashes=set()
    for _ in range(24):
        g.new_episode()
        hashes.add(hashlib.sha256(g.get_state().screen_buffer.tobytes()).hexdigest()[:16])
finally: g.close()
rows=json.loads(pathlib.Path('benchmark/visual.json').read_text())
print('overlap',sum(r['initial'] in hashes for r in rows))
for m in ['visual','fixed']:
    rows=json.loads(pathlib.Path('benchmark/'+m+'.json').read_text())
    print(m,np.percentile([r['ticks'] for r in rows],[50,95]),np.percentile([s[3]/1e6 for r in rows for s in r['steps']],[50,95]))
