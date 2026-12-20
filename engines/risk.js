// Read-only preflight. No POST/PUT/DELETE requests to Binance are implemented in v0.2.
import {createHmac} from 'node:crypto';
import {BASE,get} from './market.js';
const signedPaths=new Set(['/fapi/v3/account','/fapi/v1/income','/fapi/v1/commissionRate','/fapi/v1/leverageBracket','/fapi/v1/openOrders','/fapi/v1/openAlgoOrders']);
const n=(v)=>v===null||v===undefined||v===''?NaN:Number(v);
const finite=(...x)=>x.every(Number.isFinite);
const utcStart=t=>{const d=new Date(t);d.setUTCHours(0,0,0,0);return d.getTime()};
const cleanNum=x=>Number.isFinite(x)?Number(x.toPrecision(12)):null;
const display=x=>typeof x==='number'?cleanNum(x):x;
export const RISK_DEFAULTS={leverage:1,notional:10,dailyLossPct:10,maxTradeLossPct:1,minRewardRisk:1.5,maxSpreadPct:.2,autoPreview:false,halt:true};
export function validateSettings(s){
 const x={leverage:n(s.leverage),notional:n(s.notional),dailyLossPct:n(s.dailyLossPct),maxTradeLossPct:n(s.maxTradeLossPct??1),minRewardRisk:n(s.minRewardRisk??1.5),maxSpreadPct:n(s.maxSpreadPct??.2)};
 if(![1,2,3,5,10].includes(x.leverage)||!finite(x.notional,x.dailyLossPct,x.maxTradeLossPct,x.minRewardRisk,x.maxSpreadPct)||x.notional<1||x.notional>100000||x.dailyLossPct<.1||x.dailyLossPct>10||x.maxTradeLossPct<.1||x.maxTradeLossPct>2||x.maxTradeLossPct>x.dailyLossPct||x.minRewardRisk<1||x.minRewardRisk>10||x.maxSpreadPct<.01||x.maxSpreadPct>.2)throw Error('Parametra të rrezikut jashtë kufijve.');
 return x;
}
let signedPause=0;
async function signedGet(endpoint,params={}){
 if(!signedPaths.has(endpoint))throw Error('Endpoint i palejuar');
 if(process.env.DISABLE_EXTERNAL_DATA==='true')throw Error('API e çaktivizuar në test');
 if(Date.now()<signedPause)throw Error('Binance rate limit: prit');
 const key=process.env.BINANCE_API_KEY,secret=process.env.BINANCE_API_SECRET;
 if(!key||!secret)throw Error('API private e pakonfiguruar');
 const t=await get('/fapi/v1/time',{},1000),timestamp=n(t.serverTime);
 if(!Number.isFinite(timestamp))throw Error('Koha e Binance mungon');
 const q=new URLSearchParams({...params,timestamp:String(timestamp),recvWindow:'5000'}).toString();
 const signature=createHmac('sha256',secret).update(q).digest('hex');
 // Deliberately never expose the signed URL, key, secret or raw API body.
 let response;
 try{response=await fetch(BASE+endpoint+'?'+q+'&signature='+signature,{method:'GET',signal:AbortSignal.timeout(12000),headers:{'X-MBX-APIKEY':key}})}catch{throw Error('Binance private API: lidhja dështoi')}
 if(!response.ok){if([418,429].includes(response.status))signedPause=Date.now()+Math.max(60000,(n(response.headers.get('retry-after'))||0)*1000);throw Error('Binance private API HTTP '+response.status)}
 return response.json();
}
export function portfolioRisk(a,income,serverTime,settings){
 if(!Number.isFinite(serverTime)||!Array.isArray(a?.assets)||!Array.isArray(a?.positions)||!Array.isArray(income)||income.length>=1000)throw Error('Historiku ose llogaria nuk është i plotë');
 const usdt=a.assets.find(x=>x.asset==='USDT');
 const wallet=n(usdt?.walletBalance),available=n(usdt?.availableBalance),unrealized=n(usdt?.unrealizedProfit);
 if(!finite(wallet,available,unrealized)||wallet<=0||available<0)throw Error('Balanci USDT nuk është i vlefshëm');
 const positions=a.positions.filter(x=>n(x.positionAmt)!==0);
 if(a.positions.some(x=>!finite(n(x.positionAmt))))throw Error('Pozicione të paqarta');
 const rows=income.filter(x=>x.asset==='USDT');
 if(income.some(x=>x.asset!=='USDT'&&n(x.income)!==0))throw Error('Ka aktivitete në asete të tjera; risku USDT nuk mund të llogaritet me siguri');
 if(rows.some(x=>!finite(n(x.income),n(x.time))||n(x.time)<utcStart(serverTime)||n(x.time)>serverTime+5000))throw Error('Historiku i ditës nuk është i plotë');
 const netCash=rows.reduce((s,x)=>s+n(x.income),0);
 const pnlTypes=new Set(['REALIZED_PNL','FUNDING_FEE','COMMISSION','INSURANCE_CLEAR','DELIVERED_SETTELMENT']);
 const pnl=rows.filter(x=>pnlTypes.has(x.incomeType)).reduce((s,x)=>s+n(x.income),0);
 const unknownLoss=rows.filter(x=>!pnlTypes.has(x.incomeType)&&!['TRANSFER','WELCOME_BONUS','REFERRAL_KICKBACK','COMMISSION_REBATE','API_REBATE','INTERNAL_TRANSFER'].includes(x.incomeType)&&n(x.income)<0).reduce((s,x)=>s+n(x.income),0);
 // Approximate beginning-of-day wallet from all USDT cash flows.
 // Use the smaller of reconstructed and current wallet, no positive unrealized credit.
 const startWallet=wallet-netCash,base=Math.min(wallet,startWallet,available);
 if(!finite(base,pnl)||base<=0)throw Error('Kapitali bazë ditor nuk mund të verifikohet');
 const loss=Math.max(0,-(pnl+unknownLoss))+Math.max(0,-unrealized);
 const dailyLimit=base*settings.dailyLossPct/100,remaining=Math.max(0,dailyLimit-loss),tradeLimit=base*settings.maxTradeLossPct/100;
 return {day:new Date(serverTime).toISOString().slice(0,10),wallet,available,unrealized,estimatedStartWallet:startWallet,riskBase:base,dailyNetPnl:pnl,estimatedDailyLoss:loss,dailyLimit,remaining,tradeLimit,activePositions:positions.length,updatedAt:serverTime,complete:true};
}
export async function readRisk(settings){
 if(process.env.DISABLE_EXTERNAL_DATA==='true')throw Error('Burimi privat i çaktivizuar në test');
 const {serverTime}=await get('/fapi/v1/time',{},1000);
 const now=n(serverTime);
 if(!finite(now))throw Error('Koha e serverit Binance mungon');
 const [raw,income]=await Promise.all([signedGet('/fapi/v3/account'),signedGet('/fapi/v1/income',{startTime:utcStart(now),endTime:now,limit:1000})]);
 return portfolioRisk(raw,income,now,settings);
}
const filt=(s,t)=>s.filters?.find(f=>f.filterType===t);
const stepDecimals=s=>(String(s).split('.')[1]||'').replace(/0+$/,'').length;
function decimalStep(number,step,up=false){
 const st=n(step);
 if(!finite(number,st)||number<=0||st<=0)throw Error('Hapi i kontratës është i pavlefshëm');
 const scale=10**stepDecimals(step),units=Math.round(st*scale);
 if(!Number.isSafeInteger(units)||units<=0||!Number.isFinite(number*scale)||number*scale>Number.MAX_SAFE_INTEGER)throw Error('Precizioni i kontratës nuk mbështetet');
 const q=(number*scale)/units;
 const rounded=(up?Math.ceil(q-1e-9):Math.floor(q+1e-9))*units/scale;
 return Number(rounded.toFixed(stepDecimals(step)));
}
function block(base,reason,detail={}){return {...base,...detail,status:'BLOCKED',reason}}
export function validatePreviewInput(x){
 const symbol=String(x?.symbol||'').toUpperCase().trim(),side=String(x?.side||'').toUpperCase();
 const stopLoss=n(x?.stopLoss),takeProfit=n(x?.takeProfit);
 if(!/^[A-Z0-9]{2,30}USDT$/.test(symbol)||!['LONG','SHORT'].includes(side)||!finite(stopLoss,takeProfit)||stopLoss<=0||takeProfit<=0)throw Error('Vendos një çift USDT, drejtim LONG/SHORT dhe nivele pozitive SL/TP.');
 return {symbol,side,stopLoss,takeProfit};
}
export function calculatePreview({input,settings,contract,book,mark,fee,brackets,openOrders,algoOrders,risk,now}){
 const {symbol,side,stopLoss,takeProfit}=validatePreviewInput(input);
 const base={symbol,side,time:now,executionEnabled:false,kind:'PREVIEW',settings:{...settings},input:{stopLoss,takeProfit}};
 if(!contract||contract.symbol!==symbol||contract.status!=='TRADING'||contract.contractType!=='PERPETUAL'||contract.quoteAsset!=='USDT'||!Array.isArray(contract.orderTypes)||!contract.orderTypes.includes('MARKET'))return block(base,'Kontrata USDT-M perpetual nuk është e tregtueshme');
 const lot=filt(contract,'LOT_SIZE'),market=filt(contract,'MARKET_LOT_SIZE'),pf=filt(contract,'PRICE_FILTER'),min=filt(contract,'MIN_NOTIONAL')||filt(contract,'NOTIONAL');
 if(!lot||!market||!pf||!min)return block(base,'Filtrat e kontratës mungojnë');
 const bid=n(book?.bidPrice),ask=n(book?.askPrice),bidQty=n(book?.bidQty),askQty=n(book?.askQty),markPrice=n(mark?.markPrice),bookTime=n(book?.time),markTime=n(mark?.time);
 if(book?.symbol!==symbol||mark?.symbol!==symbol||!finite(bid,ask,bidQty,askQty,markPrice,bookTime,markTime,now)||bid<=0||ask<bid||markPrice<=0||bidQty<=0||askQty<=0||now-bookTime>20000||now-markTime>20000||bookTime>now+5000||markTime>now+5000)return block(base,'Çmimet mungojnë ose janë të vjetruara');
 const spreadPct=(ask-bid)/((ask+bid)/2)*100;
 if(spreadPct>settings.maxSpreadPct)return block(base,'Spread mbi kufirin',{spreadPct:cleanNum(spreadPct)});
 const long=side==='LONG',sign=long?1:-1,entry=long?ask:bid;
 const slip=.001; // fixed conservative scenario, not a guarantee
 const estimatedEntry=entry*(1+sign*slip);
 // Size on the greater of live entry, adverse entry and mark, never raise notional automatically.
 const quantityStep=n(market.stepSize)>0?market.stepSize:lot.stepSize;
 const quantity=decimalStep(settings.notional/Math.max(entry,estimatedEntry,markPrice),quantityStep);
 const required=[n(market.minQty),n(lot.minQty),n(market.maxQty),n(lot.maxQty),n(min.notional??min.minNotional)];
 if(!finite(...required)||required[0]<0||required[1]<0||required[2]<=0||required[3]<=0||required[4]<0)return block(base,'Kufijtë min/max mungojnë');
 const lotStep=n(lot.stepSize);
 if(!finite(lotStep)||lotStep<=0)return block(base,'LOT_SIZE i pavlefshëm');
 if(quantity*Math.max(entry,estimatedEntry,markPrice)>settings.notional*(1+1e-10)||!quantity||quantity<Math.max(required[0],required[1])||quantity>Math.min(required[2],required[3])||Math.abs(quantity/lotStep-Math.round(quantity/lotStep))>1e-6)return block(base,'Shuma nominale nuk plotëson kufirin e sasisë',{quantity,minimumQty:Math.max(required[0],required[1]),minimumNotional:required[4]});
 if(quantity*markPrice<required[4]||quantity*Math.min(estimatedEntry,entry)<required[4])return block(base,'Shuma nominale nën minimumin e Binance',{quantity,minimumNotional:required[4]});
 if(quantity>(long?askQty:bidQty))return block(base,'Likuiditet i pamjaftueshëm në çmimin e parë të librit');
 const minPrice=n(pf.minPrice),maxPrice=n(pf.maxPrice);
 if(!finite(minPrice,maxPrice)||minPrice<0||maxPrice<=0)return block(base,'PRICE_FILTER i pavlefshëm');
 const sl=decimalStep(stopLoss,pf.tickSize,!long),tp=decimalStep(takeProfit,pf.tickSize,!long);
 if(!finite(sl,tp)||sl<=0||tp<=0||sl<minPrice||tp<minPrice||sl>maxPrice||tp>maxPrice||sign*(estimatedEntry-sl)<=0||sign*(tp-estimatedEntry)<=0||sign*(markPrice-sl)<=0||sign*(tp-markPrice)<=0)return block(base,'SL/TP nuk përputhen me drejtimin ose çmimin live');
 const actualNotional=quantity*estimatedEntry,feeRate=n(fee?.takerCommissionRate);
 if(!finite(feeRate)||feeRate<0||feeRate>.02)return block(base,'Komisioni i llogarisë nuk u verifikua');
 const bracketObj=Array.isArray(brackets)?brackets.find(b=>b.symbol===symbol):brackets;
 const bracket=bracketObj?.brackets?.find(b=>finite(n(b.notionalFloor),n(b.notionalCap))&&actualNotional>=n(b.notionalFloor)&&actualNotional<n(b.notionalCap));
 if(!bracket||!finite(n(bracket.initialLeverage))||settings.leverage>n(bracket.initialLeverage))return block(base,'Leverage/Notional nuk lejohet nga bracket i llogarisë');
 const stopExit=sl*(1-sign*slip),targetExit=tp*(1-sign*slip);
 const stopFees=quantity*(estimatedEntry+stopExit)*feeRate,targetFees=quantity*(estimatedEntry+targetExit)*feeRate;
 const estimatedLoss=quantity*sign*(estimatedEntry-stopExit)+stopFees;
 const estimatedReward=quantity*sign*(targetExit-estimatedEntry)-targetFees;
 const rr=estimatedReward/estimatedLoss,margin=actualNotional/settings.leverage;
 const metrics=Object.fromEntries(Object.entries({entry,estimatedEntry,markPrice,quantity,sl,tp,actualNotional,estimatedLoss,estimatedReward,rr,margin,feeRate,stopFees,spreadPct,slippageScenarioPct:slip*100,minimumNotional:required[4]}).map(([k,v])=>[k,display(v)]));
 if(!risk?.complete||!finite(risk.remaining,risk.tradeLimit,risk.available,risk.activePositions,risk.updatedAt)||now-risk.updatedAt>30000||risk.updatedAt>now+5000||!Array.isArray(openOrders)||!Array.isArray(algoOrders))return block(base,'Të dhënat private të rrezikut mungojnë ose janë të vjetruara',{metrics});
 const details={metrics,risk};
 // First release restricts to flat portfolio, no active regular or conditional orders.
 if(risk.activePositions!==0||openOrders.length||algoOrders.length)return block(base,'Ka pozicione/urdhra ekzistues; në këtë fazë nuk lejohet ekspozim shtesë',details);
 if(margin+stopFees>risk.available)return block(base,'Marzhi i disponueshëm nuk mjafton',details);
 if(estimatedLoss<=0||estimatedReward<=0||rr<settings.minRewardRisk)return block(base,'Risk/Reward pas kostove nën pragun e konfiguruar',details);
 if(estimatedLoss>risk.tradeLimit)return block(base,'Humbja e vlerësuar tejkalon kufirin për një tregtim',details);
 if(estimatedLoss>risk.remaining)return block(base,'Humbja e vlerësuar tejkalon buxhetin ditor të mbetur',details);
 return {...base,...details,status:'CHECKS_PASSED',reason:'Kontrollet e parashikimit kaluan. Nuk është dërguar asnjë urdhër.'};
}
export async function preview(input,settings){
 input=validatePreviewInput(input);
 if(process.env.DISABLE_EXTERNAL_DATA==='true')return {symbol:input.symbol,side:input.side,time:Date.now(),kind:'PREVIEW',executionEnabled:false,status:'BLOCKED',reason:'Të dhënat e jashtme janë të çaktivizuara'};
 const {symbol}=input;
 try{
  const [info,book,mark,risk,fee,brackets,orders,algo,time]=await Promise.all([
   get('/fapi/v1/exchangeInfo',{},3600000),get('/fapi/v1/ticker/bookTicker',{symbol},0),get('/fapi/v1/premiumIndex',{symbol},0),readRisk(settings),
   signedGet('/fapi/v1/commissionRate',{symbol}),signedGet('/fapi/v1/leverageBracket',{symbol}),signedGet('/fapi/v1/openOrders'),signedGet('/fapi/v1/openAlgoOrders'),get('/fapi/v1/time',{},1000)
  ]);
  // Take a fresh exchange timestamp at completion instead of relying on the server's local clock.
  const now=n((await get('/fapi/v1/time',{},0)).serverTime);
  return calculatePreview({input,settings,contract:info.symbols?.find(c=>c.symbol===symbol),book,mark,risk,fee,brackets,openOrders:orders,algoOrders:algo,now:finite(now)?now:n(time.serverTime)});
 }catch(e){return {symbol,side:input.side,time:Date.now(),kind:'PREVIEW',executionEnabled:false,status:'BLOCKED',reason:e.message?.startsWith('Binance')||/^(API |Historiku|Balanci|Pozicione|Ka aktivitete|Kapitali|Koha|Burimi)/.test(e.message||'')?e.message:'Kontrolli i të dhënave dështoi'};}
}
