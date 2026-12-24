// Continuous public-price movement alerts. Independent of strategy, risk, orders and paper labs.
import {createHash} from 'node:crypto';
export const WINDOWS=Object.freeze([{seconds:15,pct:0.8},{seconds:60,pct:1.5},{seconds:300,pct:3},{seconds:900,pct:5}].map(Object.freeze));
const SAMPLE_MS=5000,MAX_GAP_MS=20000,QUOTE_MAX_MS=15000,CATALOG_MAX_MS=300000,RETENTION_MS=600000,PUSH_MAX_AGE=120000,MAX_EVENTS=2500;
const signedPct=n=>(n>=0?'+':'')+n.toFixed(2)+'%';
const windowLabel=s=>s<60?s+'s':s/60+'m';
const formatPrice=n=>String(Number(n.toPrecision(8)));
const idFor=(symbol,at,side)=>'m:'+createHash('sha256').update(symbol+'|'+at+'|'+side).digest('base64url');
// Strongest threshold-normalized movement; one alert per direction per sample, exact elapsed time in details.
export function measure(history,q,direction=0){
 const choices=[];
 for(const w of WINDOWS){
  // Detect moves from an observed local high/low within each window, rather than
  // miss a pump-and-drop because its endpoints happened to be similar.
  let low=null,high=null;
  for(let i=history.length-1;i>=0;i--){
   const ref=history[i],age=q.time-ref.time;
   if(age>w.seconds*1000)break;
   if(age<4000)continue;
   if(!low||ref.price<low.price)low=ref;
   if(!high||ref.price>high.price)high=ref;
  }
  for(const ref of new Set([low,high])){
   if(!ref)continue;
   const pct=100*(q.price/ref.price-1);
   if((!direction||Math.sign(pct)===direction)&&Math.abs(pct)+1e-9>=w.pct)choices.push({pct,window:w.seconds,elapsed:Math.round((q.time-ref.time)/1000),ref:ref.price,score:Math.abs(pct)/w.pct});
  }
 }
 return choices.sort((a,b)=>b.score-a.score||a.window-b.window)[0]||null;
}
// Forward a real, recent same-direction Early Detection confirmation from the existing
// bounded paper lab, without changing its thresholds or implying a virtual fill.
export function labConfirmationEvents(user,view,now){
 if(user?.role!=='OWNER'||view?.execution!==false||view?.mode!=='PAPER_ONLY')return [];
 return (view.recent||[]).flatMap(c=>{
  const s=c.signal,at=Number(c.confirmed)*1000;
  if(!s||!['LONG','SHORT'].includes(s.side)||!Number.isFinite(at)||!c.confirmed||at<=Number(s.t)*1000||at>now||now-at>120000||!/^[A-Z0-9_]{2,34}$/.test(s.symbol))return [];
  const label=s.symbol+' '+s.side+' · Early konfirmoi';
  return [{key:'early:'+idFor(s.symbol,at,s.side),kind:'signals',movement:true,at,due:at,label,detail:'RADAR + EARLY · '+label+' · Konfirmim eksperimental në laborator; jo urdhër, jo hyrje e garantuar.'}];
 });
}
export function createMovementRadar({catalog,quotes,clock=Date.now,external=true}={}){
 const histories=new Map(),cooldowns=new Map();
 let events=[],busy=false,totals=0,discarded=0,view={status:external?'STARTING':'OFF',catalog:0,fresh:0,warmed:0,lastAt:null,catalogAt:null,error:null};
 function prune(now){events=events.filter(e=>now-e.at<=RETENTION_MS&&e.at<=now);}
 async function tick(){
  if(!external||busy)return;
  busy=true;
  try{
   const cat=await catalog.load(),now=clock();
   if(!Array.isArray(cat?.symbols)||!Number.isFinite(cat.fetchedAt)||now-cat.fetchedAt>CATALOG_MAX_MS+5000||cat.fetchedAt>now+5000)throw Error('Katalogu jo aktual');
   const snap=quotes(now),allowed=new Map(cat.symbols.map(s=>[s.symbol,s]));
   const feedFresh=Number.isFinite(snap?.updatedAt)&&now-snap.updatedAt<=QUOTE_MAX_MS&&snap.updatedAt<=now+5000;
   let fresh=0,warmed=0;const coverage={};
   for(const symbol of histories.keys())if(!allowed.has(symbol))histories.delete(symbol);
   for(const symbol of cooldowns.keys())if(!allowed.has(symbol))cooldowns.delete(symbol);
   for(const [symbol,meta] of allowed){
    const cat=coverage[meta.category]??={catalog:0,fresh:0,warmed:0};cat.catalog++;
    const q=feedFresh?snap.quotes?.get(symbol):null;
    if(!q||!Number.isFinite(q.time)||q.time>now+5000||now-q.time>QUOTE_MAX_MS||!Number.isFinite(q.price)||q.price<=0){histories.delete(symbol);continue}
    fresh++;cat.fresh++;
    let h=histories.get(symbol)||[],last=h.at(-1);
    if(last&&q.time-last.time>MAX_GAP_MS){h=[];last=null;}
    if(last&&q.time<=last.time){if(q.time-h[0].time>=15000){warmed++;cat.warmed++;}continue}
    if(last&&q.time-last.time<SAMPLE_MS-1000){if(q.time-h[0].time>=15000){warmed++;cat.warmed++;}continue}
    while(h.length&&q.time-h[0].time>925000)h.shift();
    const direction=last?Math.sign(q.price-last.price):0,move=direction?measure(h,q,direction):null;
    h.push({price:q.price,time:q.time});histories.set(symbol,h);
    if(q.time-h[0].time>=15000){warmed++;cat.warmed++;}
    if(!move)continue;
    const side=move.pct>0?'UP':'DOWN',bySide=cooldowns.get(symbol)||{},prior=bySide[side],ratio=move.score;
    // One of each actual direction promptly, then deduplicate for 5 min unless magnitude escalates.
    if(prior&&now-prior.at<300000&&ratio<prior.ratio*1.5)continue;
    bySide[side]={at:now,ratio};cooldowns.set(symbol,bySide);
    const item={key:idFor(symbol,q.time,side),kind:'signals',movement:true,at:now,due:now,symbol,category:meta.category,side,price:q.price,quoteTime:q.time,...move};
    item.label=symbol+' '+signedPct(move.pct)+' / '+move.elapsed+'s';
    item.detail='RADAR · '+item.label+' (pragu '+windowLabel(move.window)+') · '+formatPrice(move.ref)+' → '+formatPrice(q.price)+' · '+(meta.category==='TRADIFI'?'TradFi':'Futures')+' · Vetëm lëvizje, jo sinjal tregtimi';
    events.push(item);totals++;
   }
   prune(now);if(events.length>MAX_EVENTS){discarded+=events.length-MAX_EVENTS;events=events.slice(-MAX_EVENTS)}
   view={status:!feedFresh||fresh===0?'STALE':fresh<allowed.size?'PARTIAL':'LIVE',catalog:allowed.size,fresh,warmed,coverage,lastAt:now,catalogAt:cat.fetchedAt,error:!feedFresh?'Çmimet nuk janë aktuale':null};
  }catch(e){histories.clear();view={...view,status:'UNAVAILABLE',fresh:0,warmed:0,lastAt:clock(),error:String(e.message||e).slice(0,120)}}
  finally{busy=false}
 }
 const getEvents=(user,now=clock())=>user?.role==='OWNER'&&['LIVE','PARTIAL'].includes(view.status)&&now-view.lastAt<=QUOTE_MAX_MS?events.filter(e=>now-e.at<=PUSH_MAX_AGE&&e.at<=now):[];
 const health=(now=clock())=>({status:view.lastAt&&now-view.lastAt>QUOTE_MAX_MS?'STALE':view.status,catalog:view.catalog,fresh:view.fresh,warmed:view.warmed,updatedAt:view.lastAt,execution:false});
 const snapshot=(now=clock())=>({...view,status:health(now).status,windows:WINDOWS,events:events.filter(e=>now-e.at<=RETENTION_MS&&e.at<=now).slice().reverse(),totals,discarded,mode:'MOVEMENT_ONLY',execution:false});
 return {tick,getEvents,snapshot,health};
}
