import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const [mode,dest]=process.argv.slice(2);assert.ok(['run','verify'].includes(mode)&&dest);
const path=n=>join(dest,n), read=n=>readFileSync(path(n),'utf8'), write=(n,s)=>writeFileSync(path(n),s,{flag:'wx'});
const hash=x=>createHash('sha256').update(x).digest('hex');
const files=['Dynamic.cs','../../dsh-pulse/native/Window.cs','bench.mjs'];
const sources=Object.fromEntries(files.map(f=>[f,hash(readFileSync(f))]));
if(mode==='run'){
 mkdirSync(dest);const fx=join(process.env.WINDIR||'C:/Windows','Microsoft.NET/Framework64/v4.0.30319');
 const args=['/nologo','/codepage:65001','/out:'+resolve(path('Dynamic.exe')),'/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/r:System.Web.Extensions.dll',...['UIAutomationClient','UIAutomationTypes','WindowsBase'].map(n=>'/r:'+join(fx,'WPF',n+'.dll')),resolve(files[1]),resolve(files[0])];
 const b=spawnSync(join(fx,'csc.exe'),args,{encoding:'utf8'});assert.equal(b.status,0,String(b.error||b.stdout+b.stderr));
 write('manifest.json',JSON.stringify({sources,node:process.version,count:30,seed:9123,exe:hash(readFileSync(path('Dynamic.exe')))},null,2));
 const r=spawnSync(resolve(path('Dynamic.exe')),['30'],{encoding:'utf8',timeout:42000});write('raw.jsonl',r.stdout||'');assert.equal(r.status,0,String(r.error||r.stderr));
}
const manifest=JSON.parse(read('manifest.json'));assert.deepEqual(manifest.sources,sources);
const raw=read('raw.jsonl'),rows=raw.trim().split(String.fromCharCode(10)).map(s=>JSON.parse(s));assert.equal(rows.length,180);
const pct=(xs,p)=>xs.length?+xs.slice().sort((a,b)=>a-b)[Math.ceil(p*xs.length)-1].toFixed(2):null;
const stats=xs=>({p50:pct(xs,.5),p95:pct(xs,.95),p99:pct(xs,.99)});
const result={rawHash:hash(raw),arms:{},wrong:0,failed:0};
for(let i=0;i<30;i++){const rs=rows.filter(r=>r.i===i);assert.equal(rs.length,6);assert.equal(new Set(rs.map(r=>r.delay)).size,1);for(const k of ['enable','stop','replace'])for(const p of [20,125])assert.equal(rs.filter(r=>r.kind===k&&r.poll===p).length,1)}
for(const p of [20,125]){const q=rows.filter(r=>r.poll===p),good=[],gate=[],wait=[];let reads=0,stop=0,replace=0;
 for(const r of q){assert.ok(r.freq>0);result.wrong+=r.bad;const noClick=!r.good&&!r.bad&&!r.sent&&!r.value&&!!r.error;
  if(r.kind==='enable'){reads+=r.reads;if(!r.bad&&r.good===1&&r.sent&&r.value==='OK'&&r.ready>0&&r.ready<=r.seen&&r.seen<=r.gate&&r.gate<=r.ack){good.push(1000*(r.ack-r.ready)/r.freq);wait.push(1000*(r.seen-r.ready)/r.freq);gate.push(1000*(r.ack-r.seen)/r.freq)}}
  else if(r.kind==='stop'&&noClick&&r.stop>0&&r.gate>=r.stop)stop++;else if(r.kind==='replace'&&noClick&&!r.gate)replace++;
 }
 result.failed+=90-good.length-stop-replace;result.arms[p]={correct:good.length,by50:good.filter(t=>t<=50).length,readyToAck:stats(good),readyToSeen:stats(wait),seenToAck:stats(gate),reads,stop,replace};
}
if(mode==='verify')assert.deepEqual(JSON.parse(read('summary.json')),result);else write('summary.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));assert.equal(result.failed,0);assert.equal(result.wrong,0);
