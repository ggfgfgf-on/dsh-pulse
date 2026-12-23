"""Disposable, non-macro 6 x 6 Office copies; XML reader is independent of Office automation."""
import hashlib,json,os,queue,random,re,shutil,subprocess,sys,tempfile,threading,time,zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from contextlib import contextmanager
base=Path(__file__).resolve().parent;root=base.parents[1]
def digest(blob):return hashlib.sha256(blob).hexdigest()
def identity(value):return digest(json.dumps(value,sort_keys=True,ensure_ascii=True,separators=(",",":")).encode())
def load(n):return json.loads((base/(n+".json")).read_bytes())
def write(n,value):
    path=base/(n+".json")
    if path.exists():assert load(n)==value,n
    else:
        with path.open("x",encoding="utf8") as out:json.dump(value,out,ensure_ascii=False,indent=1,allow_nan=False)
def dependencies():
    try:import xlsxwriter
    except ImportError:
        wheel=Path(os.environ["PULSE_XLSXWRITER_WHEEL"])
        assert digest(wheel.read_bytes())=="4f4824234e1eaf9d95df9a8fe974585ff91d0f5e3d3f12ace5b71e443c1c6abd"
        sys.path.insert(0,str(wheel));import xlsxwriter
    from docx import Document
    return xlsxwriter,Document
apps=("excel","word");extensions=(".xlsx",".docx")
headers=["Record","Item","Group","Note","Label","Count"]
other=["Code","Revision","Category","Comment","Tag","Total"]
def generate(path,rows):
    xlsxwriter,Document=dependencies();assert not path.exists() and path.parent.name.startswith("pulse47-app-")
    if path.suffix==".xlsx":
        with xlsxwriter.Workbook(path,{"strings_to_formulas":False,"strings_to_urls":False}) as b:
            b.set_properties({"author":"Pulse local test"});tab=b.add_worksheet("Records")
            for i,row in enumerate(rows):tab.write_row(i,0,row)
    else:
        d=Document();d.core_properties.author="Pulse local test";t=d.add_table(rows=6,cols=6)
        for a,b in zip(t.rows,rows,strict=True):
            for cell,value in zip(a.cells,b,strict=True):cell.text=value
        d.save(path)
def parse(path):
    with zipfile.ZipFile(path) as z:
        assert not any((k.lower().endswith((".bin",".vba")) and not re.fullmatch(r"(?:xl|word)/printerSettings/printerSettings[0-9]+[.]bin",k)) or "externalLinks" in k for k in z.namelist()),"unexpected package part"
        assert all(b'TargetMode="External"' not in z.read(k) for k in z.namelist() if k.endswith(".rels"))
        if path.suffix==".xlsx":
            s="{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
            assert [t.get("name") for t in ET.fromstring(z.read("xl/workbook.xml")).iter(s+"sheet")]==["Records"]
            shared=["".join(t.text or "" for t in v.iter(s+"t")) for v in ET.fromstring(z.read("xl/sharedStrings.xml"))]
            data=ET.fromstring(z.read("xl/worksheets/sheet1.xml"));cells={}
            for cell in data.iter(s+"c"):
                k=cell.get("r");assert k not in cells and cell.find(s+"f") is None and cell.get("t")=="s"
                cells[k]=shared[int(cell.findtext(s+"v"))]
            assert len(cells)==36;return [[cells[str(c)+str(i)] for c in "ABCDEF"] for i in range(1,7)]
        ns="{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        xml=ET.fromstring(z.read("word/document.xml"));tables=list(xml.iter(ns+"tbl"));assert len(tables)==1
        cells=[["".join(t.text or "" for t in c.iter(ns+"t")) for c in r.findall(ns+"tc")] for r in tables[0].findall(ns+"tr")]
        assert len(cells)==6 and all(len(v)==6 for v in cells);return cells
@contextmanager
def office():
    with tempfile.TemporaryDirectory(prefix="pulse47-app-") as directory:
        path=Path(directory);exe=path/"office47.exe"
        csc=Path(os.environ["SystemRoot"])/"Microsoft.NET/Framework64/v4.0.30319/csc.exe"
        subprocess.run([str(csc),"/nologo","/optimize+","/platform:x64","/r:System.Web.Extensions.dll","/r:Microsoft.CSharp.dll","/out:"+str(exe),str(base/"OfficeWorker.cs")],check=True,timeout=20)
        p=subprocess.Popen([str(exe)],cwd=path,stdout=subprocess.PIPE,stdin=subprocess.PIPE,text=True,encoding="utf8",creationflags=subprocess.CREATE_NO_WINDOW)
        q=queue.Queue()
        def pump():
            for line in p.stdout:q.put(line)
            q.put(None)
        thread=threading.Thread(target=pump,daemon=True);thread.start()
        def receive():
            line=q.get(timeout=27);assert line,"Office child exited";response=json.loads(line)
            if not (response.get("ok") or response.get("ready")):raise RuntimeError(response)
            return response
        def app_call(request):
            p.stdin.write(json.dumps(request)+"\n");p.stdin.flush();return receive()
        try:
            info=receive();yield path,info,app_call
        finally:
            if p.poll() is None:
                p.stdin.close()
                try:p.wait(timeout=18)
                except subprocess.TimeoutExpired:p.kill();p.wait(timeout=5)
            thread.join(2);p.stdout.close()
            if p.returncode:raise RuntimeError("Office worker status "+str(p.returncode))
