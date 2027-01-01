"""Offline Pulse Research v1.0 replay. Standard library; no device, network or application access."""
from pathlib import Path, PurePosixPath
from collections import Counter
from itertools import groupby
import argparse, hashlib, json, math, re, sys

ROOT = Path(__file__).resolve().parent

def need(condition, label):
    if not condition:
        raise ValueError(label)

def load(name):
    return json.loads((ROOT / "data" / (name + ".json")).read_text(encoding="utf-8"))

def safe_file(base, name):
    path = PurePosixPath(name)
    need(name and path.as_posix() == name and not path.is_absolute() and not set(path.parts) & {"..", "."} and chr(92) not in name and ":" not in name, "invalid relative path")
    dest = base / path
    need(dest.is_file() and not dest.is_symlink() and dest.resolve().is_relative_to(base.resolve()), "missing/unsafe: " + name)
    return dest

def manifest(base, f, complete=False):
    rows = {}
    for line in f.read_text(encoding="utf-8").splitlines():
        m = re.fullmatch(r"([0-9a-f]{64})  (.+)", line)
        need(m is not None, "digest syntax")
        digest, name = m.groups()
        need(name.casefold() not in rows, "duplicate entry: " + name)
        rows[name.casefold()] = name
        need(hashlib.sha256(safe_file(base, name).read_bytes()).hexdigest() == digest, "digest: " + name)
    if complete:
        actual = {item.relative_to(base).as_posix() for item in base.rglob("*") if item.is_file() and item != f}
        need(actual == set(rows.values()), "unexpected or missing research file")
    return len(rows)

def road():
    exp = load("tracking")
    need((exp["seed"], exp["inputs"], exp["threshold"]) == (1, 9928, 0.5), "tracking scope")
    measures = []
    for row in exp["paths"]:
        seq = []
        for kind, size in row["scoreRuns"]:
            need(kind in exp["scoreNotes"] and type(size) is int and 0 < size <= 9927 - len(seq), "invalid run")
            seq.extend([kind] * size)
        n = Counter(seq)
        need(len(seq) == 9927 and n["N"] == 1268, "frame count")
        report = row["summary"]
        need(report["annotated"] == len(seq) - n["N"] == 8659 and report["noReference"] == n["N"], "tracking denominator")
        need((n["H"], n["M"], n["W"]) == (report["hits"], report["withheld"], report["misplaced"]), "tracking score")
        need(report["shown"] == n["H"] + n["W"] and report["unlabelledBox"] == 0, "false output")
        first = 2
        for w in row["windows"]:
            need(w["first"] == first and w["last"] >= first, "window sequence")
            block = seq[first-2:w["last"]-1]; hits = Counter(block)
            need((len(block), hits["H"], hits["N"], hits["M"]) == (w["frames"], w["hits"], w["noReference"], w["withheld"]), "window totals")
            first = w["last"] + 1
        need(first == 9929, "incomplete coverage")
        periods = [(empty, list(events)) for empty, events in groupby(seq, lambda event: event == "N")]
        recovered = [g for i,(empty,g) in enumerate(periods) if i and not empty]
        delays = [g.index("H") for g in recovered if "H" in g]
        need(len(recovered) == 26, "reappearance opportunities")
        measures.append((n["H"],len(delays)))
        print("F66", row["method"], f"{n['H']}/8659 ({100*n['H']/8659:.3f}%)", "re-found", len(delays), "/ 26", "delay frames",delays)
    need(measures == [(66,0),(177,4),(586,4)], "published tracking comparison")

