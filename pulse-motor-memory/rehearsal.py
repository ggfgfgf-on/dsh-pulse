"""Offline combo/ledger joint experiment. Use a disposable library and sim_form only."""
import json
import os
import sqlite3
import time
from pathlib import Path

import combo
import sim_form
from ledger import Ledger, tx
from sim_form import Command, Pause, digest, inspect_row, snapshot


def _exited(pid):
    """Any live (even reused) PID or inconclusive probe blocks crash recovery."""
    if not pid or pid == os.getpid():
        return False
    if os.name == "nt":
        import _winapi
        try:
            handle = _winapi.OpenProcess(_winapi.SYNCHRONIZE, False, pid)
        except OSError as exc:
            return exc.winerror == 87  # ERROR_INVALID_PARAMETER: no such process
        try:
            return _winapi.WaitForSingleObject(handle, 0) == _winapi.WAIT_OBJECT_0
        finally:
            _winapi.CloseHandle(handle)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    except OSError:
        pass
    return False


def stop(db, generation):
    """One task channel per test library. A late stop must not cancel the new task."""
    with tx(db):
        changed = db.execute("UPDATE channel SET generation=generation+1 WHERE generation=?",
                             (generation,)).rowcount
        if changed != 1:
            raise Pause("stale_generation")
    return generation + 1


