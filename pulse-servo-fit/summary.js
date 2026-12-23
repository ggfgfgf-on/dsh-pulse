import {readFileSync} from "node:fs"
import {createHash} from "node:crypto"
import assert from "node:assert/strict"
const read=p=>JSON.parse(readFileSync("fit/"+p+".json","utf8"))
const lock=read("locked"), history=read("validation"), changes=read("updated"), complete=read("complete")
const epochs=readFileSync("fit/epochs.jsonl","utf8").trim().split("\n").map(line=>JSON.parse(line))
for(const [p,h] of Object.entries(lock.sha256)) assert.equal(createHash("sha256").update(readFileSync(p)).digest("hex"),h,p)
const counts=changes.map(group=>Object.values(group).reduce(([a,b],c)=>[a+c.parameters,b+c.moved],[0,0]))
const epochReports=epochs.filter(r=>r.epoch===1 || r.epoch%5===0).map(r=>({epoch:r.epoch,val:r.valMse.map(x=>+x.toFixed(6)),cost:history.filter(x=>x.e===r.epoch).map(x=>+x.valCost.toFixed(3))}))
const out={complete,counts,selected:lock.selected.map(x=>[x.mode,x.seed,x.e,+x.valCost.toFixed(3)]),epochReports}
console.log(JSON.stringify(out))
