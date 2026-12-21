// Independent archived-signal counterfactual simulator. No private API, orders or collector writes.
import {get} from './market.js';
import {normalize,ema} from './analysis.js';
import {adx} from './insights.js';
import {fundingNet,MODEL} from './research.js';
import {V11_VARIANTS,simulateV11} from './strategy11.js';
import {setTimeout as sleep,setImmediate as yieldNow} from 'node:timers/promises';
const M=60000,D=1440*M,HORIZON=MODEL.horizon;
const SYMBOLS=['BTCUSDT','ETHUSDT'];
const finite=x=>typeof x==='number'&&Number.isFinite(x),positive=x=>finite(x)&&x>0;
const sum=a=>a.reduce((s,x)=>s+x,0),mean=a=>a.length?sum(a)/a.length:null;
export const VARIANTS=Object.freeze([
 {id:'baseline',name:'Origjinali · v0.7'},
 {id:'timing',name:'V10 · Hyrje me filtër',timing:true},
 {id:'confirm',name:'V10 · Konfirmime',confirm:true},
 {id:'dynamic',name:'V10 · SL dinamik ATR',dynamic:true},
 {id:'dedup',name:'V10 · Pa mbivendosje',dedup:true},
 {id:'reversal',name:'V10 · Dalje nga kthimi',reversal:true},
 {id:'combined',name:'V10 · Kombinuar',timing:true,confirm:true,dynamic:true,dedup:true,reversal:true},
 ...V11_VARIANTS
]);
export const COSTS=Object.freeze([{id:'low',name:'Slippage i ulët',slip:.0005},{id:'base',name:'Bazë',slip:.001},{id:'stress',name:'Stres',slip:.002}]);
const sideOf=o=>o.side==='LONG'?1:-1;
export function validateReplay(x={},extended=false){
 const days=Number(x.days??7),maxCases=Number(x.maxCases??60);
 if(!(extended?[1,3,7,14,30,60]:[1,3,7,14]).includes(days)||![30,60,120].includes(maxCases))throw Error('Zgjidh periudhën dhe maksimumin e rasteve.');
 return {days,maxCases};
}
export function valid(o){
 return o&&typeof o.id==='string'&&o.id.length<=120&&SYMBOLS.includes(o.symbol)&&['LONG','SHORT'].includes(o.side)&&finite(o.observedAt)&&finite(o.signalTime)&&o.signalTime<=o.observedAt&&o.observedAt-o.signalTime<=120000&&finite(o.entryAt)&&o.entryAt===(Math.floor(o.observedAt/M)+1)*M&&[o.entryReference,o.sl,o.tp].every(positive)&&sideOf(o)*(o.entryReference-o.sl)>0&&sideOf(o)*(o.tp-o.entryReference)>0;
}
export function cohort(rows,opts,now){
 const all=(Array.isArray(rows)?rows:[]).filter(o=>finite(o?.observedAt)&&o.observedAt>=now-opts.days*D&&o.observedAt<=now);
 const accepted=[],ids=new Set();let invalid=0,immature=0;
 for(const o of [...all].sort((a,b)=>a.observedAt-b.observedAt||String(a.id).localeCompare(String(b.id)))){
  if(!valid(o)||ids.has(o.id)){invalid++;continue}
  ids.add(o.id);
  if(o.entryAt+HORIZON*M>Math.floor(now/M)*M){immature++;continue}
  accepted.push(o);
 }
 const selected=accepted.slice(-opts.maxCases),boundary=selected.length>1?selected[Math.floor(selected.length*7/10)].entryAt:null;
 return {selected,candidates:all.length,invalid,immature,truncated:accepted.length-selected.length,boundary};
}
export function candleWindow(o){
 // 24 fully closed 15m candles, plus one possible partial interval, then 60m outcome.
 const start=Math.floor(o.signalTime/(15*M))*15*M-360*M,end=o.entryAt+HORIZON*M;
 return {start,end,count:(end-start)/M};
}
export function verifiedBars(raw,o,now){
 const {start,end,count}=candleWindow(o);
 if(!Array.isArray(raw)||count>500||count<420||end>now||raw.length!==count)throw Error('Numri i qirinjve nuk u verifikua');
 const rows=normalize(raw,now);
 if(rows.length!==count||rows.some((c,i)=>c.t!==start+(i+1)*M-1))throw Error('Boshllëk ose duplikim në qirinj');
 return rows;
}
// Aggregation never includes an incomplete UTC bucket. Every member is a closed 1m candle.
export function buckets(rows,n,at){
 const out=[];
 for(let i=0;i+n<=rows.length;i+=n){
  const a=rows.slice(i,i+n),start=a[0].t+1-M,last=a.at(-1);
  if(start%(n*M)!==0||last.t!==start+n*M-1)throw Error('Qirinj jashtë kufirit UTC');
  if(last.t>=at)break;
  out.push({t:last.t,o:a[0].o,h:Math.max(...a.map(x=>x.h)),l:Math.min(...a.map(x=>x.l)),c:last.c,v:sum(a.map(x=>x.v)),buy:sum(a.map(x=>x.buy))});
 }
 return out;
}
function ranges(a){return a.slice(1).map((x,i)=>Math.max(x.h-x.l,Math.abs(x.h-a[i].c),Math.abs(x.l-a[i].c)))}
function tech(a){
 if(a.length<24)return null;
 const arr=a.map(x=>x.c),close=arr.at(-1),fast=ema(arr,9),slow=ema(arr,21),atr=mean(ranges(a).slice(-14)),dir=Math.sign(fast-slow);
 return {close,fast,slow,atr,dir:dir&&Math.sign(close-slow)===dir?dir:0};
}
export function priorFeatures(rows,o){
 // All timing/confirmation features are frozen at the original scanner signal time.
 const five=buckets(rows,5,o.signalTime),fifteen=buckets(rows,15,o.signalTime),f=tech(five),q=tech(fifteen);
 if(!f||!q||!positive(f.atr))throw Error('Historiku paraprak nuk mjafton');
 const strength=adx(five)?.adx??null,rs=ranges(five),past=mean(rs.slice(-70,-14)),volRatio=positive(past)?f.atr/past:null;
 const trend=!finite(strength)?'UNKNOWN':strength>=25&&f.dir!==0&&f.dir===q.dir?(f.dir===1?'UP':'DOWN'):strength<20?'RANGE':'MIXED';
 const volatility=volRatio===null?'UNKNOWN':volRatio>=1.5?'HIGH':volRatio<=.7?'LOW':'NORMAL';
 const last=five.at(-1),referenceDistance=sideOf(o)*(o.entryReference-f.fast)/f.atr;
 const recent=rows.filter(b=>b.t<o.signalTime).at(-1);
 return {trend,volatility,volRatio,adx:strength,atr:f.atr,ema9:f.fast,ema21:f.slow,direction5:f.dir,direction15:q.dir,referenceDistanceATR:referenceDistance,signalGapATR:Math.abs(o.entryReference-recent.c)/f.atr,lastRangeATR:(last.h-last.l)/f.atr,referenceAgeSec:(o.observedAt-o.signalTime)/1000};
}
export function entryChecks(o,f,slip){
 const sign=sideOf(o),c=o.context;
 const fresh=c&&finite(c.at)&&c.at<=o.signalTime&&o.signalTime-c.at<=2*M;
 const fund=fresh&&finite(c.funding)?c.funding:null;
 const flow=fresh&&finite(c.flow?.delta)&&positive(c.flow?.volume)&&finite(c.flow?.time)&&c.flow.time<=o.signalTime&&o.signalTime-c.flow.time<=3*M?c.flow.delta:null;
 const book=fresh&&finite(c.book?.imbalance)&&finite(c.book?.spreadPct)&&finite(c.book?.time)&&c.book.time<=o.signalTime&&o.signalTime-c.book.time<=150000?c.book:null;
 const oi=fresh&&positive(c.openInterest)&&finite(c.oiChangePct)&&finite(c.oiTime)&&c.oiTime<=o.signalTime&&o.signalTime-c.oiTime<=4*M;
 const timing=[
  {key:'CHASE',pass:f.referenceDistanceATR<=1.25},
  {key:'STALE_REFERENCE',pass:f.referenceAgeSec<=60&&f.signalGapATR<=.75},
  {key:'LARGE_BAR',pass:f.lastRangeATR<=2.5},
  {key:'COST_HEADROOM',pass:Math.abs(o.tp-o.entryReference)/o.entryReference>=4*(MODEL.fee+slip)}
 ];
 const confirm=[
  {key:'TREND_5_15',pass:f.trend===(sign===1?'UP':'DOWN')},
  {key:'SCORE',pass:finite(o.score)?sign*o.score>=65:null},
  {key:'CVD',pass:flow===null?null:sign*flow>0},
  {key:'ORDER_BOOK',pass:book?sign*book.imbalance>=.10:null},
  {key:'SPREAD',pass:book?book.spreadPct>=0&&book.spreadPct<=.2:null},
  {key:'OI',pass:oi?true:null},
  {key:'FUNDING',pass:fund===null?null:sign*fund<=.0005},
  {key:'VOLATILITY',pass:f.volatility==='UNKNOWN'?null:f.volatility!=='HIGH'}
 ];
 return {timing,confirm};
}
function exitResult(o,{entry,rawEntry,qty},raw,reason,closedAt,slip,funding,stats){
 const sign=sideOf(o),exit=raw*(1-sign*slip),gross=sign*qty*(exit-entry),fees=MODEL.fee*qty*(entry+exit),slippageCost=qty*(Math.abs(entry-rawEntry)+Math.abs(exit-raw));
 const move=100*sign*(exit-entry)/entry;
 const result={entry,exit,qty,gross,fees,slippageCost,rawEntry,rawExit:raw,closedAt,reason,...stats,mfePct:Math.max(stats.mfePct,move),maePct:Math.max(stats.maePct,-move)};
 try{
  const netFunding=fundingNet(funding,o,result);
  return {...result,status:'CLOSED',funding:netFunding,net:gross-fees+netFunding};
 }catch{return {...result,status:'DATA_GAP',reason:'FUNDING_UNVERIFIED'}}
}
export function simulate(o,rows,f,variant,slip,funding){
 const sign=sideOf(o),start=o.entryAt,after=rows.filter(x=>x.t>=start&&x.t<start+HORIZON*M);
 if(after.length!==HORIZON||after.some((b,i)=>b.t!==start+(i+1)*M-1))return {status:'DATA_GAP',reason:'CANDLES'};
 const checks=entryChecks(o,f,slip),required=[...(variant.timing?checks.timing:[]),...(variant.confirm?checks.confirm:[])];
 const missing=required.filter(x=>x.pass===null),failed=required.filter(x=>x.pass===false);
 if(missing.length)return {status:'FILTERED',reason:'MISSING_CONFIRMATION',checks,blocked:missing.map(x=>x.key)};
 if(failed.length)return {status:'FILTERED',reason:failed[0].key,checks,blocked:failed.map(x=>x.key)};
 const rawEntry=after[0].o,entry=rawEntry*(1+sign*slip),qty=MODEL.notional/entry;
 const entryGapATR=sign*(entry-o.entryReference)/f.atr;
 // A predeclared adverse execution-gap guard. This is a virtual reject, not an assumed real order type.
 if(variant.timing&&entryGapATR>.5)return {status:'FILTERED',reason:'ENTRY_GAP_GUARD',checks,entryGapATR,blocked:['ENTRY_GAP_GUARD']};
 // Preserve the baseline's original invalidated signal check across all variants.
 if(![rawEntry,entry].every(v=>sign*(v-o.sl)>0&&sign*(o.tp-v)>0))return {status:'SKIPPED',reason:'ENTRY_GAP',closedAt:after[0].t,entryGapATR,checks};
 const risk=1.5*f.atr,tp=variant.dynamic?entry+sign*3*f.atr:o.tp;
 let sl=variant.dynamic?entry-sign*risk:o.sl,stopReason='SL',reversePending=false,opposites=0,mfe=0,mae=0;
 if(!(sl>0&&tp>0))return {status:'SKIPPED',reason:'INVALID_LEVELS',entryGapATR,checks};
 const stats=()=>({entryGapATR,initialSL:variant.dynamic?entry-sign*risk:o.sl,finalSL:sl,tp,mfePct:100*mfe/entry,maePct:100*mae/entry,checks});
 const state={entry,qty,rawEntry};
 for(let i=0;i<after.length;i++){
  const b=after[i],openStop=sign*(b.o-sl)<=0;
  // Decisions made after a closed candle are eligible only at the following minute's open.
  if(reversePending&&!openStop)return exitResult(o,state,b.o,'REVERSAL',b.t+1-M,slip,funding,stats());
  const hitSL=sign===1?b.l<=sl:b.h>=sl,hitTP=sign===1?b.h>=tp:b.l<=tp;
  // Conservative: stop first when both hit; adverse gap at open is charged.
  if(hitSL)return exitResult(o,state,sign===1?Math.min(b.o,sl):Math.max(b.o,sl),stopReason,b.t,slip,funding,stats());
  if(hitTP)return exitResult(o,state,tp,'TP',b.t,slip,funding,stats());
  const favorable=sign===1?b.h-entry:entry-b.l,adverse=sign===1?entry-b.l:b.h-entry;
  if(i===after.length-1)return exitResult(o,state,b.c,'TIME',b.t,slip,funding,stats());
  mfe=Math.max(mfe,favorable);mae=Math.max(mae,adverse);
  if((b.t+1)%(5*M)===0&&(variant.dynamic||variant.reversal)){
   const recent=tech(buckets(rows,5,b.t+1));
   if(recent&&positive(recent.atr)){
    if(variant.dynamic&&sign*(b.c-entry)>=risk){
     // Cost-adjusted break-even, plus 1.5 ATR trailing. Never loosen the stop.
     const be=sign===1?entry*(1+MODEL.fee)/((1-MODEL.fee)*(1-slip)):entry*(1-MODEL.fee)/((1+MODEL.fee)*(1+slip));
     const trail=b.c-sign*1.5*recent.atr,proposed=sign===1?Math.max(be,trail):Math.min(be,trail);
     if(sign*(proposed-sl)>0&&sign*(b.c-proposed)>0){sl=proposed;stopReason=sign*(sl-be)>0?'TRAIL':'BE'}
    }
    if(variant.reversal){opposites=recent.dir===-sign?opposites+1:0;if(opposites>=2)reversePending=true}
   }
  }
 }
 return {status:'DATA_GAP',reason:'UNFINISHED'};
}
export function metric(rows){
 const done=rows.filter(x=>x.status==='CLOSED'&&finite(x.net)),wins=done.filter(x=>x.net>0),losses=done.filter(x=>x.net<0),loss=-sum(losses.map(x=>x.net));
 const amounts=done.map(x=>x.net),exitCounts={},blocks={};
 for(const x of rows){if(x.status==='CLOSED')exitCounts[x.reason]=(exitCounts[x.reason]||0)+1;else blocks[x.reason]=(blocks[x.reason]||0)+1}
 return {candidates:rows.length,closed:done.length,filtered:rows.filter(x=>x.status==='FILTERED').length,skipped:rows.filter(x=>x.status==='SKIPPED').length,gaps:rows.filter(x=>x.status==='DATA_GAP').length,wins:wins.length,losses:losses.length,net:done.length?sum(amounts):null,profitFactor:loss>0?sum(wins.map(x=>x.net))/loss:null,winRate:done.length?100*wins.length/done.length:null,mean:done.length?mean(amounts):null,fees:sum(done.map(x=>x.fees)),slippage:sum(done.map(x=>x.slippageCost)),funding:sum(done.map(x=>x.funding)),exitCounts,blocks,netPerCandidate:rows.length&&done.length?sum(amounts)/rows.length:null};
}
function rowResult(o,features,result){return {id:o.id,symbol:o.symbol,side:o.side,at:o.entryAt,regime:features?.trend??'UNKNOWN',volatility:features?.volatility??'UNKNOWN',...result}}
export async function comparePrepared(prepared,boundary,cancelled=()=>false){
 const results=[];
 prepared=[...prepared].sort((a,b)=>a.o.entryAt-b.o.entryAt||a.o.observedAt-b.o.observedAt||a.o.id.localeCompare(b.o.id));
 for(const cost of COSTS){
  for(const variant of VARIANTS){
   const occupancy=new Map(),rows=[];
   for(const [i,item] of prepared.entries()){
    if(i%5===0){await yieldNow();if(cancelled())throw Error('Testi u anulua')}
    const {o,features,bars,funding}=item;
    let r;
    if(variant.dedup&&(occupancy.get(o.symbol)||0)>o.entryAt)r={status:'FILTERED',reason:'DUPLICATE_WINDOW'};
    else if(!bars||!features)r={status:'DATA_GAP',reason:'CANDLES_UNVERIFIED'};
    else {
     r=variant.v11?simulateV11(o,bars,features,variant,cost.slip,funding):simulate(o,bars,features,variant,cost.slip,funding);
     if(variant.dedup&&r.status==='CLOSED')occupancy.set(o.symbol,Math.max(r.closedAt+1,o.entryAt+15*M));
    }
    // An unknown earlier outcome cannot be assumed to leave capacity available.
    if(variant.dedup&&r.status==='DATA_GAP')occupancy.set(o.symbol,o.entryAt+HORIZON*M);
    rows.push(rowResult(o,features,r));
   }
   const early=boundary===null?rows:rows.filter(x=>x.at<boundary),late=boundary===null?[]:rows.filter(x=>x.at>=boundary);
   results.push({variant:variant.id,name:variant.name,cost:cost.id,overall:metric(rows),early:metric(early),late:metric(late),groups:['UP','DOWN','RANGE','MIXED','UNKNOWN'].map(label=>({label,...metric(rows.filter(x=>x.regime===label))})),volatility:['HIGH','NORMAL','LOW','UNKNOWN'].map(label=>({label,...metric(rows.filter(x=>x.volatility===label))})),rows});
  }
 }
 const baseline=results.find(x=>x.variant==='baseline'&&x.cost==='base'),map=new Map(prepared.map(x=>[x.o.id,x.o]));
 const matched=baseline.rows.filter(r=>r.status==='CLOSED'&&map.get(r.id)?.status==='CLOSED'&&finite(map.get(r.id).net));
 const mismatched=matched.filter(r=>Math.abs(r.net-map.get(r.id).net)>.01);
 const audit={matched:matched.length,mismatched:mismatched.length,maxDifference:matched.length?Math.max(...matched.map(r=>Math.abs(r.net-map.get(r.id).net))):null,sampleInsufficient:baseline.overall.closed<50||baseline.late.closed<20};
 return {results,audit};
}
export async function prepareReplay(rows,input,{fetcher=get,clock=Date.now,progress=()=>{},cancelled=()=>false,delay=()=>sleep(450),extended=false}={}){
 const opts=validateReplay(input,extended),now=clock(),selection=cohort(rows,opts,now),{selected,boundary}=selection;
 const check=()=>{if(cancelled())throw Error('Testi u anulua')};
 const funding=new Map(),prepared=[];
 // Single bounded funding-history request per symbol. Limit 1000; refuse potentially truncated result.
 for(const symbol of SYMBOLS){
  const list=selected.filter(o=>o.symbol===symbol);if(!list.length)continue;check();
  try{
   const startTime=list[0].entryAt,endTime=list.at(-1).entryAt+HORIZON*M-1;
   const raw=await fetcher('/fapi/v1/fundingRate',{symbol,startTime,endTime,limit:1000},0);
   const times=new Set();
   if(!Array.isArray(raw)||raw.length>=1000||raw.some(x=>{const t=Number(x.fundingTime),bad=x.symbol!==symbol||!Number.isFinite(t)||t<startTime||t>endTime||times.has(t)||x.fundingRate===null||x.fundingRate===''||!Number.isFinite(Number(x.fundingRate))||!(Number(x.markPrice)>0);times.add(t);return bad}))throw Error('Funding nuk u verifikua');
   funding.set(symbol,raw);
  }catch(e){if(/rate limit|HTTP (418|429)/i.test(e.message||''))throw Error('Binance rate limit. Provo më vonë.');funding.set(symbol,null)}
  await delay();
 }
 for(const [i,o] of selected.entries()){
  check();progress({completed:i,total:selected.length});let bars=null,features=null;
  try{
   const {start,end,count}=candleWindow(o);
   const raw=await fetcher('/fapi/v1/klines',{symbol:o.symbol,interval:'1m',startTime:start,endTime:end-1,limit:count},0);
   bars=verifiedBars(raw,o,now);features=priorFeatures(bars,o);
  }catch(e){if(/rate limit|HTTP (418|429)/i.test(e.message||''))throw Error('Binance rate limit. Provo më vonë.')}
  prepared.push({o,bars,features,funding:funding.get(o.symbol)??null});
  await delay();
 }
 check();progress({completed:selected.length,total:selected.length});
 return {opts,now,selection,prepared};
}
export async function runReplay(rows,input,options={}){
 const {opts,now,selection,prepared}=await prepareReplay(rows,input,options),{selected,boundary}=selection;
 const result=await comparePrepared(prepared,boundary,options.cancelled);
 return {version:'0.11.0',model:MODEL,options:opts,createdAt:now,firstAt:selected[0]?.entryAt??null,lastAt:selected.at(-1)?.entryAt??null,boundary,candidates:selection.candidates,selected:selected.length,invalid:selection.invalid,immature:selection.immature,truncated:selection.truncated,prepared:prepared.filter(x=>x.features).length,...result,features:prepared.map(x=>({id:x.o.id,symbol:x.o.symbol,side:x.o.side,at:x.o.entryAt,...x.features})),execution:false};
}
