"""Pulse procedural memory 0.1. Offline fixture only, no desktop or model calls."""
import argparse, json, re, sqlite3, time
from contextlib import closing, contextmanager

DEFAULT = dict(name='Check and prefill', field='note', mode='fill', wait_ms=250)

def validate(d):
    if not isinstance(d, dict) or set(d) != set(DEFAULT):
        raise ValueError('invalid skill schema')
    if type(d['name']) is not str or not 1 <= len(d['name'].strip()) <= 80:
        raise ValueError('invalid name')
    if d['mode'] not in ('check','fill') or d['field'] not in ('note','label'):
        raise ValueError('unsupported operation or field')
    if type(d['wait_ms']) is not int or not 1 <= d['wait_ms'] <= 5000:
        raise ValueError('invalid wait budget')
    return d

@contextmanager
def locked(db):
    with db:
        db.execute('BEGIN IMMEDIATE')
        yield

def open_db(file):
    db=sqlite3.connect(file)
    db.executescript('''
    PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS versions(
      rev INTEGER PRIMARY KEY AUTOINCREMENT, skill TEXT NOT NULL, spec TEXT NOT NULL,
      enabled INTEGER NOT NULL, source INTEGER, created TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS latest ON versions(skill,rev);
    CREATE TABLE IF NOT EXISTS practice(
      rev INTEGER NOT NULL, outcome TEXT NOT NULL, writes INTEGER NOT NULL,
      overridden INTEGER NOT NULL, duration_us INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP);
    ''')
    return db

def get(db,key,rev=None):
    row=db.execute('SELECT rev,spec,enabled,source FROM versions WHERE skill=? AND (? IS NULL OR rev=?) ORDER BY rev DESC LIMIT 1',(key,rev,rev)).fetchone()
    if not row: raise ValueError('unknown skill or revision')
    return dict(rev=row[0],spec=validate(json.loads(row[1])),enabled=bool(row[2]),source=row[3])

def change(db,key,op,expected=0,patch=None,source=None):
    if not re.fullmatch('[a-z][a-z0-9._-]{0,63}',key): raise ValueError('invalid skill key')
    with locked(db):
        current=db.execute('SELECT MAX(rev) FROM versions WHERE skill=?',(key,)).fetchone()[0] or 0
        if current!=expected or (op=='create')!=(current==0): raise ValueError('stale revision or duplicate key')
        if op=='delete':
            db.execute('DELETE FROM practice WHERE rev IN (SELECT rev FROM versions WHERE skill=?)',(key,))
            db.execute('DELETE FROM versions WHERE skill=?',(key,)); return {'deleted':key}
        prior=get(db,key) if current else dict(spec=DEFAULT,enabled=True)
        spec,enabled=prior['spec'],prior['enabled']
        if op in ('create','edit'):
            if patch is not None and not isinstance(patch,dict): raise ValueError('object required')
            spec=validate({**spec,**(patch or {})})
        elif op=='rollback':
            if not source: raise ValueError('source revision required')
            spec=get(db,key,source)['spec']  # restoring content never enables a disabled skill
        elif op in ('enable','disable'): enabled=op=='enable'
        else: raise ValueError('unknown mutation')
        db.execute('INSERT INTO versions(skill,spec,enabled,source) VALUES(?,?,?,?)',(key,json.dumps(spec),enabled,source if op=='rollback' else None))
        return get(db,key)

class Form:
    def __init__(self,rows):
        self.rows=rows; self.ready=True; self.writes=0; self.drop_ack=False
    def unique(self,key):
        found=[r for r in self.rows if r['id']==key]
        return found[0] if len(found)==1 else None
    def fill(self,row,field,value):
        row[field]=value; self.writes+=1
        if self.drop_ack: raise TimeoutError('receipt lost')

def execute(db,key,form,record,value,*,check_only=False,confirmed=False,before_commit=None):
    if type(form) is not Form: raise ValueError('offline form only')
    start=time.monotonic_ns(); initial=form.writes; skill=get(db,key); rev=skill['rev']
    spec=skill['spec']; field=spec['field']; deadline=start+spec['wait_ms']*1000000
    def work():
        if not skill['enabled']: return 'disabled'
        while not form.ready:
            if time.monotonic_ns()>=deadline: return 'timeout'
            time.sleep(.001)
        row=form.unique(record)
        if row is None or field not in row: return 'ambiguous_or_missing'
        original=row[field]
        if before_commit: before_commit()
        with locked(db):
            if db.execute('SELECT max(rev) FROM versions WHERE skill=?',(key,)).fetchone()[0]!=rev: return 'superseded'
            if time.monotonic_ns()>=deadline: return 'timeout'
            if not form.ready or form.unique(record) is not row or field not in row or row[field]!=original: return 'changed'
            if original==value: return 'matched'
            if check_only or spec['mode']=='check': return 'different'
            if not confirmed: return 'needs_confirmation'
            lost=False
            try: form.fill(row,field,value)
            except TimeoutError: lost=True
            if form.unique(record) is not row or row.get(field)!=value: return 'uncertain'
            return 'verified_after_loss' if lost else 'verified'
    status=work(); writes=form.writes-initial
    with locked(db):
        if db.execute('SELECT 1 FROM versions WHERE rev=?',(rev,)).fetchone():
            db.execute('INSERT INTO practice(rev,outcome,writes,overridden,duration_us) VALUES(?,?,?,?,?)',(rev,status,writes,int(check_only),(time.monotonic_ns()-start)//1000))
    return dict(rev=rev,outcome=status,writes=writes)

def cli(db,a):
    if a.op=='list': return db.execute('SELECT skill,max(rev) FROM versions GROUP BY skill').fetchall()
    if not a.key: raise ValueError('skill key required')
    if a.op=='show': return get(db,a.key,a.source)
    if a.op=='history': return db.execute('SELECT rev,enabled,source,created FROM versions WHERE skill=? ORDER BY rev',(a.key,)).fetchall()
    if a.op=='stats': return db.execute('SELECT rev,overridden,outcome,count(*),sum(writes) FROM practice JOIN versions USING(rev) WHERE skill=? GROUP BY rev,overridden,outcome ORDER BY rev',(a.key,)).fetchall()
    if a.op=='demo':
        form=Form([dict(id='A',note='',label='')])
        return execute(db,a.key,form,'A','example',check_only=a.check_only,confirmed=a.confirm_demo)
    patch={k:v for k,v in vars(a).items() if k in DEFAULT and v is not None}
    return change(db,a.key,a.op,a.expected,patch,a.source)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('op',choices='create list show edit history rollback enable disable delete stats demo'.split())
    p.add_argument('key',nargs='?');p.add_argument('--db',default='skills.sqlite')
    p.add_argument('--expected',type=int,default=0);p.add_argument('--source',type=int)
    for k in ['name','field','mode']: p.add_argument('--'+k)
    p.add_argument('--wait-ms',type=int);p.add_argument('--check-only',action='store_true');p.add_argument('--confirm-demo',action='store_true')
    a=p.parse_args()
    try:
        with closing(open_db(a.db)) as db: print(json.dumps(cli(db,a)))
    except (ValueError,sqlite3.Error) as e: p.error(str(e))
