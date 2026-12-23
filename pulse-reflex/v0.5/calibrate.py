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
    frames=[]
    for i in range(24):
        g.new_episode()
        frames.append(g.get_state().screen_buffer.copy())
    bg=np.median(frames,axis=0).astype(np.uint8)
    np.save('background.npy',bg)
    for a in frames[:6]:
        y,x=np.where(np.abs(a.astype(int)-bg)>25)
        print(len(x),np.percentile(x,[5,50,95]),np.percentile(y,[5,50,95]))
    print(g.get_ticrate(),g.get_episode_time(),g.get_episode_timeout())
finally: g.close()
