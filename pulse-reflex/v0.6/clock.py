from pathlib import Path
import sys,time,hashlib,json,platform
import numpy as np
base=Path('../v0.5').resolve()
sys.path.insert(0,str(base/'.deps'))
import vizdoom as v
bg=np.load(base/'background.npy').astype(np.int16)
cfg=Path(v.scenarios_path)/'basic.cfg'
def action(img,mode,t):
    if mode=='fixed': return [0,0,1]
    # Ignore weapon; estimate position by foreground density in central strip.
    stripe=img[108:142].astype(np.int16)
    score=(np.abs(stripe-bg[108:142])>25).sum(0)
    x=int(np.convolve(score,np.ones(19),'same').argmax())
    if score.max()<6: return [0,0,0]
    return [int(x<150),int(x>170),int(150<=x<=170)]
def engine(live,seed):
    g=v.DoomGame();g.load_config(str(cfg));g.set_seed(seed)
    g.set_window_visible(False);g.set_sound_enabled(False)
    g.set_screen_format(v.ScreenFormat.GRAY8)
    g.set_mode(v.Mode.ASYNC_PLAYER if live else v.Mode.PLAYER)
    g.init();return g
for live in (False,True):
    g=engine(live,521)
    try:
        g.new_episode();s=g.get_state();a=g.get_episode_time();start=time.perf_counter()
        time.sleep(.25);b=g.get_episode_time();m=g.get_state();g.make_action([0,0,0],1);t=g.get_state()
        print(live,g.get_mode(),g.get_ticrate(),a,b,s.tic,m.tic,t.tic,g.get_episode_time(),time.perf_counter()-start)
    finally:g.close()
