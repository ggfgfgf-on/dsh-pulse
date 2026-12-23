"""Pulse Motor Memory 0.2. Offline forms only; Python 3.10+ standard library."""
import argparse, json, re, sqlite3, time
from contextlib import closing, contextmanager
from pathlib import Path

FIELDS = ('note', 'label')
KEY = re.compile(r'[a-z][a-z0-9._-]{0,63}')

def connect(filename):
    db = sqlite3.connect(filename, isolation_level=None, timeout=2)
    db.row_factory = sqlite3.Row
    db.executescript('''
        CREATE TABLE IF NOT EXISTS mm_version(
          rev INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
          spec TEXT NOT NULL, enabled INTEGER NOT NULL, source INTEGER,
          created TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE INDEX IF NOT EXISTS mm_head ON mm_version(name, rev);
        CREATE TABLE IF NOT EXISTS mm_log(
          rev INTEGER, outcome TEXT, writes INTEGER, checks INTEGER,
          step INTEGER, preview INTEGER, duration_us INTEGER,
          created TEXT DEFAULT CURRENT_TIMESTAMP);
    ''')
    return db

@contextmanager
def transaction(db):
    db.execute('BEGIN IMMEDIATE')
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise

def head(db, name, rev=None):
    row = db.execute('SELECT * FROM mm_version WHERE name=? AND (? IS NULL OR rev=?) ORDER BY rev DESC LIMIT 1', (name, rev, rev)).fetchone()
    if not row:
        raise ValueError('unknown name or revision: '+name)
    return {**dict(row), 'spec': json.loads(row['spec'])}

def legacy(db, key):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='versions'").fetchone():
        raise ValueError('open an existing 0.1 skill database to bind a legacy skill')
    row = db.execute('SELECT rev,spec,enabled FROM versions WHERE skill=? ORDER BY rev DESC LIMIT 1', (key,)).fetchone()
    if not row or not row['enabled']:
        raise ValueError('legacy skill unavailable')
    spec = json.loads(row['spec'])
    if spec['field'] not in FIELDS or spec['mode'] not in ('fill','check'):
        raise ValueError('unsupported legacy skill')
    return dict(skill=key, rev=row['rev'], field=spec['field'], mode=spec['mode'])

def validate(db, spec):
    if type(spec) is not list or not 1 <= len(spec) <= 8:
        raise ValueError('expected 1 to 8 steps')
    writes = set()
    for step in spec:
        if not isinstance(step, dict) or set(step) not in ({'field','mode'}, {'field','mode','skill','rev'}):
            raise ValueError('unsupported step')
        if step['field'] not in FIELDS or step['mode'] not in ('check','fill'):
            raise ValueError('unsupported field or operation')
        if 'skill' in step and legacy(db,step['skill']) != step:
            raise ValueError('stale dependency')
        if step['mode']=='fill':
            if step['field'] in writes: raise ValueError('duplicate write step')
            writes.add(step['field'])
    return spec

def revise(db, name, expected, steps=None, *, restore=None, enable=None):
    if not KEY.fullmatch(name) or type(expected) is not int or expected<0:
        raise ValueError('invalid name or revision')
    if sum(x is not None for x in (steps,restore,enable)) != 1:
        raise ValueError('choose one change')
    with transaction(db):
        current = db.execute('SELECT max(rev) FROM mm_version WHERE name=?',(name,)).fetchone()[0] or 0
        if expected != current: raise ValueError('stale revision')
        old = head(db,name) if current else None
        if not old and steps is None: raise ValueError('no previous definition')
        active = old['enabled'] if old else 1
        if restore is not None: steps = head(db,name,restore)['spec']
        if enable is not None:
            if type(enable) is not bool: raise ValueError('boolean required')
            steps, active = old['spec'], int(enable)
        if enable is not False: validate(db,steps)
        db.execute('INSERT INTO mm_version(name,spec,enabled,source) VALUES(?,?,?,?)', (name,json.dumps(steps),active,restore))
        return head(db,name)

class Form:
    def __init__(self,rows,lose_ack=False):
        self.rows=rows
        self.lose_ack=lose_ack
        self.ready=True
        self.writes=0
    def find(self,key):
        matches=[r for r in self.rows if r.get('id')==key]
        return matches[0] if len(matches)==1 else None
    def fill(self,row,field,value):
        row[field]=value
        self.writes+=1
        if self.lose_ack: raise TimeoutError('lost response')

