import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createLab11} from '../engines/lab11.js';
import {VARIANTS,COSTS} from '../engines/replay.js';
const M=60000,T=Date.UTC(2026,11,21,12);
const observation=(id,observedAt)=>({id,observedAt,entryAt:(Math.floor(observedAt/M)+1)*M,symbol:'BTCUSDT',side:'LONG',status:'CLOSED',net:999});
const result=()=>({selected:1,results:COSTS.flatMap(c=>VARIANTS.map(v=>({cost:c.id,variant:v.id,rows:[{status:'CLOSED',net:.1,reason:'TIME',partialDone:v.partial}]})))});
test('forward registry captures only new signals, survives restart, distinguishes late records and leaves research untouched',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lab11-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'research.json'),'UNCHANGED');fs.writeFileSync(path.join(dir,'research-2026-12-21.ndjson'),'ARCHIVE');
 let now=T,report={enabled:true,observations:[observation('old',T-1000)]},otherBusy=true,calls=0;
 const input={dataDir:dir,clock:()=>now,source:()=>report,otherBusy:()=>otherBusy,evaluate:async(rows)=>{calls++;assert.equal(rows[0].net,undefined);assert.equal(rows[0].status,'PENDING');return result()}};
 let lab=createLab11(input);assert.equal(lab.view().enabled,false);lab.toggle(true);
 now=T+1000;report.observations.push(observation('new',now));await lab.tick();assert.equal(lab.view().total,1);assert.equal(lab.view().beforeEntry,1);
 now=T+64*M;report.observations.push(observation('late',T+2*M));await lab.tick();assert.equal(lab.view().lateRegistered,1);assert.equal(calls,0);
 lab=createLab11(input);assert.equal(lab.view().enabled,true);assert.equal(lab.view().total,2);
 otherBusy=false;await lab.tick();await lab.tick();assert.equal(calls,1); // second isn't mature until T+65m
 now=T+66*M;await lab.tick();assert.equal(calls,2);assert.equal(lab.view().done,2);
 assert.equal(lab.view().summary[0].costs[1].closed,1);assert.equal(lab.view().summary[0].costs[1].net,.1);
 lab.toggle(false);report.observations.push(observation('off',now+1000));now+=2000;await lab.tick();assert.equal(lab.view().total,2);
 lab.toggle(true);await lab.tick();assert.equal(lab.view().total,2);
 assert.equal(fs.readFileSync(path.join(dir,'research.json'),'utf8'),'UNCHANGED');assert.equal(fs.readFileSync(path.join(dir,'research-2026-12-21.ndjson'),'utf8'),'ARCHIVE');
});
test('rate limit, retry cap, disabled mode and corrupt archive never count invented fills',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lab11-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let now=T,report={enabled:true,observations:[]},calls=0;
 const lab=createLab11({dataDir:dir,clock:()=>now,source:()=>report,evaluate:async()=>{calls++;throw Error('Binance rate limit')}});
 lab.toggle(true);now++;report.observations.push(observation('new',now));await lab.tick();now=T+64*M;await lab.tick();await lab.tick();assert.equal(calls,1);
 now+=5*M;await lab.tick();now+=5*M;await lab.tick();assert.equal(lab.view().gaps,1);assert.equal(lab.view().summary[0].costs[1].net,null);
 const disabled=createLab11({dataDir:dir,external:false,source:()=>report});assert.equal(disabled.view().enabled,false);await disabled.tick();
 fs.writeFileSync(path.join(dir,'lab11.json'),'broken');const corrupt=createLab11({dataDir:dir,source:()=>report});assert.ok(corrupt.view().storageError);assert.throws(()=>corrupt.toggle(true));assert.equal(fs.readFileSync(path.join(dir,'lab11.json'),'utf8'),'broken');
});
test('stopping a running prospective calculation does not commit its results',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lab11-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let now=T,report={enabled:true,observations:[]},resolve;
 const lab=createLab11({dataDir:dir,clock:()=>now,source:()=>report,evaluate:()=>new Promise(r=>{resolve=r})});
 lab.toggle(true);now++;report.observations.push(observation('new',now));await lab.tick();now=T+64*M;
 const work=lab.tick();assert.ok(lab.isBusy());lab.toggle(false);resolve(result());await work;assert.equal(lab.view().done,0);assert.equal(lab.view().pending,1);
});
