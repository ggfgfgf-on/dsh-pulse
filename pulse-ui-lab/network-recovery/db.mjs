import {DatabaseSync} from "node:sqlite"
import {resolve,dirname,basename} from "node:path"
import {tmpdir} from "node:os"
import {realpathSync} from "node:fs"
import assert from "node:assert/strict"
import {randomUUID} from "node:crypto"

export function owned(){
  const root=realpathSync(process.cwd())
  assert.equal(dirname(root),realpathSync(tmpdir()));assert.match(basename(root),/^pulse46-run-[a-zA-Z0-9]{6}$/);return root
}
export function database(name){
  assert.ok(["service","local"].includes(name))
  const db=new DatabaseSync(resolve(owned(),name+".sqlite"),{timeout:4000})
  db.exec("PRAGMA synchronous=FULL;PRAGMA busy_timeout=4000;PRAGMA foreign_keys=ON")
  return db
}
export function transaction(db,fn){
  db.exec("BEGIN IMMEDIATE")
  try{const v=fn();db.exec("COMMIT");return v}catch(error){db.exec("ROLLBACK");throw error}
}
export const uid=()=>randomUUID().replaceAll("-","")
export function listen(handle,cleanup){
  let n=0
  process.on("disconnect",()=>process.exit(0))
  process.on("message",async({seq,args})=>{
    try{
      if(++n>360)throw Error("budget")
      if(args.action==="close"){await cleanup?.();process.send({seq,value:true},()=>process.exit(0));return}
      const value=await handle(args);process.send({seq,value})
    }catch(e){process.send({seq,error:String(e.stack).slice(0,1800)})}
  })
  process.send({boot:true,pid:process.pid})
}
