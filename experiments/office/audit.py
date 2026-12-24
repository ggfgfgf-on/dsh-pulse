"""Disposable two-app audit. No parameters for an existing file, credentials, or actions."""
import hashlib
import json
import multiprocessing as mp
import os
from pathlib import Path
import queue
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from contextlib import closing, contextmanager
from xml.etree import ElementTree as ET


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def digest(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def expected(count):
    state = {app: [[f"cell{i}x{j}" for j in range(1, 7)] for i in range(1, 7)] for app in ("book", "note")}
    for step in range(count):
        state[("book", "note")[step % 2]][2][2 + step // 2] = f"verified{step}"
    return state


def read_xml(root):
    with zipfile.ZipFile(root / "book.xlsx") as book:
        s = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
        layout = ET.fromstring(book.read("xl/workbook.xml"))
        require([v.get("name") for v in layout.iter(s+"sheet")] == ["Records"], "sheet changed")
        shared = ["".join(t.text or "" for t in v.iter(s+"t"))
                  for v in ET.fromstring(book.read("xl/sharedStrings.xml")).iter(s+"si")]
        cells = {}
        for cell in ET.fromstring(book.read("xl/worksheets/sheet1.xml")).iter(s+"c"):
            key = cell.get("r")
            require(key not in cells and cell.get("t") == "s" and cell.find(s+"f") is None, "unsupported cell")
            index = int(cell.findtext(s+"v"))
            require(0 <= index < len(shared), "bad index")
            cells[key] = shared[index]
        require(len(cells) == 36, "spreadsheet shape changed")
        grid = [[cells[f"{key}{row}"] for key in "ABCDEF"] for row in range(1, 7)]
    with zipfile.ZipFile(root / "note.docx") as note:
        w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        tables = list(ET.fromstring(note.read("word/document.xml")).iter(w+"tbl"))
        require(len(tables) == 1, "table changed")
        rows = [["".join(t.text or "" for t in c.iter(w+"t")) for c in row.findall(w+"tc")]
                for row in tables[0].findall(w+"tr")]
    return {"book": grid, "note": rows}


@contextmanager
def office(root):
    compiler = Path(os.environ["SystemRoot"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    exe = root / "Fixture.exe"
    subprocess.run([str(compiler), "/nologo", "/platform:x64", "/r:Microsoft.CSharp.dll",
                    "/r:System.Web.Extensions.dll", "/out:"+str(exe), str(Path(__file__).with_name("Fixture.cs"))],
                   check=True, timeout=30)
    app = subprocess.Popen([str(exe)], cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                           encoding="utf8", creationflags=subprocess.CREATE_NO_WINDOW)
    messages = queue.Queue()

    def pump():
        for line in app.stdout:
            messages.put(line)
        messages.put(None)

    def call(step):
        if step is not None:
            print(step, file=app.stdin, flush=True)
        line = messages.get(timeout=40)
        require(line, "Office fixture ended")
        result = json.loads(line)
        require("error" not in result, "Office fixture refused: "+str(result.get("error")))
        return result

    reader = threading.Thread(target=pump, daemon=True)
    reader.start()
    try:
        ready = call(None)
        require(ready.get("ready"), "close Office before running the isolated audit")
        yield ready, call
    finally:
        app.stdin.close()
        try:
            app.wait(timeout=25)
        except subprocess.TimeoutExpired:
            app.kill()
            app.wait(timeout=8)
        reader.join(2)
        app.stdout.close()
        require(app.returncode == 0, "Office did not exit cleanly; check for existing Office sessions")


def controller(root, step, pipe):
    # The fixture owner, not the controller, has access to the two Office objects.
    # A new run ID never changes the stable business step. No replay fallback.
    with closing(sqlite3.connect(root / "intents.db", timeout=2)) as db:
        db.execute("PRAGMA synchronous=FULL")
        db.execute("CREATE TABLE IF NOT EXISTS step(id INTEGER PRIMARY KEY, fingerprint TEXT, phase TEXT)")
        db.execute("BEGIN IMMEDIATE")
        if step and not db.execute("SELECT 1 FROM step WHERE id=? AND phase='checked'", (step-1,)).fetchone():
            db.rollback()
            pipe.send("blocked")
            return
        require(0 <= step < 8, "outside fixture")
        intent = digest([step, expected(step), expected(step+1)])
        prior = db.execute("SELECT fingerprint,phase FROM step WHERE id=?", (step,)).fetchone()
        if prior:
            db.commit()
            require(prior[0] == intent, "operation changed")
            pipe.send("reconcile")
        else:
            db.execute("INSERT INTO step VALUES (?,?,'intent')", (step, intent))
            db.commit()
            pipe.send("prepared")
            if pipe.recv() != "continue":
                return
            pipe.send("dispatch")
        observed = pipe.recv()
        with closing(sqlite3.connect((root / "witness.db").as_uri()+"?mode=ro", uri=True)) as journal, journal:
            proof = journal.execute("SELECT fingerprint,after_hash FROM witness WHERE id=?", (step,)).fetchone()
        if proof != (intent, digest(expected(step+1))) or proof[1] != observed:
            db.execute("UPDATE step SET phase='intent' WHERE id=?", (step,))
            db.commit()
            pipe.send("unresolved")
            return
        db.execute("UPDATE step SET phase='checked' WHERE id=? AND fingerprint=?", (step, intent))
        db.commit()
        pipe.send("checked")


@contextmanager
def run_controller(root, step):
    ctx = mp.get_context("spawn")
    parent, child = ctx.Pipe()
    process = ctx.Process(target=controller, args=(root, step, child))
    process.start()
    child.close()

    def receive():
        require(parent.poll(10), "controller did not answer")
        return parent.recv()

    try:
        yield parent.send, receive, process
    finally:
        parent.close()
        process.join(timeout=5)
        if process.is_alive():
            process.kill()
            process.join(timeout=4)
            raise RuntimeError("unexpected controller timeout")
        process.close()


def audit(root, call):
    def read():
        from_app = call("read")
        require(from_app == read_xml(root), "application and XML disagree")
        return from_app

    def crash(proc):
        proc.kill()
        proc.join(5)
        require(proc.exitcode not in (0, None), "failed to interrupt controller")

    require(read() == expected(0), "initial fixtures")
    with closing(sqlite3.connect(root / "witness.db")) as journal, journal:
        journal.execute("CREATE TABLE witness(id INTEGER PRIMARY KEY, fingerprint TEXT, after_hash TEXT)")
    counts = {"saves": 0, "sideCells": 0, "reconciled": 0, "interruptions": 0, "blocked": 0}
    # Crash with the first intent committed but no dispatch. The isolated negative-case
    # ledger must not authorize a replay, even for a matching value from a different step.
    early = root / "before-dispatch"
    early.mkdir()
    with closing(sqlite3.connect(early / "witness.db")) as witness, witness:
        witness.execute("CREATE TABLE witness(id INTEGER PRIMARY KEY, fingerprint TEXT, after_hash TEXT)")
        witness.execute("INSERT INTO witness VALUES (0,?,?)", (digest([1, expected(1), expected(2)]), digest(expected(1))))
    with run_controller(early, 0) as (_, receive, proc):
        require(receive() == "prepared", "early intent missing")
        crash(proc)
    with run_controller(early, 0) as (send, receive, proc):
        require(receive() == "reconcile", "replayed after pre-dispatch crash")
        send(digest(expected(1)))
        require(receive() == "unresolved", "accepted an unrelated witness")
    with run_controller(early, 1) as (_, receive, proc):
        require(receive() == "blocked", "bypassed an unrelated witness")
    require(read() == expected(0), "unexpected pre-dispatch write")
    counts.update(preDispatchCrashBlocked=1, wrongReceiptBlocked=1)
    for step in range(8):
        with run_controller(root, step) as (send, receive, process):
            require(receive() == "prepared", "non-unique step")
            before = read()
            require(before == expected(step), "cross-application precondition changed")
            send("continue")
            require(receive() == "dispatch", "missing dispatch")
            after = expected(step+1)
            saved = call(step)["reopened"]
            require(saved == after[("book", "note")[step % 2]], "bad save")
            counts["saves"] += 1
            observed = read()
            require(observed == after, "target or collateral change")
            counts["sideCells"] += 71
            if step != 7:
                # An external fixture journal, NOT a native Office business receipt.
                with closing(sqlite3.connect(root / "witness.db")) as journal, journal:
                    journal.execute("INSERT INTO witness VALUES(?,?,?)",
                                    (step, digest([step, before, after]), digest(observed)))
            if step in (1, 4, 7):
                crash(process)
                counts["interruptions"] += 1
            else:
                send(digest(observed))
                require(receive() == "checked", "evidence rejected")
        with run_controller(root, step) as (send, receive, process):
            require(receive() == "reconcile", "duplicate dispatch")
            send(digest(read()))
            require(receive() == ("unresolved" if step == 7 else "checked"), "incorrect recovery")
            if step in (1, 4):
                counts["reconciled"] += 1
        if step == 7:
            with run_controller(root, 8) as (_, receive, process):
                require(receive() == "blocked", "advanced over unresolved action")
                counts["blocked"] += 1
    return counts


if __name__ == "__main__":
    if os.name != "nt" or sys.argv[1:] != ["--isolated-office"]:
        sys.exit("Use python -I -B experiments/office/audit.py --isolated-office on a Windows test machine with Office closed.")
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="pulse-flow-") as directory:
        root = Path(directory)
        with office(root) as (versions, call):
            counts = audit(root, call)
    print(json.dumps({"isolated": True, "nativeBusinessReceipt": False, **versions, **counts,
                      "durationMs": round((time.monotonic()-started)*1000)}))
