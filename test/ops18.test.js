import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {collector18,resourceWarnings,dailyReport18,createOps18} from '../engines/ops18.js';
const M=60000,D=1440*M,E=Date.UTC(2026,11,21,3);
const fresh=now=>({enabled:true,lastAttempt:now-5000,sampleCount:15,latest:['BTCUSDT','ETHUSDT'].map(symbol=>({symbol,status:'AVAILABLE',at:now-5000}))});
test('collector status is independent of quote health, stale/partial and storage checks fail closed',()=>{
 const args={research:fresh(E),now:E,archiveAt:E-5000,startedAt:E-D};
 assert.equal(collector18(args),'FRESH');
 assert.equal(collector18({...args,archiveAt:E-4*M}),'STALE');
 assert.equal(collector18({...args,research:{...args.research,latest:[]}}),'DEGRADED');
 assert.equal(collector18({...args,research:{...args.research,storageError:'failed'}}),'STORAGE_ERROR');
 assert.equal(collector18({...args,external:false}),'DISABLED');
 assert.deepEqual(resourceWarnings({disk:{free:1,usedPct:95},rss:90,memoryLimit:100,cpuPct:95}),['DISK_LOW','MEMORY_HIGH','CPU_HIGH']);
});
test('daily summary separates dates, pending, missing and independent virtual cases',()=>{
 const row=(entryAt,net,status='CLOSED')=>({entryAt,net,status,symbol:'BTCUSDT'});
 const r=dailyReport18({day:'2026-12-20',now:E,observations:[row(E-D,2),row(E-D,-1),row(E-D,null,'AWAIT_FUNDING'),row(E,99)],bucket:null});
 assert.equal(r.original.closed,2);assert.equal(r.original.net,1);assert.equal(r.original.pending,1);assert.equal(r.original.profitFactor,2);assert.equal(r.complete,false);
});
test('monitor is opt-in, persisted, deduplicated and reports remain independent of collector',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'ops18-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 let now=E,status='FRESH';
 const raw=path.join(dir,'research-2026-12-21.ndjson');await fs.writeFile(raw,'{"at":1}\n');
 const update=()=>fs.utimes(raw,now/1000,now/1000);
 const options={dataDir:dir,clock:()=>now,startedAt:E-D,research:()=>({...fresh(now),lastAttempt:status==='FRESH'?now:now-4*M}),reportSource:()=>({observations:[]}),resources:async()=>({sample:{disk:{free:1024**3,usedPct:1},rss:10,memoryLimit:100,cpuPct:2},next:{}})};
 let o=createOps18(options);await update();await o.tick();assert.equal((await o.health()).ok,true);assert.equal(o.events(now).length,0);
 assert.equal((await o.view()).reports[0].day,'2026-12-20');
 await o.configure({alerts:true,dailyReport:true});status='STALE';now+=M;await update();await o.tick();assert.equal(o.events(now).length,0);assert.equal((await o.health()).ok,false);
 now+=M;await update();await o.tick();assert.equal(o.events(now).length,1);
 now+=M;await update();await o.tick();assert.equal(o.events(now).length,1);
 status='FRESH';now+=M;await update();await o.tick();assert.equal(o.events(now).length,2);
 o=createOps18(options);assert.equal((await o.health()).ok,false);assert.equal((await o.view()).config.alerts,true);await update();await o.tick();assert.equal((await o.health()).ok,true);assert.equal(o.events(now).length,2);
 assert.equal(await fs.readFile(raw,'utf8'),'{"at":1}\n');
});
