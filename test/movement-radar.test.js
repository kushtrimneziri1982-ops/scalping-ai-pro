import test from 'node:test';
import assert from 'node:assert/strict';
import {createMovementRadar,measure,WINDOWS,labConfirmationEvents} from '../engines/movement-radar.js';
const owner={role:'OWNER'},sub={role:'SUBSCRIBER'};
const T=Date.UTC(2026,11,24,12);
function fixture(){
 let now=T,rows=new Map(),catalogFail=false,feedAt=T;
 const symbols=Array.from({length:776},(_,i)=>({symbol:i===775?'ZILUSDT':'ALT'+i+'USDT',category:i===773?'TRADIFI':'CRYPTO'}));
 const radar=createMovementRadar({catalog:{load:async()=>{if(catalogFail)throw Error('451');return {symbols,fetchedAt:now}}},quotes:()=>({quotes:rows,updatedAt:feedAt}),clock:()=>now});
 return {radar,symbols,step:async(prices={},ms=5000,stale=false)=>{now+=ms;feedAt=stale?now-30000:now;rows=new Map(symbols.map(s=>[s.symbol,{price:prices[s.symbol]??1,time:feedAt}]));await radar.tick()},fail:()=>{catalogFail=true},now:()=>now};
}
test('all 776 instruments covered, detects rising and falling last-ranked pair, no trade signals',async()=>{
 const f=fixture();
 await f.step({ZILUSDT:.00125});
 await f.step({ZILUSDT:.00125});
 await f.step({ZILUSDT:.00127});
 let ev=f.radar.getEvents(owner);assert.equal(ev.length,1);assert.equal(ev[0].symbol,'ZILUSDT');assert.equal(ev[0].side,'UP');assert.match(ev[0].label,/\+1.60%/);
 await f.step({ZILUSDT:.00127});
 await f.step({ZILUSDT:.00125});
 ev=f.radar.getEvents(owner);assert.equal(ev.length,2);assert.equal(ev[1].side,'DOWN');assert.match(ev[1].detail,/jo sinjal tregtimi/);
 assert.equal(f.radar.snapshot().catalog,776);assert.equal(f.radar.snapshot().fresh,776);assert.equal(f.radar.snapshot().execution,false);assert.equal(f.radar.getEvents(sub).length,0);
 // Oscillation does not repeatedly alert for the same magnitude.
 await f.step({ZILUSDT:.00127});await f.step({ZILUSDT:.00125});assert.equal(f.radar.getEvents(owner).length,2);
});
test('fast intrawindow peak is captured without assuming candle closes or future prices',()=>{
 const h=[{time:T,price:.00125},{time:T+5000,price:.00132},{time:T+10000,price:.00129}];
 const r=measure(h,{time:T+15000,price:.00125});assert.ok(r.pct< -5);assert.equal(r.elapsed,10);
});
test('stale snapshots, missing seconds and catalogue failure never create a new alert',async()=>{
 const f=fixture();await f.step();await f.step();await f.step({ZILUSDT:1.5},5000,true);assert.equal(f.radar.snapshot().status,'STALE');assert.deepEqual(f.radar.getEvents(owner),[]);
 await f.step({ZILUSDT:1.5});assert.equal(f.radar.getEvents(owner).length,0);
 await f.step({ZILUSDT:3},30000);assert.equal(f.radar.getEvents(owner).length,0);
 f.fail();await f.step();assert.equal(f.radar.snapshot().status,'UNAVAILABLE');assert.equal(f.radar.getEvents(owner).length,0);
});
test('disabled external mode makes no catalog or quote calls',async()=>{
 const r=createMovementRadar({external:false,catalog:{load(){throw Error('not called')}},quotes(){throw Error('not called')}});
 await r.tick();assert.equal(r.snapshot().status,'OFF');assert.equal(r.snapshot().totals,0);
});
test('bounded memory and events during market-wide shocks',async()=>{
 const f=fixture();await f.step();const prices=Object.fromEntries(f.symbols.map(s=>[s.symbol,1.02]));await f.step(prices);
 assert.equal(f.radar.snapshot().totals,776);assert.equal(f.radar.snapshot().events.length,776);assert.equal(f.radar.snapshot().discarded,0);
});

test('Early confirmations are separate recent lab events; no confirmation for WAIT or subscribers',()=>{
 const v={execution:false,mode:'PAPER_ONLY',recent:[{signal:{symbol:'ZILUSDT',side:'SHORT',t:T/1000-30},confirmed:T/1000-1},{signal:{symbol:'HOMEUSDT',side:'LONG',t:T/1000-30},confirmed:null}]};
 assert.equal(labConfirmationEvents(sub,v,T).length,0);
 const result=labConfirmationEvents(owner,v,T);assert.equal(result.length,1);assert.match(result[0].label,/Early konfirmoi/);assert.match(result[0].detail,/jo urdhër/);
 assert.equal(labConfirmationEvents(owner,v,T+130000).length,0);
});
