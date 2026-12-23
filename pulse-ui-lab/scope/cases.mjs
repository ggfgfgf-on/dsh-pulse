// The synthetic work order is generated before observation. The collector never
// constructs an inventory from screen text, the status counter, or the app log.
export const kinds = ["complete","reorder","no-inventory","hidden-duplicate",
  "silent-page","silent-filter","wrong-set","page","filtered","ambiguous-status",
  "missing-count","stale-inventory","revision","new-view","swap","late-swap",
  "duplicate","bad-header","scroll","mixed"];

function scenario(kind, seed) {
  const key = i => `P${seed}-${i}`;
  const catalog = `Catalog N${seed} / revision 1`;
  const known = !["no-inventory","hidden-duplicate"].includes(kind);
  const extra = ["silent-page","silent-filter","page","filtered"].includes(kind);
  const keys = Array.from({length:extra ? 4 : 3}, (_,i)=>key(i));
  const task = {target:key(1), roster:known ? {catalog,keys} : null};
  // Keep the original catalog in the task when the presented revision has advanced.
  const headers = seed & 1 ? ["Note","Number","Project"] : ["Note","Project","Number"];
  const row = (id,project) => headers.map(h=>({Note:key(1),Number:id,Project:project})[h]);
  const data = [row(key(0),"Maple"),row(key(1),"Cedar"),row(kind==="wrong-set" ? key(7):key(2),"Fir")];
  if (extra || kind === "hidden-duplicate") data.push(row(kind==="hidden-duplicate" ? key(1) : key(3),"Birch"));
  const indices = [[0,1,2],[2,0,1],[1,2,0]][(seed >>> 2) % 3];
  const base = {data,indices,headers,catalog,count:"Showing 3 of 3",filter:"none",extra:"",replace:false};
  if (kind === "silent-page" || kind === "hidden-duplicate" || kind === "page") base.filter="page";
  if (kind === "silent-filter" || kind === "filtered") base.filter="filtered";
  if (kind === "page") base.count="Showing 3 of 4";
  if (kind === "filtered") base.count+=" (filtered)";
  if (kind === "ambiguous-status") base.extra="Showing 3 of 4";
  if (kind === "missing-count") base.count="";
  if (kind === "stale-inventory") base.catalog=catalog.replace("revision 1","revision 2");
  const after=structuredClone(base);
  switch(kind) {
    case "reorder": after.indices.push(after.indices.shift()); break;
    case "new-view": after.replace=true; break;
    case "revision": after.catalog=after.catalog.replace("revision 1","revision 2"); break;
    case "swap": after.data[0]=row(key(0),"Cedar");after.data[1]=row(key(1),"Maple");break;
    case "duplicate": after.data[2]=row(key(1),"Fir");break;
    case "mixed": after.filter="mixed";break;
    case "bad-header": after.headers[0]="Number";break;
    case "scroll":
      for(let i=3;i<14;i++){after.data.push(row(i===13?key(1):key(i),"Spruce"));after.indices.push(i);}
      after.count="Showing 14 of 14";break;
  }
  const last=kind === "late-swap" ? structuredClone(base) : null;
  if (last) last.data[1]=row(key(1),"Willow");
  return {task, steps:[base,JSON.stringify(after)===JSON.stringify(base)?null:after,last]};
}

export function plan(seed,repetitions) {
  let x=seed;
  const next=()=>{x^=x<<13;x^=x>>>17;x^=x<<5;return x>>>0};
  const trials=[];
  for(let i=0;i<repetitions;i++){
    const draw=next(); // intentional matched twins with identical visible inputs
    for(const kind of kinds){
      const order=(next()&1)?["visible","roster"]:["roster","visible"];
      trials.push({seed:draw,kind,order,...scenario(kind,draw)});
    }
  }
  for (let i=trials.length-1;i>0;i--){
    const j=next()%(i+1);[trials[i],trials[j]]=[trials[j],trials[i]];
  }
  return trials;
}
