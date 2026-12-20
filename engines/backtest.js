// Historical simulation only. No private API, account balance, or order endpoint.
import {get} from './market.js';
import {normalize,frame} from './analysis.js';
import {setImmediate as yieldNow} from 'node:timers/promises';
const M=60000,H=60*M,D=24*H,WARM=230*H;
export const STRATEGIES=[
 {id:'smc',name:'Smart Money + Trend',sl:1.5,tp:3},
 {id:'breakout',name:'Breakout + Volum',sl:1.5,tp:3},
 {id:'reversion',name:'Mean Reversion',sl:1.25,tp:2.5}
];
export function validateBacktest(x={}){
 const symbol=String(x.symbol??'DOGEUSDT').trim().toUpperCase();
 if(!/^[A-Z0-9]{2,24}USDT$/.test(symbol))throw Error('Çifti Futures nuk është i vlefshëm');
 const out={symbol,days:Number(x.days??7),capital:Number(x.capital??100),notional:Number(x.notional??10),feePct:Number(x.feePct??.05),slippagePct:Number(x.slippagePct??.1)};
 if(![7,14,30].includes(out.days)||!Number.isFinite(out.capital)||out.capital<10||out.capital>100000||!Number.isFinite(out.notional)||out.notional<1||out.notional>out.capital||!Number.isFinite(out.feePct)||out.feePct<0||out.feePct>.2||!Number.isFinite(out.slippagePct)||out.slippagePct<0||out.slippagePct>1)throw Error('Kontrollo periudhën, kapitalin, shumën dhe kostot');
 return out;
}
export function contractRules(info,symbol){
 const s=info?.symbols?.find(x=>x.symbol===symbol&&x.status==='TRADING'&&x.contractType==='PERPETUAL'&&x.quoteAsset==='USDT');
 if(!s)throw Error('Kontrata USD-M perpetual nuk u gjet');
 const lot=s.filters?.find(f=>f.filterType==='MARKET_LOT_SIZE'),price=s.filters?.find(f=>f.filterType==='PRICE_FILTER'),not=s.filters?.find(f=>f.filterType==='MIN_NOTIONAL'||f.filterType==='NOTIONAL');
 const r={step:+lot?.stepSize,minQty:+lot?.minQty,maxQty:+lot?.maxQty,tick:+price?.tickSize,minNotional:Number(not?.notional??not?.minNotional)};
 if(!Object.values(r).every(x=>Number.isFinite(x)&&x>0)||r.maxQty<r.minQty)throw Error('Filtrat e kontratës nuk u verifikuan');
 return r;
}
export function aggregate(rows,n){
 const size=n*M,result=[];
 for(let i=0;i+n<=rows.length;i+=n){
  const a=rows.slice(i,i+n),first=a[0],last=a.at(-1);
  if((first.t+1-M)%size!==0||last.t-first.t!==(n-1)*M)throw Error('Qirinj jo të vazhdueshëm');
  result.push({t:last.t,o:first.o,h:Math.max(...a.map(x=>x.h)),l:Math.min(...a.map(x=>x.l)),c:last.c,v:a.reduce((s,x)=>s+x.v,0),buy:a.reduce((s,x)=>s+x.buy,0)});
 }
 return result;
}
function direction(id,f,q,h){
 if(!f||!q||!h||!(f.atr>0)||f.delta===null)return 0;
 const trend=Math.sign(h.technical),confirm=Math.sign(q.technical);
 if(id==='smc'){
  const score=.4*(f.technical+q.technical+h.technical)/3+.3*(f.structure+q.structure)/2+.15*f.patternDirection+.15*f.delta;
  const d=Math.sign(score);
  return Math.abs(score)>=.45&&d===trend&&d===Math.sign(f.technical)&&d===confirm&&Math.sign(f.structure)===d?d:0;
 }
 if(id==='breakout')return f.bos!==0&&f.bos===trend&&f.bos===confirm&&f.volumeRatio>=1.5&&f.delta*f.bos>0?f.bos:0;
 if(id==='reversion')return h.regime!=='Trend'&&f.sweep===1&&f.rsi<=35&&f.patternDirection===1?1:h.regime!=='Trend'&&f.sweep===-1&&f.rsi>=65&&f.patternDirection===-1?-1:0;
 return 0;
}
export async function buildSignals(rows,start,end,progress=()=>{}){
 const grouped=[5,15,60].map(n=>aggregate(rows,n)),pointers=[0,0,0],memo=[null,null,null],out=new Map();
 for(let k=0;k<grouped[0].length;k++){
  const f=grouped[0][k],at=f.t+1;
  if(at<=start||at>=end)continue;
  for(let j=0;j<3;j++){
   const a=grouped[j];let p=pointers[j];
   while(p<a.length&&a[p].t<at)p++;
   if(p!==pointers[j]){pointers[j]=p;memo[j]=frame(a.slice(Math.max(0,p-220),p))}
  }
  const a=memo[0];if(!a||!memo[1]||!memo[2])throw Error('Historiku i indikatorëve nuk mjafton');
  const sides=Object.fromEntries(STRATEGIES.map(s=>[s.id,direction(s.id,...memo)]));
  if(Object.values(sides).some(Boolean))out.set(at,{atr:a.atr,sides});
  if(k%100===0){progress(at);await yieldNow()}
 }
 return out;
}
const floorStep=(v,s)=>Number((Math.floor(v/s+1e-10)*s).toPrecision(12));
const tickRound=(v,t,up)=>Number(((up?Math.ceil(v/t-1e-10):Math.floor(v/t+1e-10))*t).toPrecision(12));
export function positionFor({open,atr,side,strategy,opts,rules,equity,dailyRemaining}){
 const slip=opts.slippagePct/100,fee=opts.feePct/100;
 const entry=open*(1+side*slip),qty=floorStep(Math.min(rules.maxQty,opts.notional/entry),rules.step);
 const sl=tickRound(entry-side*strategy.sl*atr,rules.tick,side<0),tp=tickRound(entry+side*strategy.tp*atr,rules.tick,side>0);
 if(qty<rules.minQty||qty*entry<rules.minNotional)return {blocked:'minContract'};
 if(qty*entry*(1+fee)>equity||qty*entry<=0)return {blocked:'capital'};
 if(sl<=0||tp<=0||(entry-sl)*side<=0||(tp-entry)*side<=0)return {blocked:'risk'};
 const stop=sl*(1-side*slip),target=tp*(1-side*slip);
 const loss=qty*((entry-stop)*side+fee*(entry+stop)),reward=qty*((target-entry)*side-fee*(entry+target));
 if(!(reward>=loss&&loss>0)||loss>equity*.02||loss>dailyRemaining)return {blocked:'risk'};
 return {entry,qty,sl,tp,side,fee,slip,entryFee:qty*entry*fee,funding:0};
}
export function closeOnBar(p,b){
 // Stop wins when both triggers appear within the same minute. A gap through a stop uses the worse opening price.
 const stop=p.side===1?b.l<=p.sl:b.h>=p.sl,profit=p.side===1?b.h>=p.tp:b.l<=p.tp;
 if(stop)return {price:p.side===1?Math.min(b.o,p.sl):Math.max(b.o,p.sl),reason:'SL'};
 if(profit)return {price:p.tp,reason:'TP'};
 return null;
}
export async function simulate({rows,signals,funding,start,end,strategy,opts,rules}){
 let equity=opts.capital,peak=equity,maxDrawdown=0,day='',dayBase=equity,p=null,fi=0,grossProfit=0,grossLoss=0,wins=0,fees=0,fundTotal=0;
 const trades=[],curve=[],blocked={minContract:0,capital:0,risk:0,daily:0};
 const draw=x=>{peak=Math.max(peak,x);maxDrawdown=Math.max(maxDrawdown,peak>0?(peak-x)/peak*100:0)};
 const finish=(raw,time,reason)=>{
  const exit=raw*(1-p.side*p.slip),fee=p.entryFee+p.qty*exit*p.fee,net=p.qty*(exit-p.entry)*p.side-fee+p.funding;
  equity+=net;draw(equity);fees+=fee;fundTotal+=p.funding;
  if(net>0){wins++;grossProfit+=net}else grossLoss-=net;
  trades.push({side:p.side===1?'LONG':'SHORT',entered:p.entered,closed:time,entry:p.entry,exit,sl:p.sl,tp:p.tp,qty:p.qty,net,fee,funding:p.funding,reason,equity});p=null;
 };
 for(let i=0;i<rows.length;i++){
  const b=rows[i],at=b.t+1-M;if(at<start)continue;if(at>=end)break;
  const d=new Date(at).toISOString().slice(0,10);
  if(d!==day){day=d;dayBase=equity}
  while(fi<funding.length&&funding[fi].time<=at){
   const f=funding[fi++];if(p&&p.entered<f.time)p.funding-=p.side*p.qty*f.mark*f.rate;
  }
  if(p&&at>=p.entered+60*M)finish(b.o,at,'TIME');
  if(!p){
   const s=signals.get(at),side=s?.sides[strategy.id];
   if(side){
    const remaining=equity-(dayBase*.90);
    if(remaining<=0)blocked.daily++;
    else{
     const v=positionFor({open:b.o,atr:s.atr,side,strategy,opts,rules,equity,dailyRemaining:remaining});
     if(v.blocked)blocked[v.blocked]++;else p={...v,entered:at};
    }
   }
  }
  if(p){
   // Funding occurring within a minute: if exit timing is ambiguous, charge costs but do not assume credits.
   const trigger=closeOnBar(p,b);
   while(fi<funding.length&&funding[fi].time<=b.t){
    const f=funding[fi++],payment=-p.side*p.qty*f.mark*f.rate;
    if(p.entered<f.time)p.funding+=trigger?Math.min(0,payment):payment;
   }
   const adverse=p.side===1?b.l:b.h;
   draw(equity+p.qty*(adverse*(1-p.side*p.slip)-p.entry)*p.side-p.entryFee-p.qty*adverse*p.fee+p.funding);
   if(trigger)finish(trigger.price,b.t,trigger.reason);
   else if(b.t+1===end)finish(b.c,b.t,'END');
  }
  if((at-start)%H===0||b.t+1===end)curve.push({time:b.t,equity,marked:p?equity+p.qty*(b.c*(1-p.side*p.slip)-p.entry)*p.side-p.entryFee-p.qty*b.c*p.fee+p.funding:equity});
  if(i%2000===0)await yieldNow();
 }
 if(p)throw Error('Simulimi nuk përfundoi në kufirin e periudhës');
 return {count:trades.length,wins,winRate:trades.length?100*wins/trades.length:null,net:equity-opts.capital,returnPct:100*(equity-opts.capital)/opts.capital,finalEquity:equity,fees,funding:fundTotal,profitFactor:grossLoss>0?grossProfit/grossLoss:null,maxDrawdown,blocked,curve,tradeCount:trades.length,trades:trades.slice(-30)};
}
export async function runBacktest(input,{fetcher=get,progress=()=>{},now=Date.now()}={}){
 const opts=validateBacktest(input),end=Math.floor(Math.min(now,Date.now())/H)*H,start=end-opts.days*D,from=start-WARM;
 const rules=contractRules(await fetcher('/fapi/v1/exchangeInfo',{},3600000),opts.symbol),rows=[];
 const total=(end-from)/M;
 for(let at=from;at<end;){
  const length=Math.min(1000,(end-at)/M),page=normalize(await fetcher('/fapi/v1/klines',{symbol:opts.symbol,interval:'1m',startTime:at,endTime:at+length*M-1,limit:length}),end);
  if(page.length!==length||page.some((x,k)=>x.t!==at+(k+1)*M-1))throw Error('Historiku ka boshllëqe ose kontrata është shumë e re; testi u anulua');
  rows.push(...page);at+=length*M;progress('Qirinjtë historikë',Math.round(60*rows.length/total));
 }
 const fr=await fetcher('/fapi/v1/fundingRate',{symbol:opts.symbol,startTime:start-D,endTime:end-1,limit:1000});
 if(!Array.isArray(fr)||!fr.length||fr.length>=1000)throw Error('Historiku funding nuk u verifikua');
 const funding=fr.map(x=>({time:+x.fundingTime,rate:+x.fundingRate,mark:+x.markPrice})).sort((a,b)=>a.time-b.time);
 if(funding.some((x,i)=>!Number.isFinite(x.time)||!Number.isFinite(x.rate)||!(x.mark>0)||!Number.isFinite(x.mark)||(i>0&&(x.time<=funding[i-1].time||x.time-funding[i-1].time>25*H)))||funding[0].time>start||end-funding.at(-1).time>25*H)throw Error('Funding historik i paplotë; testi u anulua');
 progress('Llogaritja e indikatorëve',62);
 const signals=await buildSignals(rows,start,end,at=>progress('Llogaritja e indikatorëve',62+Math.min(25,Math.floor(25*(at-start)/(end-start)))));
 const split=start+Math.floor((end-start)*.7/H)*H,results=[];
 for(const s of STRATEGIES){
  const common={rows,signals,funding,strategy:s,opts,rules};
  const first=await simulate({...common,start,end:split}),holdout=await simulate({...common,start:split,end});
  const all=await simulate({...common,start,end});
  results.push({id:s.id,name:s.name,first,holdout,all});progress('Krahasimi i strategjive',88+4*results.length);
 }
 return {version:'historical-v1',source:'Binance USD-M Futures',symbol:opts.symbol,start,end,split,options:opts,leverage:1,candles:(end-start)/M,warmupCandles:WARM/M,fundingEvents:funding.filter(f=>f.time>=start).length,rules,results,executionEnabled:false,
 limitations:['Vetëm qirinj të mbyllur OHLCV, volum taker dhe funding historik. Nuk përfshin historik order book, lajme, OI, mark-price candles ose likuidime.','Ekzekutim virtual në hapjen e minutës pas sinjalit; SL/TP bazuar në çmim kontrate. Kur të dy preken në një minutë, SL ka përparësi.','Komision dhe slippage i supozuar në çdo anë; funding sipas historikut. Filtrat aktualë të kontratës përdoren si përafrim për historikun.','Kapital virtual, x1, maksimumi 1 pozicion për strategji; kontroll paraprak i humbjes ditore 10% dhe i riskut për pozicion 2%, jo kufij të garantuar.','Pozicionet mbyllen pas maksimumi 60 minutash ose në fund të periudhës. Mostra e parë 70%, kontrolli i fundit 30% me kapital të rifilluar dhe pa optimizim. Drawdown vlerësohet duke përdorur ekstremet e minutës.','Strategjitë historike janë versione të testueshme, jo kopje e plotë e skanerit LIVE. Rezultatet nuk garantojnë fitim.']};
}
