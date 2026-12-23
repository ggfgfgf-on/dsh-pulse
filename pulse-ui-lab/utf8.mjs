import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const dir=process.argv[2];mkdirSync(dir);
const file=resolve('../dsh-pulse/native/Window.cs');
writeFileSync(dir+'/Dynamic.cs',readFileSync('Dynamic.cs','utf8').replace('Application.EnableVisualStyles();','Console.OutputEncoding=new System.Text.UTF8Encoding(false);Application.EnableVisualStyles();'));
writeFileSync(dir+'/bench.mjs',readFileSync('bench.mjs','utf8').replace('../dsh-pulse/native/Window.cs','../../dsh-pulse/native/Window.cs'));
for(const op of ['run','verify']){const r=spawnSync(process.execPath,['bench.mjs',op,'main'],{cwd:dir,encoding:'utf8'});if(r.status!==0)throw Error(r.stderr);console.log(r.stdout)}
