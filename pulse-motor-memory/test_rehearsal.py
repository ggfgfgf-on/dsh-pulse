"""End-to-end offline checks. Score actual fixture updates, not controller write claims."""
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

import combo
import motor
import sim_form
from ledger import Ledger
from rehearsal import Pause, Rehearsal, stop


RECORD = "synthetic-record-A"
OTHER = "synthetic-record-B"
VALUES = dict(note="synthetic-note", label="synthetic-label")
ARGS = dict(name="job", record=RECORD, values=VALUES, operation="stable-test-operation",
            revision=1, generation=1)


def seed(folder):
    library, form = folder / "control.db", folder / "form.db"
    with closing(motor.open_db(library)) as db:
        motor.change(db, "prefill", "create")
    with closing(combo.connect(library)) as db:
        combo.revise(db, "job", 0, [combo.legacy(db, "prefill"), dict(mode="fill", field="label")])
    sim_form.create(form, [(RECORD, "", ""), (OTHER, "", "")])
    return library, form


def worker(folder, phase, step, mode):
    def hook(point, n):
        if (point, n) == (phase, int(step)):
            if mode == "crash":
                os._exit(73)
            print("paused", flush=True)
            if sys.stdin.readline().strip() != "go":
                os._exit(74)

    with closing(Rehearsal(folder / "control.db", folder / "form.db", **ARGS)) as host:
        print(host.run(host.confirm(), hook=hook), flush=True)


