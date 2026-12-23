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
bg=np.load('background.npy').astype(np.int16)
def action(img,mode,t):
    if mode=='fixed': return [0,0,1]
    # Ignore weapon; estimate position by foreground density in central strip.
    stripe=img[108:142].astype(np.int16)
    score=(np.abs(stripe-bg[108:142])>25).sum(0)
    x=int(np.convolve(score,np.ones(19),'same').argmax())
    if score.max()<6: return [0,0,0]
    return [int(x<150),int(x>170),int(150<=x<=170)]
def run(mode,seed,n):
    g=game(seed)
    rows=[]
    try:
        for i in range(n):
            g.new_episode()
            log=[]
            while not g.is_episode_finished():
                start=time.perf_counter_ns()
                im=g.get_state().screen_buffer
                cmd=action(im,mode,len(log))
                sent=time.perf_counter_ns()
                reward=g.make_action(cmd,1)
                ack=time.perf_counter_ns()
                log.append([hashlib.sha256(im.tobytes()).hexdigest()[:16],cmd,reward,sent-start,ack-start])
            total=g.get_total_reward()
            assert total==sum(r[2] for r in log)
            rows.append(dict(initial=log[0][0],ticks=len(log),total=total,finishedEarly=not g.is_episode_timeout_reached(),steps=log))
    finally: g.close()
    return rows
if __name__=='__main__':
    folder,seed,n=sys.argv[1:]
    dest=pathlib.Path(folder);dest.mkdir()
    meta=dict(seed=int(seed),n=int(n),engine=v.__version__,numpy=np.__version__,hashes={str(p.name):hashlib.sha256(p.read_bytes()).hexdigest() for p in [cfg,cfg.with_suffix('.wad'),pathlib.Path('background.npy'),pathlib.Path(__file__)]})
    (dest/'protocol.json').write_text(json.dumps(meta,indent=2))
    groups={}
    for mode in ['fixed','visual']:
        rows=run(mode,int(seed),int(n))
        groups[mode]=rows
        (dest/(mode+'.json')).write_text(json.dumps(rows,separators=(',',':')))
        print(mode,len(set(r['initial'] for r in rows)),sum(r['finishedEarly'] for r in rows),np.mean([r['total'] for r in rows]),np.median([r['ticks'] for r in rows]),np.percentile([a[4]/1e6 for r in rows for a in r['steps']],[50,95]))
    assert [r['initial'] for r in groups['fixed']]==[r['initial'] for r in groups['visual']]
