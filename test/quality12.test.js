import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {summarizeQuality,createQuality12} from '../engines/quality12.js';
const M=60000,T=Date.UTC(2026,11,21,12);
const row=(symbol,at,full=true)=>({symbol,at,book:full?{}:null,openInterest:10,funding:0,flow:{}});
test('gap count is observed intervals only, separate stale age, partial and duplicate coverage',()=>{
 const x=summarizeQuality([row('BTCUSDT',T-8*M),row('BTCUSDT',T-7*M),row('BTCUSDT',T-7*M),row('BTCUSDT',T-2*M,false),row('ETHUSDT',T-3*M)],T);
 assert.equal(x[0].samples,3);assert.equal(x[0].duplicate,1);assert.equal(x[0].partial,1);assert.equal(x[0].gapCount,1);assert.equal(x[0].maxGapSec,300);assert.equal(x[0].ageSec,120);assert.equal(x[1].gapCount,0);
});
test('bounded archive health reads files only, identifies missing/invalid data and caches requests',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'quality12-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const file=path.join(dir,'research-2026-12-21.ndjson'),contents=JSON.stringify(row('BTCUSDT',T-1000))+'\nINVALID\n'+JSON.stringify(row('ETHUSDT',T-1000))+'\n';
 fs.writeFileSync(file,contents);let now=T,calls=0;
 const q=createQuality12({dataDir:dir,clock:()=>now,source:()=>{calls++;return {enabled:true,sampleCount:2,latest:[]}}});
 const x=await q.view();assert.equal(x.invalid,1);assert.equal(x.files[0].status,'MISSING');assert.equal(x.files[1].status,'AVAILABLE');assert.equal(x.collector.sampleCount,2);
 assert.equal(await q.view(),x);assert.equal(calls,1);now+=M;await q.view();assert.equal(calls,2);assert.equal(fs.readFileSync(file,'utf8'),contents);assert.deepEqual(fs.readdirSync(dir),[path.basename(file)]);
});
