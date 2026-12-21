// Optional read-only copy of completed UTC days into a bounded persistent vault.
// Does not change the collector, retention, counters, or original files.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const D=86400000,MiB=1024*1024,FILE_LIMIT=6*MiB,MIN_FREE=128*MiB,INTERVAL=60000;
const iso=t=>new Date(t).toISOString().slice(0,10),pattern=/^(?:research-\d{4}-\d{2}-\d{2}\.ndjson|signals-\d{4}-\d{2}-\d{2}\.json)$/;
const digest=b=>createHash('sha256').update(b).digest('hex');
const defaultConfig=()=>({version:1,enabled:false,limitMiB:64});
export function createArchive17({dataDir,source,clock=Date.now,freeBytes=async dir=>{const s=await fs.statfs(dir);return s.bavail*s.bsize}}){
 const dir=path.join(dataDir,'archive17'),configPath=path.join(dir,'config.json');
 let config=defaultConfig(),loaded=false,loadPromise=null,error=null,busy=false,lastAt=null,lastSaved=null,blocked=null;
 async function init(){
  if(loaded)return;if(loadPromise){await loadPromise;return}
  loadPromise=(async()=>{try{const raw=await fs.readFile(configPath,'utf8'),c=JSON.parse(raw);if(c.version!==1||typeof c.enabled!=='boolean'||![16,32,64].includes(c.limitMiB))throw Error('Schema');config=c}catch(e){if(e.code!=='ENOENT')error='Konfigurimi i arkivit nuk lexohet; nuk mbishkruhet.'}finally{loaded=true}})();
  await loadPromise;
 }
 async function inventory(){
  let names;try{names=await fs.readdir(dir)}catch(e){if(e.code==='ENOENT')return [];throw e}
  const records=[];
  for(const name of names.filter(n=>pattern.test(n)).sort()){
   const p=path.join(dir,name),st=await fs.lstat(p);
   if(!st.isFile()||st.isSymbolicLink())throw Error('Skedar jo i verifikueshëm në arkivin rezervë.');
   records.push({name,bytes:st.size,modifiedAt:st.mtimeMs});
  }
  return records;
 }
 async function view(){
  await init();
  try{const records=await inventory();return {version:'0.18.0',execution:false,enabled:config.enabled,limitMiB:config.limitMiB,bytes:records.reduce((n,r)=>n+r.bytes,0),files:records,lastAt,lastSaved,busy,error,blocked}}
  catch{return {version:'0.18.0',execution:false,enabled:config.enabled,limitMiB:config.limitMiB,bytes:null,files:[],lastAt,lastSaved,busy,error:'Lista e kopjeve rezervë nuk u verifikua.',blocked}}
 }
 async function configure(input){
  await init();if(error)throw Error(error);if(busy)throw Error('Prit kopjimin aktual.');
  if(typeof input.enabled!=='boolean'||![16,32,64].includes(input.limitMiB))throw Error('Zgjidh ON/OFF dhe kufirin 16, 32 ose 64 MiB.');
  busy=true;try{
   const next={version:1,enabled:input.enabled,limitMiB:input.limitMiB};
   await fs.mkdir(dir,{recursive:true,mode:0o700});
   await fs.writeFile(configPath+'.tmp',JSON.stringify(next),{mode:0o600});
   await fs.rename(configPath+'.tmp',configPath);config=next;blocked=null;
  }finally{busy=false}
  return view();
 }
 // Copy at most ONE file per minute. Source daily raw files are never deleted here.
 async function tick(){
  await init();if(!config.enabled||error||busy)return;
  const now=clock();if(lastAt!==null&&now-lastAt<INTERVAL)return;
  busy=true;lastAt=now;blocked=null;
  try{
   await fs.mkdir(dir,{recursive:true,mode:0o700});
   const files=await inventory(),existing=new Set(files.map(r=>r.name)),today=iso(now),signalCutoff=iso(now-2*D);
   const all=(await fs.readdir(dataDir)).filter(n=>/^research-\d{4}-\d{2}-\d{2}\.ndjson$/.test(n)&&n.slice(9,19)<today).sort();
   // Oldest available source first. Pair each raw day with a signal snapshot only when it is at least 48h old by UTC day.
   let target=null;
   for(const name of all){
    const d=name.slice(9,19),s='signals-'+d+'.json';
    if(!existing.has(name)){target={name,day:d,type:'raw'};break}
    if(d<signalCutoff&&!existing.has(s)){target={name:s,day:d,type:'signals'};break}
   }
   if(!target)return;
   const total=files.reduce((n,r)=>n+r.bytes,0);
   if(total>=config.limitMiB*MiB){blocked='Kufiri i arkivit u arrit. Kopjet nuk fshihen automatikisht.';return}
   let buffer;
   if(target.type==='raw'){
    const p=path.join(dataDir,target.name),a=await fs.lstat(p);
    if(!a.isFile()||a.isSymbolicLink()||a.size>FILE_LIMIT||a.size===0)throw Error('Skedari burimor jashtë kufirit.');
    buffer=await fs.readFile(p);const b=await fs.lstat(p);
    if(a.size!==b.size||a.mtimeMs!==b.mtimeMs||buffer.length!==a.size){blocked='Burimi ndryshoi gjatë leximit. Provohet përsëri.';return}
   }else{
    const report=source(),observations=(report?.observations??[]).filter(o=>Number.isFinite(o.observedAt)&&iso(o.observedAt)===target.day);
    buffer=Buffer.from(JSON.stringify({version:1,kind:'OBSERVATION_SNAPSHOT',day:target.day,copiedAt:now,sourceRetentionDays:14,complete:false,observations}));
    if(buffer.length>FILE_LIMIT)throw Error('Kopja e sinjaleve kalon kufirin.');
   }
   if(total+buffer.length>config.limitMiB*MiB){blocked='Kufiri i arkivit nuk lejon skedarin e radhës.';return}
   const free=await freeBytes(dir);
   if(!Number.isFinite(free)||free-buffer.length<MIN_FREE){blocked='Hapësira e lirë nuk u verifikua ose mbetet nën rezervën 128 MiB.';return}
   // Atomic link: never overwrite a previous backup, even if a duplicate arrives.
   const temp=path.join(dir,target.name+'.tmp'),dest=path.join(dir,target.name);
   try{await fs.writeFile(temp,buffer,{mode:0o600});await fs.link(temp,dest);lastSaved={name:target.name,bytes:buffer.length,sha256:digest(buffer),at:now}}
   finally{await fs.unlink(temp).catch(()=>{})}
  }catch(e){blocked='Kopja nuk u krijua: '+(e.code??'kontrolli i burimit dështoi')+'.'}
  finally{busy=false}
 }
 async function download(name){
  await init();if(typeof name!=='string'||!pattern.test(name))return null;
  const file=path.join(dir,name);
  try{const st=await fs.lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>FILE_LIMIT)return null;const buffer=await fs.readFile(file);if(buffer.length!==st.size)return null;return {buffer,name,sha256:digest(buffer)}}catch{return null}
 }
 async function observations({from,to}){
  await init();
  if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>60*D)throw Error('Periudhë arkivi e pavlefshme.');
  const records=(await inventory()).filter(r=>/^signals-/.test(r.name)&&r.name.slice(8,18)>=iso(from)&&r.name.slice(8,18)<=iso(to));
  if(records.reduce((n,r)=>n+r.bytes,0)>64*MiB)throw Error('Arkivi i zgjedhur kalon kufirin e leximit.');
  const rows=[],files=[],invalid=[];
  for(const r of records){
   try{const file=await download(r.name);if(!file)throw Error();const x=JSON.parse(file.buffer);
    const d=r.name.slice(8,18);
    if(x.version!==1||x.kind!=='OBSERVATION_SNAPSHOT'||x.day!==d||!Array.isArray(x.observations)||x.observations.length>2000||x.observations.some(o=>!Number.isFinite(o?.observedAt)||iso(o.observedAt)!==d))throw Error();
    rows.push(...x.observations.filter(o=>o.observedAt>=from&&o.observedAt<=to));files.push(d);
   }catch{invalid.push(r.name)}
   if(rows.length>10000)throw Error('Mbi 10 000 sinjale në arkiv.');
  }
  return {observations:rows,files,invalid,complete:false};
 }
 return {view,configure,tick,download,observations};
}
