import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {bookMetrics,flowMetrics,correlation,liquidationEvent,LiquidationFeed,makeObservation,evaluateCandles,fundingNet,createResearch,parseRSS,MODEL} from '../engines/research.js';
const M=60000,T=Date.UTC(2026,11,20,12);
const candle=(t,o=100,h=101,l=99,c=100,v=10,buy=6)=>[t,String(o),String(h),String(l),String(c),String(v),t+M-1,'0',1,String(buy),'0','0'];
const rows=(now,n,step=M,scale=1)=>Array.from({length:n},(_,i)=>{
 const t=Math.floor(now/step)*step-(n-i)*step,p=(100+Math.sin(i/3)*3+i*.2)*scale;
 const r=candle(t,p,p+scale,p-scale,p,10,6);r[6]=t+step-1;return r;
});
const signal=(at=T,symbol='BTCUSDT',side='LONG')=>({symbol,signal:side,time:at,score:70,levels:{entry:100,sl:side==='LONG'?98:102,tp2:side==='LONG'?104:96},frames:{'5m':{t:Math.floor(at/(5*M))*5*M-1}}});
test('order book requires timestamps, positive sides and no crossed book',()=>{
 const v=bookMetrics({T:T-1000,bids:[['99','2']],asks:[['101','1']]},T);
 assert.equal(v.bidUSDT,198);assert.equal(v.askUSDT,101);assert.equal(v.spreadPct,2);assert.equal(v.imbalance,97/299);
 assert.equal(bookMetrics({T:T-31000,bids:[['99','2']],asks:[['101','1']]},T),null);
 assert.equal(bookMetrics({T,bids:[['101','2']],asks:[['99','1']]},T),null);
});
test('CVD uses 60 consecutive closed one-minute candles, and excludes incomplete bars',()=>{
 const r=rows(T,60);r.push(candle(T,100,101,99,100,1000,1000));
 assert.equal(flowMetrics(r,T).delta,120);assert.equal(flowMetrics(r,T).buyPct,60);
 const gap=r.filter((_,i)=>i!==20);assert.equal(flowMetrics(gap,T),null);
});
test('correlation uses aligned returns and rejects time gaps or zero variance',()=>{
 const a=rows(T,61,5*M),b=rows(T,61,5*M,2);assert.ok(correlation(a,b,T).value>.999999);
 assert.equal(correlation(a,b.slice(0,-1),T),null);
 const flat=a.map(r=>{const x=[...r];x[1]=x[2]=x[3]=x[4]='100';return x});assert.equal(correlation(flat,b,T),null);
});
test('liquidation parser uses executed quantity and average price, maps direction',()=>{
 const raw={e:'forceOrder',o:{s:'BTCUSDT',S:'SELL',T:T-1000,z:'2',ap:'100',q:'999',p:'999'}};
 const e=liquidationEvent({data:raw},T);assert.equal(e.side,'LONG');assert.equal(e.notional,200);
 assert.equal(liquidationEvent({...raw,o:{...raw.o,S:'BUY'}},T).side,'SHORT');
 assert.equal(liquidationEvent({...raw,o:{...raw.o,z:'0'}},T),null);
 assert.equal(liquidationEvent({...raw,o:{...raw.o,T:T-M}},T),null);
});
test('liquidations unavailable without continuous heartbeat; no duplicate events',()=>{
 const f=new LiquidationFeed(()=>T);f.enabled=true;f.ws={readyState:1,close(){}};
 assert.equal(f.snapshot('BTCUSDT',T).longUSDT,null);
 for(let time=T-M;time<=T;time+=5000)f.ingest({e:'markPriceUpdate',s:'BTCUSDT',E:time},time);
 const x={e:'forceOrder',o:{s:'BTCUSDT',S:'SELL',T:T-1000,z:'2',ap:'100'}};
 f.ingest(x,T);f.ingest(x,T);assert.equal(f.snapshot('BTCUSDT',T).longUSDT,200);assert.equal(f.snapshot('BTCUSDT',T).count,1);
 assert.equal(f.snapshot('ETHUSDT',T).longUSDT,null);assert.equal(f.snapshot('BTCUSDT',T+11000).longUSDT,null);
 f.stop();assert.equal(f.snapshot('BTCUSDT',T).status,'UNAVAILABLE');
});
test('forward observation never uses pre-observation candles, validates side and freshness',()=>{
 const o=makeObservation(signal(),T+1000,null);assert.equal(o.entryAt,T+M);
 assert.equal(makeObservation(signal(T-3*M),T,null),null);
 assert.equal(makeObservation(signal(T,'XRPUSDT'),T,null),null);
 assert.equal(makeObservation({...signal(),signal:'WAIT'},T,null),null);
 assert.equal(makeObservation({...signal(),levels:{entry:100,sl:101,tp2:104}},T,null),null);
 assert.equal(evaluateCandles(o,[candle(T,100,200,1)],T+M),null);
});
test('forward evaluation prioritizes stop, applies gaps and both-side costs',()=>{
 const o=makeObservation(signal(),T,null),start=o.entryAt;
 const v=evaluateCandles(o,[candle(start,100,105,97)],start+M);
 assert.equal(v.status,'AWAIT_FUNDING');assert.equal(v.reason,'SL');assert.ok(v.entry>100);assert.ok(v.exit<98);assert.ok(v.gross-v.fees<0);
 const g=evaluateCandles(o,[candle(start,100),candle(start+M,96,97,95,96)],start+2*M);
 assert.equal(g.reason,'SL');assert.ok(g.exit<96);
 const short=makeObservation(signal(T,'BTCUSDT','SHORT'),T,null);
 const s=evaluateCandles(short,[candle(start,100,103,95)],start+M);assert.equal(s.reason,'SL');assert.ok(s.exit>102);
 assert.equal(evaluateCandles(o,[candle(start,106,107,105,106)],start+M).status,'SKIPPED');
});
test('time exits after 60 full valid minutes; missing minute prevents an assumed result',()=>{
 const o=makeObservation(signal(),T,null),r=Array.from({length:60},(_,i)=>candle(o.entryAt+i*M));
 const end=o.entryAt+60*M;
 assert.equal(evaluateCandles(o,r,end-1),null);
 const v=evaluateCandles(o,r,end);assert.equal(v.reason,'TIME');assert.ok(v.gross-v.fees<0);
 assert.equal(evaluateCandles(o,r.filter((_,i)=>i!==10),end),null);
});
test('funding is sign-sensitive and invalid records are rejected',()=>{
 const o=makeObservation(signal(),T,null),r={qty:1,closedAt:o.entryAt+M-1};
 assert.equal(fundingNet([{symbol:'BTCUSDT',fundingTime:o.entryAt,fundingRate:'0.001',markPrice:'100'}],o,r),-.1);
 assert.equal(fundingNet([],o,r),0);
 assert.throws(()=>fundingNet(null,o,r));
 assert.throws(()=>fundingNet([{symbol:'BTCUSDT',fundingTime:o.entryAt,fundingRate:'0.001'}],o,r));
});
test('RSS parser returns headlines only',()=>{
 assert.deepEqual(parseRSS('<rss><item><title><![CDATA[CPI &amp; jobs]]></title><link>https://www.bls.gov/test</link><pubDate>Sun, 20 Dec 2026 11:00:00 GMT</pubDate></item></rss>'),[{title:'CPI & jobs',link:'https://www.bls.gov/test',time:'Sun, 20 Dec 2026 11:00:00 GMT'}]);
});
test('collector persists real-shaped public observations, handles missing feeds and stops cleanly',async t=>{
 const dir=mkdtempSync(path.join(tmpdir(),'research-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let now=T;const requests=[];
 const fakeFeed={enabled:false,tick(){},stop(){this.enabled=false},snapshot(){return {status:'UNAVAILABLE',count:null,longUSDT:null,shortUSDT:null}}};
 const fetcher=async(p,q)=>{
  requests.push(p);
  if(p==='/fapi/v1/depth')return {T:now,bids:[['99','2']],asks:[['101','1']]};
  if(p==='/fapi/v1/openInterest')return {time:now,openInterest:'100'};
  if(p==='/fapi/v1/premiumIndex')return {time:now,lastFundingRate:'0.0001',markPrice:'100',indexPrice:'100',nextFundingTime:now+3600000};
  if(p==='/fapi/v1/klines')return q.interval==='5m'?rows(now,61,5*M):rows(now,125);
  if(p==='/fapi/v1/fundingRate')return [];
  throw Error('Unexpected endpoint');
 };
 const options={dataDir:dir,clock:()=>now,fetcher,feed:fakeFeed,bls:async()=>[{title:'Test headline',time:new Date(now-M).toUTCString(),link:'https://www.bls.gov/test'}]};
 const r=createResearch(options);assert.equal(r.view().enabled,false);await r.tick();assert.equal(requests.length,0);
 r.toggle(true);await r.tick();assert.equal(r.view().sampleCount,2);assert.equal(r.view().latest[0].status,'AVAILABLE');
 assert.equal(r.view().latest[0].data.liquidations.longUSDT,null);assert.ok(r.view().headlines.length);
 r.recordSignals([signal(now)]);r.recordSignals([signal(now)]);assert.equal(r.view().summary.total,1);
 assert.equal(r.view().summary.closed,0);assert.equal(r.view().summary.net,null);
 const target=r.exportDay('2026-12-20');assert.equal(readFileSync(target,'utf8').trim().split('\n').length,2);
 assert.equal(r.exportDay('../state.json'),null);assert.equal(r.exportDay('2026-12-21'),null);
 now+=3*M;assert.equal(r.view().latest[0].status,'STALE');
 r.toggle(false);const count=requests.length;await r.tick();assert.equal(requests.length,count);assert.equal(r.view().latest[0].data,null);
 const restored=createResearch(options);assert.equal(restored.view().enabled,false);assert.equal(restored.view().summary.total,1);
 assert.ok(requests.every(p=>['/fapi/v1/depth','/fapi/v1/openInterest','/fapi/v1/premiumIndex','/fapi/v1/klines','/fapi/v1/fundingRate'].includes(p)));
});
test('cannot overwrite corrupt research state; disabled external data cannot start',async t=>{
 const dir=mkdtempSync(path.join(tmpdir(),'research-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const a=createResearch({dataDir:dir,external:false});assert.throws(()=>a.toggle(true));
 const file=path.join(dir,'research.json');writeFileSync(file,'not-json');
 const b=createResearch({dataDir:dir});assert.ok(b.view().storageError);assert.throws(()=>b.toggle(true));assert.equal(readFileSync(file,'utf8'),'not-json');
});
test('collector finalizes a published signal only after subsequent closed bars and funding checks',async t=>{
 const dir=mkdtempSync(path.join(tmpdir(),'research-forward-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let now=T, fundingCalls=0;
 const feed={enabled:false,tick(){},stop(){this.enabled=false},snapshot(){return {status:'UNAVAILABLE',count:null,longUSDT:null,shortUSDT:null}}};
 const fetcher=async(p,q)=>{
  if(p==='/fapi/v1/klines'&&q.interval==='1m'){
   return Array.from({length:125},(_,i)=>{const at=Math.floor(now/M)*M-(125-i)*M;return at===T+M?candle(at,100,105,99,104):candle(at)});
  }
  if(p==='/fapi/v1/fundingRate'){fundingCalls++;return []}
  return null;
 };
 const r=createResearch({dataDir:dir,fetcher,clock:()=>now,feed,bls:async()=>[]});
 r.toggle(true);r.recordSignals([signal(now)]);await r.tick();
 assert.equal(r.view().summary.closed,0);
 now=T+2*M;await r.tick();assert.equal(r.view().observations[0].status,'AWAIT_FUNDING');assert.equal(fundingCalls,0);
 now=T+4*M;await r.tick();assert.equal(r.view().summary.closed,1);assert.equal(fundingCalls,1);
 assert.equal(r.view().observations[0].reason,'TP');assert.ok(r.view().summary.net>0);assert.equal(r.report().observations.length,1);
 const disk=JSON.parse(readFileSync(path.join(dir,'research.json'),'utf8'));assert.equal(disk.observations[0].status,'CLOSED');
});
test('a pause during a collection prevents unfinished downloads from publishing new samples',async t=>{
 const dir=mkdtempSync(path.join(tmpdir(),'research-pause-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let release;const pending=new Promise(r=>{release=r});
 const feed={enabled:false,tick(){},stop(){this.enabled=false},snapshot(){throw Error('Must not snapshot after stop')}};
 const r=createResearch({dataDir:dir,clock:()=>T,fetcher:()=>pending,feed,bls:async()=>[]});
 r.toggle(true);const job=r.tick();r.toggle(false);release(null);await job;
 assert.equal(r.view().sampleCount,0);assert.equal(r.view().enabled,false);
 assert.equal(readdirSync(dir).filter(x=>x.endsWith('.ndjson')).length,0);
});
test('BLS Atom parsing uses original publication timestamp and link',()=>{
 const x=parseRSS('<feed><entry><title>CPI title</title><link href="https://www.bls.gov/cpi"/><published>2026-12-10T08:00:00-05:00</published><updated>2026-12-11T08:00:00-05:00</updated></entry></feed>');
 assert.deepEqual(x,[{title:'CPI title',link:'https://www.bls.gov/cpi',time:'2026-12-10T08:00:00-05:00'}]);
});
