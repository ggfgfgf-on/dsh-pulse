import json, subprocess, sys, tempfile, unittest
from pathlib import Path
from motor import Form, change, execute, get, open_db

class Lifecycle(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        self.file=Path(tmp.name)/'demo.sqlite'
        self.db=open_db(self.file); self.addCleanup(self.db.close)
        change(self.db,'prefill','create')
        self.f=Form([dict(id='A',note=''),dict(id='B',note='other')])
    def cmd(self,*args):
        data=subprocess.check_output([sys.executable,'-B',str(Path(__file__).with_name('motor.py')),*args,'prefill','--db',str(self.file)])
        return json.loads(data)
    def test_process_restart_and_rollback(self):
        self.assertEqual(self.cmd('demo','--confirm-demo','--check-only')['writes'],0)
        self.assertEqual(self.cmd('demo','--confirm-demo')['writes'],1)
        self.cmd('edit','--mode','check','--expected','1')
        self.assertEqual(self.cmd('demo','--confirm-demo')['writes'],0)
        self.cmd('rollback','--expected','2','--source','1')
        self.assertEqual(self.cmd('demo','--confirm-demo')['writes'],1)
        self.assertEqual(len(self.cmd('stats')),4)
    def test_reorder(self):
        r=execute(self.db,'prefill',self.f,'A','mark',confirmed=True,before_commit=self.f.rows.reverse)
        self.assertEqual((r['writes'],[a['note'] for a in self.f.rows]),(1,['other','mark']))
    def test_disable_survives_rollback(self):
        change(self.db,'prefill','disable',1); change(self.db,'prefill','rollback',2,source=1)
        self.assertEqual(execute(self.db,'prefill',self.f,'A','Y',confirmed=True)['outcome'],'disabled')
        self.assertEqual(self.f.writes,0)
    def test_delete_during_run(self):
        execute(self.db,'prefill',self.f,'A','Y')
        r=execute(self.db,'prefill',self.f,'A','Y',confirmed=True,before_commit=lambda:change(self.db,'prefill','delete',1))
        self.assertEqual((r['outcome'],self.f.writes),('superseded',0))
        self.assertEqual(self.db.execute('SELECT count(*) FROM practice').fetchone()[0],0)
    def test_ambiguous(self):
        self.f.rows[1]['id']='A';execute(self.db,'prefill',self.f,'A','x',confirmed=True);self.assertEqual(self.f.writes,0)
    def test_drop_and_retry(self):
        self.f.drop_ack=True
        outcomes=[execute(self.db,'prefill',self.f,'A','mark',confirmed=True)['outcome'] for i in range(2)]
        self.assertEqual(outcomes,['verified_after_loss','matched']);self.assertEqual(self.f.writes,1)
    def test_replaced(self):
        execute(self.db,'prefill',self.f,'A','x',confirmed=True,before_commit=lambda:self.f.rows.__setitem__(0,dict(self.f.rows[0])))
        self.assertEqual(self.f.writes,0)
    def test_stale(self):
        change(self.db,'prefill','edit',1,patch={'wait_ms':120})
        with self.assertRaises(ValueError): change(self.db,'prefill','disable',1)
    def test_unconfirmed(self):
        self.assertEqual(execute(self.db,'prefill',self.f,'A','x')['outcome'],'needs_confirmation');self.assertEqual(self.f.writes,0)
    def test_timeout(self):
        change(self.db,'prefill','edit',1,patch={'wait_ms':5});self.f.ready=False
        self.assertEqual(execute(self.db,'prefill',self.f,'A','x',confirmed=True)['outcome'],'timeout')
    def test_edit_invalidates_old_task(self):
        r=execute(self.db,'prefill',self.f,'A','X',confirmed=True,before_commit=lambda:change(self.db,'prefill','edit',1,patch={'field':'label'}))
        self.assertEqual((r['outcome'],self.f.writes),('superseded',0))
    def test_reject_unknown_skill_action(self):
        with self.assertRaises(ValueError):change(self.db,'prefill','edit',1,patch={'mode':'other'})
if __name__=='__main__': unittest.main()