def observations():
    s = load("sampler")
    for part, expected in (("paired",367),("confirm",374),("acceptedCPU",87)):
        policies = s[part]
        for policy,row in policies.items():
            need(row["hits"]+row["miss"] == row["events"] == expected, "sampling count")
            if part == "confirm":
                need(row["hits"]-policies["fixed"]["hits"] == row["extra"]-row["lost"] == row["net"], "paired changes")
        print("S60", part, " | ".join(k+"="+str(v["hits"])+"/"+str(expected) for k,v in policies.items()))
    f = load("field"); l=f["language"]; b=f["network"]; scene=f["scene"]
    need(len(l)==34 and sum(r["actual"]=="candidate" for r in l)==11 and all(r["wanted"]==r["actual"] and not r["authorized"] for r in l), "labels")
    need(len(f["localStops"])==7 and len(b)==10 and sum(r["status"]=="pending" for r in b)==2 and sum(r["writes"] for r in b)==3 and f["resumedDispatches"]==0,"stop cases")
    need(sum(r["frames"] for r in scene["windows"])==scene["seconds"]*scene["hz"]==scene["frames"]==3600, "scene frames")
    t=load("tables"); excel=t["excel"]["cases"]
    need(len(excel)==20 and sum(r["returned"] for r in excel)==29 and not any(r["authorized"] for r in excel), "Excel exposure")
    need(Counter(r["actual"] for r in excel)["candidate"]==5 and Counter(r["actual"] for r in excel)["binding-refused"]==2, "Excel abstentions")
    cases=t["tables"]["cases"]; steps=[a for c in cases for a in c["actions"]]
    need(len(cases)==9 and Counter(c["app"] for c in cases)=={"word":7,"excel":2}, "table tasks")
    need(all(a["match"]==(a["predicted"]==a["observed"]) for a in steps), "table comparison")
    matches=sum(a["match"] for a in steps)
    need((matches,len(steps),sum(a["discarded"] for a in steps))==(13,14,1),"transfer denominator")
    print("F63-F65: labels 11/34; Excel 5/20; next-state",matches,"/",len(steps),"in",len(cases),"tasks")

def lifecycle():
    a=load("actions"); b=load("story")
    need([r["duration"] for r in a["v031"]]==[422,432,731],"gesture lifetime")
    need(a["v032"]["blocked"] and a["v032"]["pending"], "lost driver")
    resp=a["v033"]; control=a["v034"]
    for key in ("before","candidate","package"):
        holds=[r["events"][1][1]-r["events"][0][1] for r in resp[key]]
        need(len(holds)==5 and all(r["pending"] for r in resp[key] if r["fault"] in ("lost","tapLost")),"lost ack")
        print("A33",key,"event duration (ms):",holds)
    timing=control["requestDelay"]
    for mode,rows in timing.items():
        need([r["delayMs"] for r in rows]==[0,155,245] and all(r["requestedMs"]==200 for r in rows),"delay schedule")
        measured=[]
        for r in rows:
            need(r["businessConfirmed"] is False,"invalid business claim")
            events=r["events"]
            ms=None if not events else events[1][1]-events[0][1]
            if r["measuredMs"] is not None:
                need(abs(ms-r["measuredMs"])<=1.1,"mixed clocks")
            if r["status"]=="verified":
                need(abs(ms-200)<=35 and r["outcome"]=="complete", "duration claim")
            measured.append(ms)
        print("A34",mode,measured, [r["outcome"] for r in rows])
    need([x["outcome"] for x in timing["dispatch"][1:]]==["hold-unverified"]*2,"unverified gate")
    need(timing["receiver"][2]["outcome"]=="hold-mismatch" and not timing["executor"][2]["events"],"late action")
    old,new=(control["denial"][x] for x in ("baseline","patched"))
    need(old[1]["attempted"]==2 and all(r["attempted"]==1 and r["pending"] and not r["seen"] and r["reason"]=="feedback-conflict" for r in new),"negative evidence did not veto")
    need(not control["pause"]["baseline"]["verified"] and control["pause"]["patched"]["verified"] and control["isolation"]["aRetained"],"end proof")
    need([control["prefetch"][k]["closeWait"] for k in ("baseline","patched")]==[3308,9],"prefetch sample")
    need([sum(t["singleFrameHits"] for t in b["episode32"][k]) for k in ("old","updated")]==[1,9], "dynamic grid")
    p=b["pixel34"]
    for label in ("old","current"):
        rows=p[label];need([r["side"] for r in rows]==[4,8,12,16,20],"size sweep")
        need(all(r["total"]==r["reencoded"]==64 and 0<=r["short"]<=64 and 0<=r["wide"]<=64 for r in rows),"invalid pixel trial")
        print("V34",label,"short/wide of 320 each:",sum(r["short"] for r in rows),sum(r["wide"] for r in rows))
    need(all(r["short"]==r["wide"]==64 for r in p["current"]) and p["old"][0]["short"]==p["old"][0]["wide"]==0, "small indicator")
    need(sum(r["input"] for r in b["replay34"])==3236 and b["replay34"][0]["selectedGreenGroups"]==5, "historical clips")

