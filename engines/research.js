// Owner-only forward observations. Public market data only; never sends orders.
import fs from 'node:fs';
import path from 'node:path';
import {get} from './market.js';
import {normalize} from './analysis.js';
import {news} from './news.js';

export const SYMBOLS=Object.freeze(['BTCUSDT','ETHUSDT']);
export const INTERVAL=60000;
const M=INTERVAL,D=1440*M, RETENTION=14*D, MAX_ROWS=2000;
export const MODEL=Object.freeze({notional:100,fee:.0005,slippage:.001,horizon:60});
const num=x=>x===null||x===undefined||x===''?null:Number.isFinite(Number(x))?Number(x):null;
const positive=x=>num(x)!==null&&Number(x)>0?Number(x):null;
const fresh=(t,now,max)=>num(t)!==null&&t>0&&t<=now+5000&&now-t<=max;
const day=t=>new Date(t).toISOString().slice(0,10);
const sum=a=>a.reduce((a,b)=>a+b,0);
const minutes=(a,n,now,step=M)=>a.length>=n&&a.slice(-n).every((c,i,arr)=>c.t%step===step-1&&(!i||c.t-arr[i-1].t===step))&&a.at(-1).t===Math.floor(now/step)*step-1?a.slice(-n):null;

export function bookMetrics(book,now){
 if(!fresh(book?.T??book?.E,now,30000))return null;
 const side=rows=>Array.isArray(rows)&&rows.length>=1&&rows.length<=20&&rows.every(x=>Array.isArray(x)&&positive(x[0])&&positive(x[1]))?sum(rows.map(x=>Number(x[0])*Number(x[1]))):null;
 const bids=side(book.bids),asks=side(book.asks),bid=positive(book.bids?.[0]?.[0]),ask=positive(book.asks?.[0]?.[0]);
 if(bids===null||asks===null||!bid||!ask||ask<bid||!Number.isFinite(bids+asks)||bids+asks<=0)return null;
 return {time:Number(book.T??book.E),bid,ask,spreadPct:100*(ask-bid)/((ask+bid)/2),bidUSDT:bids,askUSDT:asks,imbalance:(bids-asks)/(bids+asks)};
}
export function flowMetrics(rows,now){
 const a=minutes(normalize(Array.isArray(rows)?rows:[],now),60,now);
 if(!a)return null;
 const volume=sum(a.map(c=>c.v)),buy=sum(a.map(c=>c.buy)),delta=2*buy-volume;
 return {time:a.at(-1).t,minutes:60,volume,buy,sell:volume-buy,delta,buyPct:volume>0?100*buy/volume:null};
}
export function correlation(a,b,now){
 const x=minutes(normalize(Array.isArray(a)?a:[],now),61,now,5*M),y=minutes(normalize(Array.isArray(b)?b:[],now),61,now,5*M);
 if(!x||!y||x.some((c,i)=>c.t!==y[i].t))return null;
 const ret=z=>z.slice(1).map((c,i)=>Math.log(c.c/z[i].c)),u=ret(x),v=ret(y),mu=sum(u)/u.length,mv=sum(v)/v.length;
 const du=u.map(t=>t-mu),dv=v.map(t=>t-mv),den=Math.sqrt(sum(du.map(t=>t*t))*sum(dv.map(t=>t*t)));
 return den>0?{value:Math.max(-1,Math.min(1,sum(du.map((t,i)=>t*dv[i]))/den)),observations:60,time:x.at(-1).t}:null;
}
export function liquidationEvent(msg,now){
 const d=msg?.data??msg,o=d?.o;
 if(d?.e!=='forceOrder'||!SYMBOLS.includes(o?.s)||!['SELL','BUY'].includes(o?.S)||!fresh(num(o.T),now,30000))return null;
 const qty=positive(o.z),price=positive(o.ap);if(!qty||!price||!Number.isFinite(qty*price))return null;
 return {symbol:o.s,side:o.S==='SELL'?'LONG':'SHORT',notional:qty*price,time:Number(o.T),id:[o.s,o.T,o.S,o.z,o.ap].join(':')};
}
// Use the routed market endpoint. Mark-price events are a heartbeat, not predictions.
// The liquidation feed publishes sampled forced orders, not the full liquidation tape.
export class LiquidationFeed{
 constructor(clock=Date.now,Socket=globalThis.WebSocket){this.clock=clock;this.Socket=Socket;this.enabled=false;this.ws=null;this.next=0;this.retry=5000;this.reset()}
 reset(){this.heart={};this.events=[];this.connectedAt=null}
 stop(){this.enabled=false;const w=this.ws;this.ws=null;try{w?.close()}catch{}this.reset()}
 tick(){
  if(!this.enabled)return;
  const now=this.clock();
  if(this.ws&&(this.ws.readyState===0&&now-this.connectStarted>20000||this.ws.readyState===1&&now-this.connectStarted>25000&&SYMBOLS.every(s=>!fresh(this.heart[s]?.last,now,20000))||this.ws.readyState===1&&now-this.connectStarted>23*3600000)){
   const w=this.ws;this.ws=null;try{w.close()}catch{}this.reset();this.next=now+5000;
  }
  if(this.ws||now<this.next||!this.Socket)return;
  const streams=SYMBOLS.flatMap(s=>[s.toLowerCase()+'@forceOrder',s.toLowerCase()+'@markPrice@1s']).join('/');
  let w;try{w=new this.Socket('wss://fstream.binance.com/market/stream?streams='+streams)}catch{this.next=now+this.retry;this.retry=Math.min(60000,this.retry*2);return}
  this.ws=w;this.connectStarted=now;
  w.addEventListener('open',()=>{if(this.ws===w){this.connectedAt=this.clock();this.retry=5000}});
  w.addEventListener('message',e=>{if(this.ws!==w)return;try{this.ingest(JSON.parse(e.data),this.clock())}catch{}});
  const disconnected=()=>{if(this.ws!==w)return;this.ws=null;this.reset();this.next=this.clock()+this.retry;this.retry=Math.min(60000,this.retry*2);try{w.close()}catch{}};
  w.addEventListener('close',disconnected);w.addEventListener('error',disconnected);
 }
 ingest(msg,now){
  const d=msg?.data??msg;
  if(d?.e==='markPriceUpdate'&&SYMBOLS.includes(d.s)&&fresh(num(d.E),now,10000)){
   const prior=this.heart[d.s];this.heart[d.s]={since:prior&&now-prior.last<=10000?prior.since:now,last:now};return;
  }
  const e=liquidationEvent(msg,now);
  if(e){this.events=this.events.filter(x=>x.received>now-2*M);if(!this.events.some(x=>x.id===e.id))this.events.push({...e,received:now});this.events=this.events.slice(-500)}
 }
 snapshot(symbol,now){
  const h=this.heart[symbol];
  if(!this.enabled||this.ws?.readyState!==1||!h||now-h.last>10000||now-h.since<M)return {status:'UNAVAILABLE',longUSDT:null,shortUSDT:null,count:null};
  const rows=this.events.filter(x=>x.symbol===symbol&&x.time>now-M&&x.time<=now);
  return {status:'SAMPLED',longUSDT:sum(rows.filter(x=>x.side==='LONG').map(x=>x.notional)),shortUSDT:sum(rows.filter(x=>x.side==='SHORT').map(x=>x.notional)),count:rows.length};
 }
}

