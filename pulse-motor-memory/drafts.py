"""Offline candidate mining. No authority to create or update executable skills."""
import argparse, hashlib, json, sqlite3, uuid
from contextlib import closing
from pathlib import Path
import combo

def connect(filename):
    db = sqlite3.connect(filename, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.executescript('''
        CREATE TABLE IF NOT EXISTS observations(
          token TEXT PRIMARY KEY, digest TEXT NOT NULL, steps TEXT NOT NULL,
          verified INTEGER NOT NULL, session TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS proposals(
          digest TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'draft'
          CHECK(status IN ('draft','dismissed')));
    ''')
    return db

def digest(data):
    return hashlib.sha256(data.encode()).hexdigest()

def token(s):
    if type(s) is not str or str(uuid.UUID(s)) != s or uuid.UUID(s).version != 4:
        raise ValueError('random UUID4 required')
    return digest(s)

def sanitize(db,row):
    if type(row) is not dict or set(row)!={'run','session','outcome','steps'}:
        raise ValueError('invalid demonstration fields')
    if row['outcome'] not in ('verified','failed','stopped','preview'):
        raise ValueError('invalid outcome')
    if type(row['steps']) is not list or not 2<=len(row['steps'])<=8:
        raise ValueError('expected 2 to 8 observed steps')
    steps=[]; passed=True
    for s in row['steps']:
        if type(s) is not dict or set(s)!={'mode','field','readback'} or type(s['readback']) is not bool:
            raise ValueError('invalid step evidence')
        passed = passed and s['readback']
        steps.append(dict(mode=s['mode'],field=s['field']))
    combo.validate(db,steps)
    if row['outcome']=='preview': return None
    spec=json.dumps(steps,sort_keys=True,separators=(',',':'))
    return (token(row['run']),digest(spec),spec,int(passed and row['outcome']=='verified'),token(row['session']))

def ingest(db,rows):
    added=0
    with combo.transaction(db):
        for row in rows:
            item=sanitize(db,row)
            if item is None: continue
            prior=db.execute('SELECT * FROM observations WHERE token=?',(item[0],)).fetchone()
            if prior:
                if tuple(prior)!=item: raise ValueError('conflicting run ID')
                continue
            db.execute('INSERT INTO observations VALUES(?,?,?,?,?)',item); added+=1
        db.execute('''INSERT OR IGNORE INTO proposals(digest)
          SELECT digest FROM observations WHERE verified=1 GROUP BY digest
          HAVING COUNT(*)>=3 AND COUNT(DISTINCT session)>=2''')
    return added

def proposals(db):
    rows=db.execute('''SELECT p.digest,p.status,o.steps,COUNT(*) AS attempts,
        SUM(o.verified) AS verified,COUNT(DISTINCT CASE WHEN o.verified=1 THEN o.session END) AS sessions
        FROM proposals p JOIN observations o USING(digest)
        GROUP BY p.digest,p.status,o.steps ORDER BY p.digest''')
    return [dict(dict(r),steps=json.loads(r['steps']),enabled=False) for r in rows]

def dismiss(db,key):
    with combo.transaction(db):
        if db.execute("UPDATE proposals SET status='dismissed' WHERE digest=?",(key,)).rowcount!=1:
            raise ValueError('unknown draft')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('op',choices=['import','list','dismiss'])
    parser.add_argument('arg',nargs='?');parser.add_argument('--db',default='drafts.sqlite')
    a=parser.parse_args()
    if a.op!='list' and not a.arg: parser.error('expected file or digest')
    with closing(connect(a.db)) as db:
        if a.op=='import':
            with Path(a.arg).open(encoding='utf8') as src:
                ingest(db,(json.loads(line) for line in src if line.strip()))
        elif a.op=='dismiss': dismiss(db,a.arg)
        print(json.dumps(proposals(db),indent=2))

if __name__=='__main__': main()
