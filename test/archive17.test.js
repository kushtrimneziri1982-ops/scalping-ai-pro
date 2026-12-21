import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createArchive17} from '../engines/archive17.js';
const M=60000,D=1440*M,E=Date.UTC(2026,11,21,12);
async function fixture(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'scalp-archive17-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir}
test('disabled by default, copies completed raw day and later snapshot, preserves bytes and original, survives restart',async t=>{
 const dataDir=await fixture(t);let now=E;const old='research-2026-12-17.ndjson',today='research-2026-12-21.ndjson',payload='{"symbol":"BTCUSDT","at":1}\n';
 await fs.writeFile(path.join(dataDir,old),payload);await fs.writeFile(path.join(dataDir,today),'today');
 const options={dataDir,clock:()=>now,source:()=>({observations:[{id:'old',observedAt:E-4*D},{id:'today',observedAt:E}]}),freeBytes:async()=>1024**3};
 let a=createArchive17(options);
 await a.tick();assert.equal((await a.view()).files.length,0);
 await a.configure({enabled:true,limitMiB:16});await a.tick();
 const b=await a.download(old);assert.equal(b.buffer.toString(),payload);assert.match(b.sha256,/^[0-9a-f]{64}$/);
 assert.equal((await a.view()).files.length,1);
 await a.tick();assert.equal((await a.view()).files.length,1);
 now+=M;await a.tick();
 const signals=JSON.parse((await a.download('signals-2026-12-17.json')).buffer);
 assert.equal(signals.complete,false);assert.deepEqual(signals.observations.map(o=>o.id),['old']);
 assert.equal(await a.download(today),null);assert.equal(await a.download('../research.json'),null);
 await fs.writeFile(path.join(dataDir,old),'source changed');now+=M;await a.tick();
 assert.equal((await a.download(old)).buffer.toString(),payload);
 assert.equal(await fs.readFile(path.join(dataDir,old),'utf8'),'source changed');
 a=createArchive17(options);assert.equal((await a.view()).enabled,true);assert.equal((await a.view()).files.length,2);
 await a.configure({enabled:false,limitMiB:16});assert.equal((await a.view()).enabled,false);
});
test('capacity and free space guard never deletes originals or saves an unsafe copy',async t=>{
 const dataDir=await fixture(t);let now=E;const name='research-2026-12-20.ndjson';
 await fs.writeFile(path.join(dataDir,name),'hello');
 const a=createArchive17({dataDir,clock:()=>now,source:()=>({observations:[]}),freeBytes:async()=>127*1024**2});
 await a.configure({enabled:true,limitMiB:16});await a.tick();const v=await a.view();assert.equal(v.files.length,0);assert.match(v.blocked,/128 MiB/);
 assert.equal(await fs.readFile(path.join(dataDir,name),'utf8'),'hello');
 await assert.rejects(a.configure({enabled:true,limitMiB:999}));
});
test('corrupt configuration preserves file, symlinks and traversal cannot be downloaded',async t=>{
 const dataDir=await fixture(t),dir=path.join(dataDir,'archive17');await fs.mkdir(dir);
 await fs.writeFile(path.join(dir,'config.json'),'{broken');
 const a=createArchive17({dataDir,source:()=>({observations:[]}),freeBytes:async()=>1024**3});
 assert.ok((await a.view()).error);await assert.rejects(a.configure({enabled:true,limitMiB:16}));
 assert.equal(await fs.readFile(path.join(dir,'config.json'),'utf8'),'{broken');
 const name='research-2026-12-20.ndjson';await fs.symlink(path.join(dir,'config.json'),path.join(dir,name));
 assert.equal(await a.download(name),null);assert.equal(await a.download('../config.json'),null);
});
test('saved snapshots are bounded, date checked and never claimed complete',async t=>{
 const dataDir=await fixture(t),dir=path.join(dataDir,'archive17');await fs.mkdir(dir);
 await fs.writeFile(path.join(dir,'signals-2026-12-17.json'),JSON.stringify({version:1,kind:'OBSERVATION_SNAPSHOT',day:'2026-12-17',observations:[{id:'old',observedAt:E-4*D}]}));
 await fs.writeFile(path.join(dir,'signals-2026-12-18.json'),'{bad');
 const a=createArchive17({dataDir,source:()=>({observations:[]})}),r=await a.observations({from:E-5*D,to:E});
 assert.deepEqual(r.files,['2026-12-17']);assert.deepEqual(r.invalid,['signals-2026-12-18.json']);assert.equal(r.complete,false);assert.equal(r.observations[0].id,'old');
 await assert.rejects(a.observations({from:E-61*D,to:E}));
});
