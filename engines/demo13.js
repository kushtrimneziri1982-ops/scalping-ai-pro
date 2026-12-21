// Binance USD-M DEMO only. No production order transport, no fallback host, no secret in browser.
import fs from 'node:fs';
import path from 'node:path';
import {createHmac,createHash,randomBytes} from 'node:crypto';
export const DEMO_BASE='https://demo-fapi.binance.com';
const M=60000,CAP=250,D=86400000,terminal=new Set(['FILLED','EXPIRED','CANCELED','REJECTED','EXPIRED_IN_MATCH']);
const symbols=['BTCUSDT','ETHUSDT'];
const allow=new Set(['GET /fapi/v1/time','GET /fapi/v1/exchangeInfo','GET /fapi/v1/ticker/bookTicker','GET /fapi/v1/premiumIndex','GET /fapi/v1/accountConfig','GET /fapi/v3/account','GET /fapi/v3/positionRisk','GET /fapi/v1/symbolConfig','GET /fapi/v1/openOrders','GET /fapi/v1/openAlgoOrders','GET /fapi/v1/order','GET /fapi/v1/income','POST /fapi/v1/order/test','POST /fapi/v1/order','POST /fapi/v1/algoOrder','DELETE /fapi/v1/algoOrder']);
const pub=new Set(['/fapi/v1/time','/fapi/v1/exchangeInfo','/fapi/v1/ticker/bookTicker','/fapi/v1/premiumIndex']);
const num=x=>(typeof x==='number'||typeof x==='string'&&x.trim()!=='')&&Number.isFinite(Number(x))?Number(x):NaN;
const pos=x=>Number.isFinite(num(x))&&num(x)>0;
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
const equal=(a,b)=>Math.abs(a-b)<=1e-9*Math.max(1,Math.abs(a),Math.abs(b));
const utcDay=t=>Math.floor(t/D)*D;
const safe=(e)=>String(e?.message||'Kontrolli Demo dështoi').slice(0,180);
export function createDemoTransport({key,secret,fetcher=fetch,clock=Date.now}){
 let offset=0,syncedAt=null,pauseUntil=0,syncWork=null;
 const configured=typeof key==='string'&&key.length>10&&typeof secret==='string'&&secret.length>10;
 async function raw(method,route,params,signed){
  assert(clock()>=pauseUntil,'Demo rate limit; në pritje');
  const q=new URLSearchParams(Object.entries(params).map(([k,v])=>[k,String(v)]));
  if(signed){q.set('timestamp',String(Math.round(clock()+offset)));q.set('recvWindow','5000');q.set('signature',createHmac('sha256',secret).update(q.toString()).digest('hex'))}
  const url=new URL(route,DEMO_BASE);assert(url.origin===DEMO_BASE,'Host jo Demo');
  if(method==='GET'||method==='DELETE')url.search=q.toString();
  let r;try{r=await fetcher(url.href,{method,redirect:'error',signal:AbortSignal.timeout(8000),headers:{...(signed?{'X-MBX-APIKEY':key}:{}),...(method==='POST'?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(method==='POST'?{body:q.toString()}:{})})}catch{throw Error('Lidhja Demo nuk u verifikua; mos përsërit urdhrin pa kontroll')}
  let data;try{data=await r.json()}catch{throw Error('Përgjigjja Demo nuk u verifikua')}
  if(!r.ok||num(data?.code)<0){
   if([418,429].includes(r.status))pauseUntil=clock()+Math.max(M,(num(r.headers?.get?.('retry-after'))||0)*1000);
   throw Error('Demo HTTP '+r.status+(Number.isInteger(num(data?.code))?' · code '+num(data.code):''));
  }
  return data;
 }
 async function request(method,route,params={}){
  assert(allow.has(method+' '+route),'Endpoint Demo i palejuar');assert(configured,'Çelësat Demo mungojnë');
  const signed=!pub.has(route);
  if(signed&&(syncedAt===null||clock()-syncedAt>M)){
   if(!syncWork)syncWork=(async()=>{const t=await raw('GET','/fapi/v1/time',{},false);assert(pos(t?.serverTime),'Koha Demo nuk u verifikua');offset=num(t.serverTime)-clock();syncedAt=clock()})().finally(()=>{syncWork=null});
   await syncWork;
  }
  return raw(method,route,params,signed);
 }
 return {request,configured};
}
export function validateDemoInput(x={}){
 const symbol=x.symbol,side=x.side,notional=num(x.notional),sl=num(x.stopLoss),tp=num(x.takeProfit);
 assert(symbols.includes(symbol)&&['LONG','SHORT'].includes(side),'Vetëm BTCUSDT / ETHUSDT dhe LONG / SHORT');
 assert(pos(sl)&&pos(tp)&&notional>=10&&notional<=CAP,'SL/TP dhe nominal 10–250 USDT Demo');
 return {symbol,side,notional,sl,tp};
}
const decimals=x=>{const s=String(x);return s.includes('e-')?Number(s.split('e-')[1]):(s.split('.')[1]||'').length};
function rounded(value,step,up=false){
 const s=num(step);assert(s>0&&Number.isFinite(value)&&value>0,'Filtra të pavlefshëm');
 const n=(up?Math.ceil(value/s-1e-9):Math.floor(value/s+1e-9))*s;
 return Number(n.toFixed(Math.min(12,decimals(step))));
}
function marketFilters(info,symbol){
 const s=info?.symbols?.find(x=>x.symbol===symbol);
 assert(s?.status==='TRADING'&&s.contractType==='PERPETUAL'&&s.quoteAsset==='USDT'&&s.marginAsset==='USDT','Kontrata Demo nuk u verifikua');
 const f=k=>s.filters?.find(x=>x.filterType===k),p=f('PRICE_FILTER'),lot=f('LOT_SIZE'),ml=f('MARKET_LOT_SIZE'),mn=f('MIN_NOTIONAL');
 assert(p&&lot&&ml&&mn&&[p.tickSize,p.minPrice,p.maxPrice,lot.stepSize,lot.minQty,lot.maxQty,ml.minQty,ml.maxQty,mn.notional].every(pos)&&num(ml.stepSize)>=0,'Filtrat Demo mungojnë');
 const step=num(lot.stepSize)>=num(ml.stepSize)?lot.stepSize:ml.stepSize;
 if(num(ml.stepSize)>0)assert(equal(num(step)/num(lot.stepSize),Math.round(num(step)/num(lot.stepSize)))&&equal(num(step)/num(ml.stepSize),Math.round(num(step)/num(ml.stepSize))),'Step i papajtueshëm');
 return {p,step,minQty:Math.max(num(lot.minQty),num(ml.minQty)),maxQty:Math.min(num(lot.maxQty),num(ml.maxQty)),minNotional:num(mn.notional)};
}
// The same UTC loss calculation is used by diagnostics and entry preflight.
export function demoDailyStats(wallet,income,now){
 assert(Number.isFinite(wallet)&&wallet>0,'Bilanci Demo nuk u verifikua');
 assert(Array.isArray(income)&&income.length<1000&&income.every(r=>r?.asset==='USDT'&&Number.isFinite(num(r.income))&&num(r.time)>=utcDay(now)&&num(r.time)<=now+5000),'Historia ditore Demo nuk u verifikua');
 const sums={REALIZED_PNL:0,COMMISSION:0,FUNDING_FEE:0};
 for(const r of income)if(Object.hasOwn(sums,r.incomeType))sums[r.incomeType]+=num(r.income);
 const pnl=sums.REALIZED_PNL+sums.COMMISSION+sums.FUNDING_FEE,dayBudget=Math.min(10,Math.max(0,(wallet-pnl)*.02));
 assert(Number.isFinite(pnl)&&Number.isFinite(dayBudget),'Historia ditore Demo nuk u verifikua');
 return {realizedPnl:sums.REALIZED_PNL,commission:sums.COMMISSION,funding:sums.FUNDING_FEE,net:pnl,limit:dayBudget,remaining:Math.max(0,dayBudget+Math.min(0,pnl)),blocked:!(dayBudget>0&&pnl>-dayBudget),records:income.length,dayStart:utcDay(now),resetAt:utcDay(now)+D};
}
// Owner-requested read-only account history, separate from the live daily guard.
export function summarizeDemoIncome(income,from,to){
 assert(Number.isSafeInteger(from)&&Number.isSafeInteger(to)&&from===utcDay(from)&&to>=from&&to-from<7*D,'Periudhë Demo e pavlefshme');
 assert(Array.isArray(income)&&income.length<=1000,'Përgjigjja e historikut Demo nuk u verifikua');
 const rows=[],seen=new Set();let invalid=0,duplicate=0;
 for(const r of income){
  const time=num(r?.time),amount=num(r?.income),asset=r?.asset,type=r?.incomeType,symbol=r?.symbol??'';
  if(!Number.isSafeInteger(time)||time<from||time>to||!Number.isFinite(amount)||typeof asset!=='string'||!/^[A-Z0-9]{1,20}$/.test(asset)||typeof type!=='string'||!/^[A-Z0-9_]{1,64}$/.test(type)||typeof symbol!=='string'||!/^[A-Z0-9_]{0,48}$/.test(symbol)){invalid++;continue}
  const id=r.tranId;if(typeof id==='string'&&/^\d{1,40}$/.test(id)||Number.isSafeInteger(id)){
   const key=type+':'+id;if(seen.has(key)){duplicate++;continue}seen.add(key);
  }
  // Deliberately omit private transaction/trade identifiers and unstructured info.
  rows.push({time,symbol,asset,type,amount});
 }
 rows.sort((a,b)=>b.time-a.time);
 const capped=income.length===1000,nonUsdt=rows.filter(r=>r.asset!=='USDT').length,complete=!capped&&!invalid&&!duplicate;
 const newTotals=()=>({realized:0,commission:0,funding:0,net:0,other:0,records:0,nonUsdt:0});
 const days=new Map(),bySymbol=new Map(),byAsset=new Map();
 for(let t=from;t<=to;t+=D)days.set(t,newTotals());
 for(const r of rows){
  const d=days.get(utcDay(r.time));d.records++;if(r.asset!=='USDT'){d.nonUsdt++}else{
   const field={REALIZED_PNL:'realized',COMMISSION:'commission',FUNDING_FEE:'funding'}[r.type]||'other';
   d[field]+=r.amount;
   if(field!=='other'){
    const k=r.symbol||'PA ÇIFT',t=bySymbol.get(k)||newTotals();t[field]+=r.amount;t.records++;bySymbol.set(k,t);
   }
  }
  const key=r.asset+':'+r.type,t=byAsset.get(key)||{asset:r.asset,type:r.type,amount:0,records:0};t.amount+=r.amount;t.records++;byAsset.set(key,t);
 }
 const finish=x=>({...x,net:x.realized+x.commission+x.funding});
 const dayList=[...days].map(([at,x])=>({day:new Date(at).toISOString().slice(0,10),...finish(x)}));
 const sum=newTotals();for(const d of dayList)for(const k of Object.keys(sum))sum[k]+=d[k];
 const validSums=[...dayList,finish(sum),...[...bySymbol.values()].map(finish)].every(x=>['realized','commission','funding','net','other'].every(k=>Number.isFinite(x[k])))&&[...byAsset.values()].every(x=>Number.isFinite(x.amount));
 const covered=complete&&validSums;
 return {from,to,limit:1000,received:income.length,validRows:rows.length,invalid,duplicate,capped,nonUsdt,complete:covered,scope:'DEMO_ACCOUNT',execution:false,totals:covered?finish(sum):null,days:covered?dayList:[],symbols:covered?[...bySymbol].map(([symbol,x])=>({symbol,...finish(x)})):[],types:covered?[...byAsset.values()]:[],rows};
}
function configuredLeverage(symbolConfig,symbol){
 const matches=Array.isArray(symbolConfig)?symbolConfig.filter(s=>s?.symbol===symbol):[];
 return matches.length===1&&Number.isInteger(num(matches[0].leverage))&&num(matches[0].leverage)>0?num(matches[0].leverage):null;
}
function quoteFields(book,mark,symbol,now){
 const bid=num(book?.bidPrice),ask=num(book?.askPrice),mp=num(mark?.markPrice),qt=num(book?.time),mt=num(mark?.time);
 const valid=book?.symbol===symbol&&mark?.symbol===symbol&&bid>0&&ask>=bid&&mp>0&&now-qt<=15000&&qt<=now+5000&&now-mt<=15000&&mt<=now+5000;
 const mid=(ask+bid)/2,spread=valid?(ask-bid)/mid:null;
 return {bid:pos(bid)?bid:null,ask:pos(ask)?ask:null,mark:pos(mp)?mp:null,quoteTime:Number.isFinite(qt)?qt:null,markTime:Number.isFinite(mt)?mt:null,spreadPct:spread===null?null:spread*100,fresh:valid,spreadOk:valid&&spread<=.002,markOk:valid&&Math.abs(mp-mid)/mid<=.003};
}
// Read-only aggregate: no test order, no entry, no changes to Binance settings.
export function summarizeDemoChecks(input,data,now,errors={}){
 const {symbol,notional}=input,{info,book,mark,account,configuration,positions,orders,algos,symbolConfig,income}=data;
 const asset=Array.isArray(account?.assets)?account.assets.find(a=>a?.asset==='USDT'):null,wallet=num(asset?.walletBalance),available=num(asset?.availableBalance);
 const leverage=configuredLeverage(symbolConfig,symbol),quote=quoteFields(book,mark,symbol,now),checks=[];
 const add=(id,label,passed,detail)=>checks.push({id,label,status:passed===true?'PASS':passed===false?'BLOCKED':'UNKNOWN',detail});
 let daily=null,filters=null;
 try{daily=demoDailyStats(wallet,income,now)}catch{}
 try{const f=marketFilters(info,symbol);filters={minNotional:f.minNotional,minQty:f.minQty,maxQty:f.maxQty,stepSize:num(f.step),tickSize:num(f.p.tickSize)}}catch{}
 const knownConfig=typeof configuration?.canTrade==='boolean'&&typeof configuration?.dualSidePosition==='boolean'&&typeof configuration?.multiAssetsMargin==='boolean';
 add('configuration','One-way / Single-asset / leje',knownConfig?configuration.canTrade===true&&!configuration.dualSidePosition&&!configuration.multiAssetsMargin:null,knownConfig?'Kontrolluar në Binance Demo':'Nuk u verifikua');
 add('leverage','Leverage '+symbol,leverage===null?null:leverage===1,leverage===null?'Nuk u verifikua':leverage+'x · kërkohet 1x');
 const knownExposure=Array.isArray(positions)&&positions.every(p=>Number.isFinite(num(p?.positionAmt))&&typeof p?.symbol==='string')&&Array.isArray(orders)&&Array.isArray(algos);
 add('exposure','Pa pozicione / urdhra',knownExposure?positions.every(p=>num(p.positionAmt)===0)&&orders.length===0&&algos.length===0:null,knownExposure?positions.filter(p=>num(p.positionAmt)!==0).length+' pozicione · '+(orders.length+algos.length)+' urdhra':'Nuk u verifikua');
 add('funds','Bilanci i disponueshëm',Number.isFinite(wallet)&&Number.isFinite(available)?wallet>0&&available>=notional*1.01:null,Number.isFinite(available)?available.toFixed(4)+' USDT':'Nuk u verifikua');
 add('daily','Kufiri ditor UTC',daily?!daily.blocked:null,daily?'Neto '+daily.net.toFixed(4)+' · kufiri '+daily.limit.toFixed(4)+' USDT':'Historia ditore nuk u verifikua');
 add('quote','Çmimi dhe spread',quote.fresh?quote.spreadOk&&quote.markOk:null,quote.fresh?'Spread '+quote.spreadPct.toFixed(4)+'%':'Kuota mungon ose është e vjetër');
 add('filters','Filtrat e kontratës',filters?true:null,filters?'Minimumi nominal '+filters.minNotional+' USDT':'Nuk u verifikuan');
 return {symbol,notional,at:now,resetAt:utcDay(now)+D,leverage,quote,filters,wallet:Number.isFinite(wallet)?wallet:null,available:Number.isFinite(available)?available:null,daily,checks,errors,passed:checks.every(c=>c.status==='PASS')&&Object.keys(errors).length===0};
}
export function buildDemoPlan(input,{info,book,mark,account,configuration,positions,orders,algos,symbolConfig,income},now){
 const x=input,sign=x.side==='LONG'?1:-1,f=marketFilters(info,x.symbol);
 assert(configuration?.canTrade===true&&configuration.dualSidePosition===false&&configuration.multiAssetsMargin===false,'Demo duhet One-way dhe Single-asset; leje tregtimi');
 const leverage=configuredLeverage(symbolConfig,x.symbol);
 assert(leverage===1,leverage===null?'Leverage Demo nuk u verifikua për '+x.symbol:'Leverage '+x.symbol+': '+leverage+'x; vendos 1x në Binance Demo');
 assert(Array.isArray(positions)&&positions.every(p=>num(p.positionAmt)===0)&&Array.isArray(orders)&&orders.length===0&&Array.isArray(algos)&&algos.length===0,'Llogaria e dedikuar Demo duhet të jetë pa pozicione dhe urdhra');
 const asset=Array.isArray(account?.assets)?account.assets.find(a=>a?.asset==='USDT'):null,wallet=num(asset?.walletBalance),available=num(asset?.availableBalance);
 assert(wallet>0&&available>=x.notional*1.01,'Bilanci i disponueshëm Demo nuk mjafton');
 const day=demoDailyStats(wallet,income,now),pnl=day.net,dayBudget=day.limit;
 assert(!day.blocked,'Kufiri paraprak ditor Demo: neto '+pnl.toFixed(4)+' / kufi '+dayBudget.toFixed(4)+' USDT');
 const q=quoteFields(book,mark,x.symbol,now),bid=q.bid,ask=q.ask,mp=q.mark;
 assert(q.fresh&&q.spreadOk,'Çmimi / spread Demo i pavlefshëm ose i vjetër');
 assert(q.markOk,'Mark dhe kontrata Demo nuk përputhen');
 const mid=(ask+bid)/2;
 // Bounded IOC: at most 0.15% adverse limit from best quote; no market entry.
 const limit=rounded(sign===1?ask*1.0015:bid*.9985,f.p.tickSize,sign===-1);
 const sl=rounded(x.sl,f.p.tickSize,sign===1),tp=rounded(x.tp,f.p.tickSize,sign===-1);
 assert([limit,sl,tp].every(v=>v>=num(f.p.minPrice)&&v<=num(f.p.maxPrice)&&v>0)&&sign*(limit-sl)>0&&sign*(tp-limit)>0&&sign*(mp-sl)>0&&sign*(tp-mp)>0,'SL/TP jo të vlefshme për çmimin Demo');
 const capPrice=Math.max(ask*1.005,limit),qty=rounded(x.notional/capPrice,f.step);
 assert(qty>=f.minQty&&qty<=f.maxQty&&qty*Math.min(mp,limit)>=f.minNotional,'Nominali nuk plotëson minimumin e kontratës Demo; nuk rritet automatikisht');
 const potentialLoss=qty*(Math.abs(limit-sl)+.004*Math.max(limit,sl)),potentialReward=qty*(Math.abs(tp-limit)-.004*Math.max(tp,limit));
 assert(potentialLoss>0&&potentialLoss<=Math.min(2,wallet*.01,dayBudget+Math.min(0,pnl))&&potentialReward>=potentialLoss,'Risk / shpërblim ose buxhet Demo i papranueshëm');
 if(x.reference!==undefined)assert(pos(x.reference)&&Math.abs(mid-x.reference)/x.reference<=.003,'Çmimi Demo dallon nga sinjali LIVE');
 return {symbol:x.symbol,side:x.side,quantity:String(qty),limit:String(limit),stopLoss:String(sl),takeProfit:String(tp),estimatedLoss:potentialLoss,estimatedReward:potentialReward,estimatedNotional:qty*limit,notional:x.notional,markPrice:mp,available,wallet,dayPnl:pnl,dayBudget,checkedAt:now};
}
const empty=()=>({version:1,credentialTag:null,active:null,journal:[],attempts:[],seen:[]});
function validState(s){
 const id=x=>typeof x==='string'&&/^d13-[a-f0-9]{20}$/.test(x);
 return s?.version===1&&(s.credentialTag===null||/^[a-f0-9]{32}$/.test(s.credentialTag))&&Array.isArray(s.journal)&&s.journal.length<=300&&Array.isArray(s.attempts)&&s.attempts.length<=500&&s.attempts.every(Number.isFinite)&&Array.isArray(s.seen)&&s.seen.length<=500&&s.seen.every(x=>typeof x==='string')&&(s.active===null||id(s.active.id)&&symbols.includes(s.active.symbol)&&['LONG','SHORT'].includes(s.active.side)&&Number.isFinite(s.active.at)&&pos(s.active.quantity)&&pos(s.active.stopLoss)&&pos(s.active.takeProfit)&&['ENTRY_PENDING','PROTECTING','PROTECTED','ATTENTION','CLOSING'].includes(s.active.phase)&&(!s.active.closeId||typeof s.active.closeId==='string'&&s.active.closeId.startsWith(s.active.id+'-c')));
}
export function createDemo13({dataDir,clock=Date.now,env=process.env,source=()=>null,transport}){
 const key=env.DEMO_API_KEY,secret=env.DEMO_API_SECRET,external=env.DISABLE_EXTERNAL_DATA!=='true',writeEnabled=env.DEMO_TRADING_ENABLED==='true';
 const distinct=!!key&&!!secret&&key!==env.BINANCE_API_KEY&&secret!==env.BINANCE_API_SECRET;
 const client=transport??createDemoTransport({key,secret,clock});
 const configured=distinct&&client.configured,tag=configured?createHash('sha256').update(key).digest('hex').slice(0,32):null;
 const file=path.join(dataDir,'demo13.json');let state=empty(),storageError=null,busy=false,arm=null,lastTest=null,lastCheck=null,lastDiagnostic=null,lastTestError=null,lastHistoryRequest=null,recovery=null,needsRecovery=false,notice=null,lastPoll=0,generation=0;
 try{if(fs.existsSync(file)){const s=JSON.parse(fs.readFileSync(file,'utf8'));assert(validState(s),'Schema');state=s;needsRecovery=!!state.active}}catch{storageError='Arkivi Demo nuk lexohet; nuk mbishkruhet'}
 const matches=()=>!state.credentialTag||state.credentialTag===tag;
 const ready=()=>configured&&external&&!storageError&&matches();
 const req=(m,r,p={})=>client.request(m,r,p);
 function save(next){if(storageError)throw Error(storageError);try{fs.writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600,flush:true});fs.renameSync(file+'.tmp',file);state=next}catch{storageError='Ruajtja Demo dështoi; kontrollo Binance Demo manualisht';arm=null;throw Error(storageError)}}
 function event(text,changes={}){save({...state,...changes,journal:[...state.journal,{at:clock(),text}].slice(-300)})}
 const today=()=>state.attempts.filter(t=>t>=utcDay(clock())).length;
 function disarm(){arm=null;generation++;return view()}
 function view(){return {version:'0.18.0',mode:'DEMO_ONLY',endpoint:DEMO_BASE,configured,external,writeEnabled,ready:ready(),storageError,keyMismatch:!matches(),busy,arm:arm&&arm.expiresAt>clock()?arm:null,lastTest,lastTestError,lastCheck,lastDiagnostic,recovery,notice,dailyAttempts:today(),maxDailyAttempts:3,active:state.active,journal:state.journal.slice(-30).reverse(),execution:false,liveExecution:false}}
 async function exclusive(fn){assert(!busy,'Një kontroll Demo është duke punuar');assert(ready(),'Konfigurimi Demo mungon, është i bllokuar ose çelësi ka ndryshuar');busy=true;try{return await fn()}catch(e){notice=safe(e);throw Error(notice)}finally{busy=false}}
 async function exposure(){
  const [positions,orders,algos]=await Promise.all([req('GET','/fapi/v3/positionRisk'),req('GET','/fapi/v1/openOrders'),req('GET','/fapi/v1/openAlgoOrders')]);
  assert([positions,orders,algos].every(Array.isArray)&&positions.every(p=>Number.isFinite(num(p.positionAmt))&&typeof p.symbol==='string'),'Gjendja Demo nuk u verifikua');
  return {positions:positions.filter(p=>num(p.positionAmt)!==0),orders,algos};
 }
 async function inspect(){return exclusive(async()=>{
  const [a,e,c]=await Promise.all([req('GET','/fapi/v3/account'),exposure(),req('GET','/fapi/v1/accountConfig')]);
  const u=a?.assets?.find(x=>x.asset==='USDT');assert(u&&Number.isFinite(num(u.walletBalance))&&Number.isFinite(num(u.availableBalance)),'Bilanci Demo nuk u verifikua');
  lastCheck={at:clock(),wallet:num(u.walletBalance),available:num(u.availableBalance),canTrade:c.canTrade===true,oneWay:c.dualSidePosition===false,singleAsset:c.multiAssetsMargin===false,positions:e.positions.map(p=>({symbol:p.symbol,amount:p.positionAmt,side:p.positionSide})),orders:e.orders.length,algos:e.algos.length};notice=null;return view()
 })}
 async function collect(input){
  const names=['info','book','mark','account','configuration','exposure','symbolConfig','income'],dayStart=utcDay(clock());
  const results=await Promise.allSettled([req('GET','/fapi/v1/exchangeInfo'),req('GET','/fapi/v1/ticker/bookTicker',{symbol:input.symbol}),req('GET','/fapi/v1/premiumIndex',{symbol:input.symbol}),req('GET','/fapi/v3/account'),req('GET','/fapi/v1/accountConfig'),exposure(),req('GET','/fapi/v1/symbolConfig',{symbol:input.symbol}),req('GET','/fapi/v1/income',{startTime:dayStart,limit:1000})]);
  const data={},errors={};
  results.forEach((r,i)=>{if(r.status==='fulfilled'){if(names[i]==='exposure')Object.assign(data,r.value);else data[names[i]]=r.value}else errors[names[i]]=safe(r.reason)});
  if(utcDay(clock())!==dayStart){delete data.income;errors.income='Dita UTC ndryshoi gjatë kontrollit; përsërit diagnostikën'}
  lastDiagnostic=summarizeDemoChecks(input,data,clock(),errors);
  return {data,errors};
 }
 async function diagnose(input){return exclusive(async()=>{
  lastDiagnostic=null;
  const symbol=input?.symbol,notional=num(input?.notional);
  assert(symbols.includes(symbol)&&notional>=10&&notional<=CAP,'Zgjidh BTC/ETH dhe nominalin virtual 10–250 USDT');
  await collect({symbol,notional});
  notice=lastDiagnostic.passed?'Kontrollet bazë Demo kaluan; nuk është dërguar asnjë urdhër.':'Diagnostika Demo ka kontrolle të bllokuara ose të paverifikuara.';
  return view();
 })}
 async function incomeHistory(input){return exclusive(async()=>{
  const days=num(input?.days);assert([1,3,7].includes(days),'Zgjidh 1, 3 ose 7 ditë UTC');
  assert(!state.active&&(!arm||arm.expiresAt<=clock()),'Përfundo rastin Demo dhe çaktivizo hyrjet para historikut');
  const to=clock(),from=utcDay(to)-(days-1)*D;
  assert(lastHistoryRequest===null||to-lastHistoryRequest>=15000,'Prit 15 sekonda para historikut tjetër');
  lastHistoryRequest=to;
  const income=await req('GET','/fapi/v1/income',{startTime:from,endTime:to,limit:1000});
  return {...summarizeDemoIncome(income,from,to),daysRequested:days,checkedAt:clock()};
 })}
 async function plan(input){
  const {data,errors}=await collect(input);
  assert(Object.keys(errors).length===0,'Kontroll Demo i paplotë: '+Object.keys(errors).join(', '));
  return buildDemoPlan(input,data,clock());
 }
 const payload=(p,id)=>({symbol:p.symbol,side:p.side==='LONG'?'BUY':'SELL',positionSide:'BOTH',type:'LIMIT',timeInForce:'IOC',quantity:p.quantity,price:p.limit,newClientOrderId:id,newOrderRespType:'RESULT'});
 async function testOrder(input){return exclusive(async()=>{
  assert(!state.active&&(!arm||arm.expiresAt<=clock()),'Ka rast Demo të hapur ose aktivizim; çaktivizo hyrjet');
  lastTest=null;lastTestError=null;lastDiagnostic=null;
  try{const p=await plan(validateDemoInput(input));await req('POST','/fapi/v1/order/test',payload(p,'d13-test-'+randomBytes(8).toString('hex')));lastTest={at:clock(),plan:p,status:'ACCEPTED_NO_FILL'};notice='Testi u pranua. Nuk është hapur pozicion.';return view()}
  catch(e){lastTestError={at:clock(),message:safe(e)};throw e}
 })}
 function armMode(x){
  assert(!busy&&ready()&&writeEnabled&&!state.active&&(!arm||arm.expiresAt<=clock())&&today()<3,'Demo nuk mund të armatoset: konfigurimi, gjendja ose kufiri ditor');
  assert(lastTest&&clock()-lastTest.at<=15*M&&utcDay(lastTest.at)===utcDay(clock()),'Kryej së pari testin pa pozicion në Demo');
  assert(x?.confirm==='ARM DEMO'&&['MANUAL','AUTO'].includes(x.mode),'Konfirmo vetëm Demo');
  const notional=num(x.notional);assert(notional===lastTest.plan.notional,'Nominali duhet të jetë i njëjtë me testin e pranuar');
  arm={mode:x.mode,notional,symbol:lastTest.plan.symbol,startedAt:clock(),expiresAt:clock()+15*M};generation++;return view();
 }
 const ownAlgo=(a,r)=>a?.symbol===r.symbol&&[r.id+'-sl',r.id+'-tp'].includes(a.clientAlgoId);
 async function entryOrder(r){const o=await req('GET','/fapi/v1/order',{symbol:r.symbol,origClientOrderId:r.id});assert(o?.clientOrderId===r.id&&o.symbol===r.symbol&&terminal.has(o.status)&&o.side===(r.side==='LONG'?'BUY':'SELL')&&num(o.executedQty)>=0&&num(o.executedQty)<=num(r.quantity)+1e-9,'Urdhri hyrës nuk është përfundimtar ose nuk u verifikua');return o}
 function ownPosition(r,o,e){
  assert(!e.orders.length&&e.algos.every(a=>ownAlgo(a,r)),'Urdhra të tjerë në Demo; kontroll manual');
  if(!e.positions.length)return null;
  const p=e.positions[0],amt=num(p.positionAmt),sign=r.side==='LONG'?1:-1;
  assert(e.positions.length===1&&p.symbol===r.symbol&&p.positionSide==='BOTH'&&amt*sign>0&&Math.abs(amt)<=num(o.executedQty)+1e-9&&num(o.executedQty)<=num(r.quantity)+1e-9,'Pozicioni nuk përputhet me rastin Demo; mos dërgo urdhra');
  return p;
 }
 function phase(r,phase,text,more={}){const next={...r,...more,phase};event(text,{active:next});return next}
 async function cleanFlat(r,allowCancel=writeEnabled){
  const e=await exposure();assert(!e.positions.length&&!e.orders.length&&e.algos.every(a=>ownAlgo(a,r)),'Nuk u verifikua gjendja flat ose ka urdhra të tjerë');
  assert(allowCancel||!e.algos.length,'Ka urdhra mbrojtës të mbetur; verifiko në Binance Demo');
  for(const a of e.algos)await req('DELETE','/fapi/v1/algoOrder',{clientAlgoId:a.clientAlgoId});
  const done=await exposure();assert(!done.positions.length&&!done.orders.length&&!done.algos.length,'Pastrimi Demo nuk u verifikua');
  event('Rasti Demo përfundoi; flat verifikuar.',{active:null});needsRecovery=false;recovery={at:clock(),status:'FLAT',detail:'Pa pozicione dhe pa urdhra të verifikuar'};notice='Flat; pa urdhra të hapur';
 }
 async function verifiedClose(r){
  const c=await req('GET','/fapi/v1/order',{symbol:r.symbol,origClientOrderId:r.closeId});
  assert(c?.clientOrderId===r.closeId&&c.symbol===r.symbol&&c.side===(r.side==='LONG'?'SELL':'BUY')&&c.reduceOnly===true&&terminal.has(c.status)&&num(c.executedQty)>=0&&num(c.executedQty)<=num(r.quantity)+1e-9,'Mbyllja ende e paqartë; kontrollo manualisht');
  return c;
 }
 async function closeKnown(r,o,p){
  assert(writeEnabled,'DEMO_TRADING_ENABLED duhet true për mbyllje');
  if(r.closeId)await verifiedClose(r);
  const id=r.id+'-c'+randomBytes(3).toString('hex');
  r=phase(r,'CLOSING','Mbyllje Demo reduceOnly në pritje',{closeId:id});
  await req('POST','/fapi/v1/order',{symbol:r.symbol,side:r.side==='LONG'?'SELL':'BUY',positionSide:'BOTH',type:'MARKET',reduceOnly:'true',quantity:String(Math.abs(num(p.positionAmt))),newClientOrderId:id,newOrderRespType:'RESULT'});
  await verifiedClose(r);
  await cleanFlat(r);
 }
 function attention(r,e){
  arm=null;notice='KONTROLL DEMO: '+safe(e)+'. Kontrollo pozicionet/urdhrat në Binance Demo.';
  recovery={at:clock(),status:'ATTENTION',detail:notice};needsRecovery=true;
  if(state.active&&(state.active.phase!=='ATTENTION'||state.journal.at(-1)?.text!==notice))try{phase(state.active,'ATTENTION',notice)}catch{}
 }
 function protectionVerified(r,e){
  const side=r.side==='LONG'?'SELL':'BUY';
  return [[r.id+'-sl','STOP_MARKET',r.stopLoss],[r.id+'-tp','TAKE_PROFIT_MARKET',r.takeProfit]].every(([id,kind,trigger])=>e.algos.some(a=>a.clientAlgoId===id&&a.symbol===r.symbol&&a.orderType===kind&&a.algoStatus==='NEW'&&a.side===side&&a.positionSide==='BOTH'&&a.closePosition===true&&a.workingType==='MARK_PRICE'&&equal(num(a.triggerPrice),num(trigger))));
 }
 async function submit(input,mode,signalKey){
  assert(!busy&&ready()&&arm&&arm.mode===mode&&arm.expiresAt>clock()&&writeEnabled&&!state.active&&today()<3,'Demo OFF ose kufiri i arritur');
  const auth=arm,g=generation;arm=null; // one shot, consumed even if checks reject
  return exclusive(async()=>{
   const x={...validateDemoInput({...input,notional:auth.notional}),...(input.reference!==undefined?{reference:input.reference}:{})};
   assert(x.symbol===auth.symbol,'Çifti duhet të jetë ai i testit të pranuar');
   const p=await plan(x);
   assert(g===generation&&clock()<auth.expiresAt,'Aktivizimi Demo u anulua ose skadoi');
   const id='d13-'+randomBytes(10).toString('hex');
   await req('POST','/fapi/v1/order/test',payload(p,id+'-t'));
   assert(g===generation&&clock()<auth.expiresAt&&clock()-p.checkedAt<15000&&utcDay(p.checkedAt)===utcDay(clock())&&today()<3,'Kontrolli Demo skadoi; riarmatos');
   let r={id,symbol:p.symbol,side:p.side,quantity:p.quantity,stopLoss:p.stopLoss,takeProfit:p.takeProfit,at:clock(),phase:'ENTRY_PENDING',source:mode};
   event('Rezervim i tentativës Demo '+id,{credentialTag:tag,active:r,attempts:[...state.attempts.filter(t=>t>=utcDay(clock())-D),clock()],seen:signalKey?[...state.seen,signalKey].slice(-500):state.seen});
   try{
    await req('POST','/fapi/v1/order',payload(p,id)); // never retry an ambiguous POST
    const o=await entryOrder(r),e=await exposure(),position=ownPosition(r,o,e);
    if(!position){await cleanFlat(r);return view()}
    r=phase(r,'PROTECTING','Hyrja Demo e verifikuar; duke vendosur SL/TP',{filledQty:String(Math.abs(num(position.positionAmt)))});
    const closing=r.side==='LONG'?'SELL':'BUY';
    const entry=num(position.entryPrice);assert(entry>0&&(r.side==='LONG'?num(r.stopLoss)<entry&&num(r.takeProfit)>entry:num(r.stopLoss)>entry&&num(r.takeProfit)<entry),'Nivelet pas fill nuk vlejnë');
    for(const [kind,trigger,suffix] of [['STOP_MARKET',r.stopLoss,'sl'],['TAKE_PROFIT_MARKET',r.takeProfit,'tp']]){
     await req('POST','/fapi/v1/algoOrder',{algoType:'CONDITIONAL',symbol:r.symbol,side:closing,positionSide:'BOTH',type:kind,triggerPrice:trigger,workingType:'MARK_PRICE',closePosition:'true',clientAlgoId:r.id+'-'+suffix});
    }
    const after=await exposure(),remain=ownPosition(r,o,after);
    if(!remain){await cleanFlat(r);return view()}
    assert(protectionVerified(r,after),'SL/TP Demo nuk u verifikuan');
    phase(r,'PROTECTED','Pozicion Demo me SL/TP të verifikuar',{filledQty:String(Math.abs(num(remain.positionAmt)))});needsRecovery=false;recovery={at:clock(),status:'PROTECTED',detail:'SL/TP u verifikuan'};notice=null;
   }catch(e){
    attention(r,e);
    // If the entry is verifiably terminal and exposure matches, attempt one reduce-only close.
    // No retry on an ambiguous close or if an external position/order is present.
    if(!state.active?.closeId)try{const o=await entryOrder(r),e=await exposure(),p=ownPosition(r,o,e);if(p)await closeKnown(state.active,o,p);else await cleanFlat(r)}catch(err){attention(r,err)}
   }
   return view()
  })
 }
 // Recovery of an interrupted/ambiguous case never sends exchange writes.
 async function observeRecovery(){return exclusive(async()=>{
  const r=state.active;if(!r)return view();
  try{
   const o=await entryOrder(r);if(r.closeId)await verifiedClose(r);
   const e=await exposure(),p=ownPosition(r,o,e);
   if(!p){
    if(e.algos.length){attention(r,Error('Flat, por ka SL/TP të mbetura; verifiko manualisht'));return view()}
    await cleanFlat(r,false);return view();
   }
   if(protectionVerified(r,e)&&!r.closeId&&r.phase==='PROTECTED'){
    needsRecovery=false;recovery={at:clock(),status:'PROTECTED',detail:'Rikuperim vetëm lexim: pozicioni dhe SL/TP u verifikuan'};notice=null;
   }else{
    attention(r,Error(r.closeId?'Pozicion pas tentativës së mbylljes; kërkohet kontroll manual':protectionVerified(r,e)?'SL/TP janë të pranishme; kërkohet verifikim nga pronari':'SL/TP mungojnë ose nuk u verifikuan'));
   }
  }catch(e){attention(r,e)}
  return view();
 })}
 async function reconcile(close=false){return exclusive(async()=>{
  arm=null;const r=state.active;if(!r)return view();
  try{
   const o=await entryOrder(r);if(r.closeId)await verifiedClose(r);
   const e=await exposure(),p=ownPosition(r,o,e);
   if(!p){await cleanFlat(r,writeEnabled);return view()}
   if(close)await closeKnown(r,o,p);
   else if(!r.closeId&&protectionVerified(r,e)){
    if(r.phase!=='PROTECTED')phase(r,'PROTECTED','SL/TP Demo u verifikuan',{filledQty:String(Math.abs(num(p.positionAmt)))});
    needsRecovery=false;recovery={at:clock(),status:'PROTECTED',detail:'Pozicioni dhe SL/TP u verifikuan'};notice=null;
   }
   else attention(r,Error('Mbrojtjet ose mbyllja nuk u verifikuan; kontrollo në Binance Demo'));
  }catch(e){attention(r,e)}
  return view()
 })}
 async function tick(){
  if(!ready()||busy)return;
  const now=clock();if(arm&&arm.expiresAt<=now)arm=null;
  if(state.active){
   if(now-lastPoll>=M){
    lastPoll=now;
    if(needsRecovery||!writeEnabled||state.active.phase!=='PROTECTED')await observeRecovery().catch(()=>{});
    else await reconcile(now-state.active.at>=60*M).catch(()=>{});
   }
   return
  }
  if(!arm||arm.mode!=='AUTO')return;
  const s=source();if(s?.status!=='LIVE_DATA'||!Number.isFinite(s.updatedAt)||s.updatedAt>now||now-s.updatedAt>120000)return;
  const c=s.signals?.find(x=>x.symbol===arm.symbol&&['LONG','SHORT'].includes(x.signal)&&Number.isFinite(x.time)&&x.time>=arm.startedAt&&now-x.time<=60000&&x.time<=now&&Math.sign(x.score)===(x.signal==='LONG'?1:-1)&&Math.abs(x.score)>=70&&pos(x.levels?.entry)&&pos(x.levels?.sl)&&pos(x.levels?.tp2)&&Number.isFinite(x.frames?.['5m']?.t)&&!state.seen.includes(x.symbol+':'+x.frames['5m'].t));
  if(c)await submit({symbol:c.symbol,side:c.signal,stopLoss:c.levels.sl,takeProfit:c.levels.tp2,reference:c.levels.entry},'AUTO',c.symbol+':'+c.frames['5m'].t).catch(()=>{});
 }
 return {view,inspect,diagnose,incomeHistory,testOrder,armMode,disarm,manual:input=>submit(input,'MANUAL'),reconcile,tick,report:()=>({...view(),journal:state.journal})};
}
