import {createHmac} from 'node:crypto';
import {FRAMES,normalize,analyze} from './analysis.js';
export const BASE='https://fapi.binance.com';
let pauseUntil=0;
const cache=new Map(),pending=new Map();
export async function get(path,params={},ttl=0){
 const url=BASE+path+'?'+new URLSearchParams(params);
 if(cache.has(url)&&Date.now()-cache.get(url).at<ttl)return cache.get(url).data;
 if(pending.has(url))return pending.get(url);
 if(Date.now()<pauseUntil)throw Error('Binance rate limit; në pritje');
 const work=(async()=>{
  const r=await fetch(url,{signal:AbortSignal.timeout(12000),headers:{'User-Agent':'ScalpingAI/0.1'}});
  if(!r.ok){if([418,429].includes(r.status))pauseUntil=Date.now()+Math.max(60000,(Number(r.headers.get('retry-after'))||0)*1000);throw Error('Binance HTTP '+r.status)}
  const data=await r.json();if(ttl)cache.set(url,{at:Date.now(),data});return data;
 })();pending.set(url,work);
 try{return await work}finally{pending.delete(url)}
}
export async function account(){
 const key=process.env.BINANCE_API_KEY,secret=process.env.BINANCE_API_SECRET;
 if(!key||!secret)return {status:'NOT_CONFIGURED'};
 try{
 const {serverTime}=await get('/fapi/v1/time');
 const q=new URLSearchParams({timestamp:String(serverTime),recvWindow:'5000'}).toString();
 const sig=createHmac('sha256',secret).update(q).digest('hex');
 const r=await fetch(BASE+'/fapi/v3/account?'+q+'&signature='+sig,{signal:AbortSignal.timeout(12000),headers:{'X-MBX-APIKEY':key}});
 if(!r.ok)return {status:'ERROR',message:'Binance HTTP '+r.status};
 const a=await r.json(),asset=a.assets?.find(x=>x.asset==='USDT');return {status:'CONNECTED_READ_ONLY',balance:asset?.walletBalance??null,available:asset?.availableBalance??null,unrealized:asset?.unrealizedProfit??null,positions:(a.positions||[]).filter(p=>Number(p.positionAmt)!==0).map(p=>({symbol:p.symbol,amount:p.positionAmt,side:p.positionSide,unrealized:p.unrealizedProfit}))};
 }catch{return {status:'ERROR',message:'Lidhja private nuk u verifikua'}}
}
let state={status:'STARTING',updatedAt:null,markets:[],signals:[],error:null};
let busy=false;
export const snapshot=()=>state;
export async function scan(){
 if(busy)return;busy=true;
 try{
 const [info,tickers]=await Promise.all([get('/fapi/v1/exchangeInfo',{},3600000),get('/fapi/v1/ticker/24hr',{},15000)]);
 const allowed=new Set(info.symbols.filter(s=>s.status==='TRADING'&&s.contractType==='PERPETUAL'&&s.quoteAsset==='USDT').map(s=>s.symbol));
 const markets=tickers.filter(t=>allowed.has(t.symbol)&&Number(t.lastPrice)>0).sort((a,b)=>Number(b.quoteVolume)-Number(a.quoteVolume)).map(t=>({symbol:t.symbol,price:+t.lastPrice,change:+t.priceChangePercent,volume:+t.quoteVolume}));
 const limit=Math.max(1,Math.min(20,Number(process.env.SCAN_LIMIT)||8));
 const signals=[];
 for(const market of markets.slice(0,limit)){
  try{
   const rs=await Promise.all([...FRAMES.map(interval=>get('/fapi/v1/klines',{symbol:market.symbol,interval,limit:220},20000)),get('/fapi/v1/depth',{symbol:market.symbol,limit:20},10000),get('/fapi/v1/premiumIndex',{symbol:market.symbol},10000),get('/fapi/v1/openInterest',{symbol:market.symbol},10000),get('/fapi/v2/ticker/price',{symbol:market.symbol},5000)]);
   const now=Date.now(),frames=Object.fromEntries(FRAMES.map((tf,i)=>[tf,normalize(rs[i],now)]));
   signals.push(analyze({symbol:market.symbol,frames,depth:rs[5],mark:rs[6],oi:rs[7],price:Number(rs[8].price),now}));
  }catch(e){signals.push({symbol:market.symbol,signal:'WAIT',score:0,reason:e.message,time:Date.now(),levels:null})}
 }
 state={status:signals.some(s=>s.frames&&Object.values(s.frames).every(Boolean)&&Number.isFinite(s.price))?'LIVE_DATA':'PARTIAL',updatedAt:Date.now(),markets,signals:signals.sort((a,b)=>Math.abs(b.score)-Math.abs(a.score)),error:null};
 }catch(e){state={status:'UNAVAILABLE',updatedAt:null,markets:[],signals:[],error:e.message}}
 finally{busy=false}
}
