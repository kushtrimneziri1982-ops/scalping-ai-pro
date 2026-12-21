// Historical simulation only. No private API, account balance, or order endpoint.
import {get} from './market.js';
import {normalize,frame,ema} from './analysis.js';
import {setImmediate as yieldNow} from 'node:timers/promises';
const M=60000,H=60*M,D=24*H,WARM=230*H;
export const STRATEGIES=[
 {id:'smc',name:'Smart Money + Trend',sl:1.5,tp:3},
 {id:'breakout',name:'Breakout + Volum',sl:1.5,tp:3},
 {id:'reversion',name:'Mean Reversion',sl:1.25,tp:2.5},
 {id:'pullback_v4',name:'V4 · Trend Pullback',sl:1.5,tp:4,dynamic:true,hold:120},
 {id:'retest_v4',name:'V4 · Breakout Retest',sl:1.5,tp:4,dynamic:true,hold:120},
 {id:'range_v4',name:'V4 · Range Reversal',sl:1.25,tp:3.5,dynamic:true,hold:90},
 {id:'pullback15_v5',name:'V5 · Pullback 15m',sl:1.6,tp:3.6,dynamic:true,hold:360,minRR:1.3},
 {id:'breakout1h_v5',name:'V5 · Breakout 1h',sl:1.5,tp:3.5,dynamic:true,hold:720,minRR:1.3},
 {id:'breakout1h4h_v6',name:'V6 · Breakout 1h + Trend 4h',sl:1.5,tp:3.5,dynamic:true,hold:720,minRR:1.3},
 {id:'breakout4h_v6',name:'V6 · Breakout 4h',sl:1.4,tp:3.5,dynamic:true,hold:1440,minRR:1.3}
];
export function validateBacktest(x={}){
 const symbol=String(x.symbol??'DOGEUSDT').trim().toUpperCase();
 if(!/^[A-Z0-9]{2,24}USDT$/.test(symbol))throw Error('Çifti Futures nuk është i vlefshëm');
 const endDate=String(x.endDate??'').trim();
 if(endDate&&(!/^\d{4}-\d{2}-\d{2}$/.test(endDate)||!Number.isFinite(Date.parse(endDate+'T00:00:00Z'))||new Date(endDate+'T00:00:00Z').toISOString().slice(0,10)!==endDate||Date.parse(endDate+'T00:00:00Z')>Date.now()||Date.parse(endDate+'T00:00:00Z')<Date.now()-366*D))throw Error('Data e fundit duhet të jetë datë UTC e vlefshme brenda 365 ditëve të fundit');
 const out={symbol,endDate,days:Number(x.days??7),capital:Number(x.capital??100),notional:Number(x.notional??10),feePct:Number(x.feePct??.05),slippagePct:Number(x.slippagePct??.1)};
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
// Fixed experimental entry hypotheses, not optimized on the November/December samples.
export function variantDirections(f,q,h,c,breakout,opts){
 const out={pullback_v4:0,retest_v4:0,range_v4:0};
 if(!f||!q||!h||!c||!(f.atr>0)||!(f.price>0)||f.delta===null)return out;
 // Look for movement relative to costs, and skip unusually volatile bars.
 const vol=f.atr/f.price,roundTrip=2*(opts.feePct+opts.slippagePct)/100;
 if(vol<Math.max(.0007,roundTrip/3)||vol>.02||c.h-c.l>3*f.atr)return out;
 const direction=Math.sign(h.e21-h.e50);
 const trend=h.regime==='Trend'&&Math.sign(h.price-h.e50)===direction&&Math.sign(q.e21-q.e50)===direction&&Math.sign(q.technical)===direction;
 const body=(c.c-c.o)*direction,closeNear=direction>0?(c.h-c.c):(c.c-c.l);
 const touches=direction>0?c.l<=f.e21+.25*f.atr:c.h>=f.e21-.25*f.atr;
 if(trend&&touches&&(c.c-f.e21)*direction>=0&&(c.c-q.e50)*direction>0&&body>0&&closeNear<=.5*f.atr&&Math.abs(c.c-f.e21)<=1.25*f.atr&&f.delta*direction>=0&&f.rsi>=40&&f.rsi<=65)out.pullback_v4=direction;
 if(trend&&breakout&&breakout.side===direction){
  const level=breakout.level,retest=direction>0?c.l<=level+.25*f.atr&&c.l>=level-f.atr:c.h>=level-.25*f.atr&&c.h<=level+f.atr;
  if(retest&&(c.c-level)*direction>0&&Math.abs(c.c-level)<=1.25*f.atr&&body>0&&f.delta*direction>=0)out.retest_v4=direction;
 }
 const side=f.sweep;
 if(h.regime!=='Trend'&&q.regime!=='Trend'&&side&&((side===1&&f.rsi<=42)||(side===-1&&f.rsi>=58))&&(c.c-c.o)*side>0&&(f.patternDirection===side||f.delta*side>=0)&&Math.abs(c.c-f.e21)<=3*f.atr)out.range_v4=side;
 return out;
}
// Higher timeframe strategies act only at a closed 15m or 1h boundary.
export function higherDirections(q,h,c15,c60,at,opts){
 const out={pullback15_v5:0,breakout1h_v5:0};
 const costs=2*(opts.feePct+opts.slippagePct)/100;
 const d=Math.sign(h.e21-h.e50);
 if(!d||h.regime!=='Trend'||Math.sign(h.price-h.e50)!==d||Math.sign(q.technical)!==d)return out;
 const enough=(f,tp)=>f.atr>0&&f.price>0&&f.atr/f.price>=.0015&&f.atr*tp/f.price>=4*costs&&f.atr/f.price<=.03;
 if(at%(15*M)===0&&c15&&enough(q,3.6)&&q.delta*d>0&&Math.sign(q.e21-q.e50)===d){
  const touch=d===1?c15.l<=q.e21+.3*q.atr:c15.h>=q.e21-.3*q.atr;
  if(touch&&(c15.c-q.e21)*d>=0&&(c15.c-c15.o)*d>0&&Math.abs(c15.c-q.e21)<=1.3*q.atr&&q.rsi>=38&&q.rsi<=68&&c15.h-c15.l<=3*q.atr)out.pullback15_v5=d;
 }
 if(at%H===0&&c60&&enough(h,3.5)&&h.bos===d&&h.volumeRatio>=1.3&&h.delta*d>0&&(c60.c-c60.o)*d>=.4*h.atr&&c60.h-c60.l<=3*h.atr)out.breakout1h_v5=d;
 return out;
}
// 4h frames have a shorter, explicit 56-bar warmup, independent of the 220-bar 1h frame.
// Only complete UTC-aligned 4h candle buckets are used.
export function fourHourCandles(rows){
 if(!rows.length)return [];
 const firstOpen=rows[0].t+1-M,offset=((4*H-firstOpen%(4*H))%(4*H))/M;
 return aggregate(rows.slice(offset),240);
}
export function fourHourFrame(a){
 if(a.length<56)return null;
 const v=a.slice(-56),c=v.at(-1),closes=v.map(x=>x.c);
 const e20=ema(closes,20),e50=ema(closes,50);
 const atr=v.slice(-14).reduce((sum,x,i)=>{const prev=v[v.length-15+i].c;return sum+Math.max(x.h-x.l,Math.abs(x.h-prev),Math.abs(x.l-prev))},0)/14;
 const past=v.slice(-21,-1),hi=Math.max(...past.map(x=>x.h)),lo=Math.min(...past.map(x=>x.l)),vol=past.reduce((sum,x)=>sum+x.v,0)/20;
 const recent=v.slice(-20),total=recent.reduce((sum,x)=>sum+x.v,0);
 const d=Math.sign(e20-e50),trend=d&&Math.sign(c.c-e50)===d&&Math.abs(e20-e50)>=.5*atr?d:0;
 return {t:c.t,price:c.c,atr,trend,bos:c.c>hi?1:c.c<lo?-1:0,volumeRatio:vol>0?c.v/vol:null,delta:total>0?recent.reduce((sum,x)=>sum+2*x.buy-x.v,0)/total:null,candle:c};
}
export function regimeDirections(h,four,higher,at,opts){
 const out={breakout1h4h_v6:0,breakout4h_v6:0};
 if(!four||!four.trend||!h||four.t>=at)return out;
 const d=four.trend,c=four.candle,cost=2*(opts.feePct+opts.slippagePct)/100;
 // The 1h variant isolates the effect of adding a 4h trend filter to the unchanged V5 breakout.
 if(higher.breakout1h_v5===d)out.breakout1h4h_v6=d;
 if(at%(4*H)===0&&four.t+1===at&&four.bos===d&&four.volumeRatio>=1.3&&four.delta*d>0&&h.technical*d>0&&four.atr>0&&four.atr/four.price<=.05&&four.atr*3.5/four.price>=4*cost&&(c.c-c.o)*d>=.4*four.atr&&c.h-c.l<=3*four.atr)out.breakout4h_v6=d;
 return out;
}
export async function prepareFrames(rows,start,end,progress=()=>{}){
 const grouped=[5,15,60].map(n=>aggregate(rows,n)),pointers=[0,0,0],memo=[null,null,null],features=[],fourBars=fourHourCandles(rows);let fourPointer=0,four=null;
 for(let k=0;k<grouped[0].length;k++){
  const c=grouped[0][k],at=c.t+1;
  if(at<=start||at>=end)continue;
  for(let j=0;j<3;j++){
   const a=grouped[j];let p=pointers[j];
   while(p<a.length&&a[p].t<at)p++;
   if(p!==pointers[j]){pointers[j]=p;memo[j]=frame(a.slice(Math.max(0,p-220),p))}
  }
  if(memo.some(x=>!x))throw Error('Historiku i indikatorëve nuk mjafton');
  let p4=fourPointer;
  while(p4<fourBars.length&&fourBars[p4].t<at)p4++;
  if(p4!==fourPointer){fourPointer=p4;four=fourHourFrame(fourBars.slice(Math.max(0,p4-56),p4))}
  if(!four)throw Error('Historiku 4h nuk mjafton');
  features.push({k,at,c,frames:[...memo],c15:grouped[1][pointers[1]-1],c60:grouped[2][pointers[2]-1],four});
  if(k%100===0){progress(at);await yieldNow()}
 }
 return features;
}
export async function signalsFromFrames(features,opts){
 const out=new Map();let breakout=null;
 for(const {k,at,c,frames,c15,c60,four} of features){
  const [a,q,h]=frames;
  if(breakout&&(k-breakout.k>3||(a.price-breakout.level)*breakout.side < -a.atr))breakout=null;
  const variants=variantDirections(...frames,c,breakout,opts);
  const higher=higherDirections(q,h,c15,c60,at,opts);
  const extra=regimeDirections(h,four,higher,at,opts);
  const sides={...Object.fromEntries(STRATEGIES.filter(s=>!s.dynamic).map(s=>[s.id,direction(s.id,...frames)])),...variants,...higher,...extra};
  if(variants.retest_v4)breakout=null;
  if(a.bos&&a.volumeRatio>=1.3&&a.delta*a.bos>0)breakout={side:a.bos,level:a.bos>0?a.high:a.low,k};
  if(Object.values(sides).some(Boolean))out.set(at,{atr:a.atr,sides,signalPrice:a.price,byStrategy:{pullback15_v5:{atr:q.atr,signalPrice:q.price},breakout1h_v5:{atr:h.atr,signalPrice:h.price},breakout1h4h_v6:{atr:h.atr,signalPrice:h.price},breakout4h_v6:{atr:four?.atr,signalPrice:four?.price}}});
  if(k%500===0)await yieldNow();
 }
 return out;
}
export async function buildSignals(rows,start,end,progress=()=>{},opts={feePct:.05,slippagePct:.1}){
 return signalsFromFrames(await prepareFrames(rows,start,end,progress),opts);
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
 if(!(reward>=loss*(strategy.minRR??(strategy.dynamic?1.2:1))&&loss>0)||loss>equity*.02||loss>dailyRemaining)return {blocked:'risk'};
 return {entry,rawEntry:open,qty,sl,initialSL:sl,tp,side,fee,slip,atr,riskDistance:Math.abs(entry-sl),stopReason:'SL',entryFee:qty*entry*fee,funding:0};
}
export function closeOnBar(p,b){
 // Stop wins when both triggers appear within the same minute. A gap through a stop uses the worse opening price.
 const stop=p.side===1?b.l<=p.sl:b.h>=p.sl,profit=p.side===1?b.h>=p.tp:b.l<=p.tp;
 if(stop)return {price:p.side===1?Math.min(b.o,p.sl):Math.max(b.o,p.sl),reason:p.stopReason||'SL'};
 if(profit)return {price:p.tp,reason:'TP'};
 return null;
}
// Apply AFTER checking the completed bar against the previously active SL/TP.
 // The new stop can only take effect in the next minute; it never uses future extremes.
export function updateDynamicStop(p,close,tick){
 const s=p.side,move=(close-p.entry)*s,R=p.riskDistance;
 if(!(R>0)||move<R)return p;
 // Break-even covers assumed exit slippage, both commissions, and already incurred funding losses.
 const fundingLoss=Math.max(0,-p.funding)/p.qty;
 const beExit=s===1?(p.entry*(1+p.fee)+fundingLoss)/(1-p.fee):(p.entry*(1-p.fee)-fundingLoss)/(1+p.fee);
 const be=beExit/(1-s*p.slip);
 let candidate=be,reason='BE';
 if(move>=1.5*R){
  const trail=close-s*1.5*p.atr;
  if((trail-be)*s>0){candidate=trail;reason='TRAIL'}
 }
 // Round away from the market, then require the stop not to be worse than its prior value.
 candidate=tickRound(candidate,tick,s<0);
 if((candidate-p.sl)*s>0&&(close-candidate)*s>0&&(p.tp-candidate)*s>0)return {...p,sl:candidate,stopReason:reason};
 return p;
}
export async function simulate({rows,signals,funding,start,end,strategy,opts,rules,compact=false}){
 let equity=opts.capital,peak=equity,maxDrawdown=0,day='',dayBase=equity,p=null,fi=0,grossProfit=0,grossLoss=0,wins=0,fees=0,fundTotal=0;
 const trades=[],curve=[],blocked={minContract:0,capital:0,risk:0,daily:0,gap:0};
 const diagnostics={grossBeforeCosts:0,slippage:0,meanNet:null,winMean:null,lossMean:null,exitReasons:{},sides:{LONG:{count:0,net:0},SHORT:{count:0,net:0}}};
 const draw=x=>{peak=Math.max(peak,x);maxDrawdown=Math.max(maxDrawdown,peak>0?(peak-x)/peak*100:0)};
 const finish=(raw,time,reason)=>{
  const exit=raw*(1-p.side*p.slip),fee=p.entryFee+p.qty*exit*p.fee,net=p.qty*(exit-p.entry)*p.side-fee+p.funding;
  equity+=net;draw(equity);fees+=fee;fundTotal+=p.funding;
  const rawGross=p.qty*(raw-p.rawEntry)*p.side,slippage=rawGross-p.qty*(exit-p.entry)*p.side,sideLabel=p.side===1?'LONG':'SHORT';
  diagnostics.grossBeforeCosts+=rawGross;diagnostics.slippage+=slippage;
  diagnostics.exitReasons[reason]=(diagnostics.exitReasons[reason]||0)+1;
  diagnostics.sides[sideLabel].count++;diagnostics.sides[sideLabel].net+=net;
  if(net>0){wins++;grossProfit+=net}else grossLoss-=net;
  trades.push({side:p.side===1?'LONG':'SHORT',entered:p.entered,closed:time,entry:p.entry,exit,sl:p.sl,initialSL:p.initialSL,tp:p.tp,qty:p.qty,net,fee,slippage,funding:p.funding,reason,equity});p=null;
 };
 for(let i=0;i<rows.length;i++){
  const b=rows[i],at=b.t+1-M;if(at<start)continue;if(at>=end)break;
  const d=new Date(at).toISOString().slice(0,10);
  if(d!==day){day=d;dayBase=equity}
  while(fi<funding.length&&funding[fi].time<=at){
   const f=funding[fi++];if(p&&p.entered<f.time)p.funding-=p.side*p.qty*f.mark*f.rate;
  }
  if(p&&at>=p.entered+(strategy.hold||60)*M)finish(b.o,at,'TIME');
  if(!p){
   const s=signals.get(at),side=s?.sides[strategy.id],basis=s?.byStrategy?.[strategy.id]||s;
   if(side){
    const remaining=equity-(dayBase*.90);
    if(remaining<=0)blocked.daily++;
    else if(strategy.dynamic&&(!Number.isFinite(basis.signalPrice)||Math.abs(b.o-basis.signalPrice)>.5*basis.atr))blocked.gap++;
    else{
     const v=positionFor({open:b.o,atr:basis.atr,side,strategy,opts,rules,equity,dailyRemaining:remaining});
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
   else if(strategy.dynamic)p=updateDynamicStop(p,b.c,rules.tick);
  }
  if(!compact&&((at-start)%H===0||b.t+1===end))curve.push({time:b.t,equity,marked:p?equity+p.qty*(b.c*(1-p.side*p.slip)-p.entry)*p.side-p.entryFee-p.qty*b.c*p.fee+p.funding:equity});
  if(i%2000===0)await yieldNow();
 }
 if(p)throw Error('Simulimi nuk përfundoi në kufirin e periudhës');
 diagnostics.meanNet=trades.length?(equity-opts.capital)/trades.length:null;
 diagnostics.winMean=wins?grossProfit/wins:null;
 diagnostics.lossMean=trades.length>wins?grossLoss/(trades.length-wins):null;
 return {diagnostics,count:trades.length,wins,winRate:trades.length?100*wins/trades.length:null,net:equity-opts.capital,returnPct:100*(equity-opts.capital)/opts.capital,finalEquity:equity,fees,funding:fundTotal,profitFactor:grossLoss>0?grossProfit/grossLoss:null,maxDrawdown,blocked,curve,tradeCount:trades.length,trades:compact?[]:trades.slice(-30)};
}
function timeBounds(opts,now){
 const latest=Math.floor(Math.min(now,Date.now())/H)*H,end=opts.endDate?Date.parse(opts.endDate+'T00:00:00Z'):latest;
 if(end>latest)throw Error('Data e fundit duhet të jetë para orës së fundit të mbyllur UTC');
 return {end,start:end-opts.days*D};
}
async function downloadHistory(opts,start,end,fetcher,progress){
 const from=start-WARM;
 const rules=contractRules(await fetcher('/fapi/v1/exchangeInfo',{},3600000),opts.symbol),rows=[];
 const total=(end-from)/M;
 for(let at=from;at<end;){
  const length=Math.min(1000,(end-at)/M),page=normalize(await fetcher('/fapi/v1/klines',{symbol:opts.symbol,interval:'1m',startTime:at,endTime:at+length*M-1,limit:length}),end);
  if(page.length!==length||page.some((x,k)=>x.t!==at+(k+1)*M-1))throw Error('Historiku ka boshllëqe ose kontrata është shumë e re; testi u anulua');
  rows.push(...page);at+=length*M;progress('Qirinjtë historikë',Math.round(60*rows.length/total));
 }
 const fr=[];let cursor=start-D;
 for(let page=0;page<6&&cursor<end;page++){
  const list=await fetcher('/fapi/v1/fundingRate',{symbol:opts.symbol,startTime:cursor,endTime:end-1,limit:1000});
  if(!Array.isArray(list)||list.length>1000||list.some((x,i)=>!Number.isSafeInteger(+x.fundingTime)||+x.fundingTime<cursor||+x.fundingTime>=end||(i>0&&+x.fundingTime<=+list[i-1].fundingTime)))throw Error('Historiku funding nuk u verifikua');
  fr.push(...list);
  if(list.length<1000){cursor=end;break}cursor=+list.at(-1).fundingTime+1;
 }
 if(!fr.length||cursor<end)throw Error('Historiku funding nuk u verifikua');
 const funding=fr.map(x=>({time:+x.fundingTime,rate:+x.fundingRate,mark:+x.markPrice})).sort((a,b)=>a.time-b.time);
 if(funding.some((x,i)=>!Number.isFinite(x.time)||!Number.isFinite(x.rate)||!(x.mark>0)||!Number.isFinite(x.mark)||(i>0&&(x.time<=funding[i-1].time||x.time-funding[i-1].time>25*H)))||funding[0].time>start||end-funding.at(-1).time>25*H)throw Error('Funding historik i paplotë; testi u anulua');
 return {rows,funding,rules};
}
async function evaluateHistory({history,start,end,opts,progress=()=>{},features,compact=false}){
 const {rows,funding,rules}=history;
 progress('Llogaritja e indikatorëve',62);
 const f=features??await prepareFrames(rows,start,end,at=>progress('Llogaritja e indikatorëve',62+Math.min(25,Math.floor(25*(at-start)/(end-start)))));
 const signals=await signalsFromFrames(f,opts);
 const split=start+Math.floor((end-start)*.7/H)*H,results=[];
 for(const s of STRATEGIES){
  const common={rows,signals,funding,strategy:s,opts,rules,compact};
  const first=await simulate({...common,start,end:split}),holdout=await simulate({...common,start:split,end});
  const all=await simulate({...common,start,end});
  results.push({id:s.id,name:s.name,first,holdout,all});progress('Krahasimi i strategjive',88+Math.floor(12*results.length/STRATEGIES.length));
 }
 return {split,results};
}
export async function runBacktest(input,{fetcher=get,progress=()=>{},now=Date.now()}={}){
 const opts=validateBacktest(input),{start,end}=timeBounds(opts,now);
 const history=await downloadHistory(opts,start,end,fetcher,progress);
 const {split,results}=await evaluateHistory({history,start,end,opts,progress});
 const {rules,funding}=history;
 return {version:'historical-v4',source:'Binance USD-M Futures',symbol:opts.symbol,start,end,split,options:opts,leverage:1,candles:(end-start)/M,warmupCandles:WARM/M,fundingEvents:funding.filter(f=>f.time>=start).length,rules,results,executionEnabled:false,
 limitations:['Vetëm qirinj të mbyllur OHLCV, volum taker dhe funding historik. Nuk përfshin historik order book, lajme, OI, mark-price candles ose likuidime.','Ekzekutim virtual në hapjen e minutës pas sinjalit; SL/TP bazuar në çmim kontrate. Kur të dy preken në një minutë, SL ka përparësi.','Komision dhe slippage i supozuar në çdo anë; funding sipas historikut. Filtrat aktualë të kontratës përdoren si përafrim për historikun.','Kapital virtual, x1, maksimumi 1 pozicion për strategji; kontroll paraprak i humbjes ditore 10% dhe i riskut për pozicion 2%, jo kufij të garantuar.','Origjinalet mbyllen pas 60 minutash; variantet V4 pas 90/120 minutash, V5 pas 360/720 minutash, V6 pas 720/1440 minutash ose në fund të periudhës. Stop-i dinamik lëviz vetëm pas mbylljes së minutës dhe zbatohet në minutën pasuese. Mostra 70%/30% me kapital të rifilluar; ndarja nuk provon pavarësi nëse datat janë testuar më parë. Drawdown vlerësohet duke përdorur ekstremet e minutës.','Strategjitë V4, V5 dhe V6 janë hipoteza eksperimentale me parametra të fiksuar; ndarja e kostove për tregtimet e realizuara nuk është simulim pa kosto. Break-even nuk garanton dalje pa humbje kur ka gap ose funding të mëvonshëm.','Strategjitë historike janë versione të testueshme, jo kopje e plotë e skanerit LIVE. Rezultatet nuk garantojnë fitim.']};
}

// A bounded batch: two or four adjacent non-overlapping periods, one or two pairs, and three cost scenarios.
// Each simulation starts with independent virtual capital. No automatic trading selection.
export function validateBatch(x={}){
 const raw=String(x.symbols??'DOGEUSDT,XRPUSDT').split(',').map(x=>x.trim().toUpperCase());
 if(raw.length<1||raw.length>2||new Set(raw).size!==raw.length||raw.some(s=>!/^[A-Z0-9]{2,24}USDT$/.test(s)))throw Error('Shkruaj një ose dy çifte USDT të ndryshme, ndarë me presje');
 const common=validateBacktest({...x,symbol:raw[0]});
 if(common.slippagePct<=0||common.slippagePct>.5)throw Error('Për testin në grup, slippage bazë duhet të jetë mbi 0 deri në 0.5%');
 const windows=Number(x.windows??2);if(![2,4].includes(windows))throw Error('Zgjidh 2 ose 4 periudha');
 return {...common,mode:'batch',symbols:raw.join(','),windows};
}
const compactStats=x=>({count:x.count,wins:x.wins,net:x.net,profitFactor:x.profitFactor,maxDrawdown:x.maxDrawdown,fees:x.fees,funding:x.funding,slippage:x.diagnostics.slippage,gross:x.diagnostics.grossBeforeCosts,blocked:x.blocked});
export function summarizeBatch(cases,capital=100){
 if(!Array.isArray(cases)||!cases.length)throw Error('Nuk ka raste të përfunduara');
 const scenarioNames=['low','base','stress'];
 return STRATEGIES.map(s=>{
  const measures=Object.fromEntries(scenarioNames.map(key=>{
   const items=cases.map(c=>c.scenarios.find(x=>x.key===key)?.results.find(r=>r.id===s.id));
   if(items.some(x=>!x))throw Error('Rezultatet e grupit nuk janë të plota');
   const net=items.reduce((n,x)=>n+x.all.net,0),count=items.reduce((n,x)=>n+x.all.count,0);
   return [key,{cases:items.length,net,count,meanReturnPct:100*net/(capital*items.length),worstNet:Math.min(...items.map(x=>x.all.net)),positiveCases:items.filter(x=>x.all.net>0).length,holdoutNet:items.reduce((n,x)=>n+x.holdout.net,0),positiveHoldouts:items.filter(x=>x.holdout.net>0).length,worstDrawdown:Math.max(0,...items.map(x=>x.all.maxDrawdown)),minTrades:Math.min(...items.map(x=>x.all.count))}]
  }));
  const a=measures.base,b=measures.stress;
  // This is a deliberately stringent research screen, not a profitability guarantee.
  const enough=a.count>=50&&a.minTrades>=10&&b.minTrades>=10;
  const robust=a.positiveCases===a.cases&&b.positiveCases===b.cases&&a.positiveHoldouts===a.cases&&b.positiveHoldouts===b.cases;
  return {id:s.id,name:s.name,measures,status:a.net<0||b.net<0?'NUK KALON FILTRIN':!enough?'MOSTËR E PAMJAFTUESHME':!robust?'NUK KALON FILTRIN':'KANDIDAT PËR TESTE SHTESË'};
 });
}
export async function runBatch(input,{fetcher=get,progress=()=>{},now=Date.now()}={}){
 const opts=validateBatch(input),{end}=timeBounds(opts,now),symbols=opts.symbols.split(','),totalCases=symbols.length*opts.windows,cases=[];
 const scenarios=[{key:'low',name:'I ulët',slippagePct:opts.slippagePct*.5},{key:'base',name:'Bazë',slippagePct:opts.slippagePct},{key:'stress',name:'Stres',slippagePct:opts.slippagePct*2}];
 // One download per symbol covers both windows and their warmup; reuse frames across cost scenarios.
 for(let si=0;si<symbols.length;si++){
  const symbol=symbols[si],common={...opts,symbol},firstStart=end-opts.windows*opts.days*D;
  const report=(stage,fraction)=>progress(symbol+' · '+stage,Math.min(99,Math.floor((si+fraction)*100/symbols.length)));
  const history=await downloadHistory(common,firstStart,end,fetcher,(stage,p)=>report(stage,.45*p/60));
  for(let wi=0;wi<opts.windows;wi++){
   const start=firstStart+wi*opts.days*D,stop=start+opts.days*D;
   const span=.55/opts.windows,offset=.45+wi*span;
   report('Periudha '+(wi+1)+'/'+opts.windows+' · indikatorët',offset);
   const features=await prepareFrames(history.rows,start,stop,at=>report('Periudha '+(wi+1)+'/'+opts.windows+' · indikatorët',offset+span*.3*(at-start)/(stop-start)));
   const output=[];
   for(let ci=0;ci<scenarios.length;ci++){
    const sc=scenarios[ci];
    report('Periudha '+(wi+1)+'/'+opts.windows+' · '+sc.name,offset+span*(.3+ci*.22));
    const {split,results}=await evaluateHistory({history,start,end:stop,opts:{...common,slippagePct:sc.slippagePct},features,compact:true});
    output.push({...sc,split,results:results.map(x=>({id:x.id,name:x.name,all:compactStats(x.all),holdout:compactStats(x.holdout)}))});
   }
   cases.push({symbol,start,end:stop,scenarios:output});
  }
 }
 if(cases.length!==totalCases)throw Error('Testi në grup nuk u përfundua');
 progress('Përmbledhja',100);
 return {version:'batch-v2',source:'Binance USD-M Futures',options:opts,start:end-opts.windows*opts.days*D,end,scenarios,cases,summary:summarizeBatch(cases,opts.capital),executionEnabled:false,limitations:[
  'Çdo çift, periudhë, strategji dhe skenar fillon me kapital virtual të veçantë. PNL e mbledhur nuk është kthim i një portofoli të vetëm. Kthimi mesatar normalizohet ndaj kapitalit të secilit rast.',
  '2 ose 4 periudha pa mbivendosje. 30% fundore e secilës periudhë ritestohet më vete; nuk është provë e pavarur për data të shqyrtuara më parë.',
  'Slippage i ulët = 0.5×, bazë = 1×, stres = 2×. Komisioni i njëjtë. Kostot ndikojnë edhe në hyrje, jo vetëm në PNL.',
  'Filtri eksperimental kërkon ≥50 tregtime në skenarin bazë, ≥10 në çdo rast bazë dhe stres, PNL pozitive në çdo rast dhe në çdo segment 30% bazë/stres. Kalimi vetëm sugjeron më shumë testim; nuk aktivizon tregtim.',
  'Vetëm OHLCV të mbyllur, taker volume, funding historik dhe filtra aktualë të kontratës. Pa order book, fill real, OI, likuidime, lajme ose mark-price candles. SL/TP brenda minutës përdor SL si përparësi; stop i ri aktiv vetëm minutën pasuese.'
 ]};
}
