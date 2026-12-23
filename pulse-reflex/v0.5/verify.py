from basic import *
folder=pathlib.Path('benchmark')
meta=json.loads((folder/'protocol.json').read_text())
assert v.__version__==meta['engine'] and np.__version__==meta['numpy']
for p in [cfg,cfg.with_suffix('.wad'),pathlib.Path('background.npy'),pathlib.Path('basic.py')]:
    assert hashlib.sha256(p.read_bytes()).hexdigest()==meta['hashes'][p.name]
initial=None
for mode in ['fixed','visual']:
    rows=json.loads((folder/(mode+'.json')).read_text())
    fresh=run(mode,meta['seed'],meta['n'])
    assert len(rows)==len(fresh)==100
    for a,b in zip(rows,fresh):
        for row in [a,b]:
            assert row['ticks']==len(row['steps'])
            assert row['finishedEarly']==(row['ticks']<300)
            for step in row['steps']:
                assert 0<=step[3]<=step[4]
                del step[3:]
        assert a==b
    frames=[r['initial'] for r in rows]
    if initial is not None: assert frames==initial
    initial=frames
    print(mode,'PASS',sum(r['finishedEarly'] for r in rows),sum(r['total']>0 for r in rows),len(set(frames)))
