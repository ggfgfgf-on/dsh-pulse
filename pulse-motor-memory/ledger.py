"""Offline ledger experiment. No UIA adapter, approval or evidence authentication."""
import re
import sqlite3
import uuid
from contextlib import contextmanager

ACTIONS = {'read', 'set_value', 'invoke', 'scroll'}


@contextmanager
def tx(db):
    db.execute('BEGIN IMMEDIATE')
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


def token(value):
    if not isinstance(value, str) or not re.fullmatch(r'[a-z][a-z0-9._-]{0,63}', value):
        raise ValueError('invalid token')


class Ledger:
    active_state = 'active'

    def __init__(self, file):
        self.db = sqlite3.connect(file, timeout=1, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript('''
            CREATE TABLE IF NOT EXISTS executions(
              id TEXT PRIMARY KEY, skill TEXT NOT NULL, rev INTEGER NOT NULL,
              total_steps INTEGER NOT NULL, state TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS intents(
              id TEXT PRIMARY KEY, execution TEXT NOT NULL, step INTEGER NOT NULL,
              target TEXT NOT NULL, action TEXT NOT NULL, state TEXT NOT NULL,
              attempt INTEGER NOT NULL DEFAULT 1, retry_of TEXT UNIQUE, ack TEXT,
              UNIQUE(execution, step, attempt));
        ''')
        if 'total_steps' not in {r['name'] for r in self.db.execute('PRAGMA table_info(executions)') }:
            self.close()
            raise ValueError('legacy ledger lacks step counts; keep for review and use a new ledger')

    def close(self):
        self.db.close()

    def execution(self, skill, rev, total_steps=1):
        with tx(self.db):
            return self._insert_execution(skill, rev, total_steps)

    def _insert_execution(self, skill, rev, total_steps):
        token(skill)
        if type(rev) is not int or rev < 1 or type(total_steps) is not int or not 1 <= total_steps <= 8:
            raise ValueError('revision and 1 to 8 steps required')
        e = str(uuid.uuid4())
        self.db.execute('INSERT INTO executions VALUES(?,?,?,?,?)',
                        (e, skill, rev, total_steps, self.active_state))
        return e

    def _active(self, e):
        row = self.db.execute('SELECT total_steps FROM executions WHERE id=? AND state=?',
                              (e, self.active_state)).fetchone()
        if not row:
            raise ValueError('execution not active')
        return row['total_steps']

    def _latest(self, e):
        return self.db.execute('''
            SELECT id, step, target, action, state, attempt, retry_of, ack FROM intents i
            WHERE execution=? AND NOT EXISTS (
              SELECT 1 FROM intents j WHERE j.execution=i.execution
              AND j.step=i.step AND j.attempt>i.attempt) ORDER BY step''', (e,)).fetchall()

    def prepare(self, e, step, target, action):
        if type(step) is not int or step < 1 or action not in ACTIONS:
            raise ValueError('invalid intent')
        token(target)
        i = str(uuid.uuid4())
        with tx(self.db):
            count = self._active(e)
            done = self._latest(e)
            if step > count or step != len(done)+1 or any(r['state'] != 'verified' for r in done):
                raise ValueError('expected the next step after verified predecessors')
            self.db.execute("INSERT INTO intents(id,execution,step,target,action,state) VALUES(?,?,?,?,?,'prepared')",
                            (i, e, step, target, action))
        return i

    def _intent(self, i):
        row = self.db.execute('SELECT * FROM intents WHERE id=?', (i,)).fetchone()
        if not row:
            raise ValueError('unknown intent')
        self._active(row['execution'])
        return row

    def _guard(self, execution, intent=None):
        """Subclasses may check local control state in the dispatch/finish transaction."""

    def dispatch(self, i, action_fn):
        if not callable(action_fn):
            raise ValueError('callable required')
        with tx(self.db):
            row = self._intent(i)
            if row['state'] != 'prepared':
                raise ValueError('not prepared')
            self._guard(row['execution'], row)
            self.db.execute("UPDATE intents SET state='dispatching' WHERE id=?", (i,))
        # The callback is outside the transaction. A hard exit leaves dispatching unresolved.
        try:
            ack = action_fn()
        except Exception:
            ack = 'exception'
        else:
            if ack not in ('ack', 'lost'):
                ack = 'invalid'
        state = 'awaiting_verify' if ack in ('ack', 'lost') else 'uncertain'
        with tx(self.db):
            changed = self.db.execute("UPDATE intents SET state=?,ack=? WHERE id=? AND state='dispatching'",
                                      (state, ack, i)).rowcount
            if changed != 1:
                raise ValueError('dispatch ownership changed')
        return state

    def reconcile(self, i, observation, *, worker_exited=False):
        # Test harness must first join a crashed worker. These inputs are NOT verified receipts.
        if observation not in ('verified', 'not_applied', 'unknown'):
            raise ValueError('invalid observation')
        with tx(self.db):
            current = self._intent(i)['state']
            if current == 'dispatching' and worker_exited is not True:
                raise ValueError('worker may still be running')
            if current not in ('dispatching', 'awaiting_verify', 'uncertain'):
                raise ValueError('not unresolved')
            final = 'uncertain' if observation == 'unknown' else observation
            self.db.execute('UPDATE intents SET state=? WHERE id=?', (final, i))
        return final

    def retry_not_applied(self, i):
        with tx(self.db):
            old = self._intent(i)
            if old['state'] != 'not_applied' or old['action'] != 'set_value':
                raise ValueError('retry requires a reconciled negative set_value result')
            if self.db.execute('SELECT 1 FROM intents WHERE retry_of=?', (i,)).fetchone():
                raise ValueError('retry already exists')
            j = str(uuid.uuid4())
            self.db.execute('''INSERT INTO intents(id,execution,step,target,action,state,attempt,retry_of)
                               VALUES(?,?,?,?,?,'prepared',?,?)''',
                            (j,old['execution'],old['step'],old['target'],old['action'],old['attempt']+1,i))
        return j

    def pending(self, e):
        return [dict(r) for r in self._latest(e) if r['state'] != 'verified']

    def finish(self, e):
        with tx(self.db):
            count = self._active(e)
            self._guard(e)
            rows = self._latest(e)
            if len(rows) != count or any(r['step'] != n or r['state'] != 'verified'
                                         for n, r in enumerate(rows, 1)):
                raise ValueError('all required steps must be verified')
            self.db.execute("UPDATE executions SET state='done' WHERE id=?", (e,))
        return 'done'

    def history(self, e):
        return [dict(r) for r in self.db.execute('''SELECT id,step,action,state,attempt,retry_of,ack
               FROM intents WHERE execution=? ORDER BY step,attempt''', (e,))]
