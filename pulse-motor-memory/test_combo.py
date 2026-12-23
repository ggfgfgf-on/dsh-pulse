import json, subprocess, sys, tempfile, unittest
from pathlib import Path
import combo as c
import motor

class Chain(unittest.TestCase):
    def setUp(self):
        td=tempfile.TemporaryDirectory();self.addCleanup(td.cleanup)
        self.path=Path(td.name)/'test.db'
        self.db=c.connect(self.path);self.addCleanup(self.db.close)
        self.legacy=motor.open_db(self.path);self.addCleanup(self.legacy.close)
        motor.change(self.legacy,'prefill','create')
        self.spec=[c.legacy(self.db,'prefill'),dict(mode='fill',field='label')]
        c.revise(self.db,'job',0,self.spec)
        self.a=dict(id='A',note='',label='');self.b=dict(id='B',note='',label='')
        self.form=c.Form([self.a,self.b]);self.values=dict(note='private-note',label='private-label')
    def go(self,**kw):
        return c.execute(self.db,'job',self.form,'A',self.values,revision=1,confirm=True,**kw)
    def test_stop_then_restart(self):
        stop=[]
        r=self.go(stopped=lambda:bool(stop),hook=lambda n,f:stop.append(1) if n==2 else None)
        self.assertEqual((r['outcome'],r['writes'],self.a['label']),('stopped',1,''))
        self.db.close();self.db=c.connect(self.path);self.addCleanup(self.db.close)
        r=self.go();self.assertEqual((r['writes'],r['skipped'],self.form.writes),(1,1,2))
        self.assertEqual(self.go()['writes'],0)
    def test_reorder_receipt_loss(self):
        self.form.lose_ack=True;r=self.go(hook=lambda n,f:f.rows.reverse())
        self.assertEqual((r['outcome'],r['recovered'],r['writes']),('verified',2,2))
        self.assertEqual(self.b,dict(id='B',note='',label=''))
        self.assertNotIn('private-', ''.join(self.db.iterdump()))
    def test_dependency_edited(self):
        r=self.go(hook=lambda n,f:motor.change(self.legacy,'prefill','edit',1,{'mode':'check'}) if n==2 else None)
        self.assertEqual((r['outcome'],r['writes']),('stale_dependency',1))
        self.assertEqual(self.go()['writes'],0)
    def test_deleted(self):
        motor.change(self.legacy,'prefill','delete',1);self.assertEqual(self.go()['outcome'],'stale_dependency')
    def test_prior_changed(self):
        r=self.go(hook=lambda n,f:self.a.update(note='manual') if n==2 else None)
        self.assertEqual((r['outcome'],self.a['label']),('prior_changed',''))
    def test_replaced(self):
        r=self.go(hook=lambda n,f:f.rows.__setitem__(0,dict(self.a)))
        self.assertEqual((r['outcome'],r['writes']),('target_changed',0))
    def test_disable_during_run(self):
        r=self.go(hook=lambda n,f:c.revise(self.db,'job',1,enable=False) if n==2 else None)
        self.assertEqual((r['outcome'],r['writes']),('disabled',1))
        self.assertFalse(c.revise(self.db,'job',2,restore=1)['enabled'])
    def test_wrong_rev(self):
        c.revise(self.db,'job',1,self.spec);self.assertEqual(self.go()['outcome'],'superseded')
        with self.assertRaises(ValueError): c.revise(self.db,'job',1,self.spec)
    def test_no_consent(self):
        r=c.execute(self.db,'job',self.form,'A',self.values,revision=1)
        self.assertEqual((r['outcome'],r['writes']),('needs_confirmation',0))
    def test_check_gate(self):
        c.revise(self.db,'job',1,[dict(mode='check',field='note'),self.spec[1]])
        r=c.execute(self.db,'job',self.form,'A',self.values,revision=2,confirm=True)
        self.assertEqual((r['outcome'],r['writes']),('different',0))
    def test_invalid(self):
        for bad in [[],self.spec*2,[dict(mode='run',field='note')]]:
            with self.assertRaises(ValueError): c.revise(self.db,'job',1,bad)
    def test_cli(self):
        def cli(*args):
            return json.loads(subprocess.check_output([sys.executable,'-B',c.__file__,*args,'--db',str(self.path)]))
        cli('save','new','@prefill','fill:label')
        self.assertEqual(cli('demo','new','--preview','--confirm-demo')['writes'],0)
        self.assertEqual(cli('demo','new','--confirm-demo')['writes'],2)
        self.assertEqual(len(cli('stats','new')),2)
