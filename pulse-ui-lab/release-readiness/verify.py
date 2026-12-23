"""Offline verification of the frozen archives, source inputs and synthetic experiments."""
import sys,json,subprocess
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from package_review import root,load,sha,store,export,plan
from late_audit import audit
inputs=[
    "LATE.zh.md",
    "README.zh.md",
    "archives.json",
    "build-view.py",
    "clean-core.json",
    "clean-plugin.json",
    "clean_room.py",
    "common/SECURITY.md",
    "common/gitignore.txt",
    "core/README.md",
    "core/THIRD_PARTY_NOTICES.md",
    "core/examples/lost-reply.js",
    "core/index.js",
    "core/package-lock.json",
    "core/package.json",
    "core/test/api.test.js",
    "dsh-pulse-0.3.0-preview.48-INTERNAL.zip",
    "judge.mjs",
    "lag.py",
    "late-audit.json",
    "late-plan.json",
    "late-records.json",
    "late_audit.py",
    "mount.mjs",
    "mounted.json",
    "package_review.py",
    "plan.json",
    "plugin/MODEL_SOURCES.md",
    "plugin/README.md",
    "plugin/THIRD_PARTY_NOTICES.md",
    "plugin/package-lock.json",
    "plugin/package.json",
    "preview.mjs",
    "pulse-diagnostics-0.1.0-preview.1-REVIEW.zip",
    "summary.json",
    "tables.json",
    "tables.py",
    "tables.template.html",
    "verify.py",
    "verify_payload.py",
    "writer.py",
]
def verify(record):
    old=load("../unreceipted/release");assert old["version"]==47
    export(False);audit()
    for name,digest in old["files"].items():assert sha((root.parents[1]/"dsh-pulse"/name).read_bytes())==digest,name
    runs=load("mounted");archives=load("archives");assert runs["plugin"]["mounted"] and runs["plugin"]["calls"]==20 and not runs["plugin"]["profile"]
    for scope,expected in (("core",27),("plugin",318)):
        q=load("clean-"+scope);s=q["suite"];a=archives[scope]
        assert q["archive"]==a["sha256"] and q["packed"]==runs[scope]["entries"]==a["files"]-2
        assert s["tests"]==s["pass"]==expected and s["skipped"]==s["fail"]==s["cancelled"]==0
    assert len(inputs)==len(set(inputs)) and all((root/n).resolve().is_relative_to(root) for n in inputs)
    table=load("tables");assert len(table)==105 and table[:102]==load("../unreceipted/tables")
    table=table[-3:];assert table[0]["sections"][0]["rows"][-1][1:5]==[18,6,4,8]
    assert [r[4] for r in table[2]["sections"][0]["rows"]]==[28,12,0]
    assert all(r[1]==sum(r[2:5]) for r in table[2]["sections"][1]["rows"])
    report=dict(version=48,previousRelease=plan["previous"],files=old["files"],previous={},added=[],evidence={n:sha((root/n).read_bytes()) for n in inputs},regression=load("clean-plugin")["suite"],published=False)
    if record:assert not (root/"release.json").exists()
    else:assert (root/"release.json").exists()
    store("release",report);print(len(inputs),"inputs;",len(report["files"]),"unchanged plugin files; local only")
if __name__=="__main__":verify(sys.argv[1:]==["record"])