export function makeObservation(signal,at,context){
 const side=signal?.signal,levels=signal?.levels,frame=signal?.frames?.['5m'];
 if(!SYMBOLS.includes(signal?.symbol)||!['LONG','SHORT'].includes(side)||!fresh(signal.time,at,120000)||!fresh(frame?.t,at,600000)||!levels||![levels.entry,levels.sl,levels.tp2].every(x=>positive(x)))return null;
 const sign=side==='LONG'?1:-1;
 if(sign*(levels.entry-levels.sl)<=0||sign*(levels.tp2-levels.entry)<=0)return null;
 return {id:signal.symbol+':'+frame.t,symbol:signal.symbol,side,score:num(signal.score),observedAt:at,signalTime:signal.time,entryAt:(Math.floor(at/M)+1)*M,entryReference:levels.entry,sl:levels.sl,tp:levels.tp2,context:context??null,status:'PENDING'};
}
// First eligible entry is the NEXT full minute after the observation was recorded.
// No signal is backfilled. Gaps in minute data are not fabricated.
export function evaluateCandles(o,rows,now){
 const candles=normalize(Array.isArray(rows)?rows:[],now);
 const byTime=new Map(candles.map(c=>[c.t,c]));
 if(byTime.size!==candles.length)return null;
 const sign=o.side==='LONG'?1:-1,first=byTime.get(o.entryAt+M-1);
 if(!first)return null;
 const entry=first.o*(1+sign*MODEL.slippage);
 if(sign*(first.o-o.sl)<=0||sign*(o.tp-first.o)<=0||sign*(entry-o.sl)<=0||sign*(o.tp-entry)<=0)return {status:'SKIPPED',reason:'ENTRY_GAP',closedAt:first.t};
 const qty=MODEL.notional/entry;
 for(let i=0;i<MODEL.horizon;i++){
  const c=byTime.get(o.entryAt+(i+1)*M-1);if(!c)return null;
  const stop=sign===1?c.l<=o.sl:c.h>=o.sl, target=sign===1?c.h>=o.tp:c.l<=o.tp;
  let raw,reason;
  if(stop){raw=sign===1?Math.min(c.o,o.sl):Math.max(c.o,o.sl);reason='SL'}
  else if(target){raw=o.tp;reason='TP'}
  else if(i===MODEL.horizon-1){raw=c.c;reason='TIME'}
  else continue;
  const exit=raw*(1-sign*MODEL.slippage),gross=sign*qty*(exit-entry),fees=MODEL.fee*qty*(entry+exit);
  return {status:'AWAIT_FUNDING',reason,entry,exit,qty,gross,fees,closedAt:c.t};
 }
 return null;
}
export function fundingNet(rows,o,result){
 if(!Array.isArray(rows))throw Error('Funding mungon');
 const sign=o.side==='LONG'?1:-1,seen=new Set();let total=0;
 for(const r of rows){
  const t=num(r.fundingTime),rate=num(r.fundingRate),mark=positive(r.markPrice);
  if(t===null||rate===null||!mark||r.symbol!==o.symbol||seen.has(t))throw Error('Funding jo i vlefshëm');
  seen.add(t);
  if(t>=o.entryAt&&t<=result.closedAt)total-=sign*result.qty*mark*rate;
 }
 const expected=o.context?.nextFundingTime;
 if(Number.isFinite(expected)&&expected>=o.entryAt&&expected<=result.closedAt&&!seen.has(expected))throw Error('Funding i pritur ende mungon');
 return total;
}

