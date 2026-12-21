import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHmac} from 'node:crypto';
import {createDemo13,createDemoTransport,DEMO_BASE,validateDemoInput,buildDemoPlan,demoDailyStats,summarizeDemoChecks,summarizeDemoIncome} from '../engines/demo13.js';
const env={DEMO_API_KEY:'fake-demo-key-for-test',DEMO_API_SECRET:'fake-demo-secret-for-test',DEMO_TRADING_ENABLED:'true'};
const input={symbol:'BTCUSDT',side:'LONG',notional:100,stopLoss:990,takeProfit:1040};
function fixture(t,overrides={}){
 const dir=mkdtempSync(path.join(tmpdir(),'demo13-'));t.after(()=>rmSync(dir,{force:true,recursive:true}));
 let now=Date.UTC(2026,0,1,12),calls=[],positions=[],algos=[],orders=new Map(),source=null;
 let options={...overrides};
 const getData=s=>({
  info:{symbols:[{symbol:s,status:'TRADING',contractType:'PERPETUAL',marginAsset:'USDT',quoteAsset:'USDT',filters:[
   {filterType:'PRICE_FILTER',tickSize:'0.1',minPrice:'0.1',maxPrice:'1000000'},
   {filterType:'LOT_SIZE',stepSize:'0.001',minQty:'0.001',maxQty:'1000'},
   {filterType:'MARKET_LOT_SIZE',stepSize:'0.001',minQty:'0.001',maxQty:'1000'},
   {filterType:'MIN_NOTIONAL',notional:'5'}]}]},
  book:{symbol:s,bidPrice:'1000',askPrice:'1000.1',time:now},mark:{symbol:s,markPrice:'1000.05',time:now},
  account:{assets:[{asset:'USDT',walletBalance:'1000',availableBalance:'1000'}]},
  configuration:{canTrade:true,dualSidePosition:false,multiAssetsMargin:false},
  symbolConfig:[{symbol:s,leverage:1}],income:[],positions,orders:[],algos,...options.data
 });
 const transport={configured:true,async request(m,r,p={}){
  calls.push([m,r,{...p}]);if(options.failRoute===r)throw Error('mock network error');const s=p.symbol||'BTCUSDT',d=getData(s);
  if(r==='/fapi/v1/exchangeInfo')return d.info;
  if(r==='/fapi/v1/ticker/bookTicker')return d.book;
  if(r==='/fapi/v1/premiumIndex')return d.mark;
  if(r==='/fapi/v3/account')return d.account;
  if(r==='/fapi/v1/accountConfig')return d.configuration;
  if(r==='/fapi/v3/positionRisk')return positions;
  if(r==='/fapi/v1/openOrders')return d.orders;
  if(r==='/fapi/v1/openAlgoOrders')return algos;
  if(r==='/fapi/v1/symbolConfig')return d.symbolConfig;
  if(r==='/fapi/v1/income')return d.income;
  if(m==='POST'&&r==='/fapi/v1/order/test'){if(options.testHook)await options.testHook();return {}}
  if(r==='/fapi/v1/order'&&m==='GET'){const o=orders.get(p.origClientOrderId);if(!o)throw Error('order unknown');return o}
  if(r==='/fapi/v1/order'&&m==='POST'){
   if(p.reduceOnly){if(options.unknownClose)throw Error('ambiguous close');positions=[];orders.set(p.newClientOrderId,{clientOrderId:p.newClientOrderId,symbol:s,side:p.side,status:'FILLED',executedQty:p.quantity,reduceOnly:true});return {}}
   if(options.unknown)throw Error('ambiguous');
   const qty=options.noFill?0:options.partial?Number(p.quantity)/2:Number(p.quantity);
   orders.set(p.newClientOrderId,{clientOrderId:p.newClientOrderId,symbol:s,side:p.side,status:options.noFill||options.partial?'EXPIRED':'FILLED',executedQty:String(qty)});
   if(qty)positions=[{symbol:s,positionSide:'BOTH',positionAmt:String(p.side==='BUY'?qty:-qty),entryPrice:'1000.1'}];
   return {};
  }
  if(r==='/fapi/v1/algoOrder'&&m==='POST'){if(options.failAlgo&&p.type==='TAKE_PROFIT_MARKET')throw Error('algo error');algos.push({...p,orderType:p.type,algoStatus:'NEW',closePosition:true});return {}}
  if(r==='/fapi/v1/algoOrder'&&m==='DELETE'){algos=algos.filter(a=>a.clientAlgoId!==p.clientAlgoId);return {}}
  throw Error('Unexpected '+m+' '+r);
 }};
 function instance(e=env){return createDemo13({dataDir:dir,env:e,clock:()=>now,source:()=>source,transport})}
 const d=instance();
 const entries=()=>calls.filter(([m,r,p])=>m==='POST'&&r==='/fapi/v1/order'&&!p.reduceOnly);
 const closes=()=>calls.filter(([m,r,p])=>m==='POST'&&r==='/fapi/v1/order'&&p.reduceOnly);
 const arm=async(mode='MANUAL')=>{await d.testOrder(input);d.armMode({mode,notional:100,confirm:'ARM DEMO'})};
 return {d,dir,calls,entries,closes,arm,instance,options,getData,clock:()=>now,advance:ms=>now+=ms,flat:()=>{positions=[]},clearAlgos:()=>{algos=[]},setSource:s=>{source=s},get algos(){return algos}};
}
test('fixed Demo transport signs only allowed routes and disables redirects',async()=>{
 const calls=[],now=1700000000000,secret=env.DEMO_API_SECRET;
 const c=createDemoTransport({key:env.DEMO_API_KEY,secret,clock:()=>now,fetcher:async(u,o)=>{calls.push([u,o]);return {ok:true,status:200,json:async()=>u.endsWith('/time')?{serverTime:now}:{} }}});
 await Promise.all([c.request('GET','/fapi/v3/account'),c.request('GET','/fapi/v1/accountConfig')]);
 assert.equal(calls.filter(([u])=>u.endsWith('/time')).length,1);
 await c.request('POST','/fapi/v1/order/test',{symbol:'BTCUSDT'});
 for(const [u,o] of calls){assert.equal(new URL(u).origin,DEMO_BASE);assert.equal(o.redirect,'error');if(u.endsWith('/time'))continue;const q=new URLSearchParams(o.body??new URL(u).search),sig=q.get('signature');q.delete('signature');assert.equal(sig,createHmac('sha256',secret).update(q.toString()).digest('hex'));assert.equal(o.headers['X-MBX-APIKEY'],env.DEMO_API_KEY)}
 await assert.rejects(c.request('GET','https://fapi.binance.com/fapi/v3/account'),/palejuar/);
 await assert.rejects(c.request('POST','/fapi/v1/leverage'),/palejuar/);
});
test('preflight fails closed on filters, stale price, wrong leverage, daily budget and input',t=>{
 const f=fixture(t),v=validateDemoInput(input),n=f.clock(),p=buildDemoPlan(v,f.getData(input.symbol),n);assert.ok(p.estimatedNotional<=input.notional);assert.ok(p.estimatedLoss<=2);
 for(const extra of [{symbolConfig:[{symbol:input.symbol,leverage:2}]},{book:{symbol:input.symbol,bidPrice:1000,askPrice:1001,time:n-16000}},{positions:[{positionAmt:1}]},{income:[{asset:'USDT',income:'-20',incomeType:'REALIZED_PNL',time:n}]},{algos:[{}]}])assert.throws(()=>buildDemoPlan(v,{...f.getData(input.symbol),...extra},n));
 assert.throws(()=>validateDemoInput({...input,symbol:'DOGEUSDT'}));assert.throws(()=>validateDemoInput({...input,notional:251}));
});
test('test endpoint is not an entry; disabled writes and real keys cannot arm',async t=>{
 const f=fixture(t);const off=f.instance({...env,DEMO_TRADING_ENABLED:'false'});await off.testOrder(input);assert.equal(f.entries().length,0);assert.throws(()=>off.armMode({mode:'MANUAL',notional:100,confirm:'ARM DEMO'}));
 for(const e of [{...env,BINANCE_API_KEY:env.DEMO_API_KEY},{...env,BINANCE_API_SECRET:env.DEMO_API_SECRET},{...env,DISABLE_EXTERNAL_DATA:'true'}]){const d=f.instance(e);assert.equal(d.view().ready,false);await assert.rejects(d.inspect())}
});
test('manual entry one shot, protects, after flat removes only own algos',async t=>{
 const f=fixture(t);await f.arm();assert.throws(()=>f.d.armMode({mode:'AUTO',notional:100,confirm:'ARM DEMO'}));await assert.rejects(f.d.testOrder(input));
 await f.d.manual(input);assert.equal(f.d.view().active.phase,'PROTECTED');assert.equal(f.d.view().arm,null);assert.equal(f.entries().length,1);assert.equal(f.algos.length,2);
 assert.equal(f.entries()[0][2].timeInForce,'IOC');assert.equal(f.d.view().execution,false);await assert.rejects(f.d.manual(input));f.flat();await f.d.reconcile();assert.equal(f.d.view().active,null);assert.equal(f.algos.length,0);assert.equal(f.d.view().dailyAttempts,1);assert.equal(f.instance().view().dailyAttempts,1);
 assert.ok(!readFileSync(path.join(f.dir,'demo13.json'),'utf8').includes(env.DEMO_API_SECRET));
});
test('partial fills protected; no fill stays flat; close on confirmed exposure',async t=>{
 const f=fixture(t,{partial:true});await f.arm();await f.d.manual(input);assert.equal(f.d.view().active.phase,'PROTECTED');assert.ok(Number(f.d.view().active.filledQty)<Number(f.d.view().active.quantity));await f.d.reconcile(true);assert.equal(f.closes().length,1);assert.equal(f.d.view().active,null);
 f.options.partial=false;f.options.noFill=true;await f.arm();await f.d.manual(input);assert.equal(f.d.view().active,null);assert.equal(f.algos.length,0);
 await f.arm();await f.d.manual(input);assert.equal(f.d.view().dailyAttempts,3);await assert.rejects(f.arm());
});
test('missing protection triggers single reduce-only closure',async t=>{
 const f=fixture(t,{failAlgo:true});await f.arm();await f.d.manual(input);assert.equal(f.entries().length,1);assert.equal(f.closes().length,1);assert.equal(f.d.view().active,null);assert.equal(f.algos.length,0);
});
test('ambiguous entry stays locked across restart, no retry or blind close',async t=>{
 const f=fixture(t,{unknown:true});await f.arm();await f.d.manual(input);assert.equal(f.d.view().active.phase,'ATTENTION');const r=f.instance();assert.equal(r.view().arm,null);assert.equal(r.view().active.phase,'ATTENTION');await r.reconcile(true);await r.tick();assert.equal(f.entries().length,1);assert.equal(f.closes().length,0);await assert.rejects(r.testOrder(input));
 assert.equal(f.instance({...env,DEMO_API_KEY:'another-demo-key-for-test'}).view().ready,false);
});
test('disarm cancels pending preflight before entry POST',async t=>{
 const f=fixture(t);await f.arm();f.options.testHook=async()=>f.d.disarm();await assert.rejects(f.d.manual(input),/skadoi/);assert.equal(f.entries().length,0);assert.equal(f.d.view().arm,null);
});
test('auto uses fresh qualifying scanner signal once, no action after restart',async t=>{
 const f=fixture(t);await f.arm('AUTO');const s={symbol:'BTCUSDT',signal:'LONG',score:75,time:f.clock()-1,levels:{entry:1000,sl:990,tp2:1040},frames:{'5m':{t:f.clock()-1000}}};
 f.setSource({status:'LIVE_DATA',updatedAt:f.clock(),signals:[s]});await f.d.tick();assert.equal(f.entries().length,0);
 f.advance(1000);s.time=f.clock();f.setSource({status:'LIVE_DATA',updatedAt:f.clock(),signals:[s]});await f.d.tick();await f.d.tick();assert.equal(f.entries().length,1);assert.equal(f.d.view().active.phase,'PROTECTED');f.advance(61*60000);await f.d.tick();assert.equal(f.closes().length,1);assert.equal(f.d.view().active,null);
 await f.instance().tick();assert.equal(f.entries().length,1);
});
test('corrupt archive is not overwritten',async t=>{
 const f=fixture(t);writeFileSync(path.join(f.dir,'demo13.json'),'CORRUPT');const d=f.instance();assert.equal(d.view().ready,false);await assert.rejects(d.testOrder(input));assert.equal(readFileSync(path.join(f.dir,'demo13.json'),'utf8'),'CORRUPT');
});

