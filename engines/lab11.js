// Prospective registry of scanner signals and subsequent historical-candle evaluation.
// This is a separate virtual experiment, not an exchange-connected execution engine.
import fs from 'node:fs';
import path from 'node:path';
import {runReplay,VARIANTS,COSTS} from './replay.js';
const M=60000,RETENTION=14*1440*M,CAP=300;
const ids=['baseline','timing',...VARIANTS.filter(v=>v.v11).map(v=>v.id)];
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const initial=()=>({version:1,enabled:false,startedAt:null,cases:[],capacityFull:false});
function validState(x){
 return x?.version===1&&typeof x.enabled==='boolean'&&(x.startedAt===null||finite(x.startedAt))&&Array.isArray(x.cases)&&x.cases.length<=CAP&&x.cases.every(c=>typeof c.id==='string'&&finite(c.registeredAt)&&finite(c.observation?.observedAt)&&c.observation.id===c.id&&finite(c.observation.entryAt)&&['PENDING','DONE','DATA_GAP'].includes(c.status)&&Number.isInteger(c.attempts)&&c.attempts>=0&&(c.status!=='DONE'||Array.isArray(c.results)))&&new Set(x.cases.map(c=>c.id)).size===x.cases.length;
}
function stats(rows){
 const done=rows.filter(x=>x?.status==='CLOSED'&&finite(x.net)),wins=done.filter(x=>x.net>0),loss=done.filter(x=>x.net<0).reduce((s,x)=>s-x.net,0);
 return {cases:rows.length,closed:done.length,filtered:rows.filter(x=>x?.status==='FILTERED'||x?.status==='SKIPPED').length,gaps:rows.filter(x=>!x||x.status==='DATA_GAP').length,net:done.length?done.reduce((s,x)=>s+x.net,0):null,winRate:done.length?100*wins.length/done.length:null,profitFactor:loss>0?wins.reduce((s,x)=>s+x.net,0)/loss:null,partial:done.filter(x=>x.partialDone).length};
}
export function createLab11({dataDir,source,external=true,clock=Date.now,evaluate=runReplay,otherBusy=()=>false}){
 const file=path.join(dataDir,'lab11.json');let state=initial(),storageError=null,lastError=null,busy=false,generation=0,lastCheck=null,nextTry=0,nextEvaluationAt=0,sourceEnabled=null;
 try{if(fs.existsSync(file)){const x=JSON.parse(fs.readFileSync(file,'utf8'));if(!validState(x))throw Error('Schema');state=x}}
 catch{storageError='Arkivi V11 nuk lexohet; nuk mbishkruhet.'}
 const save=()=>{
  if(storageError)throw Error(storageError);
  try{const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});fs.renameSync(tmp,file)}
  catch{storageError='Ruajtja V11 dështoi; arkivi i laboratorit kryesor nuk preket.';throw Error(storageError)}
 };
 const active=()=>state.enabled&&external&&!storageError;
 function toggle(enabled){
  if(typeof enabled!=='boolean')throw Error('Vlerë jo e vlefshme');
  if(storageError)throw Error(storageError);
  if(enabled&&!external)throw Error('Të dhënat e jashtme janë të çaktivizuara');
  if(enabled!==state.enabled){generation++;state.enabled=enabled;if(enabled){state.startedAt=clock();nextTry=0;nextEvaluationAt=0}save()}
  return view();
 }
 function capture(report,now){
  let changed=false;
  const kept=state.cases.filter(c=>c.observation.observedAt>=now-RETENTION);
  if(kept.length!==state.cases.length){state.cases=kept;changed=true}
  const known=new Set(state.cases.map(c=>c.id));
  const rows=(report?.observations||[]).filter(o=>typeof o?.id==='string'&&o.id.length<=120&&['BTCUSDT','ETHUSDT'].includes(o.symbol)&&['LONG','SHORT'].includes(o.side)&&finite(o.observedAt)&&o.observedAt>=state.startedAt&&o.observedAt>=now-RETENTION&&o.observedAt<=now&&finite(o.entryAt)&&o.entryAt===(Math.floor(o.observedAt/M)+1)*M&&!known.has(o.id)).sort((a,b)=>a.observedAt-b.observedAt);
  for(const o of rows){if(known.has(o.id))continue;if(state.cases.length>=CAP)break;known.add(o.id);
   const observation=structuredClone(o);
   // Keep only fields available at signal recording; never use original outcome for decisions.
   for(const k of ['net','gross','fees','funding','closedAt','entry','exit','qty','reason'])delete observation[k];
   observation.status='PENDING';
   state.cases.push({id:o.id,observation,registeredAt:now,beforeEntry:now<o.entryAt,status:'PENDING',attempts:0,results:null});changed=true
  }
  const full=state.cases.length>=CAP;if(full!==state.capacityFull){state.capacityFull=full;changed=true}
  if(changed)save();
 }
 async function tick(){
  if(!active()||busy)return;
  const now=clock(),g=generation;lastCheck=now;
  let report;try{report=source()}catch{lastError='Burimi i sinjaleve mungon';return}
  sourceEnabled=!!report?.enabled;if(!sourceEnabled)return;
  try{capture(report,now)}catch{return}
  // Do not compete with manual replay/backtest; remain capturing while those are active.
  if(otherBusy()||now<nextTry||now<nextEvaluationAt)return;
  const c=state.cases.find(x=>x.status==='PENDING'&&now>=x.observation.entryAt+62*M);
  if(!c)return;
  busy=true;nextEvaluationAt=now+M;
  try{
   const r=await evaluate([c.observation],{days:14,maxCases:30},{clock,cancelled:()=>g!==generation||!active()});
   if(g!==generation||!active())return;
   c.attempts++;
   const results=r.results?.filter(x=>ids.includes(x.variant)).map(x=>{const row=x.rows?.[0];return {variant:x.variant,cost:x.cost,status:row?.status??'DATA_GAP',reason:row?.reason??'UNVERIFIED',net:finite(row?.net)?row.net:null,partialDone:!!row?.partialDone,waitMinutes:row?.waitMinutes??null,closedAt:row?.closedAt??null}});
   if(r.selected!==1||results?.length!==ids.length*COSTS.length||results.some(x=>x.status==='DATA_GAP')){
    c.lastError='Qirinjtë ose funding nuk u verifikuan';if(c.attempts>=3){c.status='DATA_GAP';c.results=results??null}
    nextTry=clock()+5*M;
   }else{c.status='DONE';c.results=results;c.evaluatedAt=clock();lastError=null}
   save();
  }catch(e){
   if(g!==generation||!active())return;
   lastError=/rate limit/i.test(e.message||'')?'Binance rate limit; prit 5 minuta.':'Vlerësimi V11 dështoi; provohet më vonë.';
   nextTry=clock()+5*M;
   // Rate-limit/transient exceptions never invent a result; record failed attempts with cap.
   c.attempts++;c.lastError=lastError;if(c.attempts>=3)c.status='DATA_GAP';try{save()}catch{}
  }finally{busy=false}
 }
 function view(){
  const now=clock(),cases=state.cases.filter(c=>c.observation.observedAt>=now-RETENTION),prospective=cases.filter(c=>c.beforeEntry&&c.status==='DONE');
  const summary=ids.map(id=>{const v=VARIANTS.find(v=>v.id===id);return {id,name:v.name,costs:COSTS.map(cost=>({id:cost.id,...stats(prospective.map(c=>c.results.find(r=>r.variant===id&&r.cost===cost.id)))}))}});
  return {version:'0.11.0',enabled:active(),external,storageError,lastError,busy,lastCheck,sourceEnabled,startedAt:state.startedAt,capacityFull:state.capacityFull,total:cases.length,beforeEntry:cases.filter(c=>c.beforeEntry).length,lateRegistered:cases.filter(c=>!c.beforeEntry).length,pending:cases.filter(c=>c.status==='PENDING').length,done:cases.filter(c=>c.status==='DONE').length,gaps:cases.filter(c=>c.status==='DATA_GAP').length,summary,cases:cases.slice(-50).reverse().map(c=>({id:c.id,symbol:c.observation.symbol,side:c.observation.side,at:c.observation.observedAt,registeredAt:c.registeredAt,beforeEntry:c.beforeEntry,status:c.status,attempts:c.attempts,lastError:c.lastError??null,results:c.results})),execution:false};
 }
 function report(){return {...view(),cases:state.cases.filter(c=>c.observation.observedAt>=clock()-RETENTION)}}
 return {toggle,tick,view,report,isBusy:()=>busy};
}
