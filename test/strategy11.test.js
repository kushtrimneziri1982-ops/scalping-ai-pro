import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateV11,projectedCost,V11_VARIANTS} from '../engines/strategy11.js';
const M=60000,T=Date.UTC(2026,11,21,12);
const o={id:'btc',entryAt:T,entryReference:1000,side:'LONG',symbol:'BTCUSDT',sl:980,tp:1040};
const f={atr:10,ema9:995,trend:'UP'};
const variant=id=>V11_VARIANTS.find(v=>v.id==='v11_'+id);
const bars=(overrides={})=>Array.from({length:60},(_,i)=>{const [a,h,l,c]=overrides[i]||[1000,1001,999,1000];return {t:T+(i+1)*M-1,o:a,h,l,c}});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
test('pullback waits for closed confirmation, enters only next minute and retains original horizon',()=>{
 const b=bars({0:[1000,1001,994,995],1:[995,999,994,998],2:[999,1001,998,1000]});
 const r=simulateV11(o,b,f,variant('pullback'),0,[]);
 assert.equal(r.status,'CLOSED');assert.equal(r.entryAt,T+2*M);assert.equal(r.rawEntry,999);assert.equal(r.waitMinutes,2);assert.equal(r.closedAt,T+60*M-1);
 assert.equal(simulateV11(o,b,{...f,trend:'DOWN'},variant('pullback'),0,[]).reason,'PULLBACK_TREND');
 assert.equal(simulateV11(o,bars(),f,variant('pullback'),0,[]).reason,'PULLBACK_TIMEOUT');
 assert.equal(simulateV11(o,bars({0:[1000,1001,979,995]}),f,variant('pullback'),0,[]).reason,'PULLBACK_INVALIDATED');
 const gap=bars({0:[1000,1001,994,995],1:[995,999,994,998],2:[1010,1012,1009,1010]});
 assert.equal(simulateV11(o,gap,f,variant('pullback'),0,[]).reason,'PULLBACK_GAP');
 const short={...o,side:'SHORT',sl:1020,tp:960},ref={...f,ema9:1005,trend:'DOWN'};
 const mirror=b.map(x=>({...x,o:2000-x.o,c:2000-x.c,h:2000-x.l,l:2000-x.h}));
 const sr=simulateV11(short,mirror,ref,variant('pullback'),0,[]);assert.equal(sr.waitMinutes,2);assert.equal(sr.rawEntry,1001);
});
test('partial legs sum exact quantity and allocate funding and fees by remaining exposure',()=>{
 const b=bars({0:[1000,1022,999,1020],1:[1000,1002,979,980]});
 const rate={symbol:'BTCUSDT',fundingTime:T+M,markPrice:'1000',fundingRate:'.001'};
 const r=simulateV11(o,b,f,variant('partial'),0,[rate]);
 assert.equal(r.status,'CLOSED');assert.equal(r.partialDone,true);assert.deepEqual(r.legs.map(x=>x.reason),['TP1','SL']);near(r.legs.reduce((a,x)=>a+x.qty,0),r.qty);near(r.gross,0);near(r.funding,-.05);near(r.net,-.15);
 const both=simulateV11(o,bars({0:[1000,1042,979,1000]}),f,variant('partial'),0,[]);
 assert.equal(both.partialDone,false);assert.equal(both.legs.length,1);assert.equal(both.reason,'SL');
 const target=simulateV11(o,bars({0:[1000,1042,999,1040]}),f,variant('partial'),0,[]);assert.equal(target.legs.length,2);assert.equal(target.reason,'TP');
 const short={...o,side:'SHORT',sl:1020,tp:960};
 const sr=simulateV11(short,b.map(x=>({...x,o:2000-x.o,c:2000-x.c,h:2000-x.l,l:2000-x.h})),{...f,ema9:1005},variant('partial'),0,[rate]);near(sr.funding,.05);assert.equal(sr.partialDone,true);
});
test('protect moves stop only after closed minute, then charges an adverse gap rather than fictitious profit',()=>{
 const b=bars({0:[1000,1018,999,1016],1:[1002,1010,1001,1005]});
 const r=simulateV11(o,b,f,variant('protect'),0,[]);
 assert.equal(r.reason,'PROTECT');assert.equal(r.closedAt,T+2*M-1);assert.equal(r.finalSL,1004);assert.equal(r.legs[0].rawExit,1002);
 const intrabar=simulateV11(o,bars({0:[1000,1018,999,1001]}),f,variant('protect'),0,[]);
 assert.equal(intrabar.reason,'TIME');assert.equal(intrabar.finalSL,980);
});
test('net cost and reward-risk guards reject narrow targets, include split exits and do not fake missing funding',()=>{
 assert.equal(projectedCost(1000,990,1004,1,.001).pass,false);
 assert.equal(projectedCost(1000,980,1050,1,.001).pass,true);
 assert.ok(projectedCost(1000,980,1050,1,.001,true).toTargetNetPct<projectedCost(1000,980,1050,1,.001,false).toTargetNetPct);
 assert.equal(simulateV11({...o,sl:990,tp:1004},bars(),f,variant('cost'),.001,[]).reason,'COST_NET_RR');
 assert.equal(simulateV11(o,bars(),f,variant('partial'),.001,null).status,'DATA_GAP');
 assert.equal(simulateV11(o,bars().slice(1),f,variant('partial'),.001,[]).status,'DATA_GAP');
});
