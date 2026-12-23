import json, tempfile, unittest, uuid
from pathlib import Path
from contextlib import closing
import drafts as d

def sample(session,outcome='verified'):
    return dict(run=str(uuid.uuid4()),session=session,outcome=outcome,steps=[dict(mode='check',field='note',readback=True),dict(mode='fill',field='label',readback=True)])

class Drafts(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.file=Path(tmp.name)/'draft.sqlite'
        self.db=d.connect(self.file);self.addCleanup(self.db.close)
        self.a,self.b=str(uuid.uuid4()),str(uuid.uuid4())
        self.rows=[sample(self.a),sample(self.b),sample(self.a)]
    def test_repeat_and_sessions(self):
        d.ingest(self.db,[self.rows[0]]*4);self.assertEqual(d.proposals(self.db),[])
        d.ingest(self.db,[sample(self.a),sample(self.a)]);self.assertEqual(d.proposals(self.db),[])
        d.ingest(self.db,self.rows);r,=d.proposals(self.db)
        self.assertEqual((r['verified'],r['sessions'],r['enabled']),(5,2,False))
    def test_no_evidence(self):
        bad=sample(self.b);bad['steps'][1]['readback']=False
        d.ingest(self.db,self.rows[:2]+[bad]+[sample(self.b,o) for o in ('failed','stopped','preview')]);self.assertFalse(d.proposals(self.db))
        d.ingest(self.db,self.rows);r,=d.proposals(self.db);self.assertEqual((r['attempts'],r['verified']),(6,3))
    def test_order(self):
        self.rows[2]['steps'].reverse();d.ingest(self.db,self.rows);self.assertFalse(d.proposals(self.db))
    def test_atomic_conflict(self):
        with self.assertRaises(ValueError):d.ingest(self.db,self.rows+[dict(self.rows[0],outcome='failed')])
        self.assertEqual(self.db.execute('SELECT count(*) FROM observations').fetchone()[0],0)
    def test_private_data(self):
        for extra in [dict(value='private'),dict(mode='shell'),dict(readback=1),dict(field='password')]:
            r=sample(self.a);r['steps'][0].update(extra)
            with self.assertRaises(ValueError):d.ingest(self.db,[r])
        d.ingest(self.db,self.rows);dump=''.join(self.db.iterdump())
        for text in [self.a,self.rows[0]['run'],'private','mm_version','mm_log']: self.assertNotIn(text,dump)
    def test_persist_dismiss(self):
        d.ingest(self.db,self.rows);r,=d.proposals(self.db);d.dismiss(self.db,r['digest'])
        with closing(d.connect(self.file)) as db:
            d.ingest(db,[sample(self.b)]);r,=d.proposals(db);self.assertEqual(r['status'],'dismissed')
    def test_live_library_unchanged(self):
        with closing(d.combo.connect(self.file)) as db:
            d.combo.revise(db,'base',0,[{'mode':'check','field':'label'}]);before=d.combo.head(db,'base')
            d.ingest(self.db,self.rows);self.assertEqual(d.combo.head(db,'base'),before)
            self.assertEqual(db.execute('SELECT count(*) FROM mm_version').fetchone()[0],1)

    def test_fixture(self):
        from demo_traces import demonstrate
        d.ingest(self.db,[demonstrate(self.a if i<2 else self.b,i,i==3) for i in range(4)])
        r,=d.proposals(self.db)
        self.assertEqual((r["verified"],r["attempts"],r["enabled"]),(3,4,False))
