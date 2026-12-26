// No live order execution. Dedicated Demo public market data and no-fill test only.
import fs from 'node:fs';
import {randomBytes} from 'node:crypto';
import {createDemoTransport,buildDemoPlan,DEMO_BASE} from './demo13.js';
const universe=Object.freeze(JSON.parse(fs.readFileSync(new URL('../gemini-demo-universe.json',import.meta.url))));
const allowed=new Set(universe),M=60000;
const assert=(v,m)=>{if(!v)throw new Error(m)};
const number=x=>typeof x==='number'||typeof x==='string'&&x.trim()!==''?Number(x):NaN;
const min=(xs)=>Math.min(...xs);
export function closedBars(raw,now){
 assert(Array.isArray(raw),'Qirinjtë Demo mungojnë');
 const a=raw.map(x=>{
  assert(Array.isArray(x)&&x.length>=11,'Qiri Demo i pavlefshëm');
  const [t,o,h,l,c]=x.slice(0,5).map(number),ct=number(x[6]);
  assert(Number.isSafeInteger(t)&&t%M===0&&ct===t+M-1&&[o,h,l,c].every(v=>Number.isFinite(v)&&v>0)&&h>=Math.max(o,c)&&l<=Math.min(o,c),'OHLC/time Demo i pavlefshëm');
  return {t,o,h,l,c,ct};
 }).filter(x=>x.ct<now);
 assert(a.length>=180,'Kërkohen 180 qirinj të mbyllur për kontroll teknik');
 assert(a.every((x,i)=>i===0||x.t===a[i-1].t+M),'Ka boshllëk ose duplikatë në qirinj');
 assert(a.at(-1).t===Math.floor(now/M)*M-M,'Qirinjtë Demo nuk janë të freskët');
 return a;
}
// Closed-bar-only decision: +5% in ten minutes, then first break in the next
// five bars, then exactly THREE completed bars. Study risk sizing differs from
// Demo preflight; this operational check is not a prospective validation result.
export function detectCandidate(symbol,raw,now=Date.now()){
 assert(allowed.has(symbol),'Çifti nuk është në universin e fiksuar');
 const a=closedBars(raw,now),end=a.length-1;
 const r=i=>a[i].c/a[i-10].c-1;
 let last=-Infinity,candidate=null;
 for(let i=60;i<=end-4;i++){
  if(r(i)<.05||r(i-1)>=.05||i-last<120)continue;
  last=i;
  for(let j=i+1;j<=Math.min(i+5,end);j++){
   const support=min(a.slice(j-3,j).map(x=>x.l));
   if(a[j].c>=support)continue;
   if(j+3===end){
    const atr=a.slice(j-13,j+1).reduce((s,x,k)=>{
      const prev=a[j-14+k].c;
      return s+Math.max(x.h-x.l,Math.abs(x.h-prev),Math.abs(x.l-prev));
    },0)/14;
    const floor=a[j].l,post=a.slice(j+1,j+4);
    const cls=post[2].c>=support?'RECLAIMED_SUPPORT':post[2].c<floor?(post.slice(0,2).some(x=>x.c>floor)?'FAILED_REBOUND':'CONTINUED_DECLINE'):'BETWEEN_SUPPORT_FLOOR';
    candidate={id:symbol+':'+(a[j].ct+1),symbol,side:'SHORT',pumpAt:a[i].ct+1,breakAt:a[j].ct+1,decisionAt:a[end].ct+1,reference:a[end].c,atr,support,floor,phase:cls};
   }
   break;
  }
 }
 return candidate;
}
export function createGeminiDemo({env=process.env,clock=Date.now,fetcher=fetch,transport}={}){
 const key=env.DEMO_API_KEY,secret=env.DEMO_API_SECRET;
 const distinct=typeof key==='string'&&key.length>10&&typeof secret==='string'&&secret.length>10&&key!==env.BINANCE_API_KEY&&secret!==env.BINANCE_API_SECRET;
 const client=transport??createDemoTransport({key,secret,clock,fetcher});
 const ready=distinct&&client.configured&&env.DISABLE_EXTERNAL_DATA!=='true'&&env.GEMINI_DEMO_ENABLED==='true';
 let pending=false,lastScan=null,lastTest=null,probeAt=-Infinity,accessBlocked=null;
 const reads=new Set(['/fapi/v1/exchangeInfo','/fapi/v1/ticker/bookTicker','/fapi/v1/premiumIndex','/fapi/v3/account','/fapi/v1/accountConfig','/fapi/v3/positionRisk','/fapi/v1/openOrders','/fapi/v1/openAlgoOrders','/fapi/v1/symbolConfig','/fapi/v1/income']);
 const req=(method,route,p={})=>{
  assert(ready&&!accessBlocked,'API Demo e dedikuar nuk është konfiguruar ose qasja është bllokuar');
  assert((method==='GET'&&reads.has(route))||(method==='POST'&&route==='/fapi/v1/order/test'),'Vetëm lexim ose test pa mbushje');
  return client.request(method,route,p).catch(e=>{if(/Demo HTTP (401|403|418|429|451)\b/.test(String(e.message)))accessBlocked=String(e.message);throw e});
 };
 const publicCandles=async symbol=>{
  assert(allowed.has(symbol),'Çifti i palejuar');
  const u=new URL('/fapi/v1/klines',DEMO_BASE);u.searchParams.set('symbol',symbol);u.searchParams.set('interval','1m');u.searchParams.set('limit','241');
  const r=await fetcher(u.href,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000)});
  if([401,403,418,429,451].includes(r.status))accessBlocked='Demo HTTP '+r.status;
  assert(r.ok,'Demo HTTP '+r.status);
  return r.json();
 };
 const view=()=>({mode:'DEMO_PREFLIGHT_ONLY',ready:ready&&!accessBlocked,accessBlocked,execution:false,realExecution:false,universe:[...universe],lastScan,lastTest,notice:'Testi nuk hap pozicion; asnjë ekzekutim real ose automatik.'});
 async function exclusive(fn){assert(!pending,'Kontrolli është në proces');pending=true;try{return await fn()}finally{pending=false}}
 async function scan(symbol){return exclusive(async()=>{
  assert(ready,'Demo nuk është konfiguruar');assert(!accessBlocked,'Qasja e bllokuar: '+accessBlocked);assert(allowed.has(symbol),'Çifti i palejuar');
  assert(clock()-probeAt>=1000,'Prit para kërkesës tjetër');probeAt=clock();lastTest=null;lastScan=null;
  const rows=await publicCandles(symbol);
  const candidate=detectCandidate(symbol,rows,clock());
  lastScan={symbol,scannedAt:clock(),candidate,market:'BINANCE_DEMO',status:candidate?'CANDIDATE':'WAIT'};return view();
 })}
 async function test(symbol,{notional=25,confirm}={}){return exclusive(async()=>{
  assert(confirm==='TEST DEMO NO FILL','Kërkohet konfirmim i testit pa pozicion');
  assert(lastScan?.symbol===symbol&&lastScan.candidate,'Nuk ka kandidat të freskët Demo');
  assert(allowed.has(symbol)&&Number.isFinite(notional)&&notional>=10&&notional<=100,'Nominali Demo 10–100 USDT');
  const c=lastScan.candidate;lastScan=null;lastTest=null; // one shot, no retry
  assert(clock()-c.decisionAt>=0&&clock()-c.decisionAt<=15000,'Sinjali Demo ka skaduar');
  const day=Math.floor(clock()/86400000)*86400000;
  const [info,book,mark,account,configuration,positions,orders,algos,symbolConfig,income]=await Promise.all([
   req('GET','/fapi/v1/exchangeInfo'),req('GET','/fapi/v1/ticker/bookTicker',{symbol}),req('GET','/fapi/v1/premiumIndex',{symbol}),req('GET','/fapi/v3/account'),req('GET','/fapi/v1/accountConfig'),req('GET','/fapi/v3/positionRisk'),req('GET','/fapi/v1/openOrders'),req('GET','/fapi/v1/openAlgoOrders'),req('GET','/fapi/v1/symbolConfig',{symbol}),req('GET','/fapi/v1/income',{startTime:day,limit:1000})
  ]);
  const raw=number(book?.bidPrice),stopLoss=raw+c.atr,estimatedEntry=raw*(1-.002),estimatedStop=stopLoss*(1+.002),loss=estimatedStop-estimatedEntry+.0005*(estimatedStop+estimatedEntry);
  const takeProfit=(estimatedEntry*(1-.0005)-1.5*loss)/((1+.002)*(1+.0005));
  const plan=buildDemoPlan({symbol,side:'SHORT',notional,sl:stopLoss,tp:takeProfit,reference:c.reference},{info,book,mark,account,configuration,positions,orders,algos,symbolConfig,income},clock());
  assert(clock()-c.decisionAt<=15000&&Math.floor(clock()/86400000)*86400000===day,'Kontrolli Demo ka skaduar');
  await req('POST','/fapi/v1/order/test',{symbol,side:'SELL',positionSide:'BOTH',type:'LIMIT',timeInForce:'IOC',quantity:plan.quantity,price:plan.limit,newClientOrderId:'gdt-'+randomBytes(8).toString('hex'),newOrderRespType:'RESULT'});
  lastTest={candidateId:c.id,symbol,decisionAt:c.decisionAt,checkedAt:clock(),status:'ACCEPTED_NO_FILL',plan,execution:false};return view();
 })}
 return {view,scan,test};
}
