"""Serve a fixed set of new documents. Never accept a path or a user-defined edit."""
import json, os, queue, runpy, sqlite3, subprocess, sys, tempfile, threading, zipfile
from pathlib import Path
from contextlib import contextmanager, closing
from xml.etree import ElementTree as ET

common = runpy.run_path(str(Path(__file__).resolve().parents[1]/"flow"/"office.py"))
check, emit, track_exit = (common[n] for n in ("check", "emit", "track_exit"))

def xml(path):
    with zipfile.ZipFile(path) as z:
        if path.suffix == ".docx":
            w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            doc = ET.fromstring(z.read("word/document.xml"))
            table, = list(doc.iter(w+"tbl"))
            check(not list(doc.iter(w+"instrText")), "unexpected field")
            return [["".join(t.text or "" for t in c.iter(w+"t")) for c in row.findall(w+"tc")] for row in table.findall(w+"tr")]
        s = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
        check([v.get("name") for v in ET.fromstring(z.read("xl/workbook.xml")).iter(s+"sheet")] == ["Records"], "bad sheet")
        shared = ["".join(t.text or "" for t in x.iter(s+"t")) for x in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(s+"si")]
        cells = {}
        for c in ET.fromstring(z.read("xl/worksheets/sheet1.xml")).iter(s+"c"):
            i, addr = int(c.findtext(s+"v")), c.get("r")
            check(addr not in cells and c.get("t")=="s" and c.find(s+"f") is None and 0<=i<len(shared), "bad value")
            cells[addr]=shared[i]
        check(len(cells)==25, "wrong dimensions")
        return [[cells[f"{col}{i}"] for col in "ABCDE"] for i in range(1,6)]

@contextmanager
def isolated(root):
    csc = Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    exe = root/"GapOffice.exe"
    subprocess.run([str(csc), "/nologo", "/platform:x64", "/r:Microsoft.CSharp.dll", "/r:System.Web.Extensions.dll",
                    "/out:"+str(exe), str(Path(__file__).with_name("GapOffice.cs"))], check=True, timeout=25, stdout=sys.stderr)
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
                print(request, file=proc.stdin, flush=True)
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

def serve(root, native, db, versions):
    db.execute("CREATE TABLE witness(serial INTEGER PRIMARY KEY, proof TEXT NOT NULL)")
    path = saved = delayed = previous = None
    serial = 0
    emit(versions)
    for line in sys.stdin:
        check(len(line)<4096, "unexpected request")
        msg = json.loads(line); op = msg["mode"]; arg = msg.get("body")
        if op == "new":
            check(arg in ("excelA","excelB","wordA","wordB"), "invalid layout")
            init=native(arg);serial=init["serial"]
            path=root/("sample"+str(serial)+(".xlsx" if arg.startswith("excel") else ".docx"))
            previous=xml(path); saved=delayed=None
            check(previous==init["created"], "initial readback")
            emit(init);continue
        check(path is not None, "no active sample")
        entry=db.execute("SELECT proof FROM witness WHERE serial=?",(serial,)).fetchone()
        if op=="read":
            emit({"rows":xml(path),"witness":int(bool(entry))});continue
        if op=="save":
            check(not entry and not saved and xml(path)==previous, "repeated or drifted")
            check(arg==dict(scope="lab",operation="op"+str(serial),owner=7,step=1,attempt=1,
                            binding=dict(instance="doc"+str(serial),version="1",context="gap"),revision=1,
                            key="K2",instance="R2",before="old2",wanted="saved2"), "unexpected dispatch")
            saved=native("save")
            check(saved["serial"]==serial and saved["observed"]==arg["wanted"] and saved["before"]==arg["before"], "wrong response")
            # Keep the original operation reply in the separate application process only.
            # Neither a receipt row nor a copy on disk is made until a later release.
            delayed=dict(**arg,state="applied",changes=1,observed=saved["observed"],afterRevision=2)
            current=xml(path)
            diffs=[(r+1,c+1) for r in range(5) for c in range(5) if previous[r][c]!=current[r][c]]
            check(diffs==[(saved["row"],saved["column"])],"wrong cell")
            emit({"row":saved["row"],"column":saved["column"],"rows":current,"witness":0});continue
        if op=="reopen":
            actual=xml(path);check(native("read")["rows"]==actual, "native and file disagree")
            emit({"rows":actual,"witness":int(bool(entry))});continue
        if op=="release":
            check(delayed and arg in ("wrong","original"), "no original response")
            answer={**delayed,"operation":"different"} if arg=="wrong" else delayed
            with db:db.execute("INSERT OR REPLACE INTO witness VALUES(?,?)",(serial,json.dumps(answer)))
            emit({"released":arg});continue
        if op=="forget":
            check(not entry, "already published");delayed=None;emit({"lost":True});continue
        if op=="receipt":
            check(arg["scope"]=="lab" and arg["operation"]=="op"+str(serial) and arg["step"]==arg["attempt"]==1,"wrong query")
            emit(None if entry is None else {**json.loads(entry[0]),"challenge":arg["challenge"]});continue
        raise RuntimeError("invalid fixture request")

if __name__ == "__main__":
    if os.name!="nt" or sys.argv[1:]!=["--isolated-office"]:raise SystemExit("Windows with Excel and Word closed is required")
    with tempfile.TemporaryDirectory(prefix="pulse-gap-") as name:
        root=Path(name)
        with isolated(root) as (versions,native), closing(sqlite3.connect(root/"witness.sqlite")) as db:
            serve(root,native,db,versions)
