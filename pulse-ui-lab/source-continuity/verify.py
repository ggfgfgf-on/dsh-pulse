"""Audit the extracted Pulse 52 archive. No audio devices, desktop, network, or DSH profile."""
from pathlib import Path
import hashlib,json,shutil,subprocess,sys,tempfile,zipfile
root=Path(__file__).resolve().parent;sys.path.insert(0,str(root))
from package import checkfiles,safe,hash_bytes as sha
from project import load,save,pins
assert __debug__ and sys.argv[1:] in ([],["record"],["--pixels"])
p=load("plan");current=load("public");kit=load("package-info");tests=load("verified")
assert current["anonymous"] and current["public"] and current["prerelease"] and current["tag"]=="v"+p["build"]
assert current["commit"]=="09cc8e8647a2f451354dc0913c7244d689d86d63" and p["previous"]=="bea5294ca27451a2218cb5eccf0198e8b3e8c938"
sources,links=checkfiles();assert len(sources)==current["files"]==kit["source"]==210 and links==kit["links"]
assert tests["results"]["pass"]==tests["results"]["tests"]==357 and tests["host"]["checks"]==13 and tests["host"]["calls"]==20 and not tests["host"]["profile"]
assert tests["display"]=="Pulse" and len(tests["demo"])==4 and len(tests["sources"])==2 and tests["experiments"]==load("synthetic")["checks"]
assert all(json.loads(sources["locale/"+lang+".json"])["meta"]["title"]=="Pulse" for lang in ("en","zh"))
archive=root/current["archive"];assert sha(archive.read_bytes())==current["sha256"]==kit["sha256"]==tests["sha256"]=="3415e4fa36083df884978c397a52e0e51e08022dd3e115632547de7003c31dc9"
assert (root/(archive.name+".sha256")).read_text().strip()==current["sha256"]+"  "+archive.name
support={"../temporal-events/extra-15-0.json.gz":"f976cb69e9fa84fee0a3ea6817c84c95ab5eb7f3b00780d62e24f53edad7fb55","../temporal-events/extra-training.json":"9b3a54c77955f45f2c934dd606c775f8e784ce3a9681e9ab81aa8751c5784fcc","../unreceipted/contrast-0.json":"30bb334fe0eeb748683dacd373b04d6c3d83dca5013e378b87715107353040c0","../unreceipted/contrast-1.json":"51cb70cde245728566d6d10b6e5fc574fde2581ff07e4782b6d09b2037245b15","../async-recovery/SpeechCheck.cs":"06ef2942ae82a27ef32f11fbf2ff7d57cc82f9c0ea66f6600cd3465cbb4c411f","../unreceipted/probe.json":"5bc02df1f5f7db14c04de766a6a7e863b08cb030516c14f41bb01b51f10056b2","../causal-reads/tables.json":"24fe0e9569eeeffc5616377abfec80444014b8a77f4f23993b003184daa393a8"}
pins(support)
inputs=["Canvas.cs","PROTOCOL.zh.md","PairLab.cs","README.zh.md","RESIDUAL.zh.md","RETRY.zh.md","VISUAL.zh.md","anonymous.py","audio-audit.json","audio-first.json","audio-pilot.json","audio-repeat.json","audio-repeat.mjs","audio.mjs","audit_audio.py","audit_feedback.py","audit_vision.py","authoring-note.zh.md","build-view.py","capture.mjs","captured-sources.json","compile.mjs","dsh-pulse-0.3.0-preview.5-windows-x64.zip","dsh-pulse-0.3.0-preview.5-windows-x64.zip.sha256","feedback-52901-aba.json.gz","feedback-52901-aged.json.gz","feedback-52901-blank.json.gz","feedback-52901-cross.json.gz","feedback-52901-crowd.json.gz","feedback-52901-hidden.json.gz","feedback-52901-migrate.json.gz","feedback-52901-reset.json.gz","feedback-52901-rollback.json.gz","feedback-52901-second.json.gz","feedback-52901-steady.json.gz","feedback-52901-swap.json.gz","feedback-audit.json","feedback-capture.json","feedback.mjs","formal-52011-aba.json.gz","formal-52011-aged.json.gz","formal-52011-blank.json.gz","formal-52011-cross.json.gz","formal-52011-crowd.json.gz","formal-52011-hidden.json.gz","formal-52011-migrate.json.gz","formal-52011-reset.json.gz","formal-52011-rollback.json.gz","formal-52011-second.json.gz","formal-52011-steady.json.gz","formal-52011-swap.json.gz","formal-52012-aba.json.gz","formal-52012-aged.json.gz","formal-52012-blank.json.gz","formal-52012-cross.json.gz","formal-52012-crowd.json.gz","formal-52012-hidden.json.gz","formal-52012-migrate.json.gz","formal-52012-reset.json.gz","formal-52012-rollback.json.gz","formal-52012-second.json.gz","formal-52012-steady.json.gz","formal-52012-swap.json.gz","formal-52013-aba.json.gz","formal-52013-aged.json.gz","formal-52013-blank.json.gz","formal-52013-cross.json.gz","formal-52013-crowd.json.gz","formal-52013-hidden.json.gz","formal-52013-migrate.json.gz","formal-52013-reset.json.gz","formal-52013-rollback.json.gz","formal-52013-second.json.gz","formal-52013-steady.json.gz","formal-52013-swap.json.gz","formal-52014-aba.json.gz","formal-52014-aged.json.gz","formal-52014-blank.json.gz","formal-52014-cross.json.gz","formal-52014-crowd.json.gz","formal-52014-hidden.json.gz","formal-52014-migrate.json.gz","formal-52014-reset.json.gz","formal-52014-rollback.json.gz","formal-52014-second.json.gz","formal-52014-steady.json.gz","formal-52014-swap.json.gz","formal-capture.json","host.mjs","mount.mjs","package-info.json","package.py","payload.json","pilot-52000-blank.json.gz","pilot-52000-crowd.json.gz","pilot-52000-reset.json.gz","pilot-52000-steady.json.gz","pilot-52000-swap.json.gz","pilot-capture.json","pipe-release.json","pipe-release.mjs","pipe.json","pipe.mjs","pixels-feedback.json","pixels-formal.json","pixels-legacy.json","pixels-pilot.json","pixels-visual.json","plan.json","preview.mjs","prior.json","project.py","public.json","release-notes.zh.md","replay.mjs","residual.mjs","sep-extra.json","sep-first.json","sep-repeat.json","separate.mjs","synthetic.json","tables.json","tables.py","tables.template.html","terms.json","timing.json","timing.py","verdicts-feedback.json","verdicts-formal.json","verdicts-legacy.json","verdicts-pilot.json","verdicts-visual.json","verified.json","verify.py","verify_kit.py","vision-audit.json","visual-52011-swap.json.gz","visual-52012-swap.json.gz","visual-52013-swap.json.gz","visual-52014-swap.json.gz","visual-capture.json","visual.mjs"]
assert len(inputs)==len(set(inputs))==142 and len(load("tables"))==117
out=dict(version=52,previous=p["previous"],commit=current["commit"],program={n:sha(v) for n,v in sources.items()},regression=tests["results"],support=support,evidence={n:sha((root/n).read_bytes()) for n in inputs})
assert (root/"release.json").exists()==(sys.argv[1:]!=["record"])
if sys.argv[1:]!=["record"]:assert out==load("release")
with tempfile.TemporaryDirectory(prefix="pulse52-check-") as tmp:
    base=Path(tmp);isolated=base/"pulse-ui-lab"/root.name;isolated.mkdir(parents=True)
    with zipfile.ZipFile(archive) as z:
        assert len(z.infolist())==len(kit["hashes"])==1100 and z.testzip() is None
        for n,h in kit["hashes"].items():
            safe(n);data=z.read("dsh-pulse/"+n);assert sha(data)==h,n
            if not n.startswith("node_modules/"):assert sha(sources[n])==h,n
            dest=base/"dsh-pulse-github"/n;assert dest.resolve().is_relative_to(base)
            dest.parent.mkdir(exist_ok=True,parents=True)
            with dest.open("xb") as f:f.write(data)
    for name in inputs:
        if name in ("replay.mjs","plan.json") or name.startswith(("pixels-","verdicts-")):shutil.copyfile(root/name,isolated/name)
    subprocess.run(["node","replay.mjs"],cwd=isolated,check=True,timeout=45)
if "--pixels" in sys.argv:subprocess.run([sys.executable,"-I","-B","project.py","legacy","pilot","formal","visual","feedback"],cwd=root,check=True,timeout=480)
for script in ["audit_vision","audit_audio","audit_feedback","timing","tables"]:
    subprocess.run([sys.executable,"-I","-B",script+".py"],cwd=root,check=True,timeout=60)
save("release",out);print(len(inputs),"evidence files;",len(support),"support files;",len(sources),"sources;",kit["total"],"ZIP entries verified")
