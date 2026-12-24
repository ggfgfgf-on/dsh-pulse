import sys,pathlib,urllib.request,json,hashlib,collections,subprocess,concurrent.futures,tempfile,os,time,re
base=pathlib.Path(__file__).resolve().parent;tree=base/"tree";cache=base/"download"
repo="ggfgfgf-on/dsh-pulse";api="https://api.github.com/repos/"+repo;web="https://github.com/"+repo
def get(url,cap,jsonBody=False):
    for retry in range(4):
        try:
            req=urllib.request.Request(url,headers={"User-Agent":"Pulse-Verify-Public/1.0","Accept":"*/*"})
            with urllib.request.urlopen(req,timeout=42) as conn:
                assert conn.geturl().startswith("https://");raw=conn.read(cap+1);assert len(raw)<=cap
            return json.loads(raw) if jsonBody else raw
        except (OSError,ValueError,AssertionError) as err:
            if retry==3:raise RuntimeError("public fetch: "+url.rsplit("/",1)[-1]+" "+str(getattr(err,"code",type(err).__name__))) from None
            time.sleep(1+retry)
def store(file,data):
    if file.exists():assert json.loads(file.read_bytes())==data;return
    with file.open("x",encoding="utf8",newline="\n") as f:json.dump(data,f,indent=1,ensure_ascii=False);f.write("\n")
tag="v0.3.0-preview.8";commit="1219dc40eb3fdaaa232b84c3a107a11b8c87e5a4"
name="dsh-pulse-0.3.0-preview.8-windows-x64.zip";url=web+"/releases/download/"+tag+"/"+name
page=get(web+"/releases/tag/"+tag,1500000)
assert b"Pre-release" in page and commit.encode() in page and tag.encode() in page
meta=json.loads((base/"package-info.json").read_bytes())
for suffix in ("",".sha256"):
    data=get(url+suffix,4000000);assert (base/(name+suffix)).read_bytes()==data
    if not suffix: assert hashlib.sha256(data).hexdigest()==meta["sha256"] and len(data)==meta["bytes"]
import zipfile,io
blob=get("https://codeload.github.com/"+repo+"/zip/refs/tags/"+tag,10000000)
with zipfile.ZipFile(io.BytesIO(blob)) as z:
    assert z.comment.decode()==commit and z.testzip() is None
    files={t.filename.split("/",1)[1]:hashlib.sha256(z.read(t)).hexdigest() for t in z.infolist() if not t.is_dir()}
    assert files=={k:v for k,v in meta["hashes"].items() if not k.startswith("node_modules/")}
report=dict(public=True,anonymous=True,prerelease=True,tag=tag,commit=commit,download=url,release=web+"/releases/tag/"+tag,archive=name,sha256=meta["sha256"],bytes=meta["bytes"],files=len(files),research=web+"/tree/research",volume=web+"/releases/tag/research-v0.54",study=web+"/releases/tag/research-v0.59")
store(base/"public.json",report);print(tag,len(files),meta["sha256"])