class Joint(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.library, self.form = seed(self.folder)

    def open(self, **overrides):
        host = Rehearsal(self.library, self.form, **(ARGS | overrides))
        self.addCleanup(host.close)
        return host

    def modify(self, sql, args=()):
        with closing(sqlite3.connect(self.form)) as db, db:
            db.execute(sql, args)

    def score(self, count, form=None):
        with closing(sqlite3.connect(form or self.form)) as db:
            actual = db.execute("SELECT instance,note,label FROM panel WHERE record=?", (RECORD,)).fetchone()
            other = db.execute("SELECT note,label FROM panel WHERE record=?", (OTHER,)).fetchone()
            writes = db.execute("SELECT instance,field,old,new FROM changes ORDER BY rowid").fetchall()
        self.assertEqual(other, ("", ""))
        expected = list(VALUES.items())[:count]
        self.assertEqual(writes, [(actual[0], field, "", value) for field, value in expected])
        self.assertEqual(actual[1:], tuple(dict(expected).get(k, "") for k in VALUES))

    def test_restart_is_not_authority_and_params_are_not_stored(self):
        host = self.open()
        self.assertEqual(host.run(True), "needs_confirmation")
        ticket = host.confirm()
        other = self.open()
        self.assertEqual(host.execution, other.execution)
        self.assertEqual(other.run(ticket), "needs_confirmation")
        for change in [dict(record=OTHER), dict(values=dict(VALUES, note="other")), dict(generation=2)]:
            with self.assertRaisesRegex(Pause, "binding_mismatch"):
                self.open(**change)
        self.score(0)
        self.assertEqual(host.run(ticket, lose_ack_at=1), "done")
        self.assertEqual(host.history()[0]["ack"], "lost")
        self.assertEqual(other.run(), "done")
        self.score(2)
        dump = "".join(host.db.iterdump())
        for text in [RECORD, ARGS["operation"], *VALUES.values()]:
            self.assertNotIn(text, dump)
        self.assertEqual(combo.practice(host.db, "job"), [])

    def test_checks_and_already_matched_fields_never_write(self):
        with closing(combo.connect(self.library)) as db:
            combo.revise(db, "job", 1, [dict(mode="check", field="note"), dict(mode="fill", field="label")])
        host = self.open(revision=2)
        self.assertEqual(host.run(host.confirm()), "different")
        match = self.open(operation="matched", revision=2, values=dict(note="", label=""))
        self.assertEqual(match.run(), "done")
        self.assertEqual([i["action"] for i in match.history()], ["read", "read"])
        self.score(0)

    def test_stop_after_prepare_blocks_dispatch_and_fresh_plan_has_new_generation(self):
        host = self.open()
        def pause(phase, n):
            if (phase, n) == ("prepared", 2):
                with closing(combo.connect(self.library)) as db:
                    stop(db, 1)
        self.assertEqual(host.run(host.confirm(), hook=pause), "stopped")
        self.assertEqual([r["state"] for r in host.history()], ["verified", "prepared"])
        self.assertEqual(host.db.execute("SELECT count(*) FROM dispatches").fetchone()[0], 1)
        self.assertEqual(self.open().run(), "stopped")
        with self.assertRaises(Pause):
            stop(host.db, 1)
        self.score(1)
        replacement = self.open(generation=2, operation="new-preview", values=dict(VALUES, label=""))
        self.assertEqual(replacement.run(), "done")
        self.score(1)

    def test_stop_after_effect_accounts_for_inflight_only(self):
        host = self.open()
        def halt(phase, n):
            if phase == "after_effect":
                stop(host.db, 1)
        self.assertEqual(host.run(host.confirm(), hook=halt), "stopped")
        self.assertEqual([r["state"] for r in host.history()], ["verified"])
        self.score(1)

    def test_pinned_subskill_changed_between_steps(self):
        host = self.open()
        def edit(phase, n):
            if (phase, n) == ("prepared", 2):
                with closing(motor.open_db(self.library)) as db:
                    motor.change(db, "prefill", "edit", 1, {"mode": "check"})
        self.assertEqual(host.run(host.confirm(), hook=edit), "stale_dependency")
        self.assertEqual(self.open().run(), "stale_dependency")
        self.assertEqual(host.history()[1]["state"], "prepared")
        self.score(1)

    def test_disable_and_rollback_cannot_restore_old_authority(self):
        host = self.open()
        ticket = host.confirm()
        with closing(combo.connect(self.library)) as db:
            combo.revise(db, "job", 1, enable=False)
            combo.revise(db, "job", 2, restore=1)
            combo.revise(db, "job", 3, enable=True)
        self.assertEqual(host.run(ticket), "superseded")
        with self.assertRaisesRegex(Pause, "binding_mismatch"):
            self.open(revision=4)
        self.score(0)

    def test_now_unlocked_callback_rechecks_version_and_cannot_claim_success(self):
        host = self.open()
        events = []
        def edit(phase, n):
            if (phase, n) == ("before_effect", 2):
                with closing(combo.connect(self.library)) as db:
                    events.append(combo.revise(db, "job", 1, enable=False)["rev"])
        self.assertEqual(host.run(host.confirm(), hook=edit), "uncertain")
        self.assertEqual(events, [2])
        self.assertEqual(host.run(), "needs_reconciliation")
        self.assertEqual(host.reconcile(), "uncertain")
        self.score(1)

    def test_duplicate_record_and_identity_drift(self):
        host = self.open()
        for column, value in [("instance", "other"), ("app", "other"), ("version", 2), ("owner", 10),
                              ("account", "other"), ("runtime", "other"), ("automation", "other"),
                              ("name", "other"), ("capability", "other"), ("writable", 0), ("ready", 0)]:
            with self.subTest(column=column):
                with closing(sqlite3.connect(self.form)) as db:
                    original = db.execute(f"SELECT {column} FROM panel WHERE record=?", (RECORD,)).fetchone()[0]
                ticket = host.confirm()
                self.modify(f"UPDATE panel SET {column}=? WHERE record=?", (value, RECORD))
                self.assertIn(host.run(ticket), ("target_changed", "permission_changed", "not_ready"))
                self.modify(f"UPDATE panel SET {column}=? WHERE record=?", (original, RECORD))
                self.assertEqual(host.run(ticket), "needs_confirmation")
        self.modify("UPDATE panel SET record=? WHERE record=?", (RECORD, OTHER))
        self.assertEqual(host.run(host.confirm()), "ambiguous_or_missing")
        self.assertEqual(host.history(), [])

    def test_replaced_after_unlock_does_not_receive_write(self):
        host = self.open()
        def replace(phase, n):
            if phase == "before_effect":
                self.modify("UPDATE panel SET instance=? WHERE record=?", ("replacement", RECORD))
        self.assertEqual(host.run(host.confirm(), hook=replace), "uncertain")
        with self.assertRaisesRegex(Pause, "binding_mismatch"):
            self.open()
        self.score(0)

    def test_manual_change_to_prior_field_blocks_second_step(self):
        host = self.open()
        def change(phase, n):
            if (phase, n) == ("prepared", 2):
                self.modify("UPDATE panel SET note=?,writer=NULL WHERE record=?", ("manual", RECORD))
        self.assertEqual(host.run(host.confirm(), hook=change), "prior_unverified")
        with closing(sqlite3.connect(self.form)) as db:
            self.assertEqual(db.execute("SELECT note,label FROM panel WHERE record=?", (RECORD,)).fetchone(),
                             ("manual", ""))
            self.assertEqual(db.execute("SELECT count(*) FROM changes WHERE intent IS NOT NULL").fetchone()[0], 1)

    def test_missing_receipt_does_not_turn_matching_value_into_success(self):
        host = self.open()
        def lose(phase, n):
            if phase == "before_receipt":
                self.modify("DELETE FROM receipts")
        self.assertEqual(host.run(host.confirm(), hook=lose), "uncertain")
        item, = host.history()
        with closing(Ledger(self.library)) as plain:
            with self.assertRaises(ValueError):
                plain.reconcile(item["id"], "verified", worker_exited=True)
        reopened = self.open()
        self.assertEqual(reopened.execution, host.execution)
        self.assertEqual(reopened.reconcile(), "uncertain")
        self.assertEqual(reopened.run(reopened.confirm(retry=True)), "needs_reconciliation")
        another = self.open(operation="different-operation")
        self.assertEqual(another.run(), "record_pending")
        self.assertEqual(another.history(), [])
        self.score(1)

    def test_receipt_from_different_step_is_not_evidence(self):
        host = self.open()
        def corrupt(phase, n):
            if (phase, n) == ("before_receipt", 2):
                first, second = host.history()
                self.modify("UPDATE receipts SET stamp=(SELECT stamp FROM receipts WHERE intent=?) WHERE intent=?",
                            (first["id"], second["id"]))
        self.assertEqual(host.run(host.confirm(), hook=corrupt), "uncertain")
        self.assertEqual(host.reconcile(), "uncertain")
        self.assertEqual(host.run(), "needs_reconciliation")
        self.score(2)

    def test_reject_requires_fresh_explicit_retry_and_preserves_lineage(self):
        with patch("rehearsal.time.time_ns", return_value=1_000_000_000) as now:
            host = self.open()
            self.assertEqual(host.run(host.confirm(), reject_at=1), "not_applied")
            self.score(0)
            fresh = self.open()
            self.assertEqual(fresh.run(fresh.confirm()), "retry_confirmation_required")
            self.assertEqual(fresh.run(fresh.confirm(retry=True)), "backoff")
            now.return_value += 250_000_000
            self.assertEqual(fresh.run(fresh.confirm(retry=True)), "done")
            first, second, last = fresh.history()
            self.assertEqual((first["state"], second["retry_of"], last["step"]),
                             ("not_applied", first["id"], 2))
            self.score(2)

    def test_retry_rechecks_negative_receipt_before_dispatch(self):
        with patch("rehearsal.time.time_ns", return_value=1_000_000_000) as now:
            host = self.open()
            self.assertEqual(host.run(host.confirm(), reject_at=1), "not_applied")
            now.return_value += 250_000_000

            def lose(phase, n):
                if phase == "prepared":
                    self.modify("DELETE FROM receipts")

            self.assertEqual(host.run(host.confirm(retry=True), hook=lose), "negative_unverified")
            self.assertEqual(host.db.execute("SELECT count(*) FROM dispatches").fetchone()[0], 1)
            self.score(0)

    def test_lost_prior_evidence_after_dispatch_blocks_second_write(self):
        host = self.open()

        def lose(phase, n):
            if (phase, n) == ("before_effect", 2):
                self.modify("DELETE FROM receipts")

        self.assertEqual(host.run(host.confirm(), hook=lose), "uncertain")
        self.assertEqual(self.open().run(), "needs_reconciliation")
        self.score(1)

    def test_total_budget_spans_steps_and_process_reopens(self):
        with patch("rehearsal.time.time_ns", return_value=1_000_000_000) as now:
            host = self.open()
            self.assertEqual(host.run(host.confirm(), reject_at=1), "not_applied")
            now.return_value += 250_000_000
            self.assertEqual(host.run(host.confirm(retry=True), reject_at=2), "not_applied")
            now.return_value += 499_999_999
            self.assertEqual(host.run(host.confirm(retry=True)), "backoff")
            now.return_value += 1
            self.assertEqual(host.run(host.confirm(retry=True), reject_at=2), "not_applied")
            now.return_value += 1_000_000_000
            # The child sees a time inside the deadline, so only the persisted count can stop it.
            job = subprocess.run([sys.executable, "-B", __file__, "retry", str(self.folder),
                                  str(now.return_value)], capture_output=True, text=True, timeout=12)
            self.assertEqual(job.returncode, 0, job.stderr)
            self.assertEqual(job.stdout.strip(), "retry_exhausted")
            fresh = self.open()
            self.assertEqual(fresh.run(fresh.confirm(retry=True)), "retry_exhausted")
            self.assertEqual(len(fresh.history()), 4)
            self.score(1)

    def test_retry_deadline_counts_time_while_closed(self):
        with patch("rehearsal.time.time_ns", return_value=1_000_000_000) as now:
            host = self.open()
            self.assertEqual(host.run(host.confirm(), reject_at=1), "not_applied")
            host.close()
            now.return_value += 60_000_000_000
            fresh = self.open()
            self.assertEqual(fresh.run(fresh.confirm(retry=True)), "retry_exhausted")
            self.score(0)

    def test_crash_matrix_in_both_steps(self):
        cases = [("before_prepare", None, 0), ("prepared", "prepared", 0),
                 ("before_effect", "dispatching", 0), ("after_effect", "dispatching", 1),
                 ("before_receipt", "awaiting_verify", 1), ("after_receipt", "verified", 1)]
        for n in (1, 2):
            for phase, state, delta in cases:
                with self.subTest(step=n, phase=phase), tempfile.TemporaryDirectory() as tmp:
                    library, form = seed(Path(tmp))
                    job = subprocess.run([sys.executable, "-B", __file__, tmp, phase, str(n), "crash"],
                                         capture_output=True, timeout=12)
                    self.assertEqual(job.returncode, 73, job.stderr)
                    count = n - 1 + delta
                    self.score(count, form)
                    with closing(Rehearsal(library, form, **ARGS)) as fresh:
                        self.assertEqual([r["state"] for r in fresh.history()],
                                         ["verified"] * (n - 1) + ([state] if state else []))
                        if state in ("dispatching", "awaiting_verify"):
                            self.assertEqual(fresh.run(), "needs_reconciliation")
                            self.assertEqual(fresh.reconcile(), "verified" if delta else "uncertain")
                        self.score(count, form)
                        if phase == "before_effect":
                            self.assertEqual(fresh.run(fresh.confirm(retry=True)), "needs_reconciliation")
                            self.assertEqual(fresh.reconcile(), "uncertain")
                            self.score(count, form)
                            continue
                        if count < 2:
                            self.assertEqual(fresh.run(), "needs_confirmation")
                            self.score(count, form)
                        self.assertEqual(fresh.run(fresh.confirm()), "done")
                        self.assertEqual(fresh.run(), "done")
                        self.score(2, form)

    def test_late_live_worker_and_stop(self):
        args = [sys.executable, "-B", __file__, str(self.folder), "after_effect", "1", "wait"]
        with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, text=True) as proc:
            try:
                self.assertEqual(proc.stdout.readline().strip(), "paused")
                fresh = self.open()
                self.assertEqual(fresh.reconcile(), "worker_active")
                self.assertEqual(fresh.run(fresh.confirm()), "needs_reconciliation")
                self.score(1)
                stop(fresh.db, 1)
                out, err = proc.communicate("go\n", timeout=10)
                self.assertEqual(proc.returncode, 0, err)
                self.assertEqual(out.strip(), "stopped")
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait(timeout=5)
        self.assertEqual([r["state"] for r in fresh.history()], ["verified"])
        self.score(1)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "retry":
        root = Path(sys.argv[2])
        with patch("rehearsal.time.time_ns", return_value=int(sys.argv[3])):
            with closing(Rehearsal(root / "control.db", root / "form.db", **ARGS)) as task:
                print(task.run(task.confirm(retry=True)))
    elif len(sys.argv) == 5 and sys.argv[4] in ("crash", "wait"):
        worker(Path(sys.argv[1]), *sys.argv[2:])
    else:
        unittest.main()