test('v14 diagnosis explains a blocked day and leverage without any exchange writes',async t=>{
 const f=fixture(t),n=f.clock();
 f.options.data={symbolConfig:[{symbol:'BTCUSDT',leverage:'5'}],income:[{asset:'USDT',income:'-11',incomeType:'REALIZED_PNL',time:n},{asset:'USDT',income:'-.3',incomeType:'COMMISSION',time:n},{asset:'USDT',income:'.1',incomeType:'FUNDING_FEE',time:n}]};
 const x=await f.d.diagnose({symbol:'BTCUSDT',notional:100}),d=x.lastDiagnostic;
 assert.equal(d.leverage,5);assert.equal(d.daily.blocked,true);assert.equal(d.daily.limit,10);assert.ok(Math.abs(d.daily.net+11.2)<1e-8);assert.equal(d.daily.remaining,0);assert.equal(d.resetAt,Date.UTC(2026,0,2));
 assert.equal(d.checks.find(c=>c.id==='leverage').status,'BLOCKED');
 assert.equal(d.checks.find(c=>c.id==='daily').status,'BLOCKED');assert.equal(d.passed,false);assert.ok(f.calls.every(([m])=>m==='GET'));
 await assert.rejects(f.d.testOrder(input),/Leverage BTCUSDT: 5x/);assert.ok(f.d.view().lastTestError);assert.equal(f.d.view().lastDiagnostic.symbol,'BTCUSDT');
 f.options.data.symbolConfig=[{symbol:'BTCUSDT',leverage:'1'}];
 await assert.rejects(f.d.testOrder(input),/Kufiri paraprak ditor Demo/);assert.equal(f.d.view().lastTest,null);assert.ok(f.calls.every(([m])=>m==='GET'));
});
test('v14 partial diagnostics never invent zero and fail closed on missing, non-USDT, or truncated history',async t=>{
 const f=fixture(t,{failRoute:'/fapi/v1/income'});const x=await f.d.diagnose(input);
 assert.equal(x.lastDiagnostic.daily,null);assert.equal(x.lastDiagnostic.checks.find(c=>c.id==='daily').status,'UNKNOWN');assert.ok(x.lastDiagnostic.errors.income);assert.equal(x.lastDiagnostic.leverage,1);
 await assert.rejects(f.d.testOrder(input),/income/);assert.ok(f.calls.every(([m])=>m==='GET'));
 for(const income of [[{asset:'BNB',income:'-.01',incomeType:'COMMISSION',time:f.clock()}],Array(1000).fill({asset:'USDT',income:0,time:f.clock()})])assert.throws(()=>demoDailyStats(1000,income,f.clock()));
 const d=summarizeDemoChecks(input,f.getData('BTCUSDT'),f.clock());assert.equal(d.passed,true);assert.equal(d.daily.remaining,10);
});
test('v14 day reset and exact test nominal/pair restrictions',async t=>{
 const f=fixture(t);await f.d.testOrder(input);assert.throws(()=>f.d.armMode({mode:'MANUAL',notional:101,confirm:'ARM DEMO'}),/Nominali/);
 f.d.armMode({mode:'MANUAL',notional:100,confirm:'ARM DEMO'});
 await assert.rejects(f.d.manual({...input,symbol:'ETHUSDT'}),/Çifti/);assert.equal(f.entries().length,0);
 f.advance(11*60*60000+59*60000);await f.d.testOrder(input);f.advance(2*60000);assert.throws(()=>f.d.armMode({mode:'MANUAL',notional:100,confirm:'ARM DEMO'}),/testin/);
});
test('v14 auto does not act on a different symbol and remains one shot',async t=>{
 const f=fixture(t);await f.arm('AUTO');f.advance(1000);
 const s={symbol:'ETHUSDT',signal:'LONG',score:75,time:f.clock(),levels:{entry:1000,sl:990,tp2:1040},frames:{'5m':{t:f.clock()-1000}}};
 f.setSource({status:'LIVE_DATA',updatedAt:f.clock(),signals:[s]});await f.d.tick();assert.equal(f.entries().length,0);assert.ok(f.d.view().arm);
 s.symbol='BTCUSDT';await f.d.tick();assert.equal(f.entries().length,1);assert.equal(f.d.view().arm,null);
});
test('v14 restart checks protected case read-only before continuing time control',async t=>{
 const f=fixture(t);await f.arm();await f.d.manual(input);assert.equal(f.d.view().active.phase,'PROTECTED');
 f.advance(61*60000);const r=f.instance();let offset=f.calls.length;await r.tick();
 assert.ok(f.calls.slice(offset).every(([m])=>m==='GET'));assert.equal(r.view().recovery.status,'PROTECTED');assert.equal(r.view().arm,null);
 f.advance(60000);await r.tick();assert.equal(f.closes().length,1);assert.equal(r.view().active,null);
});
test('v14 recovery never retries an ambiguous close, even with SL/TP present',async t=>{
 const f=fixture(t,{unknownClose:true});await f.arm();await f.d.manual(input);await f.d.reconcile(true);
 assert.equal(f.d.view().active.phase,'ATTENTION');assert.ok(f.d.view().active.closeId);assert.equal(f.closes().length,1);
 const r=f.instance();f.advance(61*60000);const start=f.calls.length;await r.tick();f.advance(60000);await r.tick();
 assert.ok(f.calls.slice(start).every(([m])=>m==='GET'));assert.equal(r.view().active.phase,'ATTENTION');assert.equal(f.closes().length,1);assert.equal(f.entries().length,1);await r.reconcile(true);assert.equal(f.closes().length,1);
});
test('v14 OFF recovery can clear proven flat without cancelling orders',async t=>{
 const f=fixture(t);await f.arm();await f.d.manual(input);f.flat();const off=f.instance({...env,DEMO_TRADING_ENABLED:'false'});const start=f.calls.length;
 await off.tick();assert.equal(off.view().active.phase,'ATTENTION');assert.equal(f.algos.length,2);assert.ok(f.calls.slice(start).every(([m])=>m==='GET'));
 f.clearAlgos();f.advance(60000);await off.tick();assert.equal(off.view().active,null);assert.equal(off.view().recovery.status,'FLAT');assert.ok(f.calls.slice(start).every(([m])=>m==='GET'));
});

