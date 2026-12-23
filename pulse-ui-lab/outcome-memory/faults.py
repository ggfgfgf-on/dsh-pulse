"""Inject failures only into newly created disposable fixture transactions."""
from pathlib import Path
import json,sys,tempfile
from collections import Counter
sys.path.insert(0,str(Path(__file__).resolve().parent))
from fixture import app,exercise,root

faults=["missing_app_receipt","wrong_stamp","wrong_writer_event","changed_final","replaced_row",
        "two_changes","wrong_result","duplicate_target","refusal_followed_by_change","clean_no_notification"]

def damage(file,commands,keys):
    with app.snapshot(file,write=True) as db:
        for i,(cmd,key) in enumerate(zip(commands,keys,strict=True)):
            scenario=faults[i%len(faults)]
            if scenario=="missing_app_receipt":db.execute("DELETE FROM receipts WHERE intent=?",(cmd.intent,))
            elif scenario=="wrong_stamp":db.execute("UPDATE receipts SET stamp=? WHERE intent=?",("wrong",cmd.intent))
            elif scenario=="wrong_writer_event":db.execute("UPDATE changes SET instance=? WHERE intent=?",("other-row",cmd.intent))
            elif scenario=="changed_final":db.execute("UPDATE panel SET note='elsewhere',writer='external' WHERE record=?",(key,))
            elif scenario=="replaced_row":db.execute("UPDATE panel SET instance=? WHERE record=?",("new-"+key,key))
            elif scenario=="two_changes":db.execute("INSERT INTO changes SELECT * FROM changes WHERE intent=?",(cmd.intent,))
            elif scenario=="wrong_result":db.execute("UPDATE receipts SET result='rejected' WHERE intent=?",(cmd.intent,))
            elif scenario=="duplicate_target":
                db.execute("INSERT INTO panel(record,instance,note,label) VALUES (?,?,?,?)",(key,"dup-"+key,"after","fixed"))
            elif scenario=="refusal_followed_by_change":db.execute("UPDATE panel SET note='after',writer='external' WHERE record=?",(key,))

plans=[dict(when=110,arrival=None,success=case!="refusal_followed_by_change",case=case,
            cues=[dict(absent=False,busy=False,preview=False,visible=True)]*4) for _ in range(10) for case in faults]
with tempfile.TemporaryDirectory(prefix="pulse-13-fault-") as tmp:
    views,rows=exercise(Path(tmp),plans,damage)
counts=Counter()
for row in rows:
    expected="verified" if row["case"]=="clean_no_notification" else "uncertain"
    assert row["ledger"]==expected and row["attempts"]==1
    counts[row["case"]+":"+row["ledger"]]+=1
if "--record" in sys.argv:
    with (root/"faults.json").open("x") as f:json.dump(counts,f,indent=2)
else:assert json.loads((root/"faults.json").read_bytes())==counts
print(counts)
