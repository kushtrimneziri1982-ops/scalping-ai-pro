// Owner-defined, immutable hypotheses on archived scanner signals. Public historical data only.
// No private exchange credentials, order transport, or mutations of the research archive.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {setImmediate as yieldNow} from 'node:timers/promises';
import {MODEL} from './research.js';
import {COSTS,valid,metric,prepareReplay,validateReplay,entryChecks,simulate} from './replay.js';
import {simulateV11} from './strategy11.js';
const M=60000,D=1440*M,MAX_STUDY=240,MAX_PRESETS=12,MAX_SELECTED=6,MAX_REPORTS=8;
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const num=(x,min,max,key)=>{if(!finite(x)||x<min||x>max)throw Error('Vlerë jo e vlefshme: '+key);return x};
const choice=(x,list,key)=>{if(!list.includes(x))throw Error('Zgjedhje jo e vlefshme: '+key);return x};
const flag=(x,key)=>{if(typeof x!=='boolean')throw Error('Vlerë jo e vlefshme: '+key);return x};
export const TEMPLATES17=Object.freeze([
 {name:'Trend · kosto',trend:'ALIGNED',minScore:70,minAdx:25,maxChase:1.5,costFilter:true},
 {name:'Pullback · mbrojtje',trend:'ALIGNED',entry:'PULLBACK',minScore:65,minAdx:20,maxChase:2,protect:true,costFilter:true},
 {name:'Range · ATR',trend:'RANGE',minScore:65,maxChase:2,levels:'ATR',slAtr:2,tpAtr:4,partial:true,costFilter:true}
].map(Object.freeze));
const control=Object.freeze({id:'baseline',name:'Origjinali · kontroll'});
export function validatePreset(x={}){
 const name=String(x.name??'').trim();if(!name||name.length>60||/[\x00-\x1f]/.test(name))throw Error('Emri duhet të ketë 1–60 karaktere.');
 return {name,symbol:choice(x.symbol??'BOTH',['BOTH','BTCUSDT','ETHUSDT'],'Çifti'),side:choice(x.side??'BOTH',['BOTH','LONG','SHORT'],'Drejtimi'),
  minScore:num(x.minScore??65,0,100,'Score'),trend:choice(x.trend??'ANY',['ANY','ALIGNED','RANGE'],'Trend'),
  volatility:choice(x.volatility??'ANY',['ANY','LOW','NORMAL','HIGH'],'Volatiliteti'),session:choice(x.session??'ALL',['ALL','00-08','08-16','16-24'],'Orari UTC'),
  fundingGuard:flag(x.fundingGuard??false,'Funding'),oiIncrease:flag(x.oiIncrease??false,'OI në rritje'),
  minAdx:num(x.minAdx??0,0,100,'ADX'),minAtrPct:num(x.minAtrPct??0,0,5,'ATR %'),maxChase:num(x.maxChase??2,0,10,'Distancë EMA/ATR'),
  flow:flag(x.flow??false,'CVD'),book:flag(x.book??false,'Order book'),
  entry:choice(x.entry??'IMMEDIATE',['IMMEDIATE','PULLBACK'],'Hyrja'),levels:choice(x.levels??'ORIGINAL',['ORIGINAL','ATR'],'Nivelet'),
  slAtr:num(x.slAtr??1.5,.5,10,'SL ATR'),tpAtr:num(x.tpAtr??3,.5,20,'TP ATR'),
  partial:flag(x.partial??false,'Dalje 50%'),protect:flag(x.protect??false,'Mbrojtje'),costFilter:flag(x.costFilter??true,'Kosto')};
}
const filtered=reason=>({status:'FILTERED',reason});
export function simulatePreset(item,p,cost){
 const {o,features:f,bars,funding}=item;
 if(p.id!=='baseline'&&(p.symbol!=='BOTH'&&p.symbol!==o.symbol||p.side!=='BOTH'&&p.side!==o.side))return filtered('SCOPE');
 if(!f||!bars||!Array.isArray(funding))return {status:'DATA_GAP',reason:'HISTORY_UNVERIFIED'};
 if(p.id==='baseline')return simulate(o,bars,f,{},cost.slip,funding);
 const sign=o.side==='LONG'?1:-1;
 if(p.minScore>0&&(!finite(o.score)||sign*o.score<p.minScore))return filtered('SCORE');
 if(p.trend==='ALIGNED'&&f.trend!==(sign===1?'UP':'DOWN')||p.trend==='RANGE'&&f.trend!=='RANGE')return filtered('TREND');
 if(p.minAdx>0&&(!finite(f.adx)||f.adx<p.minAdx))return filtered('ADX');
 if(!finite(f.atr)||f.atr<=0||!finite(f.referenceDistanceATR))return {status:'DATA_GAP',reason:'FEATURE_UNVERIFIED'};
 if(100*f.atr/o.entryReference<p.minAtrPct)return filtered('ATR');
 if(f.referenceDistanceATR>p.maxChase)return filtered('CHASE');
 const checks=entryChecks(o,f,cost.slip).confirm;
 if(p.volatility&&p.volatility!=='ANY'&&f.volatility!==p.volatility)return filtered('VOLATILITY');
 if(p.session&&p.session!=='ALL'){
  const hour=new Date(o.signalTime).getUTCHours(),start=Number(p.session.slice(0,2));if(hour<start||hour>=start+8)return filtered('UTC_SESSION');
 }
 if(p.fundingGuard&&checks.find(c=>c.key==='FUNDING')?.pass!==true)return filtered('FUNDING');
 if(p.oiIncrease&&(checks.find(c=>c.key==='OI')?.pass!==true||!(o.context.oiChangePct>0)))return filtered('OI_INCREASE');
 if(p.flow&&checks.find(c=>c.key==='CVD')?.pass!==true)return filtered('CVD');
 if(p.book&&['ORDER_BOOK','SPREAD'].some(key=>checks.find(c=>c.key===key)?.pass!==true))return filtered('BOOK');
 const adjusted=p.levels==='ATR'?{...o,sl:o.entryReference-sign*p.slAtr*f.atr,tp:o.entryReference+sign*p.tpAtr*f.atr}:o;
 if(adjusted.sl<=0||adjusted.tp<=0)return filtered('INVALID_LEVELS');
 return simulateV11(adjusted,bars,f,{pullback:p.entry==='PULLBACK',partial:p.partial,protect:p.protect,costFilter:p.costFilter},cost.slip,funding);
}
const compact=(o,p,c,r)=>({id:o.id,symbol:o.symbol,side:o.side,at:o.entryAt,preset:p.id,cost:c.id,status:r.status,reason:r.reason,net:r.net??null,fees:r.fees??0,slippageCost:r.slippageCost??0,funding:r.funding??0,closedAt:r.closedAt??null,entry:r.entry??null,exit:r.exit??null});
export async function evaluate16(prepared,presets,cancelled=()=>false){
 const result=[];
 for(const [i,item] of prepared.entries()){
  if(i%2===0){await yieldNow();if(cancelled())throw Error('Testi u anulua')}
  for(const p of [control,...presets])for(const c of COSTS)result.push(compact(item.o,p,c,simulatePreset(item,p,c)));
 }
 return result;
}
export function summarize16(rows,presets,boundary){
 return [control,...presets].map(p=>{
  const costs=COSTS.map(c=>{const all=rows.filter(r=>r.preset===p.id&&r.cost===c.id);return {id:c.id,overall:metric(all),late:metric(boundary===null?[]:all.filter(r=>r.at>=boundary))}});
  const relevant=costs.filter(c=>c.id!=='low'),sets=relevant.flatMap(c=>[c.overall,c.late]);
  const bad=sets.some(m=>m.gaps>0),enough=relevant.every(c=>c.overall.closed>=50&&c.late.closed>=20);
  const viable=sets.every(m=>m.net>0&&(m.profitFactor>1||(m.losses===0&&m.wins>0)));
  const verdict=bad?'DATA_GAP':!enough?'INSUFFICIENT':viable?'CANDIDATE':'REJECTED';
  return {id:p.id,name:p.name,costs,verdict};
 });
}
function boundaryOf(cases){const ordered=[...cases].sort((a,b)=>a.entryAt-b.entryAt);return ordered.length>1?ordered[Math.floor(ordered.length*7/10)].entryAt:null}
export function mergeObservations(live,archived){
 const rows=new Map(),conflict=new Set();let duplicates=0,invalid=0;
 // Prefer the current collector record when immutable signal fields match.
 const key=o=>JSON.stringify([o.symbol,o.side,o.observedAt,o.signalTime,o.entryAt,o.entryReference,o.sl,o.tp,o.score??null,o.context??null]);
 for(const o of [...live,...archived]){
  if(!valid(o)){invalid++;continue}
  if(rows.has(o.id)){duplicates++;if(key(rows.get(o.id))!==key(o))conflict.add(o.id)}
  else rows.set(o.id,o);
 }
 return {rows:[...rows.values()].filter(o=>!conflict.has(o.id)),duplicates,conflicts:conflict.size,invalid};
}
export function createStrategy16({dataDir,source,archiveSource=null,sourceEnabled=()=>true,external=true,otherBusy=()=>false,clock=Date.now,prepare=prepareReplay}){
 const file=path.join(dataDir,'strategy16.json');
 let state={version:1,presets:[],reports:[],forward:null},storageError=null,job={status:'IDLE'},cancel=false,busy=false,lastEval=0;
 try{if(fs.existsSync(file)){const x=JSON.parse(fs.readFileSync(file,'utf8'));if(x.version!==1||!Array.isArray(x.presets)||!Array.isArray(x.reports)||x.presets.length>MAX_PRESETS||x.reports.length>MAX_REPORTS||x.forward&&(!Array.isArray(x.forward.cases)||!Array.isArray(x.forward.presets)||x.forward.cases.length>MAX_STUDY))throw Error('Format');state=x}}catch{storageError='Arkivi V16 nuk lexohet; nuk mbishkruhet.'}
 function writable(){if(storageError)throw Error(storageError)}
 function write(next){writable();try{fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600});fs.renameSync(file+'.tmp',file);state=next}catch{storageError='Ruajtja V16 dështoi; ndaluar vetëm V16.';throw Error(storageError)}}
 function appendReport(s,r){s.reports=[r,...s.reports].slice(0,MAX_REPORTS)}
 function select(ids){if(!Array.isArray(ids)||ids.length<1||ids.length>MAX_SELECTED||new Set(ids).size!==ids.length)throw Error('Zgjidh 1–6 variante.');return ids.map(id=>{const p=state.presets.find(p=>p.id===id);if(!p)throw Error('Varianti mungon.');return structuredClone(p)})}
 function add(x){const p=validatePreset(x);if(state.presets.length>=MAX_PRESETS)throw Error('Kufiri: 12 variante. Hiq një variant nga lista.');const next=structuredClone(state);next.presets.push({...p,id:randomUUID(),createdAt:clock()});write(next);return view()}
 function addTemplates(){
  const templates=TEMPLATES17.map(validatePreset),key=p=>JSON.stringify(Object.fromEntries(Object.entries(validatePreset(p)).filter(([k])=>k!=='name')));
  const seen=new Set(state.presets.map(key)),fresh=templates.filter(p=>!seen.has(key(p)));
  if(state.presets.length+fresh.length>MAX_PRESETS)throw Error('Duhen '+fresh.length+' vende të lira për modelet.');
  if(!fresh.length)return view();const next=structuredClone(state);next.presets.push(...fresh.map(p=>({...p,id:randomUUID(),createdAt:clock()})));write(next);return view();
 }
 function remove(id){if(!state.presets.some(p=>p.id===id))throw Error('Varianti mungon.');write({...state,presets:state.presets.filter(p=>p.id!==id)});return view()}
 function forwardReport(f,full=false){
  if(!f)return null;
  const prospective=f.cases.filter(c=>c.beforeEntry),evaluated=prospective.filter(c=>c.status==='DONE'),rows=evaluated.flatMap(c=>c.rows);
  // Boundary includes every prospectively registered signal, not only winners or completed cases.
  const boundary=boundaryOf(prospective.map(c=>c.o));
  return {id:f.id,kind:'FORWARD',presets:f.presets,days:f.days??14,maxCases:f.maxCases??120,startedAt:f.startedAt,endedAt:f.endedAt,enabled:f.enabled,registered:f.cases.length,beforeEntry:prospective.length,lateRegistered:f.cases.length-prospective.length,pending:prospective.filter(c=>c.status==='PENDING').length,evaluated:evaluated.length,gaps:rows.filter(r=>r.status==='DATA_GAP'&&r.preset==='baseline'&&r.cost==='base').length,boundary,summary:summarize16(rows,f.presets,boundary),...(full?{cases:f.cases,rows}:{})};
 }
 const reportView=r=>{const {rows,cases,...rest}=r;return rest};
 function view(){return {version:'0.18.0',execution:false,external,sourceEnabled:sourceEnabled(),storageError,job,presets:state.presets,forward:forwardReport(state.forward),reports:state.reports.map(reportView),limits:{presets:MAX_PRESETS,selected:MAX_SELECTED,cases:MAX_STUDY,reports:MAX_REPORTS,days:30},busy}}
 function report(){return {...view(),forward:forwardReport(state.forward,true),reports:state.reports}}
 function run(x){
  writable();if(!external)throw Error('Të dhënat e jashtme janë OFF.');if(busy||otherBusy())throw Error('Prit testin tjetër.');
  const presets=select(x.ids),useArchive=x.source==='ARCHIVE';
  if(x.source!==undefined&&!['LIVE','ARCHIVE'].includes(x.source))throw Error('Burim jo i vlefshëm.');
  if(useArchive&&!archiveSource)throw Error('Arkivi rezervë mungon.');
  const opts=validateReplay(x,useArchive),realNow=clock();
  let endAt=realNow;
  if(x.endDate){if(typeof x.endDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.endDate))throw Error('Data UTC jo e vlefshme.');endAt=Date.parse(x.endDate+'T00:00:00Z');if(!finite(endAt)||new Date(endAt).toISOString().slice(0,10)!==x.endDate||endAt>realNow||endAt<realNow-90*D)throw Error('Data duhet brenda 90 ditëve të kaluara.');}
  if(!useArchive&&endAt<realNow-14*D)throw Error('Përdor arkivin rezervë për datat më të vjetra.');
  cancel=false;busy=true;const id=randomUUID();job={id,status:'RUNNING',startedAt:clock(),completed:0,total:0};
  (async()=>{try{
   let observations=source()?.observations??[],sourceMeta=null;
   if(useArchive){
    const saved=await archiveSource({from:endAt-opts.days*D,to:endAt});const live=observations.filter(o=>o.observedAt>=endAt-opts.days*D&&o.observedAt<=endAt),m=mergeObservations(live,saved.observations);
    observations=m.rows;sourceMeta={files:saved.files,invalidFiles:saved.invalid,duplicates:m.duplicates,conflicts:m.conflicts,invalid:m.invalid,complete:false};
   }
   const prepared=await prepare(observations,opts,{clock:()=>endAt,extended:useArchive,progress:p=>{job={...job,...p}},cancelled:()=>cancel});
   const rows=await evaluate16(prepared.prepared,presets,()=>cancel);if(cancel)throw Error('Testi u anulua');
   const {selection:s}=prepared,next=structuredClone(state);appendReport(next,{id,kind:'REPLAY',createdAt:clock(),options:{...opts,source:useArchive?'ARCHIVE':'LIVE',endAt},sourceMeta,presets,selected:s.selected.length,invalid:s.invalid,immature:s.immature,truncated:s.truncated,boundary:s.boundary,summary:summarize16(rows,presets,s.boundary),rows});write(next);job={...job,status:'DONE',finishedAt:clock()};
  }catch(e){job={...job,status:cancel?'CANCELLED':'ERROR',error:e.message,finishedAt:clock()}}finally{busy=false}})();
  return view();
 }
 function cancelRun(){if(job.status!=='RUNNING')throw Error('Nuk ka Replay V16 në proces.');cancel=true;return view()}
 function startForward(ids,options={}){
  writable();if(!external||!sourceEnabled())throw Error('Aktivizo Laboratorin LIVE.');if(state.forward?.enabled||busy||state.forward?.cases.some(c=>c.status==='PENDING'))throw Error('Ndalo eksperimentin dhe prit rastet e regjistruara.');
  const days=options.days??14,maxCases=options.maxCases??120;
  if(![7,14,30].includes(days)||![120,240].includes(maxCases))throw Error('Zgjidh 7/14/30 ditë dhe 120/240 raste.');
  const presets=select(ids),next=structuredClone(state),now=clock();
  if(next.forward){const archived=forwardReport(next.forward,true);archived.cases=archived.cases.map(({rows,...c})=>c);appendReport(next,archived)}
  next.forward={id:randomUUID(),presets,days,maxCases,startedAt:now,endedAt:null,enabled:true,cases:[]};write(next);return view();
 }
 function stopForward(){if(!state.forward?.enabled)throw Error('Nuk ka eksperiment aktiv.');const next=structuredClone(state);next.forward.enabled=false;next.forward.endedAt=clock();write(next);return view()}
 async function tick(){
  if(!external||storageError||!state.forward)return;
  const now=clock(),f=state.forward;
  if(f.enabled){
   const next=structuredClone(state),n=next.forward,ids=new Set(n.cases.map(c=>c.o.id)),max=n.maxCases??120,end=n.startedAt+(n.days??14)*D;let changed=false;
   if(sourceEnabled())for(const o of (source()?.observations??[]).filter(valid).sort((a,b)=>a.observedAt-b.observedAt)){
    if(n.cases.length>=max||o.observedAt<n.startedAt||o.observedAt>=end||o.observedAt>now||ids.has(o.id))continue;
    const beforeEntry=now<o.entryAt;ids.add(o.id);
    const observation={id:o.id,symbol:o.symbol,side:o.side,observedAt:o.observedAt,signalTime:o.signalTime,entryAt:o.entryAt,entryReference:o.entryReference,sl:o.sl,tp:o.tp,score:o.score,context:o.context};
    n.cases.push({o:structuredClone(observation),registeredAt:now,beforeEntry,status:beforeEntry?'PENDING':'LATE',attempts:0});changed=true;
   }
   if(n.cases.length>=max||now>=end){n.enabled=false;n.endedAt=now;changed=true}
   if(changed)write(next);
  }
  // Continue already registered cases after stop, never register new ones. Historical jobs yield priority.
  if(busy||otherBusy()||now-lastEval<M)return;
  const current=state.forward,c=current.cases.find(c=>c.status==='PENDING'&&c.o.entryAt+62*M<=now&&(!c.retryAt||c.retryAt<=now));
  if(!c)return;busy=true;lastEval=now;
  let verified=null;
  try{
   const prep=await prepare([c.o],{days:14,maxCases:30},{clock});
   const rows=await evaluate16(prep.prepared,current.presets);verified=rows.length?rows:null;
   if(!rows.length||rows.some(r=>r.status==='DATA_GAP'))throw Error('Historiku i rastit nuk u verifikua.');
   const next=structuredClone(state),target=next.forward.cases.find(x=>x.o.id===c.o.id);target.rows=rows;target.status='DONE';target.resolvedAt=clock();write(next);
  }catch(e){if(!storageError){
   const exhausted=c.attempts+1>=3||now-c.o.observedAt>=14*D;
   const missing=exhausted?(verified??await evaluate16([{o:c.o}],current.presets)):null;
   if(!storageError){const next=structuredClone(state),target=next.forward.cases.find(x=>x.o.id===c.o.id);target.attempts++;target.lastError=e.message;target.retryAt=now+5*M;if(missing){target.rows=missing;target.status='DONE';target.resolvedAt=clock()}write(next)}
  }}finally{busy=false}
 }
 return {view,report,add,addTemplates,remove,run,cancelRun,startForward,stopForward,tick,isBusy:()=>busy};
}