test('v15 account history separates trades, other flows, assets and UTC day boundaries',()=>{
 const from=Date.UTC(2026,11,20),to=from+86400000+60000,row=(time,type,income,symbol='ETHUSDT',asset='USDT',tranId='1')=>({time,incomeType:type,income,symbol,asset,tranId,tradeId:'private',info:'private'});
 const x=summarizeDemoIncome([
  row(from,'REALIZED_PNL','3'),row(from,'COMMISSION','-.2'),row(from+86400000,'FUNDING_FEE','-.1'),row(to,'REALIZED_PNL','-5','BTCUSDT','USDT','2'),
  row(to,'TRANSFER','100','','USDT'),row(to,'COMMISSION','-.01','ETHUSDT','BNB','2')
 ],from,to);
 assert.equal(x.complete,true);assert.equal(x.nonUsdt,1);assert.equal(x.days.length,2);assert.equal(x.days[0].net,2.8);
 assert.ok(Math.abs(x.totals.net+2.3)<1e-8);assert.equal(x.totals.other,100);
 assert.equal(x.symbols.find(s=>s.symbol==='BTCUSDT').net,-5);
 assert.ok(!JSON.stringify(x).includes('private'));assert.ok(!JSON.stringify(x).includes('tranId'));
 assert.equal(x.rows[0].time,to);
});
test('v15 capped, malformed, duplicate and out-of-range history never reports fabricated totals',()=>{
 const from=Date.UTC(2026,0,1),to=from+60000,row={time:from,asset:'USDT',income:'1',incomeType:'REALIZED_PNL',symbol:'BTCUSDT',tranId:'1'};
 for(const r of [[row,row],[{...row,time:to+1}],[{...row,income:'bad'}],Array.from({length:1000},(_,i)=>({...row,tranId:String(i)}))]){
  const x=summarizeDemoIncome(r,from,to);assert.equal(x.complete,false);assert.equal(x.totals,null);assert.deepEqual(x.days,[]);
 }
 assert.throws(()=>summarizeDemoIncome(null,from,to));
 const empty=summarizeDemoIncome([],from,to);assert.equal(empty.complete,true);assert.equal(empty.totals.net,0);
});
test('v15 history reads one bounded Demo income query, ignores write flag and blocks active/armed cases',async t=>{
 const f=fixture(t);f.options.data={income:[{time:f.clock(),incomeType:'REALIZED_PNL',income:'-1920.37',asset:'USDT',symbol:'ETHUSDT'}]};
 const off=f.instance({...env,DEMO_TRADING_ENABLED:'false'}),h=await off.incomeHistory({days:3});
 assert.equal(h.totals.net,-1920.37);assert.equal(h.days.length,3);assert.equal(off.view().dailyAttempts,0);
 assert.deepEqual(f.calls,[['GET','/fapi/v1/income',{startTime:Date.UTC(2025,11,30),endTime:f.clock(),limit:1000}]]);
 await assert.rejects(off.incomeHistory({days:3}),/15 sekonda/);await assert.rejects(off.incomeHistory({days:14}),/Zgjidh/);
 f.options.data={income:[]};await f.arm();await assert.rejects(f.d.incomeHistory({days:1}),/çaktivizo hyrjet/);
 await f.d.manual(input);await assert.rejects(f.d.incomeHistory({days:1}),/Përfundo rastin/);
 assert.equal(f.entries().length,1);
});
