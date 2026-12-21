// Independent virtual strategies. No network, account, exchange orders or state writes.
import {MODEL,fundingNet} from './research.js';
const M=60000,H=MODEL.horizon,FEE=MODEL.fee;
const finite=x=>typeof x==='number'&&Number.isFinite(x),positive=x=>finite(x)&&x>0;
export const V11_VARIANTS=Object.freeze([
 {id:'v11_pullback',name:'V11 · Pullback',v11:true,pullback:true},
 {id:'v11_partial',name:'V11 · Dalje 50%',v11:true,partial:true},
 {id:'v11_protect',name:'V11 · Mbrojtje fitimi',v11:true,protect:true},
 {id:'v11_cost',name:'V11 · Filtër kostosh',v11:true,costFilter:true},
 {id:'v11_combined',name:'V11 · Kombinuar',v11:true,pullback:true,partial:true,protect:true,costFilter:true}
].map(Object.freeze));
const bePrice=(entry,sign,slip)=>sign===1?entry*(1+FEE)/((1-FEE)*(1-slip)):entry*(1-FEE)/((1+FEE)*(1+slip));
const netPerUnit=(entry,rawExit,sign,slip)=>{
 const exit=rawExit*(1-sign*slip);
 return sign*(exit-entry)-FEE*(entry+exit);
};
export function projectedCost(rawEntry,sl,tp,sign,slip,partial=false){
 const entry=rawEntry*(1+sign*slip),target=partial?(netPerUnit(entry,(entry+tp)/2,sign,slip)+netPerUnit(entry,tp,sign,slip))/2:netPerUnit(entry,tp,sign,slip);
 const loss=-netPerUnit(entry,sl,sign,slip),roundTrip=2*(FEE+slip)*rawEntry;
 return {entry,toTargetNetPct:100*target/entry,toStopLossPct:100*loss/entry,rewardRisk:loss>0?target/loss:null,costPct:100*roundTrip/entry,pass:target>=roundTrip&&loss>0&&target/loss>=1.5};
}
export function simulateV11(o,rows,f,v,slip,funding){
 const sign=o.side==='LONG'?1:-1,after=rows.filter(b=>b.t>=o.entryAt&&b.t<o.entryAt+H*M);
 if(!['LONG','SHORT'].includes(o.side)||!positive(f.atr)||!positive(f.ema9)||!positive(o.sl)||!positive(o.tp)||!positive(o.entryReference)||!finite(slip)||slip<0||slip>.01||after.length!==H||after.some((b,i)=>b.t!==o.entryAt+(i+1)*M-1||![b.o,b.h,b.l,b.c].every(positive)||b.h<Math.max(b.o,b.c)||b.l>Math.min(b.o,b.c)))return {status:'DATA_GAP',reason:'CANDLES'};
 const filtered=(reason,extra={})=>({status:'FILTERED',reason,...extra});
 let idx=0;
 if(v.pullback){
  // Fixed trend/EMA/ATR at signal time. Observe completed minutes then enter at the NEXT open.
  if(f.trend!==(sign===1?'UP':'DOWN'))return filtered('PULLBACK_TREND');
  let touched=false,found=false;
  for(let i=0;i<15;i++){
   const b=after[i],prev=i?after[i-1].c:o.entryReference;
   // Treat invalidation during waiting conservatively. No entry after original SL/TP touched.
   if(sign===1?(b.l<=o.sl||b.h>=o.tp):(b.h>=o.sl||b.l<=o.tp))return filtered('PULLBACK_INVALIDATED');
   if(b.l<=f.ema9+.25*f.atr&&b.h>=f.ema9-.25*f.atr)touched=true;
   if(touched&&sign*(b.c-f.ema9)>=0&&sign*(b.c-f.ema9)<=.75*f.atr&&sign*(b.c-prev)>0&&sign*(b.c-b.o)>0){idx=i+1;found=true;break}
  }
  if(!found)return filtered('PULLBACK_TIMEOUT');
 }
 const rawEntry=after[idx].o,entry=rawEntry*(1+sign*slip),entryAt=o.entryAt+idx*M;
 const entryGapATR=sign*(entry-o.entryReference)/f.atr;
 if(![rawEntry,entry].every(x=>sign*(x-o.sl)>0&&sign*(o.tp-x)>0))return {status:'SKIPPED',reason:'ENTRY_GAP',entryGapATR,entryAt,waitMinutes:idx};
 if(v.pullback&&sign*(entry-after[idx-1].c)>.5*f.atr)return filtered('PULLBACK_GAP',{entryGapATR,entryAt,waitMinutes:idx});
 const cost=projectedCost(rawEntry,o.sl,o.tp,sign,slip,!!v.partial);
 if(v.costFilter&&!cost.pass)return filtered('COST_NET_RR',{entryGapATR,entryAt,waitMinutes:idx,cost});
 const qty=MODEL.notional/entry,initialRisk=sign*(entry-o.sl),tp=o.tp,tp1=(entry+tp)/2;
 let sl=o.sl,stopReason='SL',remaining=qty,partialDone=false,peakClose=0,mfe=0,mae=0;
 const legs=[];
 function add(raw,amount,reason,t){
  const exit=raw*(1-sign*slip),gross=sign*amount*(exit-entry),fees=FEE*amount*(entry+exit),slippageCost=amount*(Math.abs(entry-rawEntry)+Math.abs(exit-raw));
  legs.push({exit,rawExit:raw,qty:amount,gross,fees,slippageCost,reason,closedAt:t});remaining=Math.max(0,remaining-amount);
  mfe=Math.max(mfe,sign*(exit-entry));mae=Math.max(mae,-sign*(exit-entry));
 }
 function finish(){
  const total=k=>legs.reduce((a,l)=>a+l[k],0),last=legs.at(-1);
  const base={entry,rawEntry,qty,entryAt,entryGapATR,waitMinutes:idx,initialSL:o.sl,finalSL:sl,tp,tp1:v.partial?tp1:null,partialDone,legs,exit:total('qty')?legs.reduce((a,l)=>a+l.qty*l.exit,0)/qty:null,closedAt:last.closedAt,reason:last.reason,gross:total('gross'),fees:total('fees'),slippageCost:total('slippageCost'),mfePct:100*mfe/entry,maePct:100*mae/entry,cost};
  try{
   // Each closed leg contributes only its own quantity until its exit; include delayed entry time.
   const netFunding=legs.reduce((a,l)=>a+fundingNet(funding,{...o,entryAt},l),0);
   return {...base,status:'CLOSED',funding:netFunding,net:base.gross-base.fees+netFunding};
  }catch{return {...base,status:'DATA_GAP',reason:'FUNDING_UNVERIFIED'}}
 }
 for(let i=idx;i<after.length;i++){
  const b=after[i],stop=sign===1?b.l<=sl:b.h>=sl;
  // Stop takes precedence over every target on a candle of unknown path. Adverse gaps charged.
  if(stop){add(sign===1?Math.min(b.o,sl):Math.max(b.o,sl),remaining,stopReason,b.t);return finish()}
  if(v.partial&&!partialDone&&(sign===1?b.h>=tp1:b.l<=tp1)){add(tp1,qty*.5,'TP1',b.t);partialDone=true}
  if(sign===1?b.h>=tp:b.l<=tp){add(tp,remaining,'TP',b.t);return finish()}
  if(i===after.length-1){add(b.c,remaining,'TIME',b.t);return finish()}
  // Only a completely closed held candle can inform the following minute.
  mfe=Math.max(mfe,sign===1?b.h-entry:entry-b.l);mae=Math.max(mae,sign===1?entry-b.l:b.h-entry);
  if(v.protect){
   peakClose=Math.max(peakClose,sign*(b.c-entry));
   const be=bePrice(entry,sign,slip);
   if(peakClose>=Math.max(.75*initialRisk,2*Math.abs(be-entry))){
    // Retain 25% of peak favorable CLOSE or cost-adjusted break even; never loosen stop.
    const lock=entry+sign*.25*peakClose,proposed=sign===1?Math.max(lock,be):Math.min(lock,be);
    if(sign*(proposed-sl)>0&&sign*(b.c-proposed)>0&&sign*(tp-proposed)>0){sl=proposed;stopReason='PROTECT'}
   }
  }
 }
 return {status:'DATA_GAP',reason:'UNFINISHED'};
}
