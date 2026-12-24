// Opt-in Web Push: capabilities are enforced on the server, never in notification payloads.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,createECDH,ECDH,randomBytes} from 'node:crypto';
import {generateVAPIDKeys,sendNotification} from 'web-push';
const MIN=60000,HOUR=60*MIN,DAY=24*HOUR;
const MAX_DEVICES=100, MAX_PER_USER=3, MAX_SEEN=512, MAX_HISTORY=50;
const PROVIDERS=new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com']);
const hash=x=>createHash('sha256').update(String(x)).digest('base64url');
const decode=(value,length)=>{
 if(typeof value!=='string'||value.length>200||!/^[A-Za-z0-9_-]+$/.test(value))throw Error('Çelës push jo i vlefshëm');
 const b=Buffer.from(value,'base64url');if(b.length!==length||b.toString('base64url')!==value)throw Error('Çelës push jo i vlefshëm');return b;
};
function validVapid(keys){
 const pub=decode(keys?.publicKey,65),priv=decode(keys?.privateKey,32),ec=createECDH('prime256v1');
 ec.setPrivateKey(priv);if(!ec.getPublicKey().equals(pub))throw Error('Çelësat VAPID nuk përputhen');
 return keys;
}
export function validateSubscription(raw){
 if(!raw||typeof raw.endpoint!=='string'||raw.endpoint.length>2048)throw Error('Adresa push jo e vlefshme');
 let url;try{url=new URL(raw.endpoint)}catch{throw Error('Adresa push jo e vlefshme')}
 // A client-provided URL must never be an arbitrary server-side HTTP destination.
 if(url.protocol!=='https:'||!PROVIDERS.has(url.hostname)||url.username||url.password||url.port||url.hash||url.search||url.pathname==='/')throw Error('Shërbimi push nuk mbështetet; provo Chrome në Android.');
 if(url.href!==raw.endpoint)throw Error('Adresa push jo e vlefshme');
 const p=decode(raw.keys?.p256dh,65),a=decode(raw.keys?.auth,16);
 if(p[0]!==4)throw Error('Çelës push jo i vlefshëm');
 try{ECDH.convertKey(p,'prime256v1')}catch{throw Error('Çelës push jo i vlefshëm')}
 return {endpoint:url.href,keys:{p256dh:p.toString('base64url'),auth:a.toString('base64url')}};
}
export const allowNews=user=>user?.role==='OWNER'||['PRO','ELITE'].includes(user?.plan);
export const delayFor=user=>user?.role==='OWNER'||user?.plan!=='FREE'?0:15*MIN;
const cleanTitle=x=>String(x||'').replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,150);
export function makeEvents(user,signals,headlines,now){
 const delay=delayFor(user),events=[];
 for(const s of signals||[]){
  const at=Number(s.publishedAt);
  if(!s.id||!/^[A-Z0-9]{2,32}USDT$/.test(s.symbol)||!['LONG','SHORT'].includes(s.signal)||!Number.isFinite(at)||at<=0||at+delay>now||now-at-delay>10*MIN)continue;
  if(s.time!==undefined&&(!Number.isFinite(Number(s.time))||Number(s.time)>at+5000||at-Number(s.time)>3*MIN))continue;
  events.push({key:'s:'+hash(s.id),kind:'signals',at,due:at+delay,label:s.symbol+' '+s.signal,detail:s.symbol+' '+s.signal+(s.reason&&(user.role==='OWNER'||user.plan!=='FREE')?' · '+cleanTitle(s.reason):'')});
 }
 if(allowNews(user))for(const h of headlines||[]){
  const at=typeof h.publishedAt==='number'?h.publishedAt:Date.parse(h.time),title=cleanTitle(h.title);
  if(!['Federal Reserve','BLS'].includes(h.source)||!title||!Number.isFinite(at)||at>now||now-at>2*HOUR)continue;
  // Official monetary releases and CPI/employment releases only, not generic older feed summaries.
  if(h.source==='BLS'&&!/(\bCPI\b|payroll|unemployment rate|consumer price index)/i.test(title))continue;
  events.push({key:'n:'+hash(h.source+'|'+at+'|'+title),kind:'news',at,due:at,label:title});
 }
 const uniq=new Map(events.map(e=>[e.key,e]));return [...uniq.values()].sort((a,b)=>a.due-b.due);
}
const KINDS=new Set(['signals','news','ops','test']);
const STATUSES=new Set(['PENDING','ACCEPTED','FAILED','EXPIRED','NOT_SENT']);
const textField=(x,max)=>typeof x==='string'?x.trim().slice(0,max):'';
const validHistory=x=>Array.isArray(x)&&x.length<=MAX_HISTORY&&x.every(h=>h&&typeof h.tag==='string'&&h.tag.length<=64&&KINDS.has(h.kind)&&typeof h.title==='string'&&h.title.length<=100&&typeof h.body==='string'&&h.body.length<=500&&Number.isFinite(h.sentAt)&&STATUSES.has(h.status)&&Array.isArray(h.details)&&h.details.length<=5&&h.details.every(d=>typeof d==='string'&&d.length<=250));
const blankPublic=(error,external)=>({available:false,external,error,enabled:false,newsAllowed:false,publicKey:null,preferences:{signals:false,news:false},history:[]});
export function createPush({dataDir,ownerEmail,contact='mailto:'+ownerEmail,getUser,getEvents,clock=Date.now,external=true,sender=sendNotification,keyFactory=generateVAPIDKeys}){
 const file=path.join(dataDir,'push.json');
 let state={version:1,keys:null,devices:[]},error=null,busy=false;
 const write=()=>{
  if(error)throw Error(error);
  try{const tmp=file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});fs.renameSync(tmp,file)}
  catch{error='Ruajtja e njoftimeve dështoi; push është ndalur.';throw Error(error)}
 };
 try{
  if(fs.existsSync(file)){
   const stored=JSON.parse(fs.readFileSync(file,'utf8'));
   if(stored.version!==1||!Array.isArray(stored.devices)||stored.devices.length>MAX_DEVICES)throw Error('Schema');
   validVapid(stored.keys);for(const d of stored.devices){validateSubscription(d.subscription);if(!/^[a-f0-9]{48}$/.test(d.id)||typeof d.email!=='string'||!Array.isArray(d.seen)||d.seen.length>MAX_SEEN||!Number.isFinite(d.enabledAt)||!Number.isFinite(d.updatedAt)||!d.preferences||typeof d.preferences.signals!=='boolean'||typeof d.preferences.news!=='boolean')throw Error('Schema')}
   for(const d of stored.devices){if(d.history===undefined)d.history=[];else if(!validHistory(d.history))throw Error('History schema');}
   if(new Set(stored.devices.map(d=>d.id)).size!==stored.devices.length||new Set(stored.devices.map(d=>d.subscription.endpoint)).size!==stored.devices.length)throw Error('Schema');
   state=stored;
  }else{state.keys=validVapid(keyFactory());write()}
 }catch{error=error||'Skedari i njoftimeve nuk u verifikua; nuk mbishkruhet.'}
 const view=(user,id)=>{
  if(error)return blankPublic(error,external);
  const d=state.devices.find(x=>x.id===id&&x.email===user.email&&clock()-x.updatedAt<=90*DAY);
  return {available:true,external,error:null,enabled:!!d,newsAllowed:allowNews(user),delayMinutes:delayFor(user)/MIN,publicKey:state.keys.publicKey,
   endpointHash:d?hash(d.subscription.endpoint):null,preferences:{signals:d?.preferences.signals??true,news:!!d?.preferences.news&&allowNews(user)},
   lastStatus:d?.lastStatus??null,lastAttemptAt:d?.lastAttemptAt??null,lastAcceptedAt:d?.lastAcceptedAt??null,
   history:(d?.history||[]).filter(h=>h.sentAt>=clock()-7*DAY&&(h.kind!=='ops'||user.role==='OWNER')&&(h.kind!=='news'||allowNews(user))).map(h=>user.role!=='OWNER'&&user.plan==='FREE'&&h.kind==='signals'?{...h,details:[]}:h).slice().reverse()};
 };
 const remove=(id,email)=>{
  if(error||!id)return;
  const previous=state.devices.length;
  state.devices=state.devices.filter(d=>!(d.id===id&&(!email||d.email===email)));
  if(state.devices.length!==previous)write();
 };
 const removeUser=email=>{
  if(error)return;const before=state.devices.length;state.devices=state.devices.filter(d=>d.email!==email);if(before!==state.devices.length)write();
 };
 // No registration unless signed-in user explicitly enables it. New browser = new device.
 const subscribe=(user,id,input)=>{
  if(error)throw Error(error);
  const sub=validateSubscription(input?.subscription);
  if(typeof input.signals!=='boolean'||typeof input.news!=='boolean'||!input.signals&&!input.news)throw Error('Zgjidh të paktën një lloj njoftimi.');
  if(input.news&&!allowNews(user))throw Error('Lajmet push nuk janë në paketën tënde.');
  const now=clock();
  const existing=state.devices.find(d=>d.id===id&&d.email===user.email&&d.subscription.endpoint===sub.endpoint&&now-d.updatedAt<=90*DAY);
  // Revoking another account's existing endpoint is only possible when the full endpoint and encryption keys match.
  const occupied=state.devices.find(d=>d.subscription.endpoint===sub.endpoint&&d.id!==id);
  if(occupied&&(occupied.subscription.keys.auth!==sub.keys.auth||occupied.subscription.keys.p256dh!==sub.keys.p256dh))throw Error('Regjistrimi i pajisjes nuk u verifikua');
  const remaining=state.devices.filter(d=>d.id!==id&&d.subscription.endpoint!==sub.endpoint&&now-d.updatedAt<=90*DAY);
  if(remaining.length>=MAX_DEVICES||remaining.filter(d=>d.email===user.email).length>=MAX_PER_USER)throw Error('Kufiri i pajisjeve është arritur (3 për llogari).');
  const token=id&&/^[a-f0-9]{48}$/.test(id)?id:randomBytes(24).toString('hex');
  const same=existing&&existing.preferences.signals===input.signals&&existing.preferences.news===input.news;
  const d={id:token,email:user.email,subscription:sub,preferences:{signals:input.signals,news:input.news},enabledAt:same?existing.enabledAt:now,updatedAt:now,seen:same?existing.seen:[],lastAttemptAt:existing?.lastAttemptAt??null,lastAcceptedAt:existing?.lastAcceptedAt??null,lastStatus:existing?.lastStatus??null,lastTestAt:existing?.lastTestAt??null,lastRadarAt:existing?.lastRadarAt??null,lastRegularAt:existing?.lastRegularAt??existing?.lastAttemptAt??null,history:existing?.history??[]};
  state.devices=[...remaining,d];write();return {id:token,settings:view(user,token)};
 };
 const stillActive=d=>state.devices.includes(d)&&!!getUser(d.email)&&clock()-d.updatedAt<=90*DAY;
 const reserve=(d,payload,details=[])=>{
  const item={tag:textField(payload.tag,64),kind:payload.kind,title:textField(payload.title,100)||'Scalping AI PRO',body:textField(payload.body,500)||'Njoftim nga sistemi',sentAt:payload.sentAt,status:'PENDING',details:details.map(x=>textField(x,250)).filter(Boolean).slice(0,5)};
  d.history=[...(d.history||[]).filter(h=>h.sentAt>=clock()-7*DAY&&h.tag!==item.tag),item].slice(-MAX_HISTORY);
 };
 const setHistory=(d,tag,status)=>{const h=(d.history||[]).find(x=>x.tag===tag);if(h)h.status=status;};
 // The target is validated again before transmission; cloud provider accepts encrypted payload.
 async function deliver(d,payload,ttl){
  if(!external||error||!stillActive(d)||(payload.kind==='news'&&!allowNews(getUser(d.email))||payload.kind==='ops'&&getUser(d.email)?.role!=='OWNER'))return {status:'NOT_SENT'};
  try{
   validateSubscription(d.subscription);
   const detail=await sender(d.subscription,JSON.stringify(payload),{vapidDetails:{subject:contact,publicKey:state.keys.publicKey,privateKey:state.keys.privateKey},TTL:ttl,urgency:'normal',timeout:10000});
   if(stillActive(d)){d.lastAcceptedAt=clock();d.lastStatus='ACCEPTED';setHistory(d,payload.tag,'ACCEPTED');write()}
   return {status:'ACCEPTED',httpStatus:detail?.statusCode??null};
  }catch(e){
   if(state.devices.includes(d)){
    if([404,410].includes(e?.statusCode))state.devices=state.devices.filter(x=>x!==d);
    else {d.lastStatus='FAILED';setHistory(d,payload.tag,'FAILED');}
    try{write()}catch{}
   }
   return {status:[404,410].includes(e?.statusCode)?'EXPIRED':'FAILED'};
  }
 }
 async function test(user,id){
  if(error||!external)throw Error('Shërbimi push nuk është aktiv në këtë server.');
  const d=state.devices.find(x=>x.id===id&&x.email===user.email);
  if(!d||!stillActive(d))throw Error('Aktivizo njoftimet në këtë pajisje.');
  const now=clock();if(d.lastTestAt&&now-d.lastTestAt<MIN)throw Error('Prit 60 sekonda para provës tjetër.');
  d.lastTestAt=now;d.lastRegularAt=now;d.lastAttemptAt=now;d.lastStatus='PENDING';
  const payload={title:'Scalping AI PRO',body:'Njoftim provë. Lidhja push po testohet.',kind:'test',tag:'test-'+now,sentAt:now};reserve(d,payload);write();
  return deliver(d,payload,120);
 }
 async function tick(){
  if(busy||error||!external||!state.devices.length)return;
  busy=true;
  try{
   const now=clock(),before=state.devices.length;
   state.devices=state.devices.filter(d=>getUser(d.email)&&now-d.updatedAt<=90*DAY);
   if(before!==state.devices.length)write();
   const cache=new Map(),jobs=[];
   for(const d of [...state.devices].sort((a,b)=>(a.lastAttemptAt||0)-(b.lastAttemptAt||0))){
    if(!stillActive(d))continue;
    const user=getUser(d.email),regularAt=d.lastRegularAt??(d.lastRadarAt==null?d.lastAttemptAt:null),radarAt=d.lastRadarAt;
    const regularReady=!regularAt||now-regularAt>=2*MIN,radarReady=!radarAt||now-radarAt>=30000;
    if(!regularReady&&!radarReady)continue;
    if(!cache.has(user.email))cache.set(user.email,getEvents(user,now));
    const seen=new Set(d.seen.filter(x=>x.at>=now-2*HOUR).map(x=>x.key));
    const available=(cache.get(user.email)||[]).filter(e=>e.at>=d.enabledAt&&!seen.has(e.key));
    const radar=radarReady&&user.role==='OWNER'&&d.preferences.signals?available.filter(e=>e.movement===true&&e.kind==='signals'):[];
    const candidates=regularReady?available.filter(e=>!e.movement&&((e.kind==='ops'&&user.role==='OWNER')||(e.kind==='signals'&&d.preferences.signals)||(e.kind==='news'&&d.preferences.news&&allowNews(user)))):[];
    // Keep regular notifications independent; alternate queues when both have pending events.
    const useRadar=radar.length>0&&!candidates.some(e=>e.kind==='ops')&&(!candidates.length||(radarAt||0)<=(regularAt||0));
    const kind=useRadar?'signals':candidates.some(e=>e.kind==='ops')?'ops':candidates.some(e=>e.kind==='news')?'news':'signals';
    const selected=useRadar?radar.slice(0,5):candidates.filter(e=>e.kind===kind).slice(0,kind==='signals'?5:1);
    if(!selected.length)continue;
    const body=kind!=='signals'?selected[0].label:selected.map(e=>e.label).join(' · ')+(useRadar?' · Lëvizje, jo sinjal':' · Sinjale eksperimentale');
    if(useRadar){d.lastRegularAt=regularAt??null;d.lastRadarAt=now;}else d.lastRegularAt=now;
    d.lastAttemptAt=now;d.lastStatus='PENDING';d.seen=[...d.seen.filter(x=>x.at>=now-2*HOUR),...selected.map(e=>({key:e.key,at:now}))].slice(-MAX_SEEN);
    const payload={title:useRadar?'Radar · Scalping AI PRO':kind==='ops'?'Kontroll V18 · Scalping AI PRO':kind==='news'?'Lajm makro · Scalping AI PRO':'Sinjale · Scalping AI PRO',body,kind,tag:hash(selected.map(e=>e.key).join('|')).slice(0,32),sentAt:now};
    reserve(d,payload,kind==='signals'?selected.map(e=>e.detail||e.label):[]);jobs.push({d,payload,ttl:kind==='signals'?300:900});
    if(jobs.length>=20)break;
   }
   if(jobs.length)write(); // Reserve before transmission: no automatic repeated notifications after failure/restart.
   for(let i=0;i<jobs.length;i+=4)await Promise.all(jobs.slice(i,i+4).map(j=>deliver(j.d,j.payload,j.ttl)));
  }catch{/* Errors in notification jobs never stop market scanning or research. */}
  finally{busy=false}
 }
 return {view,subscribe,remove,removeUser,test,tick};
}
