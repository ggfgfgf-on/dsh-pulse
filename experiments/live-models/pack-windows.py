"""Offline Windows development kit from npm's package allow-list; locked, separately accounted CPU/GPU component."""
from pathlib import Path, PurePosixPath
import hashlib,json,re,shutil,subprocess,tempfile,zipfile

if not __debug__:raise SystemExit("Keep assertions enabled")
root=Path(__file__).resolve().parents[2]
import argparse
cli=argparse.ArgumentParser(description=__doc__)
cli.add_argument("--out",type=Path,default=root.parent/"final")
cli.add_argument("--component",type=Path,default=root/".pulse-models/Pulse-models-v1.zip")
args=cli.parse_args()
dev=args.out.resolve()
dev.mkdir(exist_ok=True,parents=True)
catalog=json.loads((root/"authoring/runtime/catalog.json").read_bytes())
pack=args.component.resolve();assert pack.is_file() and pack.name==catalog["name"]
manifest=json.loads((root/"package.json").read_bytes())
version=manifest["version"];build=manifest.get("pulseBuild",1)
assert type(build) is int and 1<=build<=9999
suffix="" if build==1 else f"-r{build}"
index=dev/f"package-info{suffix}.json"
assert re.fullmatch(r"0[.][3456789][.](?:0|[1-9][0-9]{0,6})(?:-(?:preview|beta|rc)[.][1-9][0-9]{0,6})?",version),"Unsupported release version"
out=dev/f"dsh-pulse-{version}-windows-x64{suffix}.zip"
def sha(b):return hashlib.sha256(b).hexdigest()
def safe(n):
    p=PurePosixPath(n)
    assert p.as_posix()==n and not p.is_absolute() and not set(p.parts)&{"..",".",".git","__pycache__",".env"}
    assert not any(x in n for x in (":",chr(92)))
    if p.suffix.lower()==".png":
        assert n in ("node_modules/playwright-core/lib/server/chromium/appIcon.png",
                     "node_modules/playwright-core/lib/tools/dashboard/appIcon.png"),n
    assert p.suffix.lower() not in (".exe",".dll",".npz",".tgz",".pt",".sqlite",".pem",".key",".wav",".mp3",".jpg",".mp4",".docx",".xlsx",".log")
    assert not n.startswith(("experiments/road-replay/","experiments/table-transfer/"))
    assert not n.startswith("results/") or n=="results/canvas-v3/events.json"

