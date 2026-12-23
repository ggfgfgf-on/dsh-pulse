"""Disposable SQLite test application. Never point this at a skill library or live data."""
import hashlib
import json
import sqlite3
import uuid
from contextlib import closing, contextmanager
from dataclasses import astuple, dataclass
from pathlib import Path

from combo import FIELDS


def digest(*parts):
    data = json.dumps(parts, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(data.encode()).hexdigest()


def create(file, records):
    """Seed synthetic rows. The database itself counts updates, including no-op writes."""
    with closing(sqlite3.connect(file)) as db, db:
        db.executescript("""
            CREATE TABLE panel(
              record TEXT NOT NULL, instance TEXT PRIMARY KEY,
              app TEXT DEFAULT 'test-form', version INTEGER DEFAULT 1, owner INTEGER DEFAULT 123,
              account TEXT DEFAULT 'fixture', runtime TEXT DEFAULT 'editor.1',
              automation TEXT DEFAULT 'edit', name TEXT DEFAULT 'Editor',
              capability TEXT DEFAULT 'value', writable INTEGER DEFAULT 1, ready INTEGER DEFAULT 1,
              note TEXT NOT NULL, label TEXT NOT NULL, writer TEXT);
            CREATE TABLE receipts(intent TEXT PRIMARY KEY, stamp TEXT NOT NULL, result TEXT NOT NULL);
            CREATE TABLE changes(intent TEXT, instance TEXT, field TEXT, old TEXT, new TEXT);
        """)
        for field in FIELDS:
            db.execute(f"""CREATE TRIGGER log_{field} AFTER UPDATE OF {field} ON panel BEGIN
                INSERT INTO changes VALUES(new.writer,new.instance,'{field}',old.{field},new.{field});
            END""")
        db.executemany("INSERT INTO panel(record,instance,note,label) VALUES(?,?,?,?)",
                       ((key, uuid.uuid4().hex, note, label) for key, note, label in records))


@contextmanager
def snapshot(file, *, write=False):
    mode = "rw" if write else "ro"
    uri = Path(file).resolve().as_uri() + "?mode=" + mode
    with closing(sqlite3.connect(uri, uri=True, timeout=2)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db


class Pause(ValueError):
    """The current observation is not sufficient to continue."""


def inspect_row(db, key):
    rows = db.execute("SELECT * FROM panel WHERE record=?", (key,)).fetchall()
    if len(rows) != 1:
        raise Pause("ambiguous_or_missing")
    row = rows[0]
    if row["ready"] != 1 or row["capability"] != "value":
        raise Pause("not_ready")
    if row["writable"] != 1:
        raise Pause("permission_changed")
    identity = {k: row[k] for k in row.keys() if k not in (*FIELDS, "writer")}
    return digest(identity), row


@dataclass(frozen=True)
class Command:
    operation: str
    execution: str
    plan: str
    intent: str
    step: int
    target: str
    field: str
    action: str
    before: str
    after: str

    def stamp(self, result):
        return digest(astuple(self), result)


def require_evidence(db, key, prerequisites):
    for prior, required in prerequisites:
        if observe(db, key, prior) != required:
            raise Pause("negative_unverified" if required == "not_applied" else "prior_unverified")


def apply(file, command, key, value, expected, prerequisites, check_control, *, reject=False):
    """One synchronous app transaction. No skill or ledger write lock is held here."""
    with snapshot(file, write=True) as db:
        target, row = inspect_row(db, key)
        field = command.field
        if target != command.target or field not in FIELDS:
            raise Pause("target_changed")
        if any(digest(row[k]) != old for k, old in expected.items()):
            raise Pause("changed")
        if digest(row[field]) != command.before or digest(value) != command.after:
            raise Pause("input_changed")
        # A receipt can disappear between controller preflight and this app transaction.
        require_evidence(db, key, prerequisites)
        check_control()
        if command.action == "read":
            if row[field] != value:
                raise Pause("different")
            result = "matched"
        elif command.action != "set_value":
            raise Pause("unsupported")
        elif reject:
            result = "rejected"
        else:
            db.execute(f"UPDATE panel SET {field}=?,writer=? WHERE instance=?",
                       (value, command.intent, row["instance"]))
            result = "applied"
        db.execute("INSERT INTO receipts VALUES(?,?,?)",
                   (command.intent, command.stamp(result), result))


def observe(db, key, command):
    """Independent read-only view: receipt, actual row and trigger events must agree."""
    target, row = inspect_row(db, key)
    receipt = db.execute("SELECT * FROM receipts WHERE intent=?", (command.intent,)).fetchone()
    if target != command.target or not receipt or receipt["stamp"] != command.stamp(receipt["result"]):
        return "unknown"
    changes = db.execute("SELECT * FROM changes WHERE intent=?", (command.intent,)).fetchall()
    current = digest(row[command.field])
    if command.action == "read":
        if receipt["result"] == "matched" and not changes and current == command.after == command.before:
            return "verified"
    elif receipt["result"] == "rejected" and not changes and current == command.before:
        return "not_applied"
    elif receipt["result"] == "applied" and len(changes) == 1 and current == command.after:
        event = changes[0]
        if (event["instance"] == row["instance"] and event["field"] == command.field
                and digest(event["old"]) == command.before and digest(event["new"]) == command.after):
            return "verified"
    return "unknown"
