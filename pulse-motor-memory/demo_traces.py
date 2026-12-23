"""Produce explicit synthetic demonstrations from an isolated form, without calling a saved combo."""
import json,sys,uuid
from pathlib import Path
from combo import Form

def demonstrate(session,i,fail):
    form=Form([dict(id=str(i),note='ready',label='')],lose_ack=i==2)
    row=form.find(str(i))
    checked=row['note']=='ready'
    expected='reviewed-'+str(i)
    if checked:
        try: form.fill(row,'label',expected)
        except TimeoutError: pass
    if fail: row['label']='conflict'
    ok=form.find(str(i)) is row and row['label']==expected and form.writes==1
    return dict(session=session,run=str(uuid.uuid4()),outcome='verified' if checked and ok else 'failed',
                steps=[dict(mode='check',field='note',readback=checked),dict(mode='fill',field='label',readback=ok)])

if __name__=='__main__':
    with Path(sys.argv[1]).open('x',encoding='utf8') as out:
        for batch in range(2):
            session=str(uuid.uuid4())
            for i in range(2*batch,2*batch+2): print(json.dumps(demonstrate(session,i,i==3)),file=out)