def collect():
    npm=shutil.which("npm.cmd")
    item,=json.loads(subprocess.check_output([npm,"pack","--dry-run","--offline","--json","--ignore-scripts"],cwd=root))
    assert item["version"]==version and item["name"]=="dsh-pulse"
    files={};source=[t["path"] for t in item["files"]]+["package-lock.json"]
    assert len(source)==len(set(source))
    for name in source:
        safe(name);p=root/name;assert not p.is_symlink() and p.resolve().is_relative_to(root)
        raw=p.read_bytes();raw.decode("utf8");assert 0<len(raw)<900000 and b"\0" not in raw,name
        assert not re.search(rb"(?i)([a-z]:[\\/]+(?:users|dshwork|deepseek-harness)|[/]home[/][^/ ]+[/]|-{5}BEGIN [A-Z ]*PRIVATE KEY|gh[pousr]_[a-z0-9_]{28,}|sk-[a-z0-9_-]{28,})",raw),name
        files[name]=raw
    for name in ("authoring/screen/host.js","authoring/screen/desktop.ps1","authoring/screen/client.js","authoring/runtime/engine.py","authoring/runtime/catalog.json","MODELS.zh.md","LICENSE","COMMERCIAL.md","RELEASES.zh.md","WHITEPAPER.zh.md",
                 "native/Studio.cs","native/TurnGate.cs","native/ReceiptHistory.cs","authoring/field.js","authoring/business.js","native/SheetReview.cs","native/Delivery.cs","native/DeliveryForm.cs","authoring/delivery-session.js","test/DeliveryCheck.cs","test/AdvisorCheck.cs","experiments/research/models.lock.json","experiments/live-models/panel.mjs","authoring/runtime/automatic.py","authoring/runtime/modes.js","experiments/auto-sampler/windows.mjs","THIRD_PARTY_NOTICES.md","authoring/sense/clock-probe.js","authoring/sense/plan-live.js","visual/scene_bank.py","authoring/runtime/worker.py","experiments/field/host-clock.mjs","experiments/field/scene-duration.mjs","experiments/field/audit-63.py","experiments/field/worker-cost.py","experiments/field/host-soak.mjs","test/clock-probe.test.js"):assert name in files,name
    assert sha(files["experiments/research/models.lock.json"])==catalog["lock"]
    visual_hash=sha(files["visual/appearance-v1.json"].replace(b"\r\n",b"\n"))
    assert f'MODEL_HASH = "{visual_hash}"'.encode() in files["visual/appearance.py"],"Unexpected appearance weights"
    trained=files["visual/verifier-v1.json"].replace(b"\r\n",b"\n")
    assert f'VERIFIER_HASH = "{sha(trained)}"'.encode() in files["visual/independent.py"],"Unexpected verifier weights"
    assert json.loads(trained)["manifest"]==sha(files["experiments/research/real-objects.json"].replace(b"\r\n",b"\n"))
    for n in ("authoring/workbench.js","visual/recovery.py","visual/trajectory.py","native/FlowPlan.cs","native/FlowDesk.cs","native/FlowStore.cs","native/FlowLocal.cs","native/FlowLesson.cs","native/FlowSkills.cs","native/FlowControls.cs","native/FlowRemainder.cs","native/FlowPages.cs",
              "authoring/stage-skill.js","authoring/continuous/SKILL.md","authoring/task-session.js",
              "authoring/frame-delta.js","authoring/stage-journal.js","test/task-session.test.js","experiments/task-session.mjs",
              "authoring/window-driver.js","authoring/verified-tap.js","native/SessionWindow.cs",
              "test/WindowSessionCheck.cs","test/verified-tap.test.js","experiments/window-session.mjs",
              "native/FlowWindows.cs","native/FlowRecovery.cs","native/FlowSaveAs.cs","native/FlowReceipts.cs","native/FlowList.cs","native/FlowBinding.cs","native/FlowFind.cs","native/FlowColumns.cs","native/FlowColumnPicker.cs","authoring/sense/web-steps.js",
              "native/FlowActions.cs","native/FlowDrift.cs","native/FlowMigration.cs","authoring/visual-tracks.js","authoring/live-follow.js",
              "native/TrackEvidence.cs","authoring/track-motion.js",
              "native/InboxStore.cs","native/InboxForm.cs","authoring/inbox.js",
              "native/ProcessClock.cs","authoring/sense/process-clock.js","authoring/sense/clock-series.js",
              "MULTIMODAL.zh.md","authoring/sense/fusion.js",
              "authoring/sense/features.js",
              "authoring/sense/ensemble.js",
              "authoring/sense/assess.js",
              "authoring/sense/environment.js",
              "native/FlowChain.cs","native/FlowWeb.cs","native/FlowWebStage.cs","native/FlowWebAdvance.cs","native/FlowWebLesson.cs","native/FlowWebCoach.cs","native/FlowHybrid.cs","native/FlowRolePlan.cs","native/FlowRoleReview.cs","authoring/role-coach.js","native/FlowLink.cs","native/FlowBusiness.cs","native/FlowData.cs","native/FlowBundle.cs","native/FlowTransfer.cs","native/FlowVault.cs","authoring/flow-channel.js",
              "experiments/live-models/stage-release.py",
              "authoring/task-canvas.js","authoring/task-world.js","authoring/task-board.js","authoring/task-channel.js",
              "authoring/task-outcome.js","authoring/task-recovery.js","authoring/task-changes.js","authoring/task-checkpoint.js","authoring/task-input.js","authoring/task-goals.js","authoring/task-retarget.js","authoring/task-strategy.js","authoring/task-amend.js","authoring/task-stages.js","authoring/task-batch.js","authoring/task-evolve.js","authoring/task-crosscheck.js",
              "authoring/task-frontier.js","authoring/task-repair.js","authoring/task-watch.js",
              "authoring/task-mixed.js","authoring/task-reshape.js",
              "authoring/program-frames.js","authoring/program-analysis.js",
    "authoring/browser.js","authoring/program-browser.js","authoring/program-experience.js","authoring/program-ports.js","authoring/program-recovery.js","native/ProgramStream.cs","native/ProgramPixels.cs","native/ProgramMotion.cs",
              "authoring/frame-encoder.js","authoring/observation-worker.js","authoring/viewport-png.js","authoring/program-source.js","authoring/program-shared.js","authoring/program-outcomes.js","authoring/program-routines.js","native/ProgramFocus.cs","native/ProgramContinuity.cs","native/ProgramEnvironment.cs","native/ProgramMission.cs","authoring/program-pipeline.js","authoring/program-budget.js","authoring/program-cadence.js","native/ProgramCapture.cs","native/WindowReader.cs","native/ProgramSteering.cs","native/ProgramTimeline.cs","native/ProgramFrames.cs","native/ProgramMetrics.cs","native/ProgramOverview.cs",
              "authoring/program-assistant.js","native/ProgramWindows.cs","native/DesktopView.cs","authoring/dependencies.js","native/ProgramSeries.cs","native/ProgramTracks.cs",
              "native/ProgramCode.cs","native/ProgramMachine.cs","native/ProgramSensors.cs","native/FlowProgram.cs","authoring/program.js",
        "authoring/browser-gesture.js","authoring/action-window.js","authoring/app-feedback.js",
        "authoring/hold-timing.js","test/page-lifecycle.test.js",
        "test/follow-substitutions.py","test/follow-loss.py","test/follow-replay.py","test/observation-binding.test.js",
        "visual/appearance.py","visual/appearance-v1.json","visual/reidentify.py",
        "experiments/research/train-appearance.py","experiments/research/check-appearance.py",
        "visual/independent.py","visual/verifier-v1.json","authoring/follow-intervals.js",
        "authoring/follow-review.js","visual/semantic_review.py","test/follow-review.test.js","test/follow-semantic.py",
        "experiments/research/compare-review.py","experiments/research/review-fixture.json",
        "visual/auto_follow.py","authoring/observed-steps.js","test/program-experience.test.js",
        "experiments/research/verify-real.py","experiments/research/train-verifier.py","test/follow-transfer.py",
              "authoring/sdk.js","authoring/sdk-info.js","authoring/browser-controller.js","test/sdk.test.js","experiments/sdk-smoke.mjs",
              "native/CanvasTimeline.cs","native/CanvasRegions.cs","native/OfficeTextEvidence.cs","authoring/task-routes.js",
              "authoring/task-survey.js","authoring/task-conductor.js","authoring/task-assurance.js","authoring/task-transfer.js",
              "native/FlowEvidence.cs","authoring/task-map.js","authoring/sense/episode.js",
              "authoring/task-capacity.js","authoring/task-program.js","authoring/task-dynamics.js","authoring/task-cycle.js","authoring/task-metrics.js",
              "authoring/task-advisor.js","native/ScopedInput.cs","experiments/field/release-evidence.mjs",
              "authoring/task-pilot.js","authoring/task-corroborate.js","authoring/task-learning.js","authoring/sense/moments.js",
              "authoring/task-scout.js","authoring/task-handoff.js","authoring/task-evidence.js",
              "native/FlowVoice.cs","native/FlowCorrection.cs","native/FlowRowQueue.cs","native/FlowBatchState.cs","native/FlowGuideScan.cs","native/FlowGridSeek.cs","native/FlowScene.cs","native/FlowSceneBatch.cs","native/FlowSceneLook.cs","native/FlowCheckpoint.cs","native/CanvasTrigger.cs","native/CanvasSound.cs","native/CanvasDrag.cs","native/CanvasPursuit.cs","native/CanvasDrive.cs","native/CanvasChoice.cs","native/CanvasSequenceDrive.cs","native/FlowCanvas.cs","native/CanvasPatch.cs","native/FlowRoleMemory.cs","native/FlowSpeechGate.cs","native/FlowSteer.cs","native/FlowHandoff.cs","native/FlowRevision.cs","native/FlowSpeechPanel.cs","native/DuplexInput.cs","native/DuplexFilter.cs","native/VoiceFront.cs","authoring/sense/Wasapi.cs",
              "authoring/sense/structured.js","test/structured.test.js","experiments/sheet-labels/SheetDesk.cs",
              "experiments/sheet-labels/exercise.mjs","experiments/sheet-labels/audit-windows.py","experiments/sheet-labels/reader.mjs"):
        assert n in files,n
    lock=json.loads(files["package-lock.json"]);pkg=json.loads(files["package.json"])
    for key in ("version","name","dependencies","engines","license"):assert lock["packages"][""][key]==pkg[key]
    with tempfile.TemporaryDirectory(prefix="pulse-deps-") as tmp:
        d=Path(tmp)
        for n in ("package.json","package-lock.json"):shutil.copyfile(root/n,d/n)
        subprocess.run([npm,"ci","--offline","--omit=dev","--ignore-scripts","--no-audit","--no-fund"],cwd=d,check=True,timeout=50)
        # Load the exact files to ship against the offline install, not the
        # source tree or a developer dependency that will not be bundled.
        for name,content in files.items():
            if name not in ("package.json","package-lock.json"):
                target=d/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(content)
        audit=json.loads(subprocess.check_output(["node","experiments/inspect-tools.mjs"],cwd=d,timeout=25))
        assert audit["ok"] and {t["name"] for t in audit["tools"]}=={
            "pulse_"+key for key in ("control","flow","follow","story","rule","chain","skill","program","sense","task")} | {
            "desktop_"+key for key in ("status","screen","mouse","type","key")}
        for n,info in lock["packages"].items():
            if not n:continue
            browser=n=="node_modules/playwright-core"
            assert n.startswith("node_modules/") and (d/n/"LICENSE").is_file()
            assert info["license"]==("Apache-2.0" if browser else "MIT")
            if browser:
                assert (d/n/"NOTICE").is_file() and (d/n/"ThirdPartyNotices.txt").is_file()
            assert json.loads((d/n/"package.json").read_bytes())["version"]==info["version"]
            for p in (d/n).rglob("*"):
                if p.is_dir():continue
                assert not p.is_symlink() and p.resolve().is_relative_to(d)
                path=p.relative_to(d).as_posix();safe(path);assert path not in files;files[path]=p.read_bytes()
                # The type-only ESM entry is empty upstream. Preserve its no-op behavior for
                # existing deployment verifiers that reject zero-byte members.
                if not files[path] and path=="node_modules/@standard-schema/spec/dist/index.js":
                    files[path]=b"\n"
                assert files[path],path
    data=pack.read_bytes();assert len(data)==catalog["bytes"] and sha(data)==catalog["sha256"]
    files[".pulse-models/"+pack.name]=data
    return files,len(source)