def baseline():
    info=load("release"); goals=load("goals"); modes=load("modalities"); history=load("editions"); versions=load("versions")
    need(info["software"]=="0.3.4" and versions[-1]["commit"]==info["commit"]=="b8678195477baf99a0af32b060b22fe772e1a32e", "version binding")
    need([g["id"] for g in goals]==[f"{n:02}" for n in range(1,21)] and Counter(g["priority"] for g in goals)=={"P0":8,"P1":9,"P2":3}, "goal coverage")
    need(len({m["command"] for m in modes})==7 and [e["edition"] for e in history]==list(range(63,88)) and history[-2]["draft"] is None, "scope")
    need(len(versions)==25 and all(re.fullmatch("[a-f0-9]{40}",r["commit"]) for r in versions),"source history")
    tests=[p["tests"] for p in info["packageRows"] if p["tests"] is not None]
    need([t["tests"] for t in tests]==[547,560,566,573] and all(t["pass"]==t["tests"] and t["skipped"]==t["fail"]==t["cancelled"]==0 for t in tests),"regressions")
    need([x["stage"] for x in info["upgrade"]]==["seed","upgrade","restart","rollback","restore"] and sum(r["runs"] for r in info["upgrade"])==40,"lifecycle")
    need(info["pilot"]["formalFieldSamples"]==0 and not info["priorSoak"]["passed"],"pilot scope")
    print("R34: 20 objectives, 7 combinations, 25 research entries, 25 software milestones; 573 tests; 40 upgrade checks")

def live_replay():
    rows=load("replay")
    pairs={(r["mode"],r["delayMs"]) for r in rows}
    need(len(rows)==9 and pairs=={(m,x) for m in ("dispatch","receiver","executor") for x in (0,155,245)},"lab grid")
    for r in rows:
        need(not r["businessConfirmed"] and r["attempted"]<=1,"lab scope")
        if r["reason"]=="not-sent":
            need(not r["events"],"refused input appeared")
        if r["timing"]["status"]=="verified":
            need(r["mode"]!="dispatch" and r["events"][1][0]=="pointerup" and abs(r["timing"]["actualMs"]-r["events"][1][1])<2,"lab timestamps")
    print("A34 independent replay: 9 archived conditions")

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--source",type=Path,help="optional: original extracted v0.3.4/dsh-pulse directory")
    args=ap.parse_args()
    print("Verified research files:",manifest(ROOT,ROOT/"FILES.sha256",True))
    if args.source:
        need(manifest(args.source,ROOT/"data/source-v0.3.4.sha256")==552,"source count")
        print("Verified 552 public package sources (dependencies excluded)")
    baseline(); observations(); road(); lifecycle(); live_replay()
    print("OK: archived counts and invariants only. No live inputs or external services.")

if __name__=="__main__":
    try:
        main()
    except (OSError,KeyError,ValueError,TypeError,IndexError) as exc:
        print("FAIL:",exc,file=sys.stderr);raise SystemExit(1)
