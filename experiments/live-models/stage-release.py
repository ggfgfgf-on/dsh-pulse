"""Verify or stage a Pulse Windows archive beside an existing version; never edit a DSH profile."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import tempfile
import zipfile

def need(ok, message):
    if not ok:
        raise ValueError(message)

def digest(contents):
    return hashlib.sha256(contents).hexdigest()

def read_file(path, maximum):
    st = path.lstat()
    need(stat.S_ISREG(st.st_mode) and 0 < st.st_size <= maximum and not linked(st), "Unsafe file or size: " + path.name)
    return path.read_bytes()

def linked(st):
    return stat.S_ISLNK(st.st_mode) or bool(getattr(st, "st_file_attributes", 0) & 1024)

def folder(path):
    for part in [path, *path.parents]:
        st = part.lstat()
        need(stat.S_ISDIR(st.st_mode) and not linked(st), "Expected a physical local directory")
    return path.resolve(strict=True)

def accept(name):
    parts = PurePosixPath(name).parts
    need(parts and not name.startswith("/") and not any(c in name for c in (chr(92), ":", chr(0))), "Unsafe archive path")
    need(len(name) <= 230 and "/".join(parts) == name, "Ambiguous archive path")
    for part in parts:
        need(part not in (".", "..") and not part.endswith((".", " ")) and not any(ord(c) < 32 or c in '<>"|?*' for c in part), "Unsafe component")
        need(not re.fullmatch("(?i)(aux|con|nul|prn|conin[$]|conout[$]|com[1-9¹²³]|lpt[1-9¹²³])", part.split(".")[0].rstrip()), "Reserved name")

def release_rank(version, build):
    core, _, prerelease = version.partition("-")
    number = tuple(map(int, core.split(".")))
    if not prerelease:
        return (number, 3, 0, build)
    channel, serial = prerelease.split(".")
    return (number, {"preview": 0, "beta": 1, "rc": 2}[channel], int(serial), build)

def inspect_package(package, expected):
    folder(package.parent)
    raw = read_file(package, 128 * 1024 * 1024)
    need(re.fullmatch("[0-9a-f]{64}", expected) and digest(raw) == expected, "Archive SHA-256 mismatch")
    suffix = re.search(r"-r([1-9][0-9]{0,3})[.]zip$", package.name)
    build = int(suffix[1]) if suffix else 1
    tail = f"-r{build}" if build > 1 else ""
    index = json.loads(read_file(package.with_name(f"package-info{tail}.json"), 2 * 1024 * 1024))
    match = re.fullmatch(r"dsh-pulse-(0[.][3456789][.](?:0|[1-9][0-9]{0,6})(?:-(?:preview|beta|rc)[.][1-9][0-9]{0,6})?)-windows-x64" + tail + r"[.]zip", package.name)
    need(match and index["name"] == package.name and index["sha256"] == expected and index["size"] == len(raw), "Wrong version or index")
    hashes = index["hashes"]
    need(isinstance(hashes, dict) and 0 < len(hashes) == index["files"] <= 8000, "Invalid index size")
    need(len({n.casefold() for n in hashes}) == len(hashes), "Duplicate paths")
    folded = {name.casefold() for name in hashes}
    directories = {}
    for name, value in hashes.items():
        for parent in PurePosixPath(name).parents:
            key = str(parent).casefold()
            need(key not in folded and directories.setdefault(key, parent) == parent, "Ambiguous path prefix")
        accept(name)
        need(re.fullmatch("[0-9a-f]{64}", value), "Missing member SHA-256")
    need(hashes.get(".pulse-models/Pulse-models-v1.zip") == index["modelSHA"], "Model index mismatch")
    from io import BytesIO
    with zipfile.ZipFile(BytesIO(raw)) as archive:
        entries = archive.infolist()
        need(len(entries) == len(hashes) and len({i.filename for i in entries}) == len(entries), "Duplicate member")
        need(sum(i.file_size for i in entries) < 256 * 1024 * 1024, "Expanded size limit")
        for info in entries:
            prefix = "dsh-pulse/"
            name = info.filename[len(prefix):]
            need(info.filename.startswith(prefix) and info.orig_filename == info.filename and name in hashes, "Wrong member")
            need(stat.S_ISREG(info.external_attr >> 16) and 0 < info.file_size <= 32 * 1024 * 1024, "Unsupported entry")
            need(digest(archive.read(info)) == hashes[name], "Damaged member: " + name)
        manifest = json.loads(archive.read("dsh-pulse/package.json"))
        need(index.get("build",1) == manifest.get("pulseBuild",1) == build, "Package build mismatch")
        need(manifest["name"] == "dsh-pulse" and manifest["version"] == match[1], "Manifest version mismatch")
        lock = json.loads(archive.read("dsh-pulse/package-lock.json"))
        root = lock["packages"][""]
        need(lock["name"] == manifest["name"] and lock["version"] == match[1] and
             all(root[key] == manifest[key] for key in ("name", "version", "dependencies", "engines", "license")),
             "Manifest and dependency lock do not match")
        for dependency, version in manifest["dependencies"].items():
            need(lock["packages"]["node_modules/" + dependency]["version"] == version, "Unpinned production dependency")
        for path, detail in lock["packages"].items():
            if not path:
                continue
            need(path.startswith("node_modules/") and path + "/LICENSE" in hashes, "Incomplete dependency: " + path)
            installed = json.loads(archive.read("dsh-pulse/" + path + "/package.json"))
            need(installed["name"] == path.rsplit("node_modules/", 1)[1] and installed["version"] == detail["version"],
                 "Dependency does not match lock: " + path)
        catalog = json.loads(archive.read("dsh-pulse/authoring/runtime/catalog.json"))
        component = ".pulse-models/Pulse-models-v1.zip"
        need(catalog["name"] == "Pulse-models-v1.zip" and catalog["sha256"] == hashes[component] and
             catalog["bytes"] == archive.getinfo("dsh-pulse/" + component).file_size, "Model component mismatch")
        sources = sum(not k.startswith(("node_modules/", ".pulse-models/")) for k in hashes)
        need(sources == index["sources"] and all(k in hashes for k in
             ("index.js", "bridge.js", "LICENSE", "COMMERCIAL.md", "cordis.patch.yml")), "Missing distribution files")
    return match[1], build, hashes, raw

def install_name(version, build):
    return version if build == 1 else f"{version}-r{build}"

def tree(path, hashes):
    path = folder(path)
    entries = set()
    def unreadable(error):
        raise error
    for root, dirs, files in os.walk(path, followlinks=False, onerror=unreadable):
        for d in dirs:
            need(not linked((Path(root) / d).lstat()), "Linked directory in installation")
        for file in files:
            p = Path(root) / file
            name = p.relative_to(path).as_posix()
            need(name in hashes and digest(read_file(p, 32 * 1024 * 1024)) == hashes[name], "Unexpected or changed: " + name)
            entries.add(name)
    need(entries == set(hashes), "Incomplete installation")

def stage(base, directory, hashes, raw):
    from io import BytesIO
    target = base / directory
    need(not os.path.lexists(target), "A version directory already exists. Use --check instead.")
    # A failed extraction can only remove the temporary directory created here.
    temp = Path(tempfile.mkdtemp(prefix=".pulse-stage-", dir=base))
    try:
        with zipfile.ZipFile(BytesIO(raw)) as archive:
            for name in hashes:
                p = temp / "dsh-pulse" / name
                p.parent.mkdir(exist_ok=True, parents=True)
                with p.open("xb") as out:
                    out.write(archive.read("dsh-pulse/" + name))
        tree(temp / "dsh-pulse", hashes)
        need(not os.path.lexists(target), "Version appeared while staging")
        temp.rename(target)
    finally:
        if temp.exists():
            shutil.rmtree(temp)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package", required=True, type=Path)
    parser.add_argument("--sha256", required=True)
    parser.add_argument("--base", type=Path, help="Existing local parent containing version directories")
    parser.add_argument("--fallback-package",type=Path,help="With --check: also verify a different, older installed version against its own archive")
    parser.add_argument("--fallback-sha256",help="Independent expected digest of the fallback archive")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--inspect", action="store_true", help="Verify the release and index without an installation or extraction")
    mode.add_argument("--check", action="store_true", help="Check an existing rollback or current directory")
    mode.add_argument("--stage", action="store_true", help="Extract to a new version directory only")
    args = parser.parse_args()
    pair = args.fallback_package is not None or args.fallback_sha256 is not None
    if pair and not (args.check and args.fallback_package and args.fallback_sha256):
        parser.error("--fallback-package and --fallback-sha256 must be supplied together with --check")
    if args.inspect and args.base is not None:
        parser.error("--inspect checks the archive only; omit --base")
    if not args.inspect and args.base is None:
        parser.error("--stage and --check require --base")
    version, build, hashes, raw = inspect_package(args.package.absolute(), args.sha256.lower())
    directory = install_name(version, build)
    if args.inspect:
        print(json.dumps({"mode":"inspect", "version":version, "build":build, "members":len(hashes), "sha256":args.sha256.lower(),
                          "modelSHA":hashes[".pulse-models/Pulse-models-v1.zip"],
                          "profileChanged":False, "runtimeSwitched":False, "userDataChecked":False}))
        return
    base = folder(args.base.absolute())
    if args.stage:
        stage(base, directory, hashes, raw)
    else:
        tree(base / directory / "dsh-pulse", hashes)
    report = {"version":version, "build":build, "members":len(hashes), "mode":"stage" if args.stage else "check",
              "folder":str(base / directory / "dsh-pulse"), "profileChanged":False, "runtimeSwitched":False, "userDataChecked":False}
    if pair:
        other, old_build, previous, _ = inspect_package(args.fallback_package.absolute(), args.fallback_sha256.lower())
        need(release_rank(other, old_build) < release_rank(version, build), "Expected a different, older fallback version")
        tree(base / install_name(other, old_build) / "dsh-pulse", previous)
        component = ".pulse-models/Pulse-models-v1.zip"
        report["fallback"] = {"version":other, "build":old_build, "members":len(previous), "folder":str(base / install_name(other, old_build) / "dsh-pulse"),
            "componentMatches":previous[component]==hashes[component],
            "changed":sum(hashes[k]!=previous[k] for k in hashes.keys() & previous.keys()),
            "currentOnly":len(hashes.keys() - previous.keys()), "fallbackOnly":len(previous.keys() - hashes.keys()),
            "hasSkillSetReader":"native/FlowBundle.cs" in previous, "hasWebLesson":"native/FlowWebLesson.cs" in previous,
            "hasWebStages":all(n in previous for n in ("native/FlowWebStage.cs", "native/FlowWebAdvance.cs")),
            "hasExactFields":all(n in previous for n in ("native/FlowBinding.cs", "native/FlowFind.cs")),
            "hasGridColumns":all(n in previous for n in ("native/FlowColumns.cs", "native/FlowColumnPicker.cs")),
            "hasReroute":"native/FlowSteer.cs" in previous, "hasRoleHints":"native/FlowRoleMemory.cs" in previous,
            "hasRowQueue":"native/FlowRowQueue.cs" in previous,
            "hasProtectedQueue":"native/FlowBatchState.cs" in previous, "hasGridSeek":"native/FlowGridSeek.cs" in previous,
            "hasTaskScene":all(n in previous for n in ("authoring/task-board.js", "native/FlowScene.cs")),
            "hasCanvas":all(n in previous for n in ("authoring/task-canvas.js", "native/FlowCanvas.cs", "native/CanvasPatch.cs")),
            "hasTaskOutcomes":all(n in previous for n in ("authoring/task-outcome.js", "authoring/task-recovery.js")),
            "hasTaskChanges":"authoring/task-changes.js" in previous,
            "hasTaskJournal":all(n in previous for n in ("authoring/task-checkpoint.js", "native/FlowCheckpoint.cs")),
            "hasCanvasTrigger":"native/CanvasTrigger.cs" in previous,
            "hasInputConditions":all(n in previous for n in ("authoring/task-input.js", "native/CanvasSound.cs", "native/CanvasDrag.cs")),
            "hasPursuit":"native/CanvasPursuit.cs" in previous,
            "hasGoalDraft":"authoring/task-goals.js" in previous,
            "hasGoalEdit":"authoring/task-retarget.js" in previous,
            "hasFeedbackDrive":"native/CanvasDrive.cs" in previous,
            "hasChoice":"native/CanvasChoice.cs" in previous,
            "hasRouteStrategy":"authoring/task-strategy.js" in previous,
            "hasDriveSequence":"native/CanvasSequenceDrive.cs" in previous,
            "hasTaskAmend":"authoring/task-amend.js" in previous,
            "hasTaskStages":"authoring/task-stages.js" in previous,
            "hasSceneBatch":all(n in previous for n in ("authoring/task-batch.js","native/FlowSceneBatch.cs")),
            "hasStageEvolution":"authoring/task-evolve.js" in previous,
            "hasAdaptiveGrant":"authoring/task-capacity.js" in previous,
            "hasVisualRegions":"native/CanvasRegions.cs" in previous,
            "hasVisualTimeline":"native/CanvasTimeline.cs" in previous,
            "hasOfficeText":"native/OfficeTextEvidence.cs" in previous,
            "hasControlDirectory":"authoring/task-survey.js" in previous,
            "hasGuidedContinuation":"authoring/task-conductor.js" in previous,
            "hasTaskFileComparison":"native/FlowEvidence.cs" in previous,
            "hasRoleMigration":"authoring/task-transfer.js" in previous,
            "hasScoutHandoff":all(n in previous for n in ("authoring/task-scout.js","authoring/task-handoff.js","authoring/task-evidence.js")),
            "hasMixedGoals":all(n in previous for n in ("authoring/task-reshape.js","authoring/task-mixed.js")),
            "hasOutcomes":all(n in previous for n in ("authoring/task-frontier.js","authoring/task-repair.js","authoring/task-watch.js")),
            "hasControlCrosscheck":all(n in previous for n in ("authoring/task-crosscheck.js","native/FlowSceneLook.cs"))}
        report.update(mode="check-pair", userDataChecked=False, runtimeSwitched=False)
    print(json.dumps(report))

if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError, KeyError, zipfile.BadZipFile) as error:
        raise SystemExit("Pulse package check failed: " + str(error)) from None