def execute(db,name,form,key,values,*,revision,confirm=False,preview=False,stopped=lambda:False,hook=None):
    # Never store row IDs, value arguments, consent or cursor positions in the library.
    if type(form) is not Form or not isinstance(key,str) or not key.strip(): raise ValueError('offline form and ID required')
    if type(confirm) is not bool or type(preview) is not bool or type(revision) is not int: raise ValueError('bad execution options')
    item=head(db,name,revision)
    steps=item['spec']
    if type(values) is not dict or any(type(values.get(s['field'])) is not str for s in steps): raise ValueError('missing field input')
    inputs=dict(values)
    start=time.monotonic_ns()
    original=form.find(key)
    state={'rev':revision,'writes':0,'checks':0,'step':0,'recovered':0,'skipped':0}
    def guard():
        if stopped(): return 'stopped'
        latest=head(db,name)
        if not latest['enabled']: return 'disabled'
        if latest['rev']!=revision: return 'superseded'
        try: validate(db,steps)
        except ValueError: return 'stale_dependency'
        if not form.ready: return 'not_ready'
        if original is None or form.find(key) is not original: return 'target_changed'
        return None
    def run():
        difference=False
        verified={}
        for number, step in enumerate(steps,1):
            state['step']=number
            problem=guard()
            if problem: return problem
            field=step['field']
            if field not in original: return 'missing_field'
            before=original[field]
            if hook: hook(number,form)
            with transaction(db):
                problem=guard()
                if problem: return problem
                if field not in original or original[field]!=before: return 'changed'
                if any(original.get(k)!=v for k,v in verified.items()): return 'prior_changed'
                state['checks']+=1
                if before==inputs[field]: state['skipped']+=1
                elif preview:
                    difference=True
                    continue
                elif step['mode']=='check': return 'different'
                elif not confirm: return 'needs_confirmation'
                else:
                    state['writes']+=1
                    try: form.fill(original,field,inputs[field])
                    except TimeoutError: state['recovered']+=1
                    if form.find(key) is not original or original.get(field)!=inputs[field]: return 'uncertain'
                verified[field]=inputs[field]
        return 'preview_diff' if difference else ('preview_match' if preview else 'verified')
    outcome=run()
    elapsed=(time.monotonic_ns()-start)//1000
    db.execute('INSERT INTO mm_log(rev,outcome,writes,checks,step,preview,duration_us) VALUES(?,?,?,?,?,?,?)', (revision,outcome,state['writes'],state['checks'],state['step'],int(preview),elapsed))
    return dict(state,outcome=outcome)

def practice(db,name):
    return [dict(r) for r in db.execute('''SELECT rev,preview,outcome,count(*) AS attempts,sum(writes) AS writes,round(avg(duration_us)) AS mean_us FROM mm_log JOIN mm_version USING(rev) WHERE name=? GROUP BY rev,preview,outcome ORDER BY rev,preview,outcome''',(name,))]

def parse_step(db, token):
    if token.startswith('@'): return legacy(db,token[1:])
    mode,field=token.split(':',1)
    return dict(mode=mode,field=field)

def cli():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('op',choices='save show history stats disable enable rollback demo'.split())
    parser.add_argument('name');parser.add_argument('steps',nargs='*')
    parser.add_argument('--db',default='skills.sqlite');parser.add_argument('--expected',type=int,default=0)
    parser.add_argument('--source',type=int);parser.add_argument('--preview',action='store_true')
    parser.add_argument('--confirm-demo',action='store_true');parser.add_argument('--lose-ack',action='store_true')
    a=parser.parse_args()
    with closing(connect(a.db)) as db:
        if a.op=='save': return revise(db,a.name,a.expected,[parse_step(db,t) for t in a.steps])
        if a.op=='rollback': return revise(db,a.name,a.expected,restore=a.source)
        if a.op in ('disable','enable'): return revise(db,a.name,a.expected,enable=a.op=='enable')
        if a.op=='show': return head(db,a.name,a.source)
        if a.op=='history': return [dict(r) for r in db.execute('SELECT rev,source,enabled,created FROM mm_version WHERE name=? ORDER BY rev',(a.name,))]
        if a.op=='stats': return practice(db,a.name)
        revision=a.expected or head(db,a.name)['rev']
        fixture=Form([dict(id='A',note='',label='')],a.lose_ack)
        return execute(db,a.name,fixture,'A',dict(note='alpha',label='checked'),revision=revision,preview=a.preview,confirm=a.confirm_demo)

if __name__=='__main__':
    try: print(json.dumps(cli(),ensure_ascii=False))
    except (ValueError,sqlite3.Error) as e: raise SystemExit(str(e))
