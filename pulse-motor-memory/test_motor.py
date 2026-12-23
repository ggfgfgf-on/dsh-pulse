import json,os,sqlite3,subprocess,sys,tempfile,unittest
from pathlib import Path
from motor import Form, change, execute, get, open_db
class MotorTests(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.dbpath=Path(self.tmp.name)/'skills.sqlite';self.db=open_db(self.dbpath);change(self.db,'excel.fill', 'create')
 def tearDown(self):self.db.close();self.tmp.cleanup()
 def form(self):return Form([dict(id='A',note='',label='')])
 def test_restart_persists_editable_skill(self):
  change(self.db,'excel.fill','edit',expected=1,patch={'wait_ms':500});self.db.close()
  db2=open_db(self.dbpath)
  try:self.assertEqual(get(db2,'excel.fill')['spec']['wait_ms'],500)
  finally:db2.close()
 def test_optimistic_revision_rejects_stale_writer(self):
  change(self.db,'excel.fill','edit',expected=1,patch={'wait_ms':400})
  with self.assertRaisesRegex(ValueError,'stale'):change(self.db,'excel.fill','edit',expected=1,patch={'wait_ms':900})
  self.assertEqual(get(self.db,'excel.fill')['spec']['wait_ms'],400)
 def test_rollback_restores_content_but_creates_new_revision(self):
  change(self.db,'excel.fill','edit',expected=1,patch={'wait_ms':700})
  r=change(self.db,'excel.fill','rollback',expected=2,source=1)
  self.assertEqual((r['rev'],r['source'],r['spec']['wait_ms']),(3,1,250))
 def test_transient_check_never_writes(self):
  f=self.form();r=execute(self.db,'excel.fill',f,'A','x',check_only=True,confirmed=True)
  self.assertEqual((r['outcome'],r['writes'],f.writes,f.rows[0]['note']),('different',0,0,''))
  r=execute(self.db,'excel.fill',f,'A','x',confirmed=False)
  self.assertEqual((r['outcome'],f.writes),('needs_confirmation',0))
 def test_stale_revision_stops_before_write(self):
  f=self.form();r=execute(self.db,'excel.fill',f,'A','x',confirmed=True,before_commit=lambda:change(self.db,'excel.fill','edit',expected=1,patch={'wait_ms':300}))
  self.assertEqual((r['outcome'],f.writes),('superseded',0))
 def test_target_replaced_after_observation_is_not_used(self):
  f=self.form();r=execute(self.db,'excel.fill',f,'A','x',confirmed=True,before_commit=lambda:f.rows.__setitem__(0,dict(id='A',note='changed-other-owner',label='')))
  self.assertEqual((r['outcome'],f.writes,f.rows[0]['note']),('changed',0,'changed-other-owner'))
 def test_ambiguous_ids_fail_closed(self):
  f=self.form();f.rows.append(dict(id='A',note='',label=''));r=execute(self.db,'excel.fill',f,'A','x',confirmed=True)
  self.assertEqual((r['outcome'],f.writes),('ambiguous_or_missing',0))
 def test_receipt_loss_readback_prevents_duplicate(self):
  f=self.form();f.drop_ack=True;r=execute(self.db,'excel.fill',f,'A','x',confirmed=True)
  self.assertEqual((r['outcome'],f.writes,f.rows[0]['note']),('verified_after_loss',1,'x'))
  r=execute(self.db,'excel.fill',f,'A','x',confirmed=True)
  self.assertEqual((r['outcome'],r['writes'],f.writes),('matched',0,1))
 def test_timeout_does_not_write(self):
  change(self.db,'excel.fill','edit',expected=1,patch={'wait_ms':10});f=self.form();f.ready=False
  r=execute(self.db,'excel.fill',f,'A','x',confirmed=True)
  self.assertEqual((r['outcome'],f.writes),('timeout',0))
 def test_unsupported_operations_rejected(self):
  for patch in [{'mode':'shell'},{'field':'password'},{'wait_ms':99999}]:
   with self.assertRaises(ValueError):change(self.db,'excel.fill','edit',expected=get(self.db,'excel.fill')['rev'],patch=patch)
if __name__=='__main__':unittest.main(verbosity=2)