if __name__=="__main__":
    files,sources=collect();assert len({n.casefold() for n in files})==len(files)
    assert not out.exists() and not index.exists()
    for obj in (dev/pack.name,out):assert not obj.with_suffix(".zip.sha256").exists()
    with zipfile.ZipFile(out,"x") as z:
        for name,data in sorted(files.items()):
            i=zipfile.ZipInfo("dsh-pulse/"+name,(2026,12,25,0,0,0));i.create_system=3;i.external_attr=0o100644<<16
            z.writestr(i,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=8)
    info=dict(name=out.name,build=build,size=out.stat().st_size,sha256=sha(out.read_bytes()),files=len(files),sources=sources,
              modelSHA=catalog["sha256"],hashes={k:sha(b) for k,b in sorted(files.items())})
    with index.open("x",encoding="utf8",newline="\n") as f:json.dump(info,f,indent=1);f.write("\n")
    with (dev/pack.name).open("xb") as f:f.write(files[".pulse-models/"+pack.name])
    for obj in (dev/pack.name,out):
        with obj.with_suffix(".zip.sha256").open("x",encoding="ascii",newline="\n") as f:f.write(sha(obj.read_bytes())+"  "+obj.name+"\n")
    print(json.dumps({k:v for k,v in info.items() if k!="hashes"}))
