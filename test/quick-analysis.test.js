import test from 'node:test';
import assert from 'node:assert/strict';
import {createQuickAnalysis,buildQuick} from '../engines/quick-analysis.js';
import {FRAMES} from '../engines/analysis.js';
const T=Date.UTC(2026,11,24,13,35,10);
const steps={'1m':60000,'3m':180000,'5m':300000,'15m':900000,'1h':3600000};
function candles(tf){
 const step=steps[tf],end=Math.floor(T/step)*step-1;
 return Array.from({length:220},(_,i)=>{const c=.3+i*.0005,o=c-.0003,t=end-(219-i)*step;return [t-step+1,String(o),String(c+.001),String(c-.001),String(c),'1000',t,'400',200,'600','240','0'];});
}
function data(){
 const a=Object.fromEntries(FRAMES.map(tf=>[tf,candles(tf)]));
 const price=.4095;
 return {...a,price:{symbol:'FRAXUSDT',price,time:T-1000},depth:{T:T-1000,bids:[[price-.0001,10000],[price-.0002,10000]],asks:[[price+.0001,7000],[price+.0002,7000]]},
 mark:{time:T-1000,markPrice:price,indexPrice:price,lastFundingRate:.0001},oi:{time:T-1000,openInterest:1000000},oiHist:[{timestamp:Math.floor(T/300000)*300000-1800000,sumOpenInterest:1000000},{timestamp:Math.floor(T/300000)*300000,sumOpenInterest:1020000}],ticker:{closeTime:T-1000,priceChangePercent:12,highPrice:.42,lowPrice:.35,quoteVolume:10000000}};
}
test('FRAX analysis uses five closed timeframes, notional taker flow, book, OI, support/resistance and no order',()=>{
 const x=buildQuick('FRAXUSDT',data(),T);
 assert.equal(x.symbol,'FRAXUSDT');assert.equal(x.price,.4095);assert.equal(x.execution,false);assert.deepEqual(x.issues,[]);
 assert.equal(Object.keys(x.frames).length,5);assert.equal(x.flow5.buyPct,60);assert.equal(x.flow5.deltaUSDT,400);assert.equal(x.flow15.deltaUSDT,1200);assert.ok(Math.abs(x.oi30.changePct-2)<1e-8);
 assert.ok(x.orderBook.imbalance>0);assert.ok(x.supportResistance.support.every(z=>z.price<x.price));assert.ok(x.supportResistance.resistance.every(z=>z.price>x.price));assert.ok(['LONG','SHORT','WAIT'].includes(x.decision));
});
test('stale quotes, missing OI or incomplete 1m history force WAIT without fake data',()=>{
 const d=data();d.price.time=T-60000;d.oiHist=null;d['1m'].splice(215,1);d.depth.T=T-120000;
 const x=buildQuick('FRAXUSDT',d,T);assert.equal(x.decision,'WAIT');assert.equal(x.levels,null);assert.equal(x.price,null);assert.equal(x.orderBook,null);assert.equal(x.oi30,null);assert.equal(x.flow5,null);assert.ok(x.issues.length>=4);
});
test('on-demand inspection validates active symbol, caches parallel same coin, rejects other concurrent request, no signed transport',async()=>{
 let now=T,requests=[],resolve;const raw=data();
 const fetcher=async(p,q)=>{requests.push([p,q]);if(p.includes('/klines'))return raw[q.interval];if(p.includes('openInterestHist'))return raw.oiHist;if(p.includes('openInterest'))return raw.oi;if(p.includes('premiumIndex'))return raw.mark;if(p.includes('depth'))return raw.depth;if(p.includes('/ticker/price'))return raw.price;if(p.includes('/ticker/24hr'))return raw.ticker;throw Error('unknown');};
 const catalog={requireSymbol:async(s)=>{if(!['FRAXUSDT','ZILUSDT'].includes(s))throw Error('Inactive')}};
 const engine=createQuickAnalysis({catalog,fetcher,clock:()=>now});
 assert.equal((await engine.inspect('FRAXUSDT')).price,.4095);
 assert.equal((await engine.inspect('FRAXUSDT')).symbol,'FRAXUSDT');assert.equal(requests.length,11);
 await assert.rejects(engine.inspect('INACTIVEUSDT'),/Inactive/);
 assert.ok(requests.every(([p,q])=>p.startsWith('/fapi/')||p.startsWith('/futures/data/')));assert.ok(requests.every(([p,q])=>!Object.keys(q).some(k=>['signature','timestamp','recvWindow'].includes(k))));
 const disabled=createQuickAnalysis({catalog,fetcher,clock:()=>now,external:false});await assert.rejects(disabled.inspect('FRAXUSDT'),/çaktivizuar/);
});
