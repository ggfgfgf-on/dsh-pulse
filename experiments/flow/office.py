"""Test-only host: three self-created documents, native reopen, OOXML, separate test journal."""
import json, os, queue, sqlite3, subprocess, sys, tempfile, threading, time, zipfile
from contextlib import closing, contextmanager
from copy import deepcopy
from pathlib import Path
from xml.etree import ElementTree as ET

APPS = ("base", "inbox", "report")

def check(ok, msg):
    if not ok:
        raise RuntimeError(msg)

def emit(value):
    print(json.dumps(value, separators=(",", ":"), allow_nan=False), flush=True)

def read_xml(root, app):
    if app == "report":
        with zipfile.ZipFile(root/"report.docx") as doc:
            w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            xml = ET.fromstring(doc.read("word/document.xml"))
            tables = list(xml.iter(w+"tbl"))
            check(len(tables) == 1 and not list(xml.iter(w+"instrText")), "unexpected field")
            return [["".join(t.text or "" for t in c.iter(w+"t")) for c in row.findall(w+"tc")] for row in tables[0].findall(w+"tr")]
    with zipfile.ZipFile(root/(app+".xlsx")) as doc:
        s = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
        layout = ET.fromstring(doc.read("xl/workbook.xml"))
        check([t.get("name") for t in layout.iter(s+"sheet")] == ["Queue"], "sheet changed")
        shared = ["".join(t.text or "" for t in v.iter(s+"t")) for v in ET.fromstring(doc.read("xl/sharedStrings.xml")).iter(s+"si")]
        cells = {}
        for c in ET.fromstring(doc.read("xl/worksheets/sheet1.xml")).iter(s+"c"):
            key, i = c.get("r"), int(c.findtext(s+"v"))
            check(c.get("t") == "s" and key not in cells and c.find(s+"f") is None and 0 <= i < len(shared), "unexpected cell")
            cells[key] = shared[i]
        check(len(cells) == 30, "sheet size changed")
        return [[cells[f"{col}{row}"] for col in "ABCDE"] for row in range(1, 7)]

def track_exit(identifiers):
    # Only wait on the two processes started after the empty-host check. Never close other applications.
    import ctypes as c
    from ctypes import wintypes as wt
    kernel = c.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.argtypes = (wt.DWORD, wt.BOOL, wt.DWORD)
    kernel.OpenProcess.restype = wt.HANDLE
    kernel.WaitForSingleObject.argtypes = (wt.HANDLE, wt.DWORD)
    kernel.WaitForSingleObject.restype = wt.DWORD
    kernel.CloseHandle.argtypes = (wt.HANDLE,)
    handles = []
    try:
        for ident in identifiers:
            handle = kernel.OpenProcess(0x100000, False, ident)  # SYNCHRONIZE only
            check(handle, "could not wait for own application")
            handles.append(handle)
    except Exception:
        for handle in handles: kernel.CloseHandle(handle)
        raise
    def wait():
        try:
            for handle in handles:
                check(kernel.WaitForSingleObject(handle, 12000) == 0, "test Office instance still exiting")
        finally:
            for handle in handles: kernel.CloseHandle(handle)
    return wait

@contextmanager
def isolated(root):
    csc = Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    exe = root/"FlowOffice.exe"
    subprocess.run([str(csc), "/nologo", "/platform:x64", "/r:Microsoft.CSharp.dll", "/r:System.Web.Extensions.dll",
                    "/out:"+str(exe), str(Path(__file__).with_name("FlowOffice.cs"))], check=True, timeout=25, stdout=sys.stderr)
    with subprocess.Popen([str(exe)], cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          creationflags=subprocess.CREATE_NO_WINDOW, encoding="utf-8") as proc:
        lines = queue.Queue()
        def receive():
            for line in proc.stdout:
                lines.put(line)
            lines.put(None)
        reader = threading.Thread(target=receive, daemon=True)
        reader.start()
        drain = None
        def call(request=None):
            if request is not None:
                print(request if request == "read" else json.dumps(request), file=proc.stdin, flush=True)
            reply = lines.get(timeout=35)
            check(reply, "test host exited")
            value = json.loads(reply)
            check("error" not in value, "fixture refused at "+str(value.get("stage"))+": "+str(value.get("error")))
            return value
        try:
            versions = call()
            check(versions.get("ready"), "close Office before the isolated test")
            drain = track_exit(versions.pop("created"))
            yield versions, call
        finally:
            proc.stdin.close()
            try:
                proc.wait(timeout=25)
            except subprocess.TimeoutExpired:
                proc.kill();proc.wait(timeout=10)
            reader.join(3)
            if drain: drain()
            if sys.exc_info()[0] is None:
                check(proc.returncode == 0, "could not start or close isolated Office")

