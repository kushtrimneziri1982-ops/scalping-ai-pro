import test from 'node:test';
import assert from 'node:assert/strict';
import {validateQuery,chartSeries,analyzeChart,adx,contextView,evaluateFilter,summarizeObservations,createInsights} from '../engines/insights.js';
const M=60000,step=5*M,T=Date.UTC(2026,11,21,2,35);
function candles(direction=1,count=220){
 return Array.from({length:count},(_,i)=>{
  const t=T-(count-i)*step,open=1000+direction*i,close=open+direction*.5;
  return [t,''+open,''+(Math.max(open,close)+1),''+(Math.min(open,close)-1),''+close,'100',t+step-1,'0',10,'55','0','0'];
 });
}
test('validates only permitted pairs and timeframes; excludes open candles and rejects gaps/duplicates',()=>{
 assert.deepEqual(validateQuery('BTCUSDT','4h'),{symbol:'BTCUSDT',interval:'4h'});
 assert.throws(()=>validateQuery('BTCUSDT','__proto__'));assert.deepEqual(validateQuery('DOGEUSDT','5m'),{symbol:'DOGEUSDT',interval:'5m'});assert.throws(()=>validateQuery('https://evil.test','5m'));
 const rows=candles(),future=[T,'1219','1222','1218','1220','100',T+step-1,'0',10,'50','0'];
 assert.equal(chartSeries([...rows,future],'5m',T).length,220);
 assert.throws(()=>chartSeries(rows.filter((_,i)=>i!==125),'5m',T));
 assert.throws(()=>chartSeries([...rows,rows.at(-1)],'5m',T));assert.throws(()=>chartSeries(rows,'5m',T+3*step));
});
test('Wilder ADX, trend and volatility use closed data; flat series remains neutral',()=>{
 for(const [sign,name] of [[1,'UP'],[-1,'DOWN']]){
  const a=chartSeries(candles(sign),'5m',T),r=analyzeChart(a,'5m');
  assert.equal(r.trend,name);assert.ok(r.adx>90);assert.ok(r.atrPct>0);assert.equal(r.volatility,'NORMAL');
 }
 const flat=candles(0).map(r=>[r[0],'1000','1000','1000','1000',r[5],r[6],r[7],r[8],r[9],r[10],r[11]]);
 const a=chartSeries(flat,'5m',T);assert.equal(adx(a).adx,0);assert.equal(analyzeChart(a,'5m').trend,'RANGE');assert.equal(analyzeChart(a,'5m').volatility,'UNKNOWN');
});
test('potential zones require multiple nearby confirmed pivots',()=>{
 const rows=candles(0).map((r,i)=>{let v=i%8===3?1005:i%8===7?995:1000;return [r[0],String(v),String(v+1),String(v-1),String(v),'100',r[6],'0',10,'50','0']});
 const a=chartSeries(rows,'5m',T);
 const zones=analyzeChart(a,'5m').zones;
 assert.ok(zones.some(x=>x.kind==='HIGH'&&x.touches>=2&&x.price===1006));
 assert.ok(zones.some(x=>x.kind==='LOW'&&x.touches>=2&&x.price===994));
 assert.ok(zones.every(x=>x.touches>=2&&x.low<=x.price&&x.price<=x.high));
});
const signal={symbol:'BTCUSDT',signal:'LONG',score:72,time:T-2000,levels:{entry:100,sl:99,tp1:101,tp2:102,tp3:103}};
const technical={trend:'UP',bos:1,sweep:0,fvg:0,volatility:'NORMAL'};
const fresh={status:'AVAILABLE',at:T-1000,imbalance:.3,cvd:22,spreadPct:.01,oi:50,oiChangePct:.1,fundingPct:.001};
test('experimental filter never promotes stale or incomplete market data; direction and valid levels matter',()=>{
 const a=evaluateFilter(signal,technical,fresh,T);assert.equal(a.status,'EXPERIMENTAL_MATCH');assert.ok(a.checks.every(x=>x.pass===true));
 assert.equal(evaluateFilter({...signal,time:T-200000},technical,fresh,T).status,'NO_FRESH_SIGNAL');
 assert.equal(evaluateFilter({...signal,levels:{...signal.levels,sl:110}},technical,fresh,T).status,'INVALID_LEVELS');
 assert.equal(evaluateFilter(signal,technical,{...fresh,cvd:null},T).status,'INSUFFICIENT_DATA');
 assert.equal(evaluateFilter(signal,technical,{...fresh,imbalance:-.5},T).status,'FILTERED');
 assert.equal(evaluateFilter({...signal,score:-70},technical,fresh,T).status,'FILTERED');
 assert.equal(evaluateFilter(signal,{...technical,volatility:'HIGH'},fresh,T).status,'FILTERED');
});
test('collector context preserves real zero but excludes stale/disabled data',()=>{
 const row={symbol:'BTCUSDT',at:T,status:'AVAILABLE',data:{at:T,book:{imbalance:0,spreadPct:.01},flow:{delta:0,buyPct:50},funding:0,openInterest:200,oiChangePct:0,correlation:{value:.93,observations:60,time:T},liquidations:{status:'SAMPLED',count:0}}};
 const c=contextView({latest:[row]},'BTCUSDT',T);assert.equal(c.cvd,0);assert.equal(c.imbalance,0);assert.equal(c.fundingPct,0);assert.equal(c.liquidations.count,0);assert.equal(c.correlation,.93);
 assert.equal(contextView({latest:[{...row,status:'OFF'}]},'BTCUSDT',T).status,'UNAVAILABLE');
 assert.equal(contextView({latest:[row]},'BTCUSDT',T+160000).status,'UNAVAILABLE');
});
test('performance uses closed results only, groups independently and excludes pending/skipped',()=>{
 const row=(symbol,side,status,net,offset=0)=>({symbol,side,status,net,observedAt:T-10000,closedAt:T-1000+offset});
 const rows=[row('BTCUSDT','LONG','CLOSED',2),row('ETHUSDT','SHORT','CLOSED',-1,1),row('BTCUSDT','LONG','CLOSED',0,2),row('BTCUSDT','SHORT','PENDING',200),row('ETHUSDT','LONG','SKIPPED',200),{...row('ETHUSDT','LONG','CLOSED',500),observedAt:T-15*86400000}];
 const r=summarizeObservations(rows,T);
 assert.equal(r.overall.closed,3);assert.equal(r.overall.net,1);assert.equal(r.overall.profitFactor,2);assert.equal(r.overall.pending,1);assert.equal(r.overall.excluded,1);assert.equal(r.overall.breakeven,1);assert.equal(r.groups[0].net,2);assert.deepEqual(r.curve.map(x=>x.net),[2,1,1]);assert.equal(r.sampleInsufficient,true);
 assert.equal(summarizeObservations([],T).overall.net,null);
});
test('chart service shares bounded cached requests, rate limits and uses only public klines',async()=>{
 let calls=0,now=T;
 const service=createInsights({clock:()=>now,catalog:{requireSymbol:async s=>{if(!['BTCUSDT','ETHUSDT'].includes(s))throw Error('Unknown');}},fetcher:async(url,params,ttl)=>{calls++;assert.equal(url,'/fapi/v1/klines');assert.equal(params.limit,220);assert.equal(ttl,0);return candles()}});
 const [a,b]=await Promise.all([service.chart('BTCUSDT','5m'),service.chart('BTCUSDT','5m')]);assert.equal(a,b);assert.equal(calls,1);
 assert.equal(await service.chart('BTCUSDT','5m'),a);await assert.rejects(service.chart('ETHUSDT','5m'),/5 sekonda/);
 now+=5000;await service.chart('ETHUSDT','5m');assert.equal(calls,2);
 await assert.rejects(createInsights({external:false}).chart('BTCUSDT','5m'));
});
