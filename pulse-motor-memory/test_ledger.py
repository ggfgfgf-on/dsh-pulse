import sqlite3,subprocess,sys,tempfile,unittest,uuid
from contextlib import closing
from pathlib import Path
from ledger import Ledger

class LedgerTests(unittest.TestCase):
    def setUp(self):
        t=tempfile.TemporaryDirectory();self.addCleanup(t.cleanup);self.path=Path(t.name)/'run.db';self.l=Ledger(self.path);self.addCleanup(self.l.close);self.e=self.l.execution('demo.skill',1)
    def test_order_lock_not_held_during_side_effect(self):
        i=self.l.prepare(self.e,1,'target.a','set_value');observed=[]
        def act():
         x=sqlite3.connect(self.path,timeout=.15);x.execute('CREATE TABLE IF NOT EXISTS side(n INTEGER)');x.execute('INSERT INTO side VALUES(1)');x.commit();x.close();observed.append(1);return 'ack'
        self.assertEqual(self.l.dispatch(i,act),'awaiting_verify');self.assertEqual(observed,[1]);self.assertEqual(self.l.reconcile(i,'verified'),'verified');self.assertEqual(self.l.finish(self.e),'done')
    def test_unknown_outcome_never_retried(self):
        i=self.l.prepare(self.e,1,'target','invoke');self.l.dispatch(i,lambda:'lost');self.assertEqual(self.l.reconcile(i,'unknown'),'uncertain')
        with self.assertRaises(ValueError):self.l.retry_not_applied(i)
        with self.assertRaises(ValueError):self.l.finish(self.e)
    def test_idempotent_retry_only_after_negative_reconcile(self):
        i=self.l.prepare(self.e,1,'target','set_value');self.l.dispatch(i,lambda:'lost');self.l.reconcile(i,'not_applied');j=self.l.retry_not_applied(i)
        self.assertNotEqual(i,j);self.assertEqual(self.l.pending(self.e)[0]['attempt'],2)
        self.assertEqual(self.l.dispatch(j,lambda:'ack'),'awaiting_verify');self.l.reconcile(j,'verified');self.assertEqual(self.l.pending(self.e),[]);self.assertEqual(self.l.finish(self.e),'done')
    def test_non_idempotent_not_retried(self):
        i=self.l.prepare(self.e,1,'target','invoke');self.l.dispatch(i,lambda:'lost');self.l.reconcile(i,'not_applied')
        with self.assertRaises(ValueError):self.l.retry_not_applied(i)
    def test_unknown_or_foreign_token_rejected(self):
        with self.assertRaises(ValueError):self.l.prepare(self.e,1,'window title with spaces','invoke')
        with self.assertRaises(ValueError):self.l.dispatch(str(uuid.uuid4()),lambda:'ack')
    def test_no_raw_payload_in_database(self):
        i=self.l.prepare(self.e,1,'target.z','set_value');self.l.dispatch(i,lambda:'ack');self.l.reconcile(i,'verified')
        dump=''.join(self.l.db.iterdump())
        for secret in ('password','cell value','field data'):self.assertNotIn(secret,dump)
    def test_rejects_false_commit(self):
        i=self.l.prepare(self.e,1,'target.z','read');self.l.dispatch(i,lambda:'ack')
        with self.assertRaises(ValueError):self.l.reconcile(i,'perhaps')
        self.assertEqual(self.l.pending(self.e)[0]['state'],'awaiting_verify')

    def test_crash_boundaries_reopen_without_replay(self):
        for boundary,expected,count in [('before_prepare',None,0),('prepared','prepared',0),
                ('before_effect','dispatching',0),('after_effect','dispatching',1),
                ('before_receipt','awaiting_verify',1),('after_receipt','verified',1)]:
            with self.subTest(boundary=boundary):
                db = self.path.with_name(boundary+'.db')
                run = Ledger(db)
                e = run.execution('demo.skill',1)
                run.close()
                with closing(sqlite3.connect(str(db)+'.fixture')) as fixture:
                    fixture.execute('CREATE TABLE changes(n INTEGER)')
                    worker = Path(__file__).with_name('crash_worker.py')
                    job = subprocess.run([sys.executable,'-B',str(worker),str(db),e,boundary],capture_output=True,timeout=10)
                    self.assertEqual(job.returncode,73,job.stderr)
                    with closing(Ledger(db)) as recovered:
                        history = recovered.history(e)
                        self.assertEqual([r['state'] for r in history],[] if expected is None else [expected])
                        observed = fixture.execute('SELECT count(*) FROM changes').fetchone()[0]
                        self.assertEqual(observed,count)
                        if expected != 'verified':
                            with self.assertRaises(ValueError): recovered.finish(e)
                        if expected in ('dispatching','awaiting_verify'):
                            i = history[0]['id']
                            with self.assertRaises(ValueError): recovered.dispatch(i,lambda:'ack')
                            recovered.reconcile(i,'verified' if observed else 'not_applied',worker_exited=True)
                        if observed: self.assertEqual(recovered.finish(e),'done')
                        else:
                            with self.assertRaises(ValueError): recovered.finish(e)
                        self.assertEqual(fixture.execute('SELECT count(*) FROM changes').fetchone()[0],count)

    def test_finish_requires_all_steps_in_order(self):
        e = self.l.execution('test.flow',1,total_steps=2)
        with self.assertRaises(ValueError): self.l.finish(e)
        with self.assertRaises(ValueError): self.l.prepare(e,2,'b','read')
        i=self.l.prepare(e,1,'a','read')
        with self.assertRaises(ValueError): self.l.prepare(e,2,'b','read')
        self.l.dispatch(i,lambda:'ack');self.l.reconcile(i,'verified')
        with self.assertRaises(ValueError): self.l.prepare(e,1,'a','read')
        with self.assertRaises(ValueError): self.l.finish(e)
        j=self.l.prepare(e,2,'b','read')
        self.l.dispatch(j,lambda:'ack');self.l.reconcile(j,'verified')
        self.assertEqual(self.l.finish(e),'done')

    def test_retry_is_single_use_and_preserves_history(self):
        i=self.l.prepare(self.e,1,'a','set_value')
        self.l.dispatch(i,lambda:'lost');self.l.reconcile(i,'not_applied')
        with self.assertRaises(ValueError): self.l.finish(self.e)
        with self.assertRaises(ValueError): self.l.prepare(self.e,1,'a','set_value')
        j=self.l.retry_not_applied(i)
        self.assertEqual(self.l.pending(self.e)[0]['retry_of'],i)
        self.l.dispatch(j,lambda:'ack');self.l.reconcile(j,'verified')
        with self.assertRaises(ValueError): self.l.retry_not_applied(i)
        self.assertEqual([r['attempt'] for r in self.l.history(self.e)],[1,2])
        self.assertEqual(self.l.finish(self.e),'done')

    def test_second_connection_cannot_resolve_inflight_by_default(self):
        i=self.l.prepare(self.e,1,'a','set_value')
        def callback():
            with closing(Ledger(self.path)) as other:
                with self.assertRaises(ValueError): other.reconcile(i,'not_applied')
                with self.assertRaises(ValueError): other.dispatch(i,lambda:'ack')
            return 'ack'
        self.assertEqual(self.l.dispatch(i,callback),'awaiting_verify')

    def test_callback_exception_keeps_step_uncertain(self):
        i=self.l.prepare(self.e,1,'a','set_value')
        def fail(): raise TimeoutError('missing receipt')
        self.assertEqual(self.l.dispatch(i,fail),'uncertain')
        with self.assertRaises(ValueError): self.l.retry_not_applied(i)
        with self.assertRaises(ValueError): self.l.finish(self.e)
