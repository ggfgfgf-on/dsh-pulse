import {DatabaseSync} from "node:sqlite"
import {BusinessJournal} from "../../authoring/business.js"
import {fixture} from "../handoff/service.mjs"

// A separate application database, not the coordinator database.
export function openService(file,{now=Date.now,fault=""}={}){
  const db=new DatabaseSync(file)
  db.exec("PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY,owner INTEGER,content TEXT);CREATE TABLE IF NOT EXISTS change_log(ticket TEXT PRIMARY KEY,revision INTEGER NOT NULL)")
  db.prepare("INSERT OR IGNORE INTO orders VALUES(1,?,?)").run(fixture().owner,JSON.stringify(fixture().tables))
  function read(){
    const row=db.prepare("SELECT * FROM orders WHERE id=1").get()
    return {owner:row.owner,tables:JSON.parse(row.content)}
  }
  function apply(connection,intent,ticket){
    const {tables}=read(),r=tables.target.rows.find(r=>r.key===intent.key)
    if(fault==="refuse")return false
    r.value=intent.wanted;tables.target.revision++
    connection.prepare("UPDATE orders SET content=? WHERE id=1").run(JSON.stringify(tables))
    connection.prepare("INSERT INTO change_log VALUES(?,?)").run(ticket,tables.target.revision)
    if(fault==="exit")process.exit(81)
    if(fault==="lost")throw Error("storage failure")
    if(fault==="mismatch")return false
    return true
  }
  return {db,read,business:new BusinessJournal(db,{read,apply,now}),count:()=>db.prepare("SELECT count(*) AS n FROM change_log").get().n}
}
