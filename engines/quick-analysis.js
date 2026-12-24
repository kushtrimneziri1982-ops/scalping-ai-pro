// Owner-only, on-demand public Futures analysis. No order, margin or leverage mutation.
import {get} from './market.js';
import {analyze,frame,FRAMES} from './analysis.js';
import {chartSeries,analyzeChart,TIMEFRAMES} from './insights.js';
import {SYMBOL_PATTERN} from './futures-catalog.js';
const positive=x=>Number.isFinite(x)&&x>0;
const num=x=>x===null||x===undefined||x===''?null:Number.isFinite(+x)?+x:null;
const fresh=(t,now,age=15000)=>Number.isFinite(+t)&&+t>0&&+t<=now+5000&&now-+t<=age;
const sum=a=>a.reduce((s,x)=>s+x,0);
const unique=(xs,price)=>xs.sort((a,b)=>Math.abs(a.price-price)-Math.abs(b.price-price)).filter((x,i,a)=>!a.slice(0,i).some(z=>Math.abs(z.price-x.price)/price<0.0003)).slice(0,3);
function validBook(raw,now){
 if(!raw||!fresh(raw.T??raw.E,now,20000))return null;
 const side=xs=>Array.isArray(xs)&&xs.length&&xs.every(x=>positive(+x[0])&&positive(+x[1]))?xs:null;
 const bids=side(raw.bids),asks=side(raw.asks);
 return bids&&asks&&+bids[0][0]<+asks[0][0]&&bids.every((x,i)=>!i||+x[0]<+bids[i-1][0])&&asks.every((x,i)=>!i||+x[0]>+asks[i-1][0])?raw:null;
}
function flow(rows,now,n){
 if(!Array.isArray(rows))return null;
 const a=rows.filter(x=>Array.isArray(x)&&+x[6]<now).slice(-n);
 if(a.length!==n||!fresh(a.at(-1)[6],now,90000)||a.some((x,i)=>i&&+x[6]-+a[i-1][6]!==60000))return null;
 const quote=a.map(x=>num(x[7])),buy=a.map(x=>num(x[10]));
 if(quote.some((v,i)=>v===null||v<0||buy[i]===null||buy[i]<0||buy[i]>v))return null;
 const total=sum(quote),b=sum(buy);
 return total>0?{minutes:n,quoteVolume:total,buyPct:100*b/total,deltaUSDT:2*b-total,deltaRatio:(2*b-total)/total,closedAt:+a.at(-1)[6]}:null;
}
function oiChange(rows,now){
 if(!Array.isArray(rows))return null;
 const a=rows.filter(x=>fresh(x.timestamp,now,40*60000)&&positive(+x.sumOpenInterest)).sort((x,y)=>+x.timestamp-+y.timestamp);
 const end=a.at(-1);if(!end||!fresh(end.timestamp,now,10*60000))return null;
 const prev=a.filter(x=>+end.timestamp-+x.timestamp===30*60000).at(-1);
 return prev?{changePct:(+end.sumOpenInterest/+prev.sumOpenInterest-1)*100,from:+prev.timestamp,to:+end.timestamp}:null;
}
function levels(price,tech){
 if(!positive(price))return {support:[],resistance:[]};
 const list=[];
 for(const [tf,t] of Object.entries(tech)){
  if(!t)continue;
  for(const [kind,p] of [['Support 20',t.low20],['Rezistencë 20',t.high20]])if(positive(p))list.push({price:p,kind,interval:tf});
  for(const z of t.zones||[])if(positive(z.price))list.push({price:z.price,low:z.low,high:z.high,kind:'Pivot '+z.kind,interval:tf,touches:z.touches});
 }
 return {support:unique(list.filter(x=>x.price<price),price),resistance:unique(list.filter(x=>x.price>price),price)};
}
const label=x=>x>0?'UP':x<0?'DOWN':'NEUTRAL';
export function buildQuick(symbol,responses,now){
 const issues=[],frames={},technical={};
 for(const tf of FRAMES){
  try{frames[tf]=chartSeries(responses[tf],tf,now,205);technical[tf]=analyzeChart(frames[tf],tf);}
  catch{frames[tf]=[];technical[tf]=null;issues.push('Qirinj '+tf+' të pamjaftueshëm/jo aktualë');}
 }
 const rawPrice=responses.price;
 const price=fresh(rawPrice?.time,now)&&positive(+rawPrice?.price)?+rawPrice.price:null;
 const depth=validBook(responses.depth,now);
 const mark=fresh(responses.mark?.time,now,20000)&&positive(+responses.mark?.markPrice)&&positive(+responses.mark?.indexPrice)&&num(responses.mark?.lastFundingRate)!==null?responses.mark:null;
 const oi=fresh(responses.oi?.time,now,30000)&&positive(+responses.oi?.openInterest)?responses.oi:null;
 const f5=flow(responses['1m'],now,5),f15=flow(responses['1m'],now,15),oi30=oiChange(responses.oiHist,now);
 if(price===null)issues.push('Çmimi i kontratës nuk është aktual');
 if(!depth)issues.push('Order book mungon ose është i vjetër');
 if(!mark)issues.push('Mark / Index / Funding nuk u verifikuan');
 if(!oi)issues.push('Open Interest aktual mungon');
 if(!oi30)issues.push('Ndryshimi OI 30m mungon');
 if(!f5||!f15)issues.push('Taker flow i pamjaftueshëm');
 const signal=analyze({symbol,frames,depth,mark,oi,price:price??NaN,now});
 const rawFrames=signal.frames||{},supportResistance=levels(price,technical);
 const bids=depth?sum(depth.bids.map(x=>+x[0]*+x[1])):null,asks=depth?sum(depth.asks.map(x=>+x[0]*+x[1])):null;
 const orderBook=depth?{bid:+depth.bids[0][0],ask:+depth.asks[0][0],bidUSDT:bids,askUSDT:asks,imbalance:(bids-asks)/(bids+asks),spreadPct:100*(+depth.asks[0][0]-+depth.bids[0][0])/(+depth.bids[0][0]),at:+(depth.T??depth.E),levels:20}:null;
 const side=signal.signal==='LONG'?1:signal.signal==='SHORT'?-1:0,obstacle=side>0?supportResistance.resistance[0]:supportResistance.support[0];
 let decision=signal.signal,reason=signal.reason;
 if(issues.length){decision='WAIT';reason='Të dhënat kritike nuk janë të plota.'}
 else if(side&&(!f5||Math.sign(f5.deltaRatio)!==side||!f15||Math.sign(f15.deltaRatio)!==side)){decision='WAIT';reason='Fluksi i tregtimeve 5m/15m nuk përputhet me drejtimin.'}
 else if(side&&orderBook&&side*orderBook.imbalance<.1){decision='WAIT';reason='Order book nuk konfirmon presionin e mjaftueshëm në drejtim.'}
 else if(side&&mark&&side*100*+mark.lastFundingRate>.05){decision='WAIT';reason='Funding ekstrem kundër pozicionit të propozuar.'}
 else if(side&&obstacle&&technical['5m']&&Math.abs(obstacle.price-price)<=technical['5m'].atr*.5){decision='WAIT';reason='Shumë afër supportit/rezistencës; prit konfirmim.'}
 return {symbol,asOf:now,quoteTime:price===null?null:+rawPrice.time,price,market:'BINANCE USD-M',mode:'ANALYSIS_ONLY',execution:false,decision,score:signal.score,reason,baseSignal:signal.signal,issues,
  frames:Object.fromEntries(FRAMES.map(tf=>{const t=technical[tf],f=rawFrames[tf];return [tf,t&&f?{...t,close:f.price,closedAt:f.t,ema9:f.e9,ema200:f.e200,macd:f.macd,direction:label(f.technical),takerDelta48:f.delta}:null]})),
  supportResistance,orderBook,flow5:f5,flow15:f15,oi:oi?+oi.openInterest:null,oi30,fundingPct:mark?100*+mark.lastFundingRate:null,markPrice:mark?+mark.markPrice:null,indexPrice:mark?+mark.indexPrice:null,markAt:mark?+mark.time:null,
  daily:fresh(responses.ticker?.closeTime,now,30000)?{changePct:num(responses.ticker.priceChangePercent),high:num(responses.ticker.highPrice),low:num(responses.ticker.lowPrice),quoteVolume:num(responses.ticker.quoteVolume)}:null,
  levels:decision!=='WAIT'?signal.levels:null,note:'BOS, Sweep, FVG dhe order flow janë tregues të vëzhguar, jo identifikim i investitorëve institucionalë. Score nuk është probabilitet. Asnjë urdhër nuk dërgohet.'};
}
export function createQuickAnalysis({catalog,fetcher=get,clock=Date.now,external=true}={}){
 let pending=null,lastStart=0;const cache=new Map();
 async function inspect(symbol){
  if(!SYMBOL_PATTERN.test(symbol||''))throw Error('Çifti nuk është i vlefshëm');
  if(!external)throw Error('Të dhënat e jashtme janë të çaktivizuara');
  await catalog.requireSymbol(symbol);const now=clock(),old=cache.get(symbol);
  if(old&&now-old.asOf<6000)return old;
  if(pending){if(pending.symbol===symbol)return pending.promise;throw Error('Një analizë tjetër po ngarkohet. Prit pak.')}
  if(lastStart&&now-lastStart<5000)throw Error('Prit 5 sekonda para analizës tjetër.');
  lastStart=now;
  const requests=[...FRAMES.map(tf=>[tf,'/fapi/v1/klines',{symbol,interval:tf,limit:220}]),['depth','/fapi/v1/depth',{symbol,limit:20}],['mark','/fapi/v1/premiumIndex',{symbol}],['oi','/fapi/v1/openInterest',{symbol}],['price','/fapi/v2/ticker/price',{symbol}],['oiHist','/futures/data/openInterestHist',{symbol,period:'5m',limit:9}],['ticker','/fapi/v1/ticker/24hr',{symbol}]];
  const promise=(async()=>{
   const all=await Promise.allSettled(requests.map(([,p,q])=>fetcher(p,q,0)));
   const responses=Object.fromEntries(all.map((r,i)=>[requests[i][0],r.status==='fulfilled'?r.value:null]));
   const result=buildQuick(symbol,responses,clock());cache.set(symbol,result);while(cache.size>16)cache.delete(cache.keys().next().value);return result;
  })();
  pending={symbol,promise};try{return await promise;}finally{pending=null;}
 }
 return {inspect};
}
