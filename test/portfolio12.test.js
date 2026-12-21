import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {allocate,config,DEFAULTS,estimatedRisk,createPortfolio12} from '../engines/portfolio12.js';
import {VARIANTS,COSTS} from '../engines/replay.js';
const M=60000,T=Date.UTC(2026,11,21,12),ids=VARIANTS.filter(v=>v.id==='baseline'||v.id==='timing'||v.v11).map(v=>v.id);
const results=(net=1,status='CLOSED')=>ids.flatMap(variant=>COSTS.map(({id:cost})=>({variant,cost,net:status==='CLOSED'?net:null,status,reason:'TIME'})));
const obs=(id,at,side='LONG',sl=99)=>({id,symbol:id==='eth'?'ETHUSDT':'BTCUSDT',side,observedAt:at,entryAt:(Math.floor(at/M)+1)*M,entryReference:100,sl,tp:105});
const rec=(id,at,net=1,params={})=>{
 const observation=obs(id,at);
 return {id,observation,capturedAt:at+100,beforeEntry:true,sourceBeforeEntry:true,status:'DONE',resolvedAt:observation.entryAt+62*M,results:results(net),...params};
};
const allocateBase=(rows,settings=DEFAULTS,now=T+250*M)=>allocate(rows,settings,'baseline','base',now);
test('causal reservation spans symbols, 60 minutes and actual availability, resumes equity only after release',()=>{
 const a=rec('a',T+1000,2,{resolvedAt:T+80*M}),b=rec('eth',T+70*M,-20),c=rec('c',T+81*M,3);
 let x=allocateBase([a,b,c]);
 assert.equal(x.rows[1].status,'RESERVED');assert.equal(x.counts.closed,2);assert.equal(x.balance,1005);assert.equal(x.curve[0].at,T+80*M);
 x=allocateBase([a,b,c],DEFAULTS,T+79*M);assert.equal(x.balance,1000);assert.equal(x.counts.pending,1);assert.equal(x.rows.length,2);
 assert.equal(allocateBase([rec('a',T+1000,2,{status:'DONE',results:results(0,'FILTERED')}),rec('b',T+20*M,7)]).counts.overlap,1);
});
test('daily realized loss stops new reservations through UTC date, independently for each variant and cost',()=>{
 const a=rec('a',T+1000,-25),b=rec('b',T+70*M,30),next=rec('next',T+13*60*M,4);
 let x=allocateBase([a,b,next],DEFAULTS,T+15*60*M);
 assert.equal(x.rows[1].status,'DAILY_STOP');assert.equal(x.balance,979);assert.equal(x.counts.closed,2);assert.equal(x.dayPnl,4);assert.equal(x.drawdown,2.5);
 const independent=structuredClone(a);independent.results.find(r=>r.variant==='timing'&&r.cost==='low').net=10;
 assert.equal(allocate([independent,b],DEFAULTS,'timing','low',T+200*M).balance,1040);
});
test('stress-cost preflight, risk rejects, late records and data gaps never invent gains',()=>{
 assert.ok(estimatedRisk(obs('a',T),100)>1);
 assert.throws(()=>config({capital:100,notional:101}));assert.throws(()=>config({riskPct:'NaN'}));assert.throws(()=>config({capital:''}));
 const risk=allocateBase([rec('a',T+1000,50)],{...DEFAULTS,riskPct:.1});assert.equal(risk.counts.risk,1);assert.equal(risk.net,0);
 const late=rec('late',T+1000,50,{beforeEntry:false}),gap=rec('gap',T+M,0,{status:'DATA_GAP',results:null}),next=rec('next',T+100*M,50);
 const x=allocateBase([late,gap,next]);assert.equal(x.counts.late,1);assert.equal(x.counts.gaps,1);assert.equal(x.counts.halted,1);assert.equal(x.balance,1000);assert.equal(x.halt,'DATA_GAP');
 const pending=allocateBase([rec('wait',T+1000,0,{status:'WAITING',resolvedAt:null,results:null}),next]);
 assert.equal(pending.counts.pending,1);assert.equal(pending.counts.overlap,1);assert.equal(pending.net,0);
});
test('virtual state starts separately, ignores old records, persists pre-entry receipt and resolves even after pause',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portfolio12-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.writeFileSync(path.join(dir,'research.json'),'research');fs.writeFileSync(path.join(dir,'lab11.json'),'lab');
 let now=T,report={enabled:true,cases:[{id:'old',observation:obs('old',T-1000),beforeEntry:true,status:'DONE',results:results(10)}]};
 const options={dataDir:dir,source:()=>report,clock:()=>now};
 let p=createPortfolio12(options);assert.equal(p.view().enabled,false);p.toggle(true,DEFAULTS);
 now=T+1000;report.cases.push({id:'new',observation:obs('new',now),beforeEntry:true,status:'PENDING'});p.tick();assert.equal(p.view().beforeEntry,1);
 now=T+3*M;report.cases.push({id:'late',observation:obs('late',T+M),beforeEntry:true,status:'PENDING'});p.tick();assert.equal(p.view().late,1);
 p=createPortfolio12(options);assert.equal(p.view().enabled,true);assert.equal(p.view().total,2);p.toggle(false);
 now=T+64*M;report.cases[1].status='DONE';report.cases[1].results=results(2);report.cases[2].status='DONE';report.cases[2].results=results(99);p.tick();
 assert.equal(p.view().done,2);assert.equal(p.view().books[0].costs.find(c=>c.cost==='base').balance,1002);
 assert.throws(()=>p.toggle(true,{...DEFAULTS,capital:2000}));p.toggle(true);assert.equal(p.view().total,2);
 assert.equal(fs.readFileSync(path.join(dir,'research.json'),'utf8'),'research');assert.equal(fs.readFileSync(path.join(dir,'lab11.json'),'utf8'),'lab');
 fs.writeFileSync(path.join(dir,'portfolio12.json'),'broken');p=createPortfolio12(options);assert.ok(p.view().storageError);assert.throws(()=>p.toggle(true));p.tick();assert.equal(fs.readFileSync(path.join(dir,'portfolio12.json'),'utf8'),'broken');
});
test('invalid, missing and expired lab results fail closed; scaled PNL is transparent',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'portfolio12-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 let now=T,report={enabled:true,cases:[]};let p=createPortfolio12({dataDir:dir,clock:()=>now,source:()=>report});
 p.toggle(true,{...DEFAULTS,notional:50});now+=1000;
 report.cases.push({id:'a',observation:obs('a',now),beforeEntry:true,status:'PENDING'});p.tick();now+=65*M;report.cases[0].status='DONE';report.cases[0].results=results(2);p.tick();
 assert.equal(p.view().books[0].costs[0].net,1);
 now+=1000;report.cases.push({id:'b',observation:obs('b',now),beforeEntry:true,status:'PENDING'});p.tick();now+=65*M;report.cases[1].status='DONE';report.cases[1].results=[];p.tick();
 assert.equal(p.view().gaps,1);assert.equal(p.view().books[0].costs[0].halt,'DATA_GAP');assert.equal(p.view().books[0].costs[0].net,1);
});
