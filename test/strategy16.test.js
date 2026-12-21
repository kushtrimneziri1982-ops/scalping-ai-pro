import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setImmediate as yieldNow} from 'node:timers/promises';
import {validatePreset,simulatePreset,evaluate16,summarize16,createStrategy16} from '../engines/strategy16.js';
import {COSTS,cohort,verifiedBars,priorFeatures,candleWindow} from '../engines/replay.js';
const M=60000,E=Date.UTC(2026,11,21,12);
const observation=(i=0,side='LONG')=>{const at=E+i*M,sign=side==='LONG'?1:-1;return {id:'BTCUSDT:'+at,symbol:'BTCUSDT',side,score:sign*75,signalTime:at-12000,observedAt:at-1000,entryAt:at,entryReference:1000,sl:1000-sign*100,tp:1000+sign*100}};
function prepared(o){
 const {start,count}=candleWindow(o),n=(o.entryAt-start)/M;
 const raw=Array.from({length:count},(_,i)=>{const c=i<n?1000+(i-n)*.1:1000+(i-n)*.5;return [start+i*M,''+c,''+(c+1),''+(c-1),''+c,'100',start+(i+1)*M-1,'0',10,'55','0','0']});
 const bars=verifiedBars(raw,o,o.entryAt+65*M);return {o,bars,features:priorFeatures(bars,o),funding:[]};
}
const preset=(x={})=>({id:'custom',...validatePreset({name:'Hypothesis',minScore:0,maxChase:10,costFilter:false,...x})});
const base=COSTS.find(x=>x.id==='base');
function temp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v16-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir}
async function done(lab){for(let i=0;i<200&&lab.isBusy();i++)await yieldNow();assert.equal(lab.isBusy(),false)}
test('validates bounded immutable hypothesis inputs, rejects coercions and invalid variants',()=>{
 assert.equal(validatePreset({name:' X '}).name,'X');
 for(const x of [{name:''},{name:'x',symbol:'DOGEUSDT'},{name:'x',slAtr:0},{name:'x',minScore:'70'},{name:'x',costFilter:'true'},{name:'x',maxChase:11},{name:'x',entry:'MARKET_ORDER'}])assert.throws(()=>validatePreset(x));
});
test('applies direction, score, fresh pre-signal flow/order book, ATR levels and eligibility',()=>{
 const item=prepared(observation());
 assert.equal(simulatePreset(item,preset({side:'SHORT'}),base).reason,'SCOPE');
 assert.equal(simulatePreset(item,preset({minScore:80}),base).reason,'SCORE');
 assert.equal(simulatePreset(item,preset({flow:true}),base).reason,'CVD');
 const o=item.o,context={at:o.signalTime-1000,flow:{delta:10,volume:100,time:o.signalTime-1000},book:{imbalance:.2,spreadPct:.01,time:o.signalTime-1000}};
 const good={...item,o:{...o,context}};
 assert.equal(simulatePreset(good,preset({flow:true,book:true}),base).status,'CLOSED');
 assert.equal(simulatePreset({...good,o:{...good.o,context:{...context,at:o.signalTime+1}}},preset({flow:true}),base).reason,'CVD');
 const r=simulatePreset(item,preset({levels:'ATR',slAtr:3,tpAtr:6}),base);
 assert.equal(r.initialSL,o.entryReference-3*item.features.atr);
 assert.equal(r.tp,o.entryReference+6*item.features.atr);
 assert.equal(simulatePreset({...item,funding:null},preset(),base).status,'DATA_GAP');
});
test('shared cohort and costs, gap and small-sample gate, actual gain after costs needed',async()=>{
 const p=preset(),rows=await evaluate16([prepared(observation())],[p]);assert.equal(rows.length,6);
 assert.equal(summarize16(rows,[p],null)[1].verdict,'INSUFFICIENT');
 const many=COSTS.flatMap(c=>Array.from({length:80},(_,i)=>({preset:p.id,cost:c.id,at:E+i*M,status:'CLOSED',reason:'TP',net:i%5===0?-.2:1,fees:.1,slippageCost:.2,funding:0})));
 assert.equal(summarize16(many,[p],E+56*M)[1].verdict,'CANDIDATE');
 const gap=[...many,{preset:p.id,cost:'stress',at:E+80*M,status:'DATA_GAP',reason:'CANDLES'}];
 assert.equal(summarize16(gap,[p],E+56*M)[1].verdict,'DATA_GAP');
 assert.equal(summarize16(many.map(r=>r.cost==='stress'?{...r,net:-1}:r),[p],E+56*M)[1].verdict,'REJECTED');
});
test('persists configurations and snapshots even after definition removal, saves Replay report without touching research',async t=>{
 const dataDir=temp(t),research=path.join(dataDir,'research.json');fs.writeFileSync(research,'untouched');
 const o=observation(),now=E+70*M,source=()=>({observations:[o]});
 const prepare=async(rows,opts,ctx)=>({selection:cohort(rows,opts,ctx.clock()),prepared:rows.map(prepared)});
 const lab=createStrategy16({dataDir,source,clock:()=>now,prepare});
 const p=lab.add({name:'Test',minScore:0,maxChase:10,costFilter:false}).presets[0];
 assert.throws(()=>lab.run({ids:[p.id,p.id]}));
 lab.run({ids:[p.id],days:1,maxCases:120});assert.equal(lab.view().job.status,'RUNNING');
 await done(lab);assert.equal(lab.view().job.status,'DONE');
 assert.equal(lab.view().reports[0].selected,1);assert.equal(lab.report().reports[0].rows.length,6);
 lab.remove(p.id);assert.equal(lab.view().presets.length,0);assert.equal(lab.view().reports[0].presets[0].id,p.id);
 const restart=createStrategy16({dataDir,source,clock:()=>now,prepare});assert.equal(restart.view().reports[0].presets[0].name,'Test');
 assert.equal(fs.readFileSync(research,'utf8'),'untouched');
});
test('prospective registration before entry only, survives restart, stop drains pending, old study preserved',async t=>{
 const dataDir=temp(t);let now=E-20000,observations=[],busy=false;
 let source=()=>({observations}),clock=()=>now;
 const prepare=async(rows,opts,ctx)=>({selection:cohort(rows,opts,ctx.clock()),prepared:rows.map(prepared)});
 const options={dataDir,source,clock,prepare,otherBusy:()=>busy};
 let lab=createStrategy16(options);const p=lab.add({name:'prospective',minScore:0,maxChase:10,costFilter:false}).presets[0];
 lab.startForward([p.id]);observations=[observation()];now=E-500;await lab.tick();
 assert.equal(lab.view().forward.beforeEntry,1);
 now=E+M+500;observations.push(observation(1));await lab.tick();
 assert.equal(lab.view().forward.lateRegistered,1);
 lab=createStrategy16(options);assert.equal(lab.view().forward.enabled,true);assert.equal(lab.view().forward.pending,1);
 lab.stopForward();assert.throws(()=>lab.startForward([p.id]));
 observations.push(observation(2));now=E+65*M;busy=true;await lab.tick();assert.equal(lab.view().forward.pending,1);
 busy=false;await lab.tick();assert.equal(lab.view().forward.evaluated,1);assert.equal(lab.view().forward.registered,2);
 assert.equal(lab.report().forward.rows.length,6);
 lab.startForward([p.id]);assert.equal(lab.view().reports[0].kind,'FORWARD');assert.equal(lab.view().reports[0].lateRegistered,1);
});
test('unverified outcome is retried and never counted as win; corrupt storage fails closed',async t=>{
 const dataDir=temp(t);let now=E-20000,rows=[];
 const lab=createStrategy16({dataDir,source:()=>({observations:rows}),clock:()=>now,prepare:async()=>{throw Error('missing')}});
 const p=lab.add({name:'Test'}).presets[0];lab.startForward([p.id]);rows=[observation()];now=E-500;await lab.tick();
 now=E+65*M;await lab.tick();assert.equal(lab.view().forward.pending,1);
 now+=5*M;await lab.tick();now+=5*M;await lab.tick();
 assert.equal(lab.view().forward.gaps,1);assert.equal(lab.view().forward.evaluated,1);assert.equal(lab.view().forward.summary[0].verdict,'DATA_GAP');
 fs.writeFileSync(path.join(dataDir,'strategy16.json'),'{bad');const blocked=createStrategy16({dataDir,source:()=>({observations:[]})});
 assert.ok(blocked.view().storageError);assert.throws(()=>blocked.add({name:'x'}));assert.equal(fs.readFileSync(path.join(dataDir,'strategy16.json'),'utf8'),'{bad');
});
test('V17 templates deduplicate; new filters use only known pre-signal data and preserve older presets',t=>{
 const dataDir=temp(t),lab=createStrategy16({dataDir,source:()=>({observations:[]})});
 const ps=lab.addTemplates().presets;assert.equal(ps.length,3);assert.equal(lab.addTemplates().presets.length,3);
 const item=prepared(observation());assert.equal(simulatePreset(item,preset({session:'00-08'}),base).reason,'UTC_SESSION');
 assert.equal(simulatePreset(item,preset({fundingGuard:true}),base).reason,'FUNDING');
 assert.equal(simulatePreset(item,preset({oiIncrease:true}),base).reason,'OI_INCREASE');
 const context={at:item.o.signalTime-1000,funding:0,openInterest:100,oiChangePct:1,oiTime:item.o.signalTime-1000};
 assert.equal(simulatePreset({...item,o:{...item.o,context}},preset({fundingGuard:true,oiIncrease:true}),base).status,'CLOSED');
 assert.equal(simulatePreset({...item,features:{...item.features,volatility:'LOW'}},preset({volatility:'HIGH'}),base).reason,'VOLATILITY');
 const f=lab.startForward([ps[0].id],{days:30,maxCases:240}).forward;assert.equal(f.days,30);assert.equal(f.maxCases,240);
});
test('V17 archived replay merges identical observations, rejects conflicts, supports extended windows and does not mutate source',async t=>{
 const dataDir=temp(t),now=E+70*M,live=observation(),old=observation(-35*1440),before=JSON.stringify(live);
 const archiveSource=async()=>({observations:[structuredClone(live),old,{...observation(1),score:80},{...observation(1),score:81}],files:['test'],invalid:[]});
 const prepare=async(rows,opts,ctx)=>{const selection=cohort(rows,opts,ctx.clock());assert.equal(ctx.extended,true);return {selection,prepared:selection.selected.map(prepared)}};
 const lab=createStrategy16({dataDir,clock:()=>now,source:()=>({observations:[live]}),archiveSource,prepare});
 const p=lab.add({name:'Extended',minScore:0,maxChase:10,costFilter:false}).presets[0];
 assert.throws(()=>lab.run({ids:[p.id],days:60,source:'LIVE'}));
 lab.run({ids:[p.id],days:60,source:'ARCHIVE',maxCases:120});await done(lab);
 const r=lab.report().reports[0];assert.equal(r.selected,2);assert.equal(r.sourceMeta.duplicates,2);assert.equal(r.sourceMeta.conflicts,1);assert.equal(JSON.stringify(live),before);
});
