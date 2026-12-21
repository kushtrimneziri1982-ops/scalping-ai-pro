// Independent virtual allocation over prospectively captured V11 cases. No exchange orders or private API.
import fs from 'node:fs';
import path from 'node:path';
import {MODEL} from './research.js';
import {VARIANTS,COSTS} from './replay.js';
const M=60000,D=1440*M,H=MODEL.horizon*M,CAP=1000;
const selected=VARIANTS.filter(v=>v.id==='baseline'||v.id==='timing'||v.v11);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const positive=x=>finite(x)&&x>0,day=t=>Math.floor(t/D);
const codes=['CLOSED','FILTERED','SKIPPED','DATA_GAP'];
export const DEFAULTS=Object.freeze({capital:1000,notional:100,riskPct:1,dailyLossPct:2});
export function config(input={}){
 const x={};
 for(const [k,min,max] of [['capital',100,100000],['notional',5,10000],['riskPct',.1,5],['dailyLossPct',.5,10]]){
  const v=input[k]??DEFAULTS[k];if((typeof v!=='number'&&typeof v!=='string')||String(v).trim()===''||!finite(Number(v))||Number(v)<min||Number(v)>max)throw Error('Vlerë e pavlefshme: '+k);x[k]=Number(v);
 }
 if(x.notional>x.capital)throw Error('Nominali nuk mund të jetë më i madh se kapitali virtual');
 return x;
}
function observation(x){const o=x?.observation,sign=o?.side==='LONG'?1:-1;
 return o&&typeof x.id==='string'&&x.id.length<=120&&o.id===x.id&&['BTCUSDT','ETHUSDT'].includes(o.symbol)&&['LONG','SHORT'].includes(o.side)&&finite(o.observedAt)&&finite(o.entryAt)&&o.entryAt===(Math.floor(o.observedAt/M)+1)*M&&positive(o.entryReference)&&positive(o.sl)&&positive(o.tp)&&sign*(o.entryReference-o.sl)>0&&sign*(o.tp-o.entryReference)>0;
}
function resultRows(rows){
 if(!Array.isArray(rows))return null;
 const out=[];
 for(const v of selected)for(const cost of COSTS){
  const r=rows.filter(x=>x?.variant===v.id&&x.cost===cost.id);
  if(r.length!==1||!codes.includes(r[0].status)||(r[0].status==='CLOSED'&&(!finite(r[0].net)||Math.abs(r[0].net)>1000000)))return null;
  const x=r[0];out.push({variant:v.id,cost:cost.id,status:x.status,net:x.status==='CLOSED'?x.net:null,reason:String(x.reason??'').slice(0,100),closedAt:finite(x.closedAt)?x.closedAt:null});
 }
 return out;
}
export function estimatedRisk(o,notional){
 const sign=o.side==='LONG'?1:-1,slip=.002,entry=o.entryReference*(1+sign*slip),exit=o.sl*(1-sign*slip);
 return Math.max(0,notional/entry*(sign*(entry-exit)+MODEL.fee*(entry+exit)));
}
// Every admitted signal reserves a single portfolio slot until its full horizon AND its result
// actually becomes available. The same reservation applies to filtered and non-filled cases.
// Settlement uses the receipt time, not the hindsight exit time; later signals cannot reuse
// capital that had not yet been released in this virtual allocation.
export function allocate(cases,settings,variant,cost,now){
 let equity=settings.capital,peak=equity,drawdown=0,slot=null,halt=null,sessionDay=null,dayStart=equity,dayLocked=false,dayPnl=0,wins=0,losses=0,winNet=0,lossNet=0;
 const rows=[],curve=[],counts={closed:0,filtered:0,overlap:0,risk:0,daily:0,funds:0,late:0,gaps:0,halted:0,pending:0};
 function rollover(t){const d=day(t);if(sessionDay!==d){sessionDay=d;dayStart=equity;dayLocked=false;dayPnl=0}}
 function settle(t){
  if(!slot||slot.releaseAt>t)return;
  const {record:r,row,outcome}=slot;rollover(slot.releaseAt);
  if(!outcome||outcome.status==='DATA_GAP'){row.status='DATA_GAP';halt='DATA_GAP';counts.gaps++}
  else if(outcome.status==='CLOSED'){
   const pnl=outcome.net*settings.notional/MODEL.notional;equity+=pnl;dayPnl+=pnl;
   peak=Math.max(peak,equity);drawdown=Math.max(drawdown,100*(peak-equity)/peak);
   if(dayPnl<=-dayStart*settings.dailyLossPct/100)dayLocked=true;
   if(equity<=0)halt='CAPITAL_EXHAUSTED';
   row.status='CLOSED';row.net=pnl;row.balance=equity;counts.closed++;
   if(pnl>0){wins++;winNet+=pnl}else if(pnl<0){losses++;lossNet-=pnl}
   curve.push({at:slot.releaseAt,equity,dayPnl,id:r.id});
  }else{row.status=outcome.status;row.reason=outcome.reason;counts.filtered++}
  row.releasedAt=slot.releaseAt;slot=null;
 }
 const ordered=[...cases].sort((a,b)=>a.capturedAt-b.capturedAt||a.observation.observedAt-b.observation.observedAt||a.id.localeCompare(b.id));
 for(const r of ordered){
  if(r.capturedAt>now)continue;
  const at=r.capturedAt,o=r.observation;settle(at);rollover(at);
  const row={id:r.id,symbol:o.symbol,side:o.side,at:o.entryAt,capturedAt:at,status:'PENDING',net:null};rows.push(row);
  if(!r.beforeEntry){row.status='LATE';counts.late++;continue}
  if(halt){row.status='HALTED';counts.halted++;continue}
  if(slot){row.status='RESERVED';counts.overlap++;continue}
  if(dayLocked){row.status='DAILY_STOP';counts.daily++;continue}
  if(equity<settings.notional){row.status='FUNDS';counts.funds++;continue}
  row.estimatedRisk=estimatedRisk(o,settings.notional);
  if(row.estimatedRisk>equity*settings.riskPct/100){row.status='RISK';counts.risk++;continue}
  const outcome=r.status==='DONE'?r.results.find(x=>x.variant===variant&&x.cost===cost):null;
  const releaseAt=r.status==='WAITING'?Infinity:Math.max(o.entryAt+H,r.resolvedAt);
  slot={record:r,row,outcome,releaseAt};row.status='PENDING';
 }
 settle(now);rollover(now);counts.pending=slot?1:0;
 return {variant,cost,balance:equity,net:equity-settings.capital,returnPct:100*(equity/settings.capital-1),drawdown,winRate:counts.closed?100*wins/counts.closed:null,profitFactor:lossNet?winNet/lossNet:null,dayPnl,dayLocked,halt,counts,curve,rows};
}
const initial=()=>({version:1,enabled:false,startedAt:null,activeSince:null,settings:null,cases:[],capacityFull:false});
function validState(s){
 if(s?.version!==1||typeof s.enabled!=='boolean'||!Array.isArray(s.cases)||s.cases.length>CAP||typeof s.capacityFull!=='boolean')return false;
 if(s.startedAt===null)return !s.enabled&&s.activeSince===null&&s.settings===null&&!s.cases.length;
 if(!finite(s.startedAt)||!finite(s.activeSince)||s.activeSince<s.startedAt||!s.settings)return false;
 try{const c=config(s.settings);if(Object.keys(c).some(k=>c[k]!==s.settings[k]))return false}catch{return false}
 const seen=new Set();
 for(const r of s.cases){
  if(!observation(r)||seen.has(r.id)||!finite(r.capturedAt)||r.capturedAt<r.observation.observedAt||r.capturedAt<s.startedAt||typeof r.beforeEntry!=='boolean'||r.beforeEntry!==(r.capturedAt<r.observation.entryAt&&r.sourceBeforeEntry===true)||!['WAITING','DONE','DATA_GAP'].includes(r.status)||r.status==='WAITING'&&(r.resolvedAt!==null||r.results!==null)||r.status!=='WAITING'&&(!finite(r.resolvedAt)||r.resolvedAt<r.capturedAt)||r.status==='DONE'&&!resultRows(r.results))return false;
  seen.add(r.id);
 }
 return true;
}
export function createPortfolio12({dataDir,source,clock=Date.now,external=true}){
 const file=path.join(dataDir,'portfolio12.json');let state=initial(),storageError=null,lastError=null,lastCheck=null,sourceEnabled=null;
 try{if(fs.existsSync(file)){const x=JSON.parse(fs.readFileSync(file,'utf8'));if(!validState(x))throw Error('Schema');state=x}}
 catch{storageError='Arkivi V12 nuk lexohet; nuk mbishkruhet.'}
 function save(next){if(storageError)throw Error(storageError);
  try{const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(next),{mode:0o600});fs.renameSync(tmp,file);state=next}
  catch{storageError='Ruajtja V12 dështoi; arkivat ekzistuese nuk preken.';throw Error(storageError)}
 }
 function toggle(enabled,settings){
  if(typeof enabled!=='boolean')throw Error('Vlerë jo e vlefshme');
  if(storageError)throw Error(storageError);if(enabled&&!external)throw Error('Të dhënat e jashtme të çaktivizuara');
  if(enabled&&!source()?.enabled)throw Error('Aktivizo më parë Strategjitë LIVE V11');
  if(enabled!==state.enabled){
   const now=clock(),next={...state,enabled};
   if(enabled){if(state.capacityFull)throw Error('Arkivi V12 i mbushur; shkarko raportin.');
    next.activeSince=now;if(state.startedAt===null){next.startedAt=now;next.settings=config(settings)}
    else if(settings&&Object.entries(config(settings)).some(([k,v])=>v!==state.settings[k]))throw Error('Parametrat e portofolit ekzistues janë të fiksuar.');}
   save(next);
  }
  return view();
 }
 function tick(){
  if(!external||storageError||state.startedAt===null)return;
  const now=clock();lastCheck=now;
  let report;try{report=source();if(!report||!Array.isArray(report.cases))throw Error()}catch{lastError='Burimi V11 mungon';return}
  sourceEnabled=!!report.enabled;lastError=null;
  const next={...state,cases:[...state.cases]},map=new Map(report.cases.map(c=>[c.id,c])),known=new Set(next.cases.map(c=>c.id));let changed=false;
  if(next.enabled&&report.enabled){
   const items=report.cases.filter(c=>observation(c)&&c.observation.observedAt>=next.activeSince&&c.observation.observedAt<=now&&!known.has(c.id)).sort((a,b)=>a.observation.observedAt-b.observation.observedAt||a.id.localeCompare(b.id));
   for(const c of items){
    if(known.has(c.id))continue;if(next.cases.length>=CAP)break;known.add(c.id);const o=c.observation;
    next.cases.push({id:c.id,observation:{id:o.id,symbol:o.symbol,side:o.side,observedAt:o.observedAt,entryAt:o.entryAt,entryReference:o.entryReference,sl:o.sl,tp:o.tp},capturedAt:now,sourceBeforeEntry:c.beforeEntry===true,beforeEntry:now<o.entryAt&&c.beforeEntry===true,status:'WAITING',resolvedAt:null,results:null});changed=true;
   }
   if(next.cases.length>=CAP){next.capacityFull=true;next.enabled=false;changed=true}
  }
  for(const [index,original] of next.cases.entries()){
   if(original.status!=='WAITING')continue;const r={...original};
   const c=map.get(r.id);if(now<r.observation.entryAt+H)continue;
   if(c?.status==='DONE'){const results=resultRows(c.results);r.status=results?'DONE':'DATA_GAP';r.results=results;r.resolvedAt=now;next.cases[index]=r;changed=true}
   else if(c?.status==='DATA_GAP'||now-r.observation.observedAt>=14*D){r.status='DATA_GAP';r.resolvedAt=now;next.cases[index]=r;changed=true}
  }
  if(changed)try{save(next)}catch{}
 }
 function view(full=false){
  const now=clock(),settings=state.settings??DEFAULTS;
  const books=selected.map(v=>({id:v.id,name:v.name,costs:COSTS.map(c=>{const r=allocate(state.cases,settings,v.id,c.id,now);if(!full){r.curve=c.id==='base'?r.curve.slice(-100):[];r.rows=c.id==='base'?r.rows.slice(-50):[]}return r})}));
  return {version:'0.12.0',configured:state.startedAt!==null,enabled:state.enabled&&external&&!storageError,external,storageError,lastError,lastCheck,sourceEnabled,startedAt:state.startedAt,capacityFull:state.capacityFull,settings,total:state.cases.length,beforeEntry:state.cases.filter(c=>c.beforeEntry).length,late:state.cases.filter(c=>!c.beforeEntry).length,done:state.cases.filter(c=>c.status==='DONE').length,gaps:state.cases.filter(c=>c.status==='DATA_GAP').length,pending:state.cases.filter(c=>c.status==='WAITING').length,books,...(full?{cases:state.cases}:{}),execution:false};
 }
 return {toggle,tick,view,report:()=>view(true)};
}
