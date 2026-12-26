import test from 'node:test';
import assert from 'node:assert/strict';
import {detectCandidate,closedBars,createGeminiDemo} from '../engines/gemini-demo.js';
const symbol='KOMAUSDT',M=60000,origin=Date.UTC(2026,11,26,10),now=origin+205*M+1000;
function candles(){
 const a=Array(205).fill(100);
 Object.assign(a,{198:106,199:105.95,200:105.85,201:105.2,202:105.3,203:105.1,204:104.9});
 return a.map((c,i)=>[origin+i*M,c,c+.1,c-.1,c,1,origin+(i+1)*M-1,1,1,1,.5]);
}
function fixture(overrides={}){
 let t=now,calls=[],data=candles();
 const d={info:{symbols:[{symbol,status:'TRADING',contractType:'PERPETUAL',quoteAsset:'USDT',marginAsset:'USDT',filters:[
 {filterType:'PRICE_FILTER',tickSize:'0.01',minPrice:'0.01',maxPrice:'100000'},
 {filterType:'LOT_SIZE',stepSize:'0.001',minQty:'0.001',maxQty:'10000'},
 {filterType:'MARKET_LOT_SIZE',stepSize:'0.001',minQty:'0.001',maxQty:'10000'},
 {filterType:'MIN_NOTIONAL',notional:'5'}]}]},
 book:{symbol,bidPrice:'104.89',askPrice:'104.91',time:now},mark:{symbol,markPrice:'104.9',time:now},
 account:{assets:[{asset:'USDT',walletBalance:'7479',availableBalance:'7479'}]},
 config:{canTrade:true,dualSidePosition:false,multiAssetsMargin:false},
 positions:[],orders:[],algos:[],symbolConfig:[{symbol,leverage:1}],income:[],...overrides.data};
 const routes={'/fapi/v1/exchangeInfo':'info','/fapi/v1/ticker/bookTicker':'book','/fapi/v1/premiumIndex':'mark','/fapi/v3/account':'account','/fapi/v1/accountConfig':'config','/fapi/v3/positionRisk':'positions','/fapi/v1/openOrders':'orders','/fapi/v1/openAlgoOrders':'algos','/fapi/v1/symbolConfig':'symbolConfig','/fapi/v1/income':'income'};
 const env={GEMINI_DEMO_ENABLED:'true',DEMO_API_KEY:'dedicated-demo-test-key',DEMO_API_SECRET:'dedicated-demo-test-secret',...overrides.env};
 const transport={configured:true,request:async(method,route,params)=>{calls.push([method,route,params]);if(method==='POST'){assert.equal(route,'/fapi/v1/order/test');if(overrides.failTest)throw Error('mock error');return {}};assert.equal(method,'GET');assert.ok(routes[route]);return d[routes[route]]}};
 const fetcher=async(url,options)=>{assert.equal(new URL(url).origin,'https://demo-fapi.binance.com');assert.equal(options.method,'GET');assert.equal(options.redirect,'error');return {ok:!overrides.http,status:overrides.http||200,json:async()=>data}};
 const app=createGeminiDemo({env,clock:()=>t,fetcher,transport});
 return {app,calls,data,advance:ms=>{t+=ms},d};
}
test('fixed-three-bar causal timing, only closed candles',()=>{const a=candles(),c=detectCandidate(symbol,a,now);assert.equal(c.breakAt,origin+202*M);assert.equal(c.decisionAt,origin+205*M);assert.equal(c.side,'SHORT');assert.equal(c.phase,'FAILED_REBOUND');assert.ok(c.atr>0);assert.equal(detectCandidate(symbol,a.slice(0,-1),now-M),null);a.push([origin+205*M,1,100000,1,100000,1,origin+206*M-1,1,1,1,.5]);assert.deepEqual(detectCandidate(symbol,a,now),c)});
test('refuse gaps, stale and off-universe',()=>{const a=candles();assert.throws(()=>closedBars(a.filter((_,i)=>i!==10),now),/boshllëk/);assert.throws(()=>closedBars(a,now+M),/freskët/);assert.throws(()=>detectCandidate('BTCUSDT',a,now),/universin/)});
test('scan then confirmed test only, no exchange order and one shot',async()=>{const f=fixture();const scan=await f.app.scan(symbol);assert.equal(scan.lastScan.status,'CANDIDATE');await assert.rejects(f.app.test(symbol),/konfirmim/);const v=await f.app.test(symbol,{confirm:'TEST DEMO NO FILL'});assert.equal(v.lastTest.status,'ACCEPTED_NO_FILL');assert.equal(v.execution,false);assert.equal(v.realExecution,false);assert.equal(f.calls.filter(x=>x[0]==='POST').length,1);assert.equal(f.calls.at(-1)[1],'/fapi/v1/order/test');assert.equal(f.calls.at(-1)[2].side,'SELL');assert.ok(v.lastTest.plan.estimatedLoss<=2);await assert.rejects(f.app.test(symbol,{confirm:'TEST DEMO NO FILL'}),/kandidat/)});
test('fail closed after expiry; no exchange writes',async()=>{const f=fixture();await f.app.scan(symbol);f.advance(20000);await assert.rejects(f.app.test(symbol,{confirm:'TEST DEMO NO FILL'}),/skaduar/);assert.equal(f.calls.length,0)});
test('no credentials, equal real key or forbidden network stops',async()=>{for(const opts of [{env:{BINANCE_API_KEY:'dedicated-demo-test-key'}},{env:{DEMO_API_SECRET:''}},{env:{DISABLE_EXTERNAL_DATA:'true'}}]){const f=fixture(opts);await assert.rejects(f.app.scan(symbol),/konfiguruar/);assert.equal(f.calls.length,0)} const f=fixture({http:451});await assert.rejects(f.app.scan(symbol),/451/);assert.equal(f.calls.length,0)});
for(const [title,data] of [['leverage',{symbolConfig:[{symbol,leverage:5}]}],['positions',{positions:[{symbol,positionAmt:'1'}]}],['algos',{algos:[{}]}],['spread',{book:{symbol,bidPrice:'104.5',askPrice:'105.5',time:now}}],['old quote',{book:{symbol,bidPrice:'104.89',askPrice:'104.91',time:now-20000}}],['loss limit',{income:[{asset:'USDT',incomeType:'REALIZED_PNL',income:'-11',time:now}]}],['funds',{account:{assets:[{asset:'USDT',walletBalance:'20',availableBalance:'1'}]}}]]){
 test('preflight rejects '+title,async()=>{const f=fixture({data});await f.app.scan(symbol);await assert.rejects(f.app.test(symbol,{confirm:'TEST DEMO NO FILL'}));assert.equal(f.calls.filter(x=>x[0]==='POST').length,0)});
}
test('wrong symbol/no confirmation/no fill failure never retried',async()=>{const f=fixture({failTest:true});await f.app.scan(symbol);await assert.rejects(f.app.test('MOVEUSDT',{confirm:'TEST DEMO NO FILL'}));await assert.rejects(f.app.test(symbol,{confirm:'TEST DEMO NO FILL'}),/mock error/);await assert.rejects(f.app.test(symbol,{confirm:'TEST DEMO NO FILL'}),/kandidat/);assert.equal(f.calls.filter(x=>x[0]==='POST').length,1)});
test('default OFF and hard stop after HTTP451',async()=>{
 const off=fixture({env:{GEMINI_DEMO_ENABLED:'false'}});assert.equal(off.app.view().ready,false);await assert.rejects(off.app.scan(symbol),/konfiguruar/);
 const denied=fixture({http:451});await assert.rejects(denied.app.scan(symbol),/451/);assert.equal(denied.app.view().ready,false);await assert.rejects(denied.app.scan(symbol),/bllokuar/);assert.equal(denied.calls.length,0);
});