def run(root, native, db, versions):
    def actual(): return {n:read_xml(root,n) for n in APPS}
    state = native("read")
    check(state == actual(), "initial native and XML differ")
    revisions = {name:1 for name in APPS}
    db.execute("CREATE TABLE journal(scope TEXT,op TEXT,step INTEGER,attempt INTEGER,proof TEXT,PRIMARY KEY(scope,op,step,attempt))")
    def snapshot():
        check(state == actual(), "unexpected file change")
        return {n:{"binding":{"instance":n,"version":"v1","context":"local"},"revision":revisions[n],
                   "rows":[dict(key=a,instance=b,value=c) for a,b,c,_,_ in state[n]]} for n in APPS}
    emit({**versions, "initial":snapshot()})
    for count, line in enumerate(sys.stdin):
        check(count < 400 and len(line) < 4096, "unexpected request")
        request = json.loads(line)
        mode = request["mode"]
        if mode == "read":
            emit(snapshot());continue
        if mode == "done":
            check(state == native("read") == actual(), "native final read mismatch")
            emit({"final":snapshot(),"journal":db.execute("SELECT count(*) FROM journal").fetchone()[0]});return
        body = request["body"]
        key = tuple(body[k] for k in ("scope","operation","step","attempt"))
        row = db.execute("SELECT proof FROM journal WHERE scope=? AND op=? AND step=? AND attempt=?",key).fetchone()
        if mode == "resolve":
            emit(None if not row else {**json.loads(row[0]),"challenge":body["challenge"]});continue
        check(mode == "dispatch" and not row and body["scope"] == "fixture" and body["owner"] == 1 and body["attempt"] == 1, "duplicate or foreign intent")
        app = body["binding"]["instance"]
        check(app in ("report","inbox") and snapshot()[app]["binding"] == body["binding"] and body["revision"] == revisions[app], "binding changed")
        next_state = deepcopy(state)
        match, = [r for r in next_state[app] if r[0] == body["key"]]
        check(match[1:3] == [body["instance"],body["before"]] and match[2] != body["wanted"], "target mismatch")
        match[2] = body["wanted"]
        started = time.perf_counter()
        reply = native(dict(app=app,key=match[0],proposed=match[2],expected=json.dumps(state[app],separators=(",",":"))))
        check(reply["reopened"] == next_state[app] and actual() == next_state, "save or collateral mismatch")
        cells = [(n,r,c) for n in state for r in range(6) for c in range(5) if state[n][r][c]!=next_state[n][r][c]]
        check(len(cells)==1 and cells[0][0]==app and cells[0][2]==2,"unintended edit")
        state = next_state;revisions[app]+=1
        # Synthetic witness only, never a native Office operation ID.
        proof = dict(**body,state="applied",changes=1,observed=reply["reopened"][cells[0][1]][2],afterRevision=revisions[app])
        with db:
            db.execute("INSERT INTO journal VALUES(?,?,?,?,?)", (*key,json.dumps(proof)))
        emit(dict(app=app, key=match[0], row=cells[0][1]+1, revision=revisions[app], saved=match[2],
                  reopened=True, sideCells=89, elapsedMs=round((time.perf_counter()-started)*1000,3)))

if __name__ == "__main__":
    if os.name != "nt" or sys.argv[1:] != ["--isolated-office"]:
        raise SystemExit("Use the isolated test runner from Windows, with Excel and Word closed.")
    with tempfile.TemporaryDirectory(prefix="pulse-desk-") as directory:
        root = Path(directory)
        with isolated(root) as (versions, native), closing(sqlite3.connect(root/"witness.sqlite")) as db:
            run(root, native, db, versions)
