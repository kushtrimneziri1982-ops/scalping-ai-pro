import test from 'node:test';
import assert from 'node:assert/strict';
import {validateReport17,allocate17,settings17} from '../engines/validation17.js';
const M=60000,H=60*M,D=24*H,E=Date.UTC(2026,8,1);
const preset={id:'candidate',name:'Hypothesis A',symbol:'BOTH',side:'BOTH'};
function report(count=90,kind='FORWARD'){
 const cases=Array.from({length:count},(_,i)=>{
  const at=E+i*4*H,o={id:'case'+i,symbol:i%2?'ETHUSDT':'BTCUSDT',side:i%2?'LONG':'SHORT',entryAt:at,observedAt:at-20000,score:i%2?70:-70};
  return {o,registeredAt:at-10000,beforeEntry:true,status:'DONE',resolvedAt:at+H+2*M};
 });
 const rows=cases.flatMap(c=>['baseline',preset.id].flatMap(p=>['low','base','stress'].map(cost=>({id:c.o.id,at:c.o.entryAt,symbol:c.o.symbol,side:c.o.side,preset:p,cost,status:'CLOSED',net:p==='baseline'?-.3:cost==='stress'?.8:1}))));
 return {id:'study',kind,enabled:false,registered:count,presets:[preset],cases,rows,boundary:cases[Math.floor(count*7/10)]?.o.entryAt??null};
}
test('fully sealed prospective report requires all time, cost, baseline, pair and conservative portfolio gates',()=>{
 const r=report(),v=validateReport17(r,{},E+30*D);
 const p=v.variants[1];assert.equal(p.verdict,'CANDIDATE');assert.deepEqual(p.reasons,[]);
 assert.equal(p.results[0].paired.count,90);
 assert.equal(p.results[0].late.closed,26); // 27 cases in nominal tail minus one embargo
 assert.equal(p.results[0].portfolio.counts.closed,90);
 assert.equal(v.sealed,true);
 const retro=validateReport17({...r,kind:'REPLAY'}, {}, E+30*D);
 assert.equal(retro.variants[1].verdict,'EXPLORATORY');
 const open=validateReport17({...r,enabled:true},{},E+30*D);
 assert.equal(open.variants[1].verdict,'OPEN_STUDY');
});
test('rejects data gaps, concentrated results, negative stress, missing timestamp, small sample and duplicate data',()=>{
 const r=report();
 const result=x=>validateReport17(x,{},E+30*D).variants[1];
 assert.equal(result(report(12)).verdict,'NOT_READY');
 assert.ok(result(report(12)).reasons.includes('SAMPLE'));
 const stress={...r,rows:r.rows.map(x=>x.preset===preset.id&&x.cost==='stress'?{...x,net:-.2}:x)};
 assert.equal(result(stress).verdict,'NOT_READY');
 assert.ok(result(stress).reasons.includes('NET'));
 const missing={...r,cases:r.cases.map((c,i)=>i===0?{...c,resolvedAt:undefined}:c)};
 assert.equal(result(missing).verdict,'UNVERIFIED');
 assert.ok(result(missing).reasons.includes('RECEIPT'));
 const gap={...r,rows:r.rows.filter(x=>!(x.id==='case0'&&x.preset===preset.id&&x.cost==='stress'))};
 assert.equal(result(gap).verdict,'UNVERIFIED');
 const dupe={...r,rows:[...r.rows,r.rows[0]]};
 // duplicate low-cost rows don't enter the validation, duplicate base rows do
 assert.throws(()=>result({...dupe,rows:[...dupe.rows,r.rows.find(x=>x.preset==='baseline'&&x.cost==='base')]}),/verifikua/);
});
test('late registration excluded and pending case prevents candidacy; false before-entry claim fails',()=>{
 const r=report(),pending=r.cases[0],q={...r,enabled:false,cases:r.cases.map(c=>c===pending?{...c,status:'PENDING',resolvedAt:null}:c),rows:r.rows.filter(row=>row.id!==pending.o.id)};
 assert.equal(validateReport17(q,{},E+30*D).variants[1].verdict,'OPEN_STUDY');
 assert.throws(()=>validateReport17({...r,cases:r.cases.map((c,i)=>i===0?{...c,registeredAt:c.o.entryAt}:c)}),/regjistrimit/);
 const late=Array.from({length:30},(_,i)=>({...r.cases[0],o:{...r.cases[0].o,id:'late'+i},registeredAt:r.cases[0].o.entryAt,beforeEntry:false,status:'LATE'}));
 assert.ok(validateReport17({...r,registered:120,cases:[...r.cases,...late]},{},E+30*D).variants[1].reasons.includes('CAPTURE'));
 assert.throws(()=>validateReport17({...r,boundary:E}, {}, E+30*D),/kronologjike/);
});
test('one slot waits for receipt rather than hindsight close, daily loss and unknown receipt fail closed',()=>{
 const cases=[0,30,70,150,200].map((n,i)=>({id:'i'+i,at:E+n*M,capturedAt:E+n*M,resolvedAt:E+(n+100)*M,symbol:'BTCUSDT',side:'LONG',pending:false}));
 const rows=new Map(cases.map((c,i)=>[c.id,{status:'CLOSED',net:i===0?-30:100}]));
 const a=allocate17(cases,rows,preset,settings17(),E+D);
 assert.equal(a.counts.closed,1);assert.equal(a.counts.overlap,2);assert.equal(a.counts.daily,2);assert.equal(a.net,-30);assert.equal(a.maxDrawdown,3);
 const b=allocate17([{...cases[0],resolvedAt:null},...cases.slice(1)],rows,preset,settings17(),E+D);
 assert.equal(b.halt,'UNKNOWN_RECEIPT');assert.equal(b.counts.closed,0);
 const c=allocate17([{...cases[0],pending:true,resolvedAt:null},...cases.slice(1)],rows,preset,settings17(),E+D);
 assert.equal(c.counts.pending,1);assert.equal(c.counts.closed,0);
 assert.throws(()=>settings17({capital:100,notional:200}));
});
