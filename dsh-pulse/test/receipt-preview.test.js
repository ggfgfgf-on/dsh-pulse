import test from "node:test"
import assert from "node:assert/strict"
import {inspectReceipt} from "../authoring/receipt-preview.js"
import {RuleBook,splitRules} from "../authoring/rules.js"
const b={operation:"demo",instance:"rowA",epoch:1,step:1,attempt:1,token:"ref"}
const event=(kind,i)=>({ms:i*10,kind,...(["timeout","stop","exit","changed"].includes(kind)?{}:{binding:b}),
  ...(["committed","receipt","observed"].includes(kind)?{value:"new"}:{})})
const input=flow=>({action:"receiptProbe",sample:{binding:b,expected:"new",events:flow.split(" ").map(event)}})
const check=flow=>inspectReceipt(input(flow))

test("receipt, terminal label and actual readback must all agree after a commit",()=>{
  for(const [sequence,result]of [["queued","unresolved"],["queued accepted timeout","in_flight"],["queued accepted committed observed","unresolved"],
    ["queued accepted committed receipt","unresolved"],["queued accepted exit committed observed receipt","corroborated"],["queued denied","not_applied"],
    ["queued accepted denied","conflict"],["queued accepted receipt committed observed","conflict"],["queued stop denied","not_applied"],["stop","stopped_unsent"]]){
    const q=check(sequence);assert.equal(q.result,result,sequence);assert.equal(q.actionable,false);assert.equal(q.canResend,false)
  }
})

test("late effect and late notification have different meanings",()=>{
  const old=check("queued accepted changed committed receipt observed"),late=check("queued accepted committed stop receipt observed")
  assert.ok(old.late&&!late.late);assert.equal(old.result,"changed_effect");assert.ok(old.review&&old.changed);assert.equal(late.result,"stopped_effect");assert.equal(late.review,false)
  for(const s of ["queued stop accepted committed receipt observed","stop queued","queued accepted committed committed","queued accepted exit queued"])assert.equal(check(s).result,"conflict")
})

test("an unrelated receipt cannot satisfy this step even if a matching value was read",()=>{
  for(const field of Object.keys(b)){const q=input("queued accepted committed receipt observed")
    q.sample.events[3].binding={...b,[field]:typeof b[field]==="string"?"different":2}
    const r=inspectReceipt(q);assert.ok(!r.receipt&&r.observed);assert.equal(r.result,"conflict");assert.equal(r.notes[0].at,4)
  }
  const q=input("queued accepted committed receipt observed");q.sample.events[4].value="old";assert.equal(inspectReceipt(q).result,"conflict")
})

test("duplicate message is idempotent while a second dispatch is not",()=>{
  const r=check("queued accepted committed receipt receipt observed observed");assert.equal(r.duplicates,2);assert.equal(r.result,"corroborated")
  assert.equal(check("queued accepted committed receipt observed queued").result,"conflict")
})

test("malformed input and backwards arrival cannot change the local rule book",async()=>{
  const db=new Map(),book=new RuleBook(splitRules(db,new Map()))
  try{const q=input("queued accepted committed observed receipt");assert.equal((await book.call("lab",q)).result,"corroborated")
    await assert.rejects(book.call("lab",{...q,source:"live"}));q.sample.events[3].ms=1;await assert.rejects(book.call("lab",q))
    for(const flow of ["stop","queued","queued accepted committed receipt"]){const x=input(flow);x.sample.events.at(-1).value=flow==="stop"?"value":undefined; if(flow==="queued")delete x.sample.events[0].binding;await assert.rejects(book.call("lab",x))}
    assert.equal(db.size,0)
  }finally{await book.close()}
})

test("a mismatched value still reports the same operation committed after stop",()=>{
  const t=input("queued accepted stop committed receipt observed");t.sample.events[3].value="another"
  const r=inspectReceipt(t);assert.equal(r.phase,"committed");assert.equal(r.result,"conflict");assert.ok(r.late&&r.review)
  assert.equal(r.committedMatches,false);assert.equal(r.commitAt,30);assert.equal(r.cause,"stop");assert.equal(r.instance,b.instance)
})

test("a stop then a change still requires review of the old effect",()=>{
  const r=check("queued accepted stop changed committed observed receipt")
  assert.ok(r.changed&&r.late&&r.review);assert.equal(r.cause,"stop");assert.equal(r.result,"changed_effect")
})