class _BoundLedger(Ledger):
    # Standalone Ledger dispatch/reconcile cannot modify these runs by ID.
    active_state = "bound"

    def __init__(self, file, check):
        super().__init__(file)
        self.check = check
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS channel(id INTEGER PRIMARY KEY CHECK(id=1), generation INTEGER);
            INSERT OR IGNORE INTO channel VALUES(1,1);
            CREATE TABLE IF NOT EXISTS bindings(
              operation TEXT PRIMARY KEY, execution TEXT NOT NULL UNIQUE, generation INTEGER NOT NULL,
              request TEXT NOT NULL, record_key TEXT NOT NULL, target TEXT NOT NULL,
              initial TEXT NOT NULL, started_ns INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS dispatches(
              intent TEXT PRIMARY KEY, worker INTEGER NOT NULL, sent_ns INTEGER NOT NULL);
        """)

    def _guard(self, execution, intent=None):
        self.check(execution)
        if intent is not None:
            if intent["retry_of"]:
                self.retry_budget(execution)
            self.db.execute("INSERT INTO dispatches VALUES(?,?,?)",
                            (intent["id"], os.getpid(), time.time_ns()))

    def retry_budget(self, execution):
        # One cumulative budget across both fields. Count dispatches, not openings.
        row = self.db.execute("""SELECT b.started_ns, max(d.sent_ns), count(i.retry_of)
            FROM bindings b JOIN intents i ON b.execution=i.execution
            JOIN dispatches d ON i.id=d.intent WHERE b.execution=? GROUP BY b.execution""",
                              (execution,)).fetchone()
        started, last, retries = row
        now = time.time_ns()
        if retries >= 2 or not started <= last <= now < started + 60_000_000_000:
            raise Pause("retry_exhausted")
        if now - last < 250_000_000 * (2 ** retries):
            raise Pause("backoff")


class Rehearsal:
    """One stable operation. Reopening it never dispatches or imports permission."""

    def __init__(self, library, form, name, record, values, *, operation, revision, generation):
        if Path(library).resolve() == Path(form).resolve():
            raise ValueError("an independent test application is required")
        if any(type(x) is not str or not x.strip() for x in (operation, name, record)):
            raise ValueError("operation, combo and record required")
        if type(generation) is not int or type(revision) is not int:
            raise ValueError("integer generation and revision required")
        self.form = Path(form).resolve()
        self.name, self.revision, self.generation = name, revision, generation
        self.operation = digest(operation)
        self.record = record
        self.values = dict(values)
        self._approval = None
        self._ledger = _BoundLedger(library, self._control)
        self.db = self._ledger.db
        try:
            self._bind()
        except BaseException:
            self.close()
            raise

    def close(self):
        self._approval = None
        self._ledger.close()

    def _request(self):
        return digest(self.operation, self.name, self.revision, self.steps, self.generation,
                      self.record, self.values)

    def _bind(self):
        # Historical definitions are still needed to audit a superseded in-flight action.
        self.steps = combo.head(self.db, self.name, self.revision)["spec"]
        fields = {s["field"] for s in self.steps}
        if set(self.values) != fields or any(type(v) is not str for v in self.values.values()):
            raise ValueError("supply the exact fields of the pinned combo")
        request = self._request()
        with snapshot(self.form) as app:
            target, row = inspect_row(app, self.record)
            initial = {k: digest(row[k]) for k in fields}
        with tx(self.db):
            prior = self.db.execute("SELECT * FROM bindings WHERE operation=?", (self.operation,)).fetchone()
            if prior:
                if prior["request"] != request or prior["target"] != target:
                    raise Pause("binding_mismatch")
                self.execution = prior["execution"]
                initial = json.loads(prior["initial"])
            else:
                self._versions()
                self.execution = self._ledger._insert_execution(self.name, self.revision, len(self.steps))
                self.db.execute("INSERT INTO bindings VALUES(?,?,?,?,?,?,?,?)",
                                (self.operation, self.execution, self.generation, request, digest(self.record),
                                 target, json.dumps(initial), time.time_ns()))
        self.target, self.initial = target, initial
        self.plan = digest(request, target, initial)

    def _versions(self):
        if self.db.execute("SELECT generation FROM channel").fetchone()[0] != self.generation:
            raise Pause("stopped")
        head = combo.head(self.db, self.name)
        if not head["enabled"] or head["rev"] != self.revision or head["spec"] != self.steps:
            raise Pause("superseded")
        try:
            combo.validate(self.db, self.steps)
        except ValueError as exc:
            raise Pause("stale_dependency") from exc

    def _control(self, execution):
        if execution != self.execution or digest(self._request(), self.target, self.initial) != self.plan:
            raise Pause("binding_mismatch")
        self._versions()
        # Do not let a second request ID hide an unresolved write on the same record.
        blocked = self.db.execute("""SELECT 1 FROM bindings JOIN intents USING(execution)
            WHERE record_key=? AND execution<>? AND state IN (?,?,?) LIMIT 1""",
            (digest(self.record), execution, "dispatching", "awaiting_verify", "uncertain")).fetchone()
        if blocked:
            raise Pause("record_pending")

    def history(self):
        return self._ledger.history(self.execution)

    def confirm(self, *, retry=False):
        """Simulated host approval, single-use and pinned to this preview and progress."""
        if type(retry) is not bool:
            raise ValueError("boolean retry flag required")
        self._control(self.execution)
        ticket = object()
        self._approval = (ticket, self.plan, self.history(), os.getpid(), retry)
        return ticket

    def _expected(self, number):
        expected = self.initial.copy()
        for step in self.steps[:number - 1]:
            field = step["field"]
            expected[field] = digest(self.values[field])
        return expected

    def _command(self, item):
        n = item["step"]
        field = self.steps[n - 1]["field"]
        return Command(self.operation, self.execution, self.plan, item["id"], n, self.target,
                       field, item["action"], self._expected(n)[field], digest(self.values[field]))

    def _preflight(self, number, rows):
        self._control(self.execution)
        prerequisites = []
        for item in rows[:number - 1]:
            if item["state"] != "verified":
                raise Pause("prior_unverified")
            prerequisites.append((self._command(item), "verified"))
        if number <= len(rows):
            current = rows[number - 1]
            # Every retry must still have the original application rejection(s).
            if current["state"] == "not_applied":
                prerequisites.append((self._command(current), "not_applied"))
            while current["retry_of"]:
                current = self._ledger._intent(current["retry_of"])
                prerequisites.append((self._command(current), "not_applied"))
        with snapshot(self.form) as app:
            target, row = inspect_row(app, self.record)
            if target != self.target:
                raise Pause("target_changed")
            sim_form.require_evidence(app, self.record, prerequisites)
            if any(digest(row[k]) != v for k, v in self._expected(number).items()):
                raise Pause("changed")
        return prerequisites

    def reconcile(self):
        """Inspect the last attempt only. Never acts on the application or resumes a plan."""
        rows = self._ledger._latest(self.execution)
        if not rows:
            return "no_intent"
        item = rows[-1]
        state = item["state"]
        if state not in ("dispatching", "awaiting_verify", "uncertain"):
            return state
        exited = False
        if state == "dispatching":
            owner = self.db.execute("SELECT worker FROM dispatches WHERE intent=?",
                                    (item["id"],)).fetchone()
            if not owner or not _exited(owner[0]):
                return "worker_active"
            exited = True
        try:
            with snapshot(self.form) as app:
                verdict = sim_form.observe(app, self.record, self._command(item))
        except (Pause, sqlite3.Error):
            verdict = "unknown"
        return self._ledger.reconcile(item["id"], verdict, worker_exited=exited)

    def run(self, ticket=None, *, hook=None, lose_ack_at=None, reject_at=None):
        """Run or explicitly resume. Hooks and simulated host faults are for tests only."""
        grant, self._approval = self._approval, None
        approved = (grant is not None and ticket is grant[0] and
                    grant[1:4] == (self.plan, self.history(), os.getpid()))
        retry = approved and grant[4]
        notify = hook or (lambda phase, n: None)
        try:
            rows = self._ledger._latest(self.execution)
            if rows and rows[-1]["state"] in ("dispatching", "awaiting_verify", "uncertain"):
                return "needs_reconciliation"
            for n, step in enumerate(self.steps, 1):
                item = rows[n - 1] if n <= len(rows) else None
                if item and item["state"] == "verified":
                    continue
                self._preflight(n, rows)
                field = step["field"]
                different = self._expected(n)[field] != digest(self.values[field])
                if different and step["mode"] == "check":
                    return "different"
                if different and not approved:
                    return "needs_confirmation"
                action = "set_value" if different else "read"
                notify("before_prepare", n)
                if item is None:
                    self._ledger.prepare(self.execution, n, "t" + self.target[:63], action)
                elif item["state"] == "not_applied" or item["retry_of"]:
                    if not retry:
                        return "retry_confirmation_required"
                    self._ledger.retry_budget(self.execution)
                    if item["state"] == "not_applied":
                        self._ledger.retry_not_applied(item["id"])
                rows = self._ledger._latest(self.execution)
                current = rows[n - 1]
                if current["action"] != action or current["state"] != "prepared":
                    return "progress_changed"
                command = self._command(current)
                notify("prepared", n)
                prerequisites = self._preflight(n, rows)

                def effect():
                    notify("before_effect", n)
                    sim_form.apply(self.form, command, self.record, self.values[field], self._expected(n),
                                   prerequisites, lambda: self._control(self.execution), reject=n == reject_at)
                    notify("after_effect", n)
                    return "lost" if n == lose_ack_at else "ack"

                self._ledger.dispatch(command.intent, effect)
                notify("before_receipt", n)
                result = self.reconcile()
                if result != "verified":
                    return result
                notify("after_receipt", n)
                rows = self._ledger._latest(self.execution)
            self._preflight(len(self.steps) + 1, rows)
            state = self.db.execute("SELECT state FROM executions WHERE id=?", (self.execution,)).fetchone()[0]
            return "done" if state == "done" else self._ledger.finish(self.execution)
        except Pause as paused:
            return str(paused)
