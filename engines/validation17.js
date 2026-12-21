// Read-only validation of the frozen V16/V17 report. No market requests or exchange transport.
import {MODEL} from './research.js';
const M=60000,D=1440*M,H=MODEL.horizon*M;
const finite=x=>typeof x==='number'&&Number.isFinite(x),positive=x=>finite(x)&&x>0;
const day=t=>new Date(t).toISOString().slice(0,10);
const sum=a=>a.reduce((s,v)=>s+v,0);
const costs=['base','stress'];
const states=['CLOSED','FILTERED','SKIPPED','DATA_GAP'];
export function settings17(x={}){
 const num=(k,d,min,max)=>{const v=x[k]??d;if(!finite(v)||v<min||v>max)throw Error('Vlerë e pavlefshme: '+k);return v};
 const config={capital:num('capital',1000,100,100000),notional:num('notional',100,5,10000),dailyLossPct:num('dailyLossPct',2,.5,10)};
 if(config.notional>config.capital)throw Error('Nominali nuk mund të kalojë kapitalin virtual.');
 return config;
}
function validRow(r){return r&&typeof r.id==='string'&&finite(r.at)&&r.at>=0&&['BTCUSDT','ETHUSDT'].includes(r.symbol)&&['LONG','SHORT'].includes(r.side)&&states.includes(r.status)&&(r.status!=='CLOSED'||finite(r.net))}
function cohort(report){
 if(!['FORWARD','REPLAY'].includes(report.kind)||!Array.isArray(report.rows)||!Array.isArray(report.presets))throw Error('Raporti nuk përmban raste.');
 const base=report.rows.filter(r=>r.preset==='baseline'&&r.cost==='base');
 if(base.some(r=>!validRow(r))||new Set(base.map(r=>r.id)).size!==base.length)throw Error('Kontrolli origjinal nuk u verifikua.');
 if(report.kind==='FORWARD'){
  if(!Array.isArray(report.cases)||report.registered!==report.cases.length||report.cases.length>240||typeof report.enabled!=='boolean')throw Error('Mungon regjistri prospektiv.');
  if(report.cases.some(c=>!c?.o||typeof c.o.id!=='string'||!finite(c.o.entryAt)||!finite(c.o.observedAt)||!finite(c.registeredAt)||c.registeredAt<c.o.observedAt||typeof c.beforeEntry!=='boolean'||c.beforeEntry!==(c.registeredAt<c.o.entryAt)||(!c.beforeEntry&&c.status!=='LATE'))||new Set(report.cases.map(c=>c.o.id)).size!==report.cases.length)throw Error('Moment i regjistrimit i paverifikuar.');
  const rows=report.cases.filter(c=>c.beforeEntry===true).map(c=>{
   const o=c.o;
   if(!o||typeof o.id!=='string'||!finite(o.entryAt)||!finite(o.observedAt)||!finite(c.registeredAt)||c.registeredAt<o.observedAt||c.registeredAt>=o.entryAt||!['PENDING','DONE'].includes(c.status))throw Error('Moment i regjistrimit i paverifikuar.');
   return {id:o.id,at:o.entryAt,symbol:o.symbol,side:o.side,observedAt:o.observedAt,score:o.score,capturedAt:c.registeredAt,resolvedAt:c.status==='DONE'&&finite(c.resolvedAt)&&c.resolvedAt>=o.entryAt+H?c.resolvedAt:null,pending:c.status==='PENDING'};
  });
  if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Regjistrime të dyfishta.');
  return rows.sort((a,b)=>a.at-b.at||a.capturedAt-b.capturedAt||a.id.localeCompare(b.id));
 }
 return base.map(r=>({id:r.id,at:r.at,symbol:r.symbol,side:r.side,capturedAt:r.at,resolvedAt:r.at+H,pending:false})).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id));
}
const eligible=(c,p)=>p.id==='baseline'||((p.symbol==='BOTH'||p.symbol===c.symbol)&&(p.side==='BOTH'||p.side===c.side));
function outcomeIndex(report,p,cost,cases){
 const map=new Map(),allowed=new Map(cases.map(c=>[c.id,c]));
 for(const r of report.rows.filter(r=>r.preset===p.id&&r.cost===cost)){
  const c=allowed.get(r.id);if(!c||!validRow(r)||map.has(r.id)||c.at!==r.at||c.symbol!==r.symbol||c.side!==r.side)throw Error('Mospërputhje në rastet e raportit.');
  map.set(r.id,r);
 }
 return map;
}
const known=r=>r&&r.status!=='DATA_GAP';
const net=r=>r.status==='CLOSED'?r.net:0;
function metrics(cases,map){
 const rows=cases.map(c=>map.get(c.id)),done=rows.filter(r=>r?.status==='CLOSED'),wins=done.filter(r=>r.net>0),loss=-sum(done.filter(r=>r.net<0).map(r=>r.net));
 return {cases:cases.length,closed:done.length,gaps:rows.filter(r=>!known(r)).length,filtered:rows.filter(r=>r?.status==='FILTERED'||r?.status==='SKIPPED').length,
  net:done.length?sum(done.map(r=>r.net)):null,mean:done.length?sum(done.map(r=>r.net))/done.length:null,winRate:done.length?100*wins.length/done.length:null,
  profitFactor:loss>0?sum(wins.map(r=>r.net))/loss:null,positiveDays:new Set(done.filter(r=>r.net>0).map(r=>day(r.at))).size,tradeDays:new Set(done.map(r=>day(r.at))).size};
}
// One shared slot per strategy/cost, reserved even if a later filter would reject.
// For forward studies, results release capital only once their timestamped evaluation was received.
// For Replay, release after the fixed horizon (modeled, not actual real-time receipt).
export function allocate17(cases,map,p,settings,now){
 let balance=settings.capital,peak=balance,maxDrawdown=0,slot=null,halt=null,currentDay=null,dayStart=balance,dayNet=0,locked=false;
 const counts={closed:0,overlap:0,filtered:0,daily:0,funds:0,gaps:0,halted:0,pending:0,scope:0},curve=[],trades=[];
 function roll(t){const k=day(t);if(k!==currentDay){currentDay=k;dayStart=balance;dayNet=0;locked=false}}
 function settle(t){
  if(!slot||slot.releaseAt>t)return;
  const s=slot;slot=null;roll(s.releaseAt);
  if(!known(s.outcome)){halt='DATA_GAP';counts.gaps++;return}
  if(s.outcome.status!=='CLOSED'){counts.filtered++;return}
  const pnl=s.outcome.net*settings.notional/MODEL.notional;
  balance+=pnl;dayNet+=pnl;peak=Math.max(peak,balance);maxDrawdown=Math.max(maxDrawdown,100*(peak-balance)/peak);
  if(dayNet<=-dayStart*settings.dailyLossPct/100)locked=true;
  if(balance<=0)halt='CAPITAL_EXHAUSTED';
  counts.closed++;trades.push({id:s.c.id,at:s.c.at,releaseAt:s.releaseAt,net:pnl});curve.push({at:s.releaseAt,equity:balance});
 }
 for(const c of [...cases].sort((a,b)=>a.capturedAt-b.capturedAt||a.at-b.at||a.id.localeCompare(b.id))){
  if(c.capturedAt>now)continue;settle(c.capturedAt);roll(c.capturedAt);
  if(!eligible(c,p)){counts.scope++;continue}
  if(halt){counts.halted++;continue}
  if(slot){counts.overlap++;continue}
  if(locked){counts.daily++;continue}
  if(balance<settings.notional){counts.funds++;continue}
  // Missing receipt on an evaluated legacy study is not interchangeable with a modeled timestamp.
  if(!c.pending&&!finite(c.resolvedAt)){halt='UNKNOWN_RECEIPT';counts.gaps++;continue}
  slot={c,outcome:map.get(c.id),releaseAt:c.pending?Infinity:Math.max(c.at+H,c.resolvedAt)};
 }
 settle(now);roll(now);counts.pending=slot?1:0;
 return {balance,net:balance-settings.capital,returnPct:100*(balance/settings.capital-1),maxDrawdown,counts,halt,curve,trades};
}
function validateOne(cases,report,p,cost,baseline,settings,now){
 const map=outcomeIndex(report,p,cost,cases),overall=metrics(cases,map),boundary=finite(report.boundary)?report.boundary:null;
 // A full-horizon embargo around the split removes cases immediately after the split.
 const end=boundary===null?[]:cases.filter(c=>c.at>=boundary+H),late=metrics(end,map);
 const first=cases[0]?.at??0,last=cases.at(-1)?.at??0,span=Math.max(1,last-first+1),cuts=[first,first+span/3,first+2*span/3,last+1];
 const blocks=cuts.slice(0,3).map((from,i)=>({from,to:cuts[i+1],...metrics(cases.filter(c=>c.at>=from&&c.at<cuts[i+1]),map)}));
 const paired=cases.filter(c=>known(map.get(c.id))&&known(baseline.get(c.id))),difference=paired.length?sum(paired.map(c=>net(map.get(c.id))-net(baseline.get(c.id)))):null;
 const days=[...new Set(cases.map(c=>day(c.at)))].map(d=>({key:d,...metrics(cases.filter(c=>day(c.at)===d),map)}));
 const bestPositiveDay=Math.max(0,...days.map(d=>d.net??0)),positiveDailyNet=sum(days.map(d=>Math.max(0,d.net??0)));
 const concentration=positiveDailyNet>0?bestPositiveDay/positiveDailyNet:null;
 const groups=['BTCUSDT','ETHUSDT','LONG','SHORT'].map(k=>({key:k,...metrics(cases.filter(c=>c.symbol===k||c.side===k),map)}));
 const portfolio=allocate17(cases,map,p,settings,now);
 const reasons=[];
 if(overall.gaps)reasons.push('DATA_GAP');
 if(overall.closed<50||late.closed<20)reasons.push('SAMPLE');
 if(overall.tradeDays<10)reasons.push('TRADE_DAYS');
 if(!(overall.net>0&&late.net>0&&(overall.profitFactor??(overall.net>0?Infinity:0))>1&&(late.profitFactor??(late.net>0?Infinity:0))>1))reasons.push('NET');
 if(blocks.some(b=>b.closed<5||!(b.net>0)))reasons.push('TIME_BLOCKS');
 if(!(difference>0)||paired.length!==cases.length)reasons.push('BASELINE');
 if(concentration===null||concentration>.5)reasons.push('CONCENTRATION');
 if(p.symbol==='BOTH'&&groups.slice(0,2).some(g=>g.closed<10||!(g.net>0)))reasons.push('PAIR');
 if(portfolio.halt||portfolio.counts.pending||portfolio.counts.closed<20||!(portfolio.net>0))reasons.push('PORTFOLIO');
 return {cost,overall,late,blocks,paired:{count:paired.length,delta:difference},concentration,days,groups,portfolio,reasons};
}
export function validateReport17(report,input={},now=Date.now()){
 const settings=settings17(input),cases=cohort(report),presets=[{id:'baseline',name:'Origjinali · kontroll',symbol:'BOTH',side:'BOTH'},...report.presets];
 if(presets.length>7||new Set(presets.map(p=>p.id)).size!==presets.length||cases.length>240)throw Error('Raport jashtë kufijve.');
 const expectedCutoff=cases.length>1?cases[Math.floor(cases.length*7/10)].at:null;
 if(report.boundary!==expectedCutoff)throw Error('Ndarja kronologjike nuk u verifikua.');
 const evaluated=cases.filter(c=>!c.pending).length,forward=report.kind==='FORWARD',sealed=forward&&!report.enabled&&cases.every(c=>!c.pending),captureRatio=forward&&report.registered?cases.length/report.registered:null;
 const reasonsCommon=[];if(forward&&!sealed)reasonsCommon.push('UNSEALED');if(forward&&!(captureRatio>=.9))reasonsCommon.push('CAPTURE');if(forward&&cases.some(c=>!c.pending&&(!finite(c.resolvedAt)||c.resolvedAt>now)))reasonsCommon.push('RECEIPT');
 const baselines=Object.fromEntries(costs.map(c=>[c,outcomeIndex(report,presets[0],c,cases)]));
 const variants=presets.map(p=>{
  const results=costs.map(c=>validateOne(cases,report,p,c,baselines[c],settings,now));
  const reasons=[...new Set([...reasonsCommon,...results.flatMap(r=>r.reasons)])];
  const verdict=p.id==='baseline'?'CONTROL':!forward?'EXPLORATORY':!sealed?'OPEN_STUDY':reasons.includes('DATA_GAP')||reasons.includes('RECEIPT')?'UNVERIFIED':reasons.length?'NOT_READY':'CANDIDATE';
  return {id:p.id,name:p.name,verdict,reasons,results};
 });
 return {version:'0.18.0',execution:false,kind:report.kind,id:report.id,settings,registered:forward?report.registered:cases.length,evaluated,eligible:cases.length,firstAt:cases[0]?.at??null,lastAt:cases.at(-1)?.at??null,cutoff:report.boundary??null,embargoMs:H,sealed,captureRatio,variants};
}