const SOURCES=[
 ['Federal Reserve','https://www.federalreserve.gov/'],
 ['BLS','https://www.bls.gov/']
];
function safeHeadline(x,source,root,observedAt){
 const publishedAt=Date.parse(x.time);
 if(!x.title||!Number.isFinite(publishedAt)||publishedAt>observedAt+60000)return null;
 return {source,title:String(x.title).slice(0,350),link:typeof x.link==='string'&&x.link.startsWith(root)?x.link.slice(0,500):null,publishedAt,observedAt};
}
const decode=s=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");
export function parseRSS(xml){
 const values=(m,tag)=>decode(m.match(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>','i'))?.[1]?.trim()??'');
 const rss=[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].slice(0,15).map(m=>({title:values(m[1],'title'),link:values(m[1],'link'),time:values(m[1],'pubDate')}));
 if(rss.length)return rss;
 // The official CPI and Employment Situation feeds are Atom, despite the .rss extension.
 return [...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)].slice(0,15).map(m=>({title:values(m[1],'title'),link:decode(m[1].match(/<link\b[^>]*\bhref="([^"]+)"/i)?.[1]??''),time:values(m[1],'published')}));
}
async function blsFeed(){
 const feeds=[['Latest indicators','bls_latest.rss'],['CPI','cpi.rss'],['Employment','empsit.rss']];
 const results=await Promise.all(feeds.map(async([name,p])=>{
  try{const r=await fetch('https://www.bls.gov/feed/'+p,{headers:{'User-Agent':'ScalpingAIResearch/0.7'},signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw Error('BLS HTTP '+r.status);
   const text=await r.text();if(text.length>1000000)throw Error('BLS response too large');
   const rows=parseRSS(text).filter(x=>x.title&&Number.isFinite(Date.parse(x.time)));
   return {name,rows,status:rows.length?'AVAILABLE':'UNAVAILABLE'};
  }catch{return {name,rows:[],status:'UNAVAILABLE'}}
 }));
 return {items:results.flatMap(x=>x.rows),details:Object.fromEntries(results.map(x=>[x.name,x.status]))};
}
const initial=()=>({version:1,enabled:false,enabledAt:null,lastAttempt:null,latest:{},observations:[],headlines:[],newsStatus:{},sampleCount:0});
export function createResearch({dataDir,fetcher=get,clock=Date.now,external=true,feed=new LiquidationFeed(clock),bls=blsFeed}){
 const file=path.join(dataDir,'research.json');
 let state=initial(),storageError=null,busy=false,generation=0,lastMacro=0,lastError=null;
 try{if(fs.existsSync(file)){const x=JSON.parse(fs.readFileSync(file,'utf8'));if(x.version!==1||!Array.isArray(x.observations)||typeof x.latest!=='object'||!Array.isArray(x.headlines))throw Error('Schema');state={...initial(),...x};}}
 catch{storageError='Skedari research.json nuk mund të lexohet; nuk mbishkruhet.';state=initial()}
 if(!external||storageError)state.enabled=false;
 const save=()=>{if(storageError)throw Error(storageError);try{const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});fs.renameSync(tmp,file)}catch(e){storageError='Ruajtja e modulit dështoi; mbledhja u ndal.';state.enabled=false;feed.stop();throw e}};
 const toggle=enabled=>{
  if(typeof enabled!=='boolean')throw Error('Vlerë jo e vlefshme');
  if(storageError)throw Error(storageError);if(enabled&&!external)throw Error('Të dhënat e jashtme janë të çaktivizuara.');
  if(state.enabled!==enabled){generation++;state.enabled=enabled;if(enabled){state.enabledAt=clock();feed.enabled=true;feed.tick()}else feed.stop();save()}
  return view();
 };
 function clean(now){
  const before=now-RETENTION;
  state.observations=state.observations.filter(o=>o.observedAt>=before).slice(-MAX_ROWS);
  state.headlines=state.headlines.filter(o=>o.observedAt>=before).slice(-100);
  for(const name of fs.readdirSync(dataDir))if(/^research-\d{4}-\d{2}-\d{2}\.ndjson$/.test(name)&&name.slice(9,19)<day(before))fs.unlinkSync(path.join(dataDir,name));
 }
 function appendSamples(rows,now){
  const target=path.join(dataDir,'research-'+day(now)+'.ndjson'),content=rows.map(x=>JSON.stringify(x)).join('\n')+'\n';
  const size=fs.existsSync(target)?fs.statSync(target).size:0;
  if(size+Buffer.byteLength(content)>6*1024*1024)throw Error('Kufiri ditor i arkivit research');
  fs.appendFileSync(target,content,{mode:0o600});
 }
 function recordSignals(signals){
  if(!state.enabled||storageError)return;
  const at=clock(),keys=new Set(state.observations.map(o=>o.id));let changed=false;
  for(const s of signals){
   if(s.time<state.enabledAt)continue;
   const c=state.latest[s.symbol],context=c&&c.at<=s.time&&s.time-c.at<=2*M?c:null;
   const o=makeObservation(s,at,context);if(!o||keys.has(o.id))continue;
   o.macro=state.headlines.filter(h=>h.observedAt<=s.time&&h.publishedAt<=s.time&&h.publishedAt>=s.time-D).sort((a,b)=>b.publishedAt-a.publishedAt).slice(0,4);
   state.observations.push(o);keys.add(o.id);changed=true;
  }
  if(changed){state.observations=state.observations.slice(-MAX_ROWS);save()}
 }
 async function macro(now,active){
  if(now-lastMacro<15*M)return;lastMacro=now;
  const fed=news();let b;
  try{b=await bls()}catch{b=null}
  if(!active())return;
  const seen=new Set(state.headlines.map(x=>x.source+'|'+x.title+'|'+x.publishedAt));
  for(const [i,items] of [[0,fed.status==='AVAILABLE'&&fresh(fed.updatedAt,now,30*M)?fed.items:null],[1,Array.isArray(b)?b:b?.items]]){
   const [source,root]=SOURCES[i],at=clock();
   const valid=(Array.isArray(items)?items:[]).map(x=>safeHeadline(x,source,root,at)).filter(Boolean);
   const details=i===1?b?.details:null;
   state.newsStatus[source]={status:valid.length?(details&&Object.values(details).some(x=>x!=='AVAILABLE')?'PARTIAL':'AVAILABLE'):'UNAVAILABLE',checkedAt:at,...(details?{details}:{})};
   for(const h of valid){const key=h.source+'|'+h.title+'|'+h.publishedAt;if(!seen.has(key)){state.headlines.push(h);seen.add(key)}}
  }
 }
 async function tick(){
  if(busy||!state.enabled||storageError||!external)return;
  busy=true;const g=generation,active=()=>state.enabled&&generation===g&&!storageError;
  const start=clock();state.lastAttempt=start;feed.enabled=true;feed.tick();
  const safe=async(p,params)=>{try{return await fetcher(p,params,0)}catch{return null}};
  try{
   const all=await Promise.all(SYMBOLS.map(async symbol=>{
    const [book,oi,mark,one,five]=await Promise.all([
     safe('/fapi/v1/depth',{symbol,limit:20}),safe('/fapi/v1/openInterest',{symbol}),
     safe('/fapi/v1/premiumIndex',{symbol}),safe('/fapi/v1/klines',{symbol,interval:'1m',limit:125}),
     safe('/fapi/v1/klines',{symbol,interval:'5m',limit:63})
    ]);return {symbol,book,oi,mark,one,five};
   }));
   if(!active())return;
   const at=clock(),corr=correlation(all[0].five,all[1].five,at);
   const samples=all.map(x=>{
    const {symbol,oi,mark}=x,prev=state.latest[symbol],openInterest=fresh(oi?.time,at,2*M)?positive(oi.openInterest):null;
    const oiChangePct=openInterest!==null&&prev?.openInterest>0&&at-prev.at<=2*M?100*(openInterest/prev.openInterest-1):null;
    const markValid=fresh(mark?.time,at,2*M);
    return {symbol,at,book:bookMetrics(x.book,at),openInterest,oiChangePct,oiTime:openInterest===null?null:num(oi.time),
     funding:markValid?num(mark.lastFundingRate):null,markPrice:markValid?positive(mark.markPrice):null,indexPrice:markValid?positive(mark.indexPrice):null,
     nextFundingTime:markValid?num(mark.nextFundingTime):null,flow:flowMetrics(x.one,at),correlation:corr,
     liquidations:feed.snapshot(symbol,at)};
   });
   // Persist the timestamped snapshots before making them visible.
   appendSamples(samples,at);for(const s of samples)state.latest[s.symbol]=s;state.sampleCount+=samples.length;save();
   lastError=null;
   // Old pending observations are never reconstructed from future data or counted as wins.
   for(const o of state.observations.filter(o=>['PENDING','AWAIT_FUNDING'].includes(o.status)).slice(0,20)){
    if(!active())return;
    if(o.status==='PENDING'){
     if(at<o.entryAt+M)continue;
     let rows=all.find(x=>x.symbol===o.symbol)?.one;
     if(at-o.entryAt>120*M&&at-o.entryAt<=D)rows=await safe('/fapi/v1/klines',{symbol:o.symbol,interval:'1m',startTime:o.entryAt,endTime:o.entryAt+MODEL.horizon*M-1,limit:MODEL.horizon});
     if(!active())return;
     const result=evaluateCandles(o,rows,clock());
     if(result)Object.assign(o,result);
     else if(at-o.entryAt>D)Object.assign(o,{status:'DATA_GAP',reason:'Qirinjtë e plotë nuk u verifikuan'});
    }
    if(o.status==='AWAIT_FUNDING'&&clock()-o.closedAt>=2*M){
     const rows=await safe('/fapi/v1/fundingRate',{symbol:o.symbol,startTime:o.entryAt,endTime:o.closedAt,limit:100});
     if(!active())return;
     try{const funding=fundingNet(rows,o,o);Object.assign(o,{status:'CLOSED',funding,net:o.gross-o.fees+funding})}
     catch{if(clock()-o.closedAt>D)Object.assign(o,{status:'DATA_GAP',reason:'Funding nuk u verifikua'})}
    }
   }
   await macro(at,active);if(!active())return;clean(clock());save();
  }catch(e){lastError=e.message||'Përditësimi dështoi';if(storageError)feed.stop()}
  finally{busy=false}
 }
 function view(){
  const now=clock(),rows=state.observations.filter(o=>o.observedAt>=now-RETENTION),done=rows.filter(o=>o.status==='CLOSED');
  const wins=done.filter(o=>o.net>0),losses=done.filter(o=>o.net<0);
  const gain=sum(wins.map(o=>o.net)),loss=-sum(losses.map(o=>o.net));
  const latest=SYMBOLS.map(symbol=>{const s=state.latest[symbol];const isFresh=!!s&&state.enabled&&s.at>=state.enabledAt&&fresh(s.at,now,2.5*M);return {symbol,at:s?.at??null,status:!state.enabled?'OFF':!isFresh?'STALE':s.book&&s.openInterest!==null&&s.funding!==null&&s.flow?'AVAILABLE':'PARTIAL',data:isFresh?s:null}});
  return {version:'0.7.0',enabled:state.enabled,external,storageError,lastError,lastAttempt:state.lastAttempt,enabledAt:state.enabledAt,sampleCount:state.sampleCount,latest,model:MODEL,summary:{total:rows.length,closed:done.length,pending:rows.filter(o=>['PENDING','AWAIT_FUNDING'].includes(o.status)).length,excluded:rows.filter(o=>['SKIPPED','DATA_GAP'].includes(o.status)).length,net:done.length?gain-loss:null,winRate:done.length?100*wins.length/done.length:null,profitFactor:loss>0?gain/loss:null},observations:rows.slice(-50).reverse(),newsStatus:state.newsStatus,headlines:state.headlines.slice().sort((a,b)=>b.publishedAt-a.publishedAt).slice(0,15),execution:false};
 }
 function exportDay(date){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<day(clock()-RETENTION)||date>day(clock()))return null;
  const target=path.join(dataDir,'research-'+date+'.ndjson');return fs.existsSync(target)?target:null;
 }
 function report(){const r=view();return {...r,observations:state.observations.filter(o=>o.observedAt>=clock()-RETENTION),headlines:state.headlines}}
 return {toggle,tick,view,recordSignals,exportDay,report,feed};
}
