import test from 'node:test';
import assert from 'node:assert/strict';
import {validateReplay,cohort,candleWindow,verifiedBars,priorFeatures,entryChecks,simulate,comparePrepared,runReplay,VARIANTS,COSTS} from '../engines/replay.js';
import {evaluateCandles,fundingNet} from '../engines/research.js';
const M=60000,E=Date.UTC(2026,11,21,12),NOW=E+3*60*M;
const obs=(delta=0,side='LONG')=>{const entryAt=E+delta*M,sign=side==='LONG'?1:-1;return {id:'BTCUSDT:'+entryAt,symbol:'BTCUSDT',side,score:sign*75,signalTime:entryAt-12000,observedAt:entryAt-1000,entryAt,entryReference:1000,sl:1000-sign*100,tp:1000+sign*100,status:'CLOSED'}};
function raw(o,after=(i)=>[1000,1002,998,1000],before=(i,n)=>{const c=1000+(i-n)*.2;return [c-.1,c+1,c-1,c]}){
 const {start,count}=candleWindow(o),n=(o.entryAt-start)/M;
 return Array.from({length:count},(_,i)=>{const [a,h,l,c]=i<n?before(i,n):after(i-n);return [start+i*M,''+a,''+h,''+l,''+c,'100',start+(i+1)*M-1,'0',10,'55','0','0']});
}
const v=id=>VARIANTS.find(x=>x.id===id);
test('cohort is chronological, bounded, deduplicated and excludes incomplete horizons',()=>{
 const a=obs(),b=obs(2),pending=obs(130),bad={...obs(3),signalTime:NOW};
 const c=cohort([b,a,a,pending,bad],validateReplay({days:1,maxCases:30}),NOW);
 assert.deepEqual(c.selected.map(x=>x.id),[a.id,b.id]);assert.equal(c.invalid,2);assert.equal(c.immature,1);assert.equal(c.boundary,b.entryAt);
 assert.throws(()=>validateReplay({days:100,maxCases:1000}));
 const many=Array.from({length:50},(_,i)=>obs(i-50));assert.equal(cohort(many,{days:1,maxCases:30},NOW).truncated,20);
});
test('replay validates exact continuous closed candles and features never see the future',()=>{
 const o=obs(),rr=raw(o),bars=verifiedBars(rr,o,NOW),features=priorFeatures(bars,o);
 const mutated=verifiedBars(raw(o,()=>[5000,6000,4000,5500]),o,NOW);
 assert.deepEqual(priorFeatures(mutated,o),features);
 assert.ok(candleWindow(o).count<=500);
 assert.ok(features.atr>0);
 assert.throws(()=>verifiedBars(rr.slice(1),o,NOW));
 const duplicate=[...rr];duplicate[22]=duplicate[21];assert.throws(()=>verifiedBars(duplicate,o,NOW));
});
test('matches the archived v0.7 baseline including same-bar stop-first, gap and fees',()=>{
 for(const side of ['LONG','SHORT']){
  const o=obs(0,side),rr=raw(o,i=>i===0?[1000,1120,880,1000]:[1000,1002,998,1000]),bars=verifiedBars(rr,o,NOW),f=priorFeatures(bars,o);
  const legacy=evaluateCandles(o,rr,NOW),oldNet=legacy.gross-legacy.fees+fundingNet([],o,legacy);
  const result=simulate(o,bars,f,v('baseline'),.001,[]);
  assert.equal(result.status,'CLOSED');assert.equal(result.reason,'SL');assert.equal(result.net,oldNet);assert.equal(result.entry,legacy.entry);assert.equal(result.exit,legacy.exit);
 }
 const o=obs(),rr=raw(o,()=>[880,882,879,880]),b=verifiedBars(rr,o,NOW);
 assert.equal(simulate(o,b,priorFeatures(b,o),v('baseline'),.001,[]).status,'SKIPPED');
});
test('checks timing and distinct confirmation groups; missing/stale flow is not confirmation',()=>{
 const o=obs(),f={trend:'UP',volatility:'NORMAL',atr:10,referenceDistanceATR:.5,referenceAgeSec:10,signalGapATR:.2,lastRangeATR:1};
 const checks=entryChecks({...o,context:{at:o.signalTime-1000,flow:{delta:20,volume:100,time:o.signalTime-30000},book:{imbalance:.3,spreadPct:.01,time:o.signalTime-2000},funding:0,openInterest:400,oiChangePct:0,oiTime:o.signalTime-1000}},f,.001);
 assert.ok(checks.timing.every(x=>x.pass===true));assert.ok(checks.confirm.every(x=>x.pass===true));
 assert.equal(entryChecks(o,f,.001).confirm.find(x=>x.key==='CVD').pass,null);
 assert.equal(entryChecks(o,{...f,referenceDistanceATR:2},.001).timing.find(x=>x.key==='CHASE').pass,false);
 const bars=verifiedBars(raw(o),o,NOW);
 assert.equal(simulate(o,bars,f,v('confirm'),.001,[]).reason,'MISSING_CONFIRMATION');
 assert.equal(simulate(o,bars,{...f,referenceDistanceATR:2},v('timing'),.001,[]).reason,'CHASE');
});
test('dynamic stop tightens only after completed 5m bar, not retroactively',()=>{
 const o=obs(),rr=raw(o,i=>i===4?[1000,1021,999,1020]:i===5?[1000,1002,998,1000]:[1000,1002,998,1000]),bars=verifiedBars(rr,o,NOW),f={...priorFeatures(bars,o),atr:10};
 const r=simulate(o,bars,f,v('dynamic'),0,[]);
 assert.equal(r.status,'CLOSED');assert.ok(['TRAIL','BE'].includes(r.reason));assert.ok(r.finalSL>1000);assert.equal(r.initialSL,985);
 assert.equal(r.closedAt,E+6*M-1);assert.equal(r.rawExit,1000); // next bar gap; no fictitious BE execution
});
test('reversal waits for two closed 5m confirmations and exits at next open',()=>{
 const o={...obs(),sl:700,tp:1200},rr=raw(o,i=>{const c=1000-i*2;return [c,c+1,c-1,c-.5]},(i,n)=>{const c=1000+(n-i)*.2;return [c,c+1,c-1,c]}),bars=verifiedBars(rr,o,NOW);
 const r=simulate(o,bars,priorFeatures(bars,o),v('reversal'),0,[]);
 assert.equal(r.reason,'REVERSAL');assert.equal(r.closedAt,E+10*M);assert.equal(r.rawExit,980);
});
test('cost sensitivity and funding use confirmed history; missing funding is unknown',()=>{
 const o=obs(),rr=raw(o,()=>[1000,1002,998,1000]),b=verifiedBars(rr,o,NOW),f=priorFeatures(b,o);
 const base=simulate(o,b,f,v('baseline'),.001,[]),stress=simulate(o,b,f,v('baseline'),.002,[]);
 assert.ok(base.net>stress.net);assert.ok(base.slippageCost>0);assert.ok(base.fees>0);
 assert.equal(simulate(o,b,f,v('baseline'),.001,null).status,'DATA_GAP');
 assert.equal(simulate({...o,context:{nextFundingTime:E+20*M}},b,f,v('baseline'),.001,[]).status,'DATA_GAP');
 const charged=simulate(o,b,f,v('baseline'),.001,[{symbol:'BTCUSDT',fundingTime:E+20*M,fundingRate:'.0001',markPrice:'1000'}]);assert.ok(charged.net<base.net);
});
test('dedup is chronological across split; all variants use same selected cases',async()=>{
 const prepared=[obs(),obs(5)].map(o=>{const bars=verifiedBars(raw(o),o,NOW);return {o,bars,features:priorFeatures(bars,o),funding:[]}});
 const r=await comparePrepared(prepared.reverse(),E+5*M);
 assert.equal(r.results.length,36);const d=r.results.find(x=>x.variant==='dedup'&&x.cost==='base'),base=r.results.find(x=>x.variant==='baseline'&&x.cost==='base');
 assert.equal(base.overall.closed,2);assert.equal(d.overall.closed,1);assert.equal(d.rows[1].reason,'DUPLICATE_WINDOW');assert.equal(d.late.filtered,1);assert.equal(d.late.net,null);
 assert.equal(r.audit.sampleInsufficient,true);
 assert.ok(r.results.every(x=>x.overall.candidates===2));
});
test('manual run uses only bounded public endpoint requests, audits archive and fails closed on rate limit',async()=>{
 const o=obs(),rr=raw(o),legacy=evaluateCandles(o,rr,NOW);o.net=legacy.gross-legacy.fees;
 const calls=[];
 const result=await runReplay([o],{days:1,maxCases:30},{clock:()=>NOW,delay:async()=>{},fetcher:async(url,p,ttl)=>{calls.push([url,p,ttl]);return url.endsWith('fundingRate')?[]:rr}});
 assert.equal(result.audit.matched,1);assert.equal(result.audit.mismatched,0);assert.equal(result.selected,1);assert.equal(result.execution,false);assert.equal(calls.length,2);assert.ok(calls[1][1].limit<=500);assert.equal(calls[1][1].interval,'1m');
 await assert.rejects(runReplay([o],{}, {clock:()=>NOW,delay:async()=>{},fetcher:async()=>{throw Error('Binance HTTP 429')}}),/rate limit/);
 await assert.rejects(runReplay([o],{}, {clock:()=>NOW,delay:async()=>{},cancelled:()=>true,fetcher:async()=>{throw Error('must not call')}}),/anulua/);
});
