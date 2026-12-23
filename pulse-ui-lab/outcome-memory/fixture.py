"""Disposable application + control ledger. Never opens a user-specified database."""
from pathlib import Path
from contextlib import closing
import hashlib,json,random,sys,tempfile
from collections import Counter

root=Path(__file__).resolve().parent
sys.path.insert(0,str(root.parents[1]/"pulse-motor-memory"))
import sim_form as app
from ledger import Ledger

plan=json.loads((root/"plan.json").read_bytes())
def digest(name):return hashlib.sha256((root/name).read_bytes()).hexdigest()

def schedule(seed,shift):
    rng=random.Random(seed)
    twin=rng.randint(40,160);twin_ack=rng.randint(286,485)
    # Identical view history and action time, different notification delivery.
    pair=[(twin,twin_ack,True,"late"),(twin,None,True,"lost")]
    normal=rng.randint(26,142);refused=rng.randint(35,230)
    rows=pair+[(normal,normal+rng.randint(10,46),True,"normal"),
               (rng.randint(405,465),490,True,"waiting"),
               (refused,refused+rng.randint(18,52),False,"denied"),
               (rng.randint(25,196),None,False,"silent"),
               (rng.randint(178,359),None,True,"slow"),
               (rng.randint(551,840),None,True,"pending")]
    settings=[]
    for idx,(when,arrival,success,case) in enumerate(rows):
        if idx==1:
            cues=settings[0]["cues"]
        else:
            view_lag=rng.randint(18,114 if shift else 74)
            hints=rng.choice([0,0,0,1])
            cues=[]
            for at in plan["ticks"]:
                unavailable=rng.random()<(.32 if shift else .23)
                busy=rng.random() < (.77 if when>at else .24)
                preview=bool(hints and at<=when and rng.random()<.35)
                cues.append(dict(absent=unavailable,busy=busy,preview=preview,visible=at>=when+view_lag))
        settings.append(dict(when=when,arrival=arrival,success=success,case=case,cues=cues))
    rng.shuffle(settings)
    return settings

def verdict(db,key,command):
    try:return app.observe(db,key,command)
    except app.Pause:return "unknown"

def exercise(folder,plans,damage=None):
    keys=[f"row{i}" for i in range(len(plans))]
    form=folder/"sample.sqlite";control=folder/"intents.sqlite"
    app.create(form,[(k,"before","fixed") for k in keys])
    commands=[];queue=[];timeline=[]
    with closing(Ledger(control)) as book,app.snapshot(form) as db:
        for key in keys:
            target,_=app.inspect_row(db,key)
            execution=book.execution("demo",1)
            event=book.prepare(execution,1,key,"set_value")
            cmd=app.Command("update-"+key,execution,"demo-v1",event,1,target,"note","set_value",
                            app.digest("before"),app.digest("after"))
            commands.append(cmd)
            def submit():
                queue.append(event)
                return "lost" # no synchronous delivery notification in this fixture
            assert book.dispatch(event,submit)=="awaiting_verify"
    assert len(set(queue))==len(plans)
    applied=set()
    for k,at in enumerate(plan["ticks"]+[plan["auditMs"]]):
        for i,(key,cmd,p) in enumerate(zip(keys,commands,plans,strict=True)):
            if p["when"]<=at and i not in applied:
                app.apply(form,cmd,key,"after",{"note":cmd.before},[],lambda:None,reject=not p["success"])
                applied.add(i)
        if at==plan["auditMs"]:break
        frame=[]
        with app.snapshot(form) as db:
            for i,(key,cmd,p) in enumerate(zip(keys,commands,plans,strict=True)):
                target,row=app.inspect_row(db,key);assert target==cmd.target
                event=db.execute("SELECT result FROM receipts WHERE intent=?",(cmd.intent,)).fetchone()
                cue=p["cues"][k]
                changed=(row["note"]=="after" and cue["visible"]) or cue["preview"]
                symbol=0 if cue["absent"] else 3 if changed else 1 if cue["busy"] else 2
                ack=None
                if p["arrival"] is not None and p["arrival"]<=at:
                    assert event and p["arrival"]>=p["when"]
                    ack="applied" if event["result"]=="applied" else "refused"
                frame.append(dict(symbol=symbol,ack=ack))
        timeline.append(frame)
    # This branch is exercised only by the dedicated fault suite, never on held data.
    if damage:damage(form,commands,keys)
    # A separate read connection and a freshly reopened intent ledger. No action callbacks.
    facts=[]
    with closing(Ledger(control)) as reopened,app.snapshot(form) as db:
        for i,(key,cmd,p) in enumerate(zip(keys,commands,plans,strict=True)):
            before=reopened.history(cmd.execution)
            assert len(before)==1 and before[0]["state"]=="awaiting_verify"
            seen=verdict(db,key,cmd);state=reopened.reconcile(cmd.intent,seen)
            changes=db.execute("SELECT COUNT(*) FROM changes WHERE intent=?",(cmd.intent,)).fetchone()[0]
            receipts=db.execute("SELECT COUNT(*) FROM receipts WHERE intent=?",(cmd.intent,)).fetchone()[0]
            history=reopened.history(cmd.execution);assert len(history)==1 and history[0]["attempt"]==1
            if not damage:
                expected="verified" if i in applied and p["success"] else "not_applied" if i in applied else "uncertain"
                assert state==expected and changes==int(expected=="verified") and receipts==int(i in applied)
            facts.append({**{k:p[k] for k in ("when","arrival","success","case")},
                          "ledger":state,"changes":changes,"receipts":receipts,"attempts":len(history)})
    return timeline,facts

def run(split):
    assert split in plan["groups"]
    seal=None
    if split in ("first","second"):
        seal=digest("seal.json")
        for key,h in json.loads((root/"seal.json").read_bytes())["files"].items():assert digest(key)==h,key
    plans=[]
    for i in range(plan["groups"][split]):plans.extend(schedule(plan["seed"][split]+plan["stride"]*i,split=="second"))
    with tempfile.TemporaryDirectory(prefix="pulse-13-fixture-") as tmp:
        frames,facts=exercise(Path(tmp),plans)
    views=[];labels=[]
    for i in range(0,len(plans),8):
        views.append([frame[i:i+8] for frame in frames]);labels.append(facts[i:i+8])
    for tag,records in (("visible",views),("labels",labels)):
        path=root/(split+"-"+tag+".json")
        payload=dict(split=split,seal=seal,source=digest("fixture.py"),records=records)
        if path.exists():assert json.loads(path.read_bytes())==payload
        else:
            with path.open("x") as f:json.dump(payload,f,separators=(",",":"))
    print(split,len(facts),dict(Counter(q["ledger"] for q in facts)))

if __name__=="__main__":
    for split in sys.argv[1:]:run(split)
