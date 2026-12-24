// Read-only research view. Never writes collector state, signals, or calls signed endpoints.
import {get} from './market.js';
import {normalize,frame} from './analysis.js';
import {createFuturesCatalog,SYMBOL_PATTERN} from './futures-catalog.js';
export const SYMBOLS=['BTCUSDT','ETHUSDT'];
export const TIMEFRAMES={'1m':60000,'3m':180000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000};
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const pct=(x,y)=>y>0?100*x/y:null;
export function validateQuery(symbol,interval){
 if(!SYMBOL_PATTERN.test(symbol||'')||!Object.hasOwn(TIMEFRAMES,interval))throw Error('Zgjidh një çift Futures dhe interval të lejuar.');
 return {symbol,interval};
}
export function chartSeries(rows,interval,now,min=205){
 if(!Array.isArray(rows)||!Object.hasOwn(TIMEFRAMES,interval))throw Error('Qirinjtë mungojnë');
 const step=TIMEFRAMES[interval],a=normalize(rows,now);
 // Check every timestamp, including duplicates and gaps; no interpolation.
 if(a.length<min||a.some((c,i)=>(c.t+1)%step!==0||i>0&&c.t-a[i-1].t!==step)||now-a.at(-1).t>2*step)throw Error('Qirinjtë nuk janë të plotë ose aktualë');
 return a;
}
function trueRanges(a){return a.slice(1).map((c,i)=>Math.max(c.h-c.l,Math.abs(c.h-a[i].c),Math.abs(c.l-a[i].c)))}
export function adx(a,n=14){
 if(a.length<2*n+1)return null;
 const tr=trueRanges(a),plus=[],minus=[];
 for(let i=1;i<a.length;i++){const u=a[i].h-a[i-1].h,d=a[i-1].l-a[i].l;plus.push(u>d&&u>0?u:0);minus.push(d>u&&d>0?d:0)}
 let t=tr.slice(0,n).reduce((s,x)=>s+x,0),p=plus.slice(0,n).reduce((s,x)=>s+x,0),m=minus.slice(0,n).reduce((s,x)=>s+x,0);
 const dx=()=>p+m>0?100*Math.abs(p-m)/(p+m):0,values=[dx()];
 for(let i=n;i<tr.length;i++){t=t-t/n+tr[i];p=p-p/n+plus[i];m=m-m/n+minus[i];values.push(dx())}
 let result=avg(values.slice(0,n));for(const d of values.slice(n))result=(result*(n-1)+d)/n;
 return {adx:result,plusDI:t>0?100*p/t:0,minusDI:t>0?100*m/t:0};
}
export function analyzeChart(a,interval){
 const f=frame(a),d=adx(a);if(!f||!d)throw Error('Histori e pamjaftueshme');
 const close=a.at(-1).c,atr=f.atr,tr=trueRanges(a),recent=avg(tr.slice(-14)),older=avg(tr.slice(-70,-14));
 const volatilityRatio=older>0?recent/older:null;
 const trend=d.adx>=25&&f.e21>f.e50&&close>f.e21?'UP':d.adx>=25&&f.e21<f.e50&&close<f.e21?'DOWN':d.adx<20?'RANGE':'MIXED';
 const window=a.slice(-80),peaks=[],troughs=[];
 // A pivot needs two closed candles on either side; never label a future or unconfirmed pivot.
 for(let i=2;i<window.length-2;i++){const c=window[i],neighbors=window.slice(i-2,i+3).filter((_,j)=>j!==2);if(neighbors.every(x=>c.h>x.h))peaks.push(c.h);if(neighbors.every(x=>c.l<x.l))troughs.push(c.l)}
 const zones=[];const tolerance=Math.max(atr*.25,close*.0001);
 for(const [kind,arr] of [['HIGH',peaks],['LOW',troughs]]){
  const groups=[];
  for(const price of arr.sort((x,y)=>x-y)){const g=groups.at(-1);if(g&&price-g[0]<=tolerance)g.push(price);else groups.push([price])}
  zones.push(...groups.filter(g=>g.length>=2).map(g=>({kind,price:avg(g),low:g[0],high:g.at(-1),touches:g.length})).sort((x,y)=>Math.abs(x.price-close)-Math.abs(y.price-close)).slice(0,3));
 }
 return {interval,trend,adx:d.adx,plusDI:d.plusDI,minusDI:d.minusDI,atr,atrPct:pct(atr,close),volatilityRatio,volatility:volatilityRatio===null?'UNKNOWN':volatilityRatio>=1.5?'HIGH':volatilityRatio<=.7?'LOW':'NORMAL',ema21:f.e21,ema50:f.e50,rsi:f.rsi,vwap:f.vwap,volumeRatio:f.volumeRatio,pattern:f.pattern,bos:f.bos,sweep:f.sweep,fvg:f.fvg,high20:f.high,low20:f.low,zones};
}
export function contextView(research,symbol,now){
 const row=research?.latest?.find(x=>x.symbol===symbol),s=row?.data;
 if(!s||!finite(s.at)||now-s.at>150000||s.at>now+5000||!['AVAILABLE','PARTIAL'].includes(row.status))return {status:'UNAVAILABLE',at:row?.at??null};
 const num=x=>finite(x)?x:null;
 return {status:row.status,at:s.at,imbalance:num(s.book?.imbalance),spreadPct:num(s.book?.spreadPct),cvd:num(s.flow?.delta),buyPct:num(s.flow?.buyPct),oi:num(s.openInterest),oiChangePct:num(s.oiChangePct),fundingPct:finite(s.funding)?100*s.funding:null,correlation:num(s.correlation?.value??s.correlation),markPrice:num(s.markPrice),indexPrice:num(s.indexPrice),liquidations:s.liquidations?.status==='SAMPLED'?s.liquidations:null};
}
export function evaluateFilter(signal,technical,context,now){
 if(!signal||!['LONG','SHORT'].includes(signal.signal)||!finite(signal.time)||now-signal.time>180000||signal.time>now+5000||!signal.levels)return {status:'NO_FRESH_SIGNAL',checks:[],signal:null};
 const side=signal.signal,sign=side==='LONG'?1:-1,l=signal.levels;
 if(!['entry','sl','tp1','tp2','tp3'].every(k=>finite(l[k])&&l[k]>0)||sign*(l.entry-l.sl)<=0||sign*(l.tp1-l.entry)<=0||sign*(l.tp2-l.tp1)<=0||sign*(l.tp3-l.tp2)<=0)return {status:'INVALID_LEVELS',checks:[],signal:null};
 const check=(label,pass)=>({label,pass:typeof pass==='boolean'?pass:null});
 const checks=[
 check('Score ≥ 65 në drejtimin e sinjalit',finite(signal.score)?sign*signal.score>=65:null),
 check('Trend i konfirmuar në intervalin e grafikut',technical.trend===(sign===1?'UP':'DOWN')),
 check('Struktura e fundit nuk kundërshton drejtimin',technical.bos!==-sign&&technical.sweep!==-sign&&technical.fvg!==-sign),
 check('CVD 60m në drejtimin e sinjalit',finite(context.cvd)?sign*context.cvd>0:null),
 check('Imbalance ≥ 0.10 në drejtim',finite(context.imbalance)?sign*context.imbalance>=.10:null),
 check('Spread ≤ 0.20%',finite(context.spreadPct)?context.spreadPct<=.2:null),
 check('OI dhe ndryshimi i OI të verifikuar',finite(context.oi)&&context.oi>0&&finite(context.oiChangePct)?true:null),
 check('Funding jo ekstrem në drejtimin e sinjalit',finite(context.fundingPct)?sign*context.fundingPct<=.05:null),
 check('Volatilitet jo i lartë',technical.volatility==='UNKNOWN'?null:technical.volatility!=='HIGH')
 ];
 const status=checks.some(x=>x.pass===null)?'INSUFFICIENT_DATA':checks.every(x=>x.pass)?'EXPERIMENTAL_MATCH':'FILTERED';
 return {status,checks,signal:{symbol:signal.symbol,side,score:signal.score,time:signal.time,levels:{...l}}};
}
export function summarizeObservations(rows,now){
 const start=now-14*86400000,all=(Array.isArray(rows)?rows:[]).filter(x=>finite(x.observedAt)&&x.observedAt>=start&&x.observedAt<=now);
 function metrics(list){
  const done=list.filter(x=>x.status==='CLOSED'&&finite(x.net)),wins=done.filter(x=>x.net>0),losses=done.filter(x=>x.net<0),sum=a=>a.reduce((s,x)=>s+x.net,0);
  const grossGain=sum(wins),grossLoss=-sum(losses);
  return {total:list.length,closed:done.length,pending:list.filter(x=>['PENDING','AWAIT_FUNDING'].includes(x.status)).length,excluded:list.filter(x=>['SKIPPED','DATA_GAP'].includes(x.status)).length,wins:wins.length,losses:losses.length,breakeven:done.length-wins.length-losses.length,net:done.length?sum(done):null,winRate:done.length?100*wins.length/done.length:null,profitFactor:grossLoss>0?grossGain/grossLoss:null,avgNet:done.length?sum(done)/done.length:null};
 }
 let cumulative=0;const curve=all.filter(x=>x.status==='CLOSED'&&finite(x.net)&&finite(x.closedAt)&&x.closedAt<=now).sort((a,b)=>a.closedAt-b.closedAt).map(x=>({at:x.closedAt,net:cumulative+=x.net}));
 return {from:start,to:now,overall:metrics(all),groups:[...SYMBOLS.map(s=>({label:s,...metrics(all.filter(x=>x.symbol===s))})),...['LONG','SHORT'].map(s=>({label:s,...metrics(all.filter(x=>x.side===s))}))],curve,sampleInsufficient:all.filter(x=>x.status==='CLOSED'&&finite(x.net)).length<50};
}
export function createInsights({fetcher=get,clock=Date.now,external=true,catalog=null}={}){
 const contracts=catalog||createFuturesCatalog({fetcher,clock,external});
 const cache=new Map();let pending=null,lastStart=null;
 async function chart(symbol,interval){
  validateQuery(symbol,interval);if(!external)throw Error('Të dhënat e jashtme janë të çaktivizuara');
  await contracts.requireSymbol(symbol);
  const key=symbol+':'+interval,now=clock(),old=cache.get(key);
  if(old&&now-old.fetchedAt<60000)return old;
  if(pending){if(pending.key===key)return pending.promise;throw Error('Një grafik tjetër po ngarkohet. Prit pak.')}
  if(lastStart!==null&&now-lastStart<5000)throw Error('Prit 5 sekonda para kërkesës tjetër të grafikut.');
  lastStart=now;
  const promise=(async()=>{
   const raw=await fetcher('/fapi/v1/klines',{symbol,interval,limit:220},0);
   const fetchedAt=clock(),candles=chartSeries(raw,interval,fetchedAt,1),technical=candles.length>=205?analyzeChart(candles,interval):null,result={symbol,interval,fetchedAt,candles,technical,historyStatus:technical?'SUFFICIENT':'LIMITED_HISTORY'};
   cache.set(key,result);while(cache.size>32)cache.delete(cache.keys().next().value);return result;
  })();pending={key,promise};
  try{return await promise}finally{pending=null}
 }
 return {chart};
}
