import test from 'node:test';
import assert from 'node:assert/strict';
import {aggregate,validateBacktest,positionFor,closeOnBar,simulate,STRATEGIES,runBacktest,updateDynamicStop,variantDirections} from '../engines/backtest.js';
const M=60000,H=60*M;
const rules={step:1,minQty:1,maxQty:1000000,tick:.01,minNotional:5};
const opts=validateBacktest({capital:100,notional:10,feePct:.05,slippagePct:.1});
const bar=(at,o,h,l,c)=>({t:at+M-1,o,h,l,c,v:100,buy:50});
test('validation rejects invalid symbol, leverage-independent inputs and excessive costs',()=>{
 assert.equal(opts.notional,10);
 for(const x of [{symbol:'../../bad'},{days:1},{capital:0},{notional:101,capital:100},{feePct:Infinity},{slippagePct:2}])assert.throws(()=>validateBacktest(x));
});
test('aggregate complete consecutive candles with correct closing time, OHLCV',()=>{
 const rows=[bar(0,10,11,9,10),bar(M,10,12,8,11),bar(2*M,11,12,10,12)];
 assert.deepEqual(aggregate(rows,3),[{t:3*M-1,o:10,h:12,l:8,c:12,v:300,buy:150}]);
 assert.throws(()=>aggregate([rows[0],rows[1],bar(4*M,11,12,10,12)],3));
});
test('position uses conservative fees, slippage, minimum order size and x1 capital',()=>{
 const base={open:1,atr:.1,side:1,strategy:STRATEGIES[0],opts,rules,equity:100,dailyRemaining:10};
 const p=positionFor(base);assert.equal(p.qty,9);assert.ok(p.entry>1);assert.ok(p.sl<p.entry&&p.tp>p.entry);
 assert.equal(positionFor({...base,rules:{...rules,minNotional:50}}).blocked,'minContract');
 assert.equal(positionFor({...base,equity:5}).blocked,'capital');
 assert.equal(positionFor({...base,dailyRemaining:.001}).blocked,'risk');
});
test('same bar SL and TP both hit: SL first; gap adverse opening',()=>{
 assert.deepEqual(closeOnBar({side:1,sl:9,tp:12},bar(0,10,13,8,10)),{price:9,reason:'SL'});
 assert.deepEqual(closeOnBar({side:-1,sl:11,tp:8},bar(0,12,13,7,10)),{price:12,reason:'SL'});
});
test('signal opens only at specified next minute, charges fees and slippage, no overlap',async()=>{
 const rows=[bar(0,1,2,.1,1),bar(M,1,1.04,.97,1.01),bar(2*M,1.01,1.5,.5,1.02)];
 const signals=new Map([[M,{atr:.1,sides:{smc:1}}],[2*M,{atr:.1,sides:{smc:1}}]]);
 const r=await simulate({rows,signals,funding:[],start:0,end:3*M,strategy:STRATEGIES[0],opts,rules});
 assert.equal(r.count,1);assert.equal(r.trades[0].entered,M);assert.equal(r.trades[0].reason,'SL');assert.ok(r.net<0);
 const t=r.trades[0];assert.ok(Math.abs(r.net-(t.qty*(t.exit-t.entry)-t.fee))<1e-10);assert.ok(r.fees>0);
 assert.equal((await simulate({rows,signals:new Map(),funding:[],start:0,end:3*M,strategy:STRATEGIES[0],opts,rules})).winRate,null);
});
test('funding charged only to an open position',async()=>{
 const rows=[bar(0,1,1.01,.99,1),bar(M,1,1.01,.99,1),bar(2*M,1,1.01,.99,1)];
 const r=await simulate({rows,signals:new Map([[0,{atr:.1,sides:{smc:1}}]]),funding:[{time:M,mark:1,rate:.01}],start:0,end:3*M,strategy:STRATEGIES[0],opts,rules});
 assert.equal(r.count,1);assert.equal(r.trades[0].reason,'END');assert.equal(r.funding,-.09);
});
test('historical retrieval fails closed on gaps; no trading calls',async()=>{
 const exchange={symbols:[{symbol:'DOGEUSDT',status:'TRADING',contractType:'PERPETUAL',quoteAsset:'USDT',filters:[{filterType:'MARKET_LOT_SIZE',stepSize:'1',minQty:'1',maxQty:'10000'},{filterType:'PRICE_FILTER',tickSize:'.00001'},{filterType:'MIN_NOTIONAL',notional:'5'}]}]};
 const calls=[];
 await assert.rejects(runBacktest({}, {now:1700000000000,fetcher:async(path,p)=>{calls.push(path);if(path==='/fapi/v1/exchangeInfo')return exchange;return []}}),/boshllëqe/);
 assert.deepEqual(calls,['/fapi/v1/exchangeInfo','/fapi/v1/klines']);
});
test('historical end date validation',()=>{
 assert.throws(()=>validateBacktest({endDate:'2026-02-30'}));
 assert.throws(()=>validateBacktest({endDate:'2099-01-01'}));
 const day=new Date(Date.now()-86400000).toISOString().slice(0,10);
 assert.equal(validateBacktest({endDate:day}).endDate,day);
});
test('break-even uses both fees and adverse slippage; stop only tightens for long and short',()=>{
 for(const side of [1,-1]){
  const p=positionFor({open:1,atr:.02,side,strategy:STRATEGIES[3],opts,rules:{...rules,tick:.0001},equity:100,dailyRemaining:10});
  const be=updateDynamicStop(p,p.entry+side*p.riskDistance*1.1,.0001);
  assert.equal(be.stopReason,'BE');assert.ok((be.sl-p.sl)*side>0);
  const t=updateDynamicStop(be,p.entry+side*p.riskDistance*2,.0001);
  assert.equal(t.stopReason,'TRAIL');assert.ok((t.sl-be.sl)*side>0);
  assert.equal(updateDynamicStop(t,p.entry,.0001).sl,t.sl);
  assert.equal(closeOnBar(t,side===1?bar(0,t.sl-.01,t.sl+.002,t.sl-.02,t.sl):bar(0,t.sl+.01,t.sl+.02,t.sl-.002,t.sl)).reason,'TRAIL');
 }
});
test('dynamic stop cannot be triggered retroactively within its activation minute',async()=>{
 const strategy=STRATEGIES[3],rr={...rules,tick:.0001};
 const rows=[bar(0,1,1.06,.985,1.045),bar(M,1.045,1.05,1.001,1.01)];
 const r=await simulate({rows,signals:new Map([[0,{atr:.02,signalPrice:1,sides:{[strategy.id]:1}}]]),funding:[],start:0,end:2*M,strategy,opts,rules:rr});
 assert.equal(r.count,1);assert.equal(r.trades[0].closed,2*M-1);assert.equal(r.trades[0].reason,'BE');
 assert.ok(Math.abs(r.diagnostics.grossBeforeCosts-r.diagnostics.slippage-r.fees+r.funding-r.net)<1e-10);
});
test('variant rejects next-minute gap and respects minimum volatility',async()=>{
 const strategy=STRATEGIES[3];
 const r=await simulate({rows:[bar(0,1.1,1.2,1.01,1.1)],signals:new Map([[0,{atr:.02,signalPrice:1,sides:{[strategy.id]:1}}]]),funding:[],start:0,end:M,strategy,opts,rules});
 assert.equal(r.count,0);assert.equal(r.blocked.gap,1);
 const frame={atr:.0001,price:1,delta:1};
 assert.deepEqual(variantDirections(frame,frame,frame,{o:1,h:1,l:1,c:1},null,opts),{pullback_v4:0,retest_v4:0,range_v4:0});
});
