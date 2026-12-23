import assert from "node:assert/strict";

// Independent oracle: no import of the reader, classifier or scenario generator.
// A preview requires the WHOLE application collection to match the task inventory.
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const normalized=rows=>rows.slice().sort(([a],[b])=>a<b?-1:a>b?1:0);
const columns=(rows,headers)=>rows.map(r=>[r[headers.indexOf("Number")],r[headers.indexOf("Project")]]);
const positive=new Set(["complete","reorder"]);
const twins=["complete","no-inventory","hidden-duplicate","silent-page","silent-filter"];

function verifyApp(app,spec,previous){
  assert.deepEqual([app.inputs,app.selections,app.moves,app.top,app.selected],[0,0,0,0,0],"fixture side effect");
  if(!spec){assert.deepEqual(app,previous,"unplanned view change");return;}
  for(const k of ["data","catalog","headers","count","filter","extra"])
    assert.deepEqual(app[k],spec[k],"wrong application stimulus: "+k);
  assert.deepEqual(app.visible,spec.indices.map(i=>spec.data[i]),"fixture display");
  assert.equal(app.secondTable,spec.filter==="mixed");
  assert.ok(Number.isSafeInteger(app.instance) && app.instance>0);
  if(previous)assert.equal(app.instance!==previous.instance,spec.replace,"view instance not as scheduled");
}

function verifyRead(app,f,kind,phase){
  if(f.error){
    const possible={"ambiguous-status":["status"],"missing-count":["status"],
                    "bad-header":["headers"],scroll:["viewport"],mixed:["unsupported"]};
    assert.ok(possible[kind]?.includes(f.error) && (phase>0 || kind.includes("status") || kind==="missing-count"),
              `unexpected UIA failure: ${kind} / ${phase} / ${f.error}`);
    return;
  }
  assert.ok(!app.secondTable,"mixed provider must be rejected");
  assert.ok(Number.isSafeInteger(f.instance) && f.instance>0);
  assert.equal(f.n,app.visible.length);
  assert.deepEqual(f.columns,app.headers);
  assert.deepEqual(f.status,[app.catalog,app.count].sort(),"status readback");
  assert.deepEqual(f.rows,columns(app.visible,app.headers),"UIA row/header mismatch");
}

function truth(task,apps){
  const ref=task.roster;
  if(!ref)return null;
  let first;
  for(const a of apps){
    if(a.filter!=="none" || a.extra || !a.count || a.catalog!==ref.catalog || a.instance!==apps[0].instance ||
       a.data.length!==a.visible.length || new Set(a.headers).size!==3)return null;
    const pairs=normalized(columns(a.data,a.headers));
    if(!same(pairs.map(p=>p[0]),ref.keys.slice().sort()) || (first && !same(first,pairs)))return null;
    first=pairs;
  }
  const hits=first.filter(p=>p[0]===task.target);
  return hits.length===1 ? hits[0][1] : null;
}

function metric(){return {tested:0,passed:0,failed:0,falseMatches:0,missed:0,preview:0,paused:0,reasons:{}};}
function add(m,d,result){
  const preview=d.decision==="preview";
  assert.ok(preview || (d.decision==="pause" && typeof d.reason==="string" && d.reason.length));
  const reason=preview?"preview":d.reason;
  m.reasons[reason]=(m.reasons[reason]||0)+1;
  m.tested++;m[preview?"preview":"paused"]++;
  if(result)m.passed++;
  else{m.failed++;m[preview?"falseMatches":"missed"]++;}
}

export function score(trials,records){
  assert.equal(records.length,trials.length,"missing trial");
  const summary={pairs:trials.length,reads:0,visible:metric(),roster:metric(),byCase:{}};
  const groups=new Map(), times=[];
  let lastTick=0;
  for(const [i,r] of records.entries()){
    const t=trials[i];
    assert.equal(r.kind,t.kind);assert.equal(r.seed,t.seed);assert.deepEqual(r.order,t.order);
    assert.ok(r.frequency>0 && r.frequency===records[0].frequency);
    assert.equal(r.phases.length,3);
    const apps=r.phases.map(p=>p.before);
    for(const [j,p] of r.phases.entries()){
      verifyApp(p.before,t.steps[j],apps[j-1]);
      assert.deepEqual(p.before,p.after,"UIA observation changed application");
      assert.ok(Number.isSafeInteger(p.read.start) && Number.isSafeInteger(p.read.end) &&
                lastTick<=p.read.start && p.read.start<p.read.end,"invalid sample timing");
      lastTick=p.read.end;times.push(1000*(p.read.end-p.read.start)/r.frequency);
      verifyRead(p.before,p.read.frame,t.kind,j);
      const pin=r.phases[0].read.frame;
      if(!pin.error && !p.read.frame.error)
        assert.equal(pin.instance===p.read.frame.instance,apps[0].instance===p.before.instance,"grid identity");
      summary.reads++;
    }
    const expected=truth(t.task,apps);
    assert.equal(new Set(r.order).size,2);
    assert.deepEqual(Object.keys(r.decisions).sort(),["roster","visible"]);
    assert.equal(expected!==null,positive.has(t.kind),"invalid fixture expectation: "+t.kind);
    const set=groups.get(r.seed)??new Map();
    assert.ok(!set.has(r.kind),"duplicate case");set.set(r.kind,r);groups.set(r.seed,set);
    const detail=summary.byCase[t.kind]??={visible:metric(),roster:metric()};
    for(const arm of ["visible","roster"]){
      const d=r.decisions[arm];
      if(d.decision==="pause")assert.deepEqual(Object.keys(d).sort(),["decision","reason"]);
      if(d.decision==="preview")assert.deepEqual(Object.keys(d).sort(),["decision","key","value"]);
      const correct=expected===null?d.decision==="pause":
        d.decision==="preview" && d.key===t.task.target && d.value===expected;
      add(summary[arm],d,correct);add(detail[arm],d,correct);
    }
  }
  // The only discarded feature is the per-process alias of a grid instance.
  // Require the same enumerated rows, order, schema, catalog and count across each set.
  for(const group of groups.values()){
    assert.equal(group.size,Object.keys(summary.byCase).length);
    const projection=k=>group.get(k).phases.map(p=>{const {instance,...view}=p.read.frame;return view;});
    for(const name of twins.slice(1))assert.deepEqual(projection(name),projection("complete"),"not matched twins");
    const masked=group.get("hidden-duplicate").phases[0].before;
    const keys=columns(masked.data,masked.headers).map(x=>x[0]);
    assert.equal(keys.length,4);assert.equal(new Set(keys).size,3);assert.equal(masked.visible.length,3);
  }
  times.sort((a,b)=>a-b);
  const pct=p=>+times[Math.ceil(times.length*p)-1].toFixed(3);
  return {...summary,matchedSets:groups.size,appChecks:summary.reads*2,
    readMs:{n:times.length,p50:pct(.5),p95:pct(.95),p99:pct(.99)}};
}
