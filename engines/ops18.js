// Operational monitoring and immutable daily research summaries; no exchange transport.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
const M=60000,D=1440*M,MiB=1024*1024;
const finite=x=>typeof x==='number'&&Number.isFinite(x),utc=t=>new Date(t).toISOString().slice(0,10);
const fresh=(t,now,limit=3*M)=>finite(t)&&t<=now+1000&&now-t<=limit;
const configDefault=()=>({alerts:false,dailyReport:true});
const empty=()=>({version:1,config:configDefault(),latest:null,buckets:[],reports:[],events:[],problem:null,resourceProblem:null});
const summaries=rows=>{
 const done=rows.filter(r=>r.status==='CLOSED'&&finite(r.net)),wins=done.filter(r=>r.net>0),loss=-done.filter(r=>r.net<0).reduce((s,r)=>s+r.net,0);
 return {cases:rows.length,closed:done.length,wins:wins.length,net:done.length?done.reduce((s,r)=>s+r.net,0):null,winRate:done.length?100*wins.length/done.length:null,profitFactor:loss>0?wins.reduce((s,r)=>s+r.net,0)/loss:null,filtered:rows.filter(r=>['FILTERED','SKIPPED'].includes(r.status)).length,pending:rows.filter(r=>r.status==='PENDING'||r.status==='AWAIT_FUNDING').length,unknown:rows.filter(r=>!['CLOSED','FILTERED','SKIPPED','PENDING','AWAIT_FUNDING'].includes(r.status)||r.status==='CLOSED'&&!finite(r.net)).length};
};
export function collector18({research,now,external=true,startedAt,archiveAt=null}){
 if(!external)return 'DISABLED';
 if(research.storageError)return 'STORAGE_ERROR';
 if(!research.enabled)return 'OFF';
 if(!fresh(research.lastAttempt,now)||!fresh(archiveAt,now)){
  if(finite(startedAt)&&now-startedAt<3*M)return 'STARTING';
  return 'STALE';
 }
 const latest=Array.isArray(research.latest)?research.latest:[];
 if(research.lastError||['BTCUSDT','ETHUSDT'].some(symbol=>!latest.some(r=>r.symbol===symbol&&r.status==='AVAILABLE'&&fresh(r.at,now))))return 'DEGRADED';
 return 'FRESH';
}
export async function resources18(dataDir,previous,now){
 const memory=process.memoryUsage(),cpu=process.cpuUsage(),wall=process.hrtime.bigint();
 let cpuPct=null;if(previous){const elapsed=Number(wall-previous.wall)/1000;if(elapsed>0)cpuPct=100*((cpu.user+cpu.system)-(previous.cpu.user+previous.cpu.system))/elapsed}
 const memoryLimit=process.constrainedMemory?.()||null;let disk=null;
 try{const st=await fs.statfs(dataDir);const total=st.blocks*st.bsize,free=st.bavail*st.bsize;if(total>0&&free>=0)disk={total,free,usedPct:100*(1-free/total)}}catch{}
 return {sample:{at:now,cpuPct,rss:memory.rss,heapUsed:memory.heapUsed,heapTotal:memory.heapTotal,memoryLimit,disk,uptimeSec:process.uptime()},next:{cpu,wall}};
}
export function resourceWarnings(r){
 const out=[];
 if(!r.disk)out.push('DISK_UNKNOWN');
 else if(r.disk.free<128*MiB||r.disk.usedPct>=90)out.push('DISK_LOW');
 if(r.memoryLimit&&r.rss/r.memoryLimit>=.8)out.push('MEMORY_HIGH');
 if(r.cpuPct!=null&&r.cpuPct>=85)out.push('CPU_HIGH');
 return out;
}
export function dailyReport18({day,now,bucket,observations=[],forward=null}){
 const from=Date.parse(day+'T00:00:00Z'),to=from+D;
 if(!finite(from)||utc(from)!==day||to>now)throw Error('UTC day');
 const inDay=o=>finite(o.entryAt)&&o.entryAt>=from&&o.entryAt<to;
 const o=observations.filter(inDay);
 const variants=[];
 if(forward&&Array.isArray(forward.rows)&&Array.isArray(forward.presets)){
  for(const p of [{id:'baseline',name:'Origjinali'},...forward.presets])for(const cost of ['base','stress']){
   const rows=forward.rows.filter(r=>r.preset===p.id&&r.cost===cost&&finite(r.at)&&r.at>=from&&r.at<to);
   variants.push({id:p.id,name:p.name,cost,...summaries(rows)});
  }
 }
 return {day,createdAt:now,execution:false,complete:false,monitor:bucket??null,original:summaries(o),
  bySymbol:['BTCUSDT','ETHUSDT'].map(symbol=>({symbol,...summaries(o.filter(r=>r.symbol===symbol))})),
  forward:forward?{id:forward.id,variants}:null,notes:'Raste të pavarura virtuale sipas minutës së hyrjes UTC. Snapshot në kohën e krijimit; sinjale, funding dhe rezultate të vonuara mund të mungojnë. Vëzhgimet e monitorit nuk janë mbulim i plotë i tregut.'};
}
export function createOps18({dataDir,research,reportSource,forwardSource=()=>null,stateStatus=()=>null,external=true,clock=Date.now,startedAt=clock(),resources=resources18}){
 const file=path.join(dataDir,'ops18.json');
 let state=empty(),loaded=false,loading=null,storageError=null,busy=false,lastSample=null,cpuPrevious=null;
 async function init(){
  if(loaded)return;if(loading)return loading;
  loading=(async()=>{try{
   const s=JSON.parse(await fs.readFile(file,'utf8'));
   if(s.version!==1||typeof s.config?.alerts!=='boolean'||typeof s.config?.dailyReport!=='boolean'||!Array.isArray(s.reports)||s.reports.length>30||!Array.isArray(s.events)||s.events.length>100||!Array.isArray(s.buckets)||s.buckets.length>4||s.latest&&(!finite(s.latest.at)||!Array.isArray(s.latest.warnings))||s.events.some(e=>typeof e?.key!=='string'||e.kind!=='ops'||!finite(e.at)||typeof e.label!=='string')||s.buckets.some(b=>typeof b?.day!=='string'||!finite(b.lastCheck)||!finite(b.observedChecks)))throw Error('Schema');
   state=s;
  }catch(e){if(e.code!=='ENOENT')storageError='Konfigurimi Ops V18 nuk lexohet; nuk mbishkruhet.'}finally{loaded=true}})();
  return loading;
 }
 async function write(s){
  if(storageError)throw Error(storageError);
  try{await fs.writeFile(file+'.tmp',JSON.stringify(s),{mode:0o600});await fs.rename(file+'.tmp',file);state=s}
  catch{storageError='Ruajtja Ops V18 dështoi; nuk ndryshohet arkivi LIVE.';throw Error(storageError)}
 }
 async function getArchiveAt(now){
  let at=null;
  for(const d of [utc(now),utc(now-D)])try{const st=await fs.stat(path.join(dataDir,'research-'+d+'.ndjson'));if(st.isFile()&&st.size>0)at=Math.max(at??0,st.mtimeMs)}catch{}
  return at;
 }
 const makeEvent=(s,now,label)=>{if(!s.config.alerts)return;s.events=[...s.events,{key:'ops:'+randomUUID(),kind:'ops',at:now,due:now,label}].slice(-100)};
 async function tick(){
  await init();if(busy)return;busy=true;
  try{
   const now=clock(),r=research(),archiveAt=await getArchiveAt(now),usage=await resources(dataDir,cpuPrevious,now);cpuPrevious=usage.next;
   const status=collector18({research:r,now,archiveAt,external,startedAt}),warnings=resourceWarnings(usage.sample),mainError=stateStatus();
   if(mainError)warnings.push('STATE_RECOVERY');
   lastSample={at:now,status,archiveAt,cycleAt:r.lastAttempt??null,sampleCount:r.sampleCount??null,resources:usage.sample,warnings,mainStateError:!!mainError};
   if(storageError)return;
   const next=structuredClone(state),previous=next.latest;
   next.latest=lastSample;
   const day=utc(now);let b=next.buckets.find(x=>x.day===day);
   if(!b){b={day,observedChecks:0,freshChecks:0,nonFreshChecks:0,firstCheck:now,lastCheck:now,maxCheckGapSec:0};next.buckets=[...next.buckets,b].slice(-4)}
   b.observedChecks++;b[status==='FRESH'?'freshChecks':'nonFreshChecks']++;b.maxCheckGapSec=Math.max(b.maxCheckGapSec,(now-b.lastCheck)/1000);b.lastCheck=now;
   // A transient non-fresh check is displayed, but notify for confirmed problems; no repeated notifications while unchanged.
   if(['STALE','DEGRADED','STORAGE_ERROR'].includes(status)&&previous?.status===status&&next.problem!==status){next.problem=status;makeEvent(next,now,'Laboratori LIVE: '+status+'. Kontrollo Qendrën V18.')}
   else if(status==='FRESH'&&next.problem){next.problem=null;makeEvent(next,now,'Laboratori LIVE: matjet janë përsëri të freskëta.')}
   else if(['OFF','DISABLED'].includes(status))next.problem=null;
   const issue=warnings.slice().sort().join(',');
   if(previous?.warnings?.slice().sort().join(',')===issue&&next.resourceProblem!==issue){if(issue)makeEvent(next,now,'Kontrolli i serverit: '+issue+'.');else if(next.resourceProblem)makeEvent(next,now,'Kontrolli i serverit: paralajmërimet u pastruan.');next.resourceProblem=issue}
   if(next.config.dailyReport&&now% D>=2*60*M){
    const yesterday=utc(now-D);
    if(!next.reports.some(x=>x.day===yesterday)){
     try{const source=reportSource(),f=forwardSource();
     const daily=dailyReport18({day:yesterday,now,bucket:next.buckets.find(x=>x.day===yesterday),observations:source?.observations??[],forward:f});
     next.reports=[daily,...next.reports].slice(0,30);
     makeEvent(next,now,'Raporti ditor UTC '+yesterday+' është gati. Hap Qendrën V18.');}catch{/* report remains pending; monitor still persists */}
    }
   }
   await write(next);
  }finally{busy=false}
 }
 async function view(){await init();const now=clock(),s=lastSample??state.latest,stale=!lastSample||!s||!fresh(s.at,now);return {version:'0.18.0',execution:false,config:state.config,latest:s,stale,storageError,busy,reports:state.reports.map(r=>({day:r.day,createdAt:r.createdAt,original:r.original,monitor:r.monitor})),lastAlert:state.events.at(-1)??null};}
 async function configure(x){
  await init();if(storageError||busy)throw Error(storageError||'Prit kontrollin aktual.');
  if(typeof x.alerts!=='boolean'||typeof x.dailyReport!=='boolean')throw Error('Zgjedhje jo e vlefshme.');
  busy=true;try{const next=structuredClone(state);if(x.alerts&&!next.config.alerts){next.problem=null;next.resourceProblem=null}next.config={alerts:x.alerts,dailyReport:x.dailyReport};if(!x.alerts)next.events=[];await write(next)}finally{busy=false}return view();
 }
 async function report(day){await init();return state.reports.find(r=>r.day===day)??null}
 function events(now){return state.config.alerts&&!storageError?state.events.filter(e=>e.at<=now&&now-e.at<=15*M):[]}
 async function health(){
  const v=await view(),status=v.stale?'UNKNOWN':v.latest.status,ok=status==='FRESH'&&!v.storageError&&!v.latest?.mainStateError&&!v.latest?.warnings?.includes('DISK_LOW');return {ok,status,checkedAt:v.latest?.at??null,execution:false};
 }
 return {tick,view,configure,report,events,health};
}
