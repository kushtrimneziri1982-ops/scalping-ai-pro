import http from 'node:http';
import fs from 'node:fs';
import {pipeline} from 'node:stream/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,scryptSync,timingSafeEqual,createHmac} from 'node:crypto';
import {scan,snapshot,account,refreshPrices,priceSnapshot,movementQuoteSnapshot,QUOTE_INTERVAL_MS} from './engines/market.js';
import {news,refreshNews} from './engines/news.js';
import {RISK_DEFAULTS,validateSettings,validatePreviewInput,readRisk,preview} from './engines/risk.js';
import {createResearch,INTERVAL as RESEARCH_INTERVAL} from './engines/research.js';
import {runBacktest,validateBacktest,runBatch,validateBatch} from './engines/backtest.js';
const base=path.dirname(fileURLToPath(import.meta.url));
const RELEASE_VERSION='0.18.0',startedAt=Date.now();
// Check actual static-file release markers at boot; missing or stale UI does not stop collection.
function readVersion(relative,pattern){try{return fs.readFileSync(path.join(base,relative),'utf8').match(pattern)?.[1]??null}catch{return null}}
const uiVersions={html:readVersion('public/index.html',/<footer>Scalping AI PRO · v(\d+\.\d+\.\d+) ·/),demo:readVersion('public/demo13.js',/^\/\/ UI release (\d+\.\d+\.\d+)/),quality:readVersion('public/portfolio12.js',/^\/\/ UI release (\d+\.\d+\.\d+)/),strategy:readVersion('public/strategy16.js',/^\/\/ UI release (\d+\.\d+\.\d+)/),validation:readVersion('public/validation17.js',/^\/\/ UI release (\d+\.\d+\.\d+)/),ops:readVersion('public/ops18.js',/^\/\/ UI release (\d+\.\d+\.\d+)/),package:readVersion('package.json',/"version"\s*:\s*"(\d+\.\d+\.\d+)"/)};
const releaseMatch=Object.values(uiVersions).every(v=>v===RELEASE_VERSION);
if(!releaseMatch)console.warn('Release marker mismatch; live collection remains enabled.');
const ownerEmail=(process.env.OWNER_EMAIL||'').trim().toLowerCase();
const ownerPassword=process.env.OWNER_PASSWORD||'';
const secret=process.env.SESSION_SECRET||'';
if(!ownerEmail.includes('@')||ownerPassword.length<12||ownerPassword.includes('CHANGE_ME')||secret.length<32||secret.includes('CHANGE_ME')){
 console.error('Vendos OWNER_EMAIL, OWNER_PASSWORD (min. 12 karaktere) dhe SESSION_SECRET (min. 32 karaktere).');process.exit(1)
}
const secure=process.env.SECURE_COOKIE!=='false';
const dataDir=path.resolve(process.env.DATA_DIR||path.join(base,'data'));
let mainStateError=null;
try{fs.mkdirSync(dataDir,{recursive:true})}catch{mainStateError='DATA_DIR nuk u hap; mos ndrysho volume.'}
const file=path.join(dataDir,'state.json');
const research=createResearch({dataDir,external:process.env.DISABLE_EXTERNAL_DATA!=='true'});
const defaults={users:[],settings:{...RISK_DEFAULTS},plans:{FREE:{price:0,limit:3},BASIC:{price:9.99,limit:15},PRO:{price:24.99,limit:null},ELITE:{price:49.99,limit:null}},signals:[]};
let db=structuredClone(defaults);
try{
 if(fs.existsSync(file)){
  const x=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!x||!Array.isArray(x.users)||!Array.isArray(x.signals)||!x.settings||typeof x.settings!=='object'||!x.plans||Object.keys(defaults.plans).some(k=>!x.plans[k]||typeof x.plans[k]!=='object'))throw Error('Schema');
  db=x;
 }else if(fs.existsSync(path.join(dataDir,'research.json'))||fs.existsSync(path.join(dataDir,'strategy16.json'))||fs.existsSync(path.join(dataDir,'push.json')))throw Error('State missing');
}catch{mainStateError='state.json mungon ose nuk u verifikua; nuk mbishkruhet. Vetëm mirëmbajtje OWNER.'}
// Preserve existing users, plans, signals and settings; execution stays hard-disabled.
db.settings={...RISK_DEFAULTS,...db.settings,halt:true};
db.riskJournal=Array.isArray(db.riskJournal)?db.riskJournal:[];
db.autoSeen=Array.isArray(db.autoSeen)?db.autoSeen:[];
let backtestJob=db.backtestPending?{status:'ERROR',startedAt:db.backtestPending.startedAt,error:'Serveri u rinis gjatë testit; nis një test të ri.'}:db.lastBacktest?.status==='DONE'?db.lastBacktest:{status:'IDLE'};
delete db.backtestPending;
let lastBacktestStart=0;
function save(){if(mainStateError)throw Error(mainStateError);try{const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(db,null,2),{mode:0o600});fs.renameSync(temp,file)}catch{mainStateError='Ruajtja state.json dështoi; ndryshimet e llogarisë u bllokuan.';throw Error(mainStateError)}}
try{save()}catch{console.error('Main state recovery mode; collector independent.') }
const hash=(p,s)=>scryptSync(p,s,64).toString('hex');
const salt=randomBytes(16).toString('hex'),ownerHash=hash(ownerPassword,salt);
const compare=(p,s,h)=>{try{return timingSafeEqual(Buffer.from(hash(p,s),'hex'),Buffer.from(h,'hex'))}catch{return false}};
const sessions=new Map(),attempts=new Map();
const signed=x=>createHmac('sha256',secret).update(x).digest('hex');
const signatureMatches=(value,sig)=>typeof sig==='string'&&/^[0-9a-f]{64}$/.test(sig)&&timingSafeEqual(Buffer.from(signed(value),'hex'),Buffer.from(sig,'hex'));
const cookie=(id,maxAge)=>'sid='+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+maxAge+(secure?'; Secure':'');
function json(res,code,value,headers={}){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});res.end(JSON.stringify(value))}
function auth(req){
 const raw=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('sid='))?.slice(4)||'';
 const [id,sig]=raw.split('.');
 if(!id||!sig||!signatureMatches(id,sig))return null;
 const session=sessions.get(id);if(!session||session.exp<Date.now()){sessions.delete(id);return null}
 if(session.email===ownerEmail)return {email:ownerEmail,role:'OWNER',plan:'ELITE',csrf:session.csrf,id};
 if(mainStateError)return null;
 const u=db.users.find(x=>x.email===session.email&&x.active&&x.expires>Date.now());
 return u?{email:u.email,role:'SUBSCRIBER',plan:u.plan,csrf:session.csrf,id}:null;
}
async function body(req){
 let content='';for await(const chunk of req){content+=chunk;if(content.length>16000)throw Error('Kërkesa shumë e madhe')}
 return JSON.parse(content||'{}');
}
function routeUser(u){return {email:u.email,plan:u.plan,active:u.active,expires:u.expires}}
function collect(){
 if(mainStateError)return;
 const now=Date.now(),s=snapshot(),keys=new Set(db.signals.map(x=>x.id));let changed=false;
 for(const signal of s.signals){
  if(!signal.levels||signal.signal==='WAIT')continue;
  const id=signal.symbol+':'+signal.frames['5m'].t;
  if(keys.has(id))continue;
  db.signals.push({...signal,id,publishedAt:now});keys.add(id);changed=true;
 }
 if(changed){db.signals=db.signals.filter(x=>x.publishedAt>now-30*86400000).slice(-10000);save()}
}
let previewBusy=false,lastManualPreview=0,cycleBusy=false,autoGeneration=0;
function journal(result,source){
 const event={...result,id:randomBytes(12).toString('hex'),source,loggedAt:Date.now(),executionEnabled:false};
 db.riskJournal.push(event);db.riskJournal=db.riskJournal.slice(-500);save();return event;
}
async function runAutoCheck(){
 if(mainStateError||!db.settings.autoPreview||previewBusy)return;
 const m=snapshot(),now=Date.now();
 if(m.status!=='LIVE_DATA'||!m.updatedAt||now-m.updatedAt>180000)return;
 const candidate=m.signals.find(s=>s.levels&&['LONG','SHORT'].includes(s.signal)&&Math.abs(s.score)>=65&&s.frames?.['5m']?.t&&now-s.time<=120000&&!db.autoSeen.includes(s.symbol+':'+s.signal+':'+s.frames['5m'].t));
 if(!candidate)return;
 const key=candidate.symbol+':'+candidate.signal+':'+candidate.frames['5m'].t,generation=autoGeneration;
 // Reserve on disk before making read-only requests, preventing repeated evaluations after a restart.
 db.autoSeen.push(key);db.autoSeen=db.autoSeen.slice(-500);save();previewBusy=true;
 try{
  const res=await preview({symbol:candidate.symbol,side:candidate.signal,stopLoss:candidate.levels.sl,takeProfit:candidate.levels.tp2},{...db.settings});
  if(generation!==autoGeneration||!db.settings.autoPreview)journal({...res,status:'BLOCKED',reason:'Kontrolli automatik u ndërpre nga pronari'},'AUTO');
  else journal(res,'AUTO');
 }catch{journal({symbol:candidate.symbol,side:candidate.signal,time:now,status:'BLOCKED',reason:'Kontrolli automatik dështoi'},'AUTO')}
 finally{previewBusy=false}
}
async function cycle(){if(cycleBusy)return;cycleBusy=true;try{await scan();try{collect()}catch{}try{research.recordSignals(snapshot().status==='LIVE_DATA'?snapshot().signals:[])}catch{}await runAutoCheck()}finally{cycleBusy=false}}

function signalView(s,plan){
 const x={id:s.id,symbol:s.symbol,signal:s.signal,time:s.time,publishedAt:s.publishedAt,levels:s.levels};
 if(plan!=='FREE')Object.assign(x,{score:s.score,reason:s.reason,frames:s.frames?Object.fromEntries(Object.entries(s.frames).map(([k,v])=>[k,v?{technical:v.technical,structure:v.structure,pattern:v.pattern}:null])):undefined});
 if(['PRO','ELITE'].includes(plan))Object.assign(x,{futures:s.futures,frames:s.frames});
 return x;
}
function publicSignals(plan){
 const now=Date.now(),day=new Date(now).toISOString().slice(0,10),limit=db.plans[plan].limit;
 const list=db.signals.filter(s=>new Date(s.publishedAt).toISOString().slice(0,10)===day&&s.publishedAt<=now-(plan==='FREE'?900000:0)).sort((a,b)=>a.publishedAt-b.publishedAt);
 return (limit===null?list:list.slice(0,limit)).reverse().map(s=>signalView(s,plan))
}
// Independent manual replay job; never awaits in the live collector or scanner.
let replayModule=null,replayJob={status:'IDLE'},replayResult=null,replayCancel=false,lastReplayStart=0;
try{replayModule=await import('./engines/replay.js')}catch{console.error('Replay unavailable; collection continues.')}
// Independent V11 registry. The original research archive is read, never written here.
let lab11=null,executionModule=null,strategy16=null;
try{const mod=await import('./engines/lab11.js');lab11=mod.createLab11({dataDir,source:()=>research.report(),external:process.env.DISABLE_EXTERNAL_DATA!=='true',otherBusy:()=>replayJob.status==='RUNNING'||backtestJob.status==='RUNNING'||strategy16?.isBusy()})}catch{console.error('Lab V11 unavailable; collection continues.')}
try{const mod=await import('./engines/strategy16.js');strategy16=mod.createStrategy16({dataDir,source:()=>research.report(),archiveSource:x=>{if(!archive17)throw Error('Arkivi V17 mungon');return archive17.observations(x)},sourceEnabled:()=>research.view().enabled,external:process.env.DISABLE_EXTERNAL_DATA!=='true',otherBusy:()=>replayJob.status==='RUNNING'||backtestJob.status==='RUNNING'||lab11?.isBusy()})}catch{console.error('Strategy V16 unavailable; collection continues.')}
try{executionModule=await import('./engines/execution.js')}catch{console.error('Execution drafts unavailable; collection continues.')}
// V12 only consumes V11 reports and reads existing archive files. Optional, no additional market requests.
let portfolio12=null,quality12=null,validation17=null,archive17=null;
try{const mod=await import('./engines/portfolio12.js');portfolio12=mod.createPortfolio12({dataDir,source:()=>{const r=lab11?.report();return r?{...r,enabled:r.enabled&&research.view().enabled}:null},external:process.env.DISABLE_EXTERNAL_DATA!=='true'})}catch{console.error('Portfolio V12 unavailable; collection continues.')}
try{const mod=await import('./engines/quality12.js');quality12=mod.createQuality12({dataDir,source:()=>research.view()})}catch{console.error('Quality V12 unavailable; collection continues.')}
try{validation17=await import('./engines/validation17.js')}catch{console.error('Validation V17 unavailable; collection continues.')}
try{const mod=await import('./engines/archive17.js');archive17=mod.createArchive17({dataDir,source:()=>research.report()})}catch{console.error('Archive V17 unavailable; collection continues.')}
// Optional signed DEMO-only transport, never awaited by market or research.
let demo13=null;
try{const mod=await import('./engines/demo13.js');demo13=mod.createDemo13({dataDir,source:snapshot,env:mainStateError?{...process.env,DEMO_TRADING_ENABLED:'false'}:process.env})}catch{console.error('Demo V17 unavailable; collection continues.')}
// Isolated no-fill preflight for Gemini altcoins; default OFF; no trading transport.
let geminiDemo=null;
try{const mod=await import('./engines/gemini-demo.js');geminiDemo=mod.createGeminiDemo({env:mainStateError?{...process.env,GEMINI_DEMO_ENABLED:'false'}:process.env})}catch{console.error('Gemini Demo preflight unavailable; existing collection continues.')}



 // v0.9 research views are optional. Missing files never stop existing research.
let insightsModule=null,insights=null,calendarModule=null,calendar=null;
let futuresCatalog=null,radarV02=null,movementRadar=null,labConfirmationEvents=null,quickAnalysis=null;
try{const m=await import('./engines/futures-catalog.js');futuresCatalog=m.createFuturesCatalog({external:process.env.DISABLE_EXTERNAL_DATA!=='true'})}catch{console.error('Futures catalog unavailable; existing collection continues.')}
try{if(futuresCatalog){const m=await import('./engines/movement-radar.js');labConfirmationEvents=m.labConfirmationEvents;movementRadar=m.createMovementRadar({catalog:futuresCatalog,quotes:movementQuoteSnapshot,external:process.env.DISABLE_EXTERNAL_DATA!=='true'&&process.env.MOVEMENT_RADAR_ENABLED!=='false'})}}catch{console.error('Movement Radar unavailable; existing collection continues.')}
try{if(futuresCatalog){const m=await import('./engines/quick-analysis.js');quickAnalysis=m.createQuickAnalysis({catalog:futuresCatalog,external:process.env.DISABLE_EXTERNAL_DATA!=='true'})}}catch{console.error('Quick analysis unavailable; existing collection continues.')}
try{if(futuresCatalog){const m=await import('./engines/radar-v02/controller.mjs');radarV02=m.createRadarV02({catalog:futuresCatalog,external:process.env.DISABLE_EXTERNAL_DATA!=='true'})}}catch{console.error('Radar unavailable; existing collection continues.')}
try{insightsModule=await import('./engines/insights.js');insights=insightsModule.createInsights({external:process.env.DISABLE_EXTERNAL_DATA!=='true',catalog:futuresCatalog})}catch{console.error('Insights unavailable; collection continues.')}
try{calendarModule=await import('./engines/calendar.js');calendar=calendarModule.createCalendar({external:process.env.DISABLE_EXTERNAL_DATA!=='true'})}catch{console.error('Calendar unavailable; collection continues.')}
 // Push registration is optional. A missing optional module cannot crash research or quotes.
let pushModule=null;
try{pushModule=await import('./engines/push.js')}catch{console.error('Push module unavailable; market and research continue.')}
let ops18=null,backup18=null;
try{const mod=await import('./engines/ops18.js');ops18=mod.createOps18({dataDir,research:()=>research.view(),reportSource:()=>research.report(),forwardSource:()=>strategy16?.report()?.forward??null,stateStatus:()=>mainStateError,external:process.env.DISABLE_EXTERNAL_DATA!=='true',startedAt})}catch{console.error('Ops V18 unavailable; collection continues.')}
try{const mod=await import('./engines/backup18.js');backup18=mod.createBackup18({dataDir,key:process.env.OPS18_BACKUP_KEY,token:process.env.OPS18_BACKUP_TOKEN})}catch{console.error('Backup V18 unavailable; collection continues.')}
const getPushUser=(email)=>{
 if(email===ownerEmail)return {email,role:'OWNER',plan:'ELITE'};
 const u=db.users.find(x=>x.email===email&&x.active&&x.expires>Date.now());
 return u?{email,role:'SUBSCRIBER',plan:u.plan}:null;
};
const getPushEvents=(user,now)=>{
 const signals=user.role==='OWNER'?db.signals.slice(-500):publicSignals(user.plan);
 const headlines=pushModule.allowNews(user)?[...(news().status==='AVAILABLE'?news().items:[]),...research.view().headlines]:[];
 return [...pushModule.makeEvents(user,signals,headlines,now),...(movementRadar?.getEvents(user,now)||[]),...(labConfirmationEvents?.(user,radarV02?.view(),now)||[]),...(user.role==='OWNER'?calendar?.reminders(now)||[]:[]),...(user.role==='OWNER'?ops18?.events(now)||[]:[])].sort((a,b)=>a.due-b.due);
};
let push=null;
const pushContact=/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(process.env.RAILWAY_PUBLIC_DOMAIN||'')?'https://'+process.env.RAILWAY_PUBLIC_DOMAIN:'mailto:'+ownerEmail;
try{if(pushModule)push=pushModule.createPush({dataDir,ownerEmail,contact:pushContact,getUser:getPushUser,getEvents:getPushEvents,external:process.env.DISABLE_EXTERNAL_DATA!=='true'})}catch{console.error('Push setup failed; market and research continue.')}
const pushCookie=(value,maxAge)=>'pushdevice='+value+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+maxAge+(secure?'; Secure':'');
function deviceId(req){
 const value=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('pushdevice='))?.slice(11)||'';
 const [id,sig]=value.split('.');
 return /^[a-f0-9]{48}$/.test(id||'')&&signatureMatches('push:'+id,sig)?id:null;
}
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8','.png':'image/png'};
const staticFiles=new Set(['/','/style.css','/app.js','/pwa.js','/quick-analysis.js','/insights.js','/radar-v02.js','/replay.js','/lab11.js','/portfolio12.js','/demo13.js','/gemini-demo.js','/strategy16.js','/validation17.js','/ops18.js','/sw.js','/manifest.webmanifest','/icon-192.png','/icon-512.png','/icon-maskable.png','/badge-96.png']);
async function sendBackup(res){
 if(!backup18)return json(res,503,{error:'Backup V18 mungon.'});
 let b;
 try{b=await backup18.create()}catch{return json(res,503,{error:'Backup nuk u krijua. Kontrollo çelësin, skedarët, hapësirën dhe prit 5 minuta.'})}
 try{
  res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':b.bytes,'Content-Disposition':'attachment; filename="scalping-'+new Date(b.startedAt).toISOString().replace(/[:.]/g,'-')+'.sc18"','X-Backup-SHA256':b.sha256,'Cache-Control':'no-store'});
  res.setTimeout(120000,()=>res.destroy());await pipeline(fs.createReadStream(b.file),res);
 }catch{if(!res.destroyed)res.destroy()}finally{await b.cleanup().catch(()=>{})}
}
const server=http.createServer({requestTimeout:30000,headersTimeout:15000,maxHeaderSize:16384},async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
 if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
 try{
 const pathname=new URL(req.url,'http://localhost').pathname;
 if(req.method==='GET'&&staticFiles.has(pathname)){const target=path.join(base,'public',pathname==='/'?'index.html':pathname.slice(1));if(!fs.existsSync(target))return json(res,404,{error:'Skedari mungon'});res.writeHead(200,{'Content-Type':mime[path.extname(target)],'Cache-Control':'no-store',...(pathname==='/sw.js'?{'Service-Worker-Allowed':'/'}:{})});res.end(fs.readFileSync(target));return}
 if(req.method==='GET'&&pathname==='/health')return json(res,200,{ok:true,version:RELEASE_VERSION,uiVersion:uiVersions.html,uiVersions,releaseMatch,market:snapshot().status,prices:priceSnapshot().status,pricesUpdatedAt:priceSnapshot().updatedAt,movementRadar:movementRadar?.health()??{status:'UNAVAILABLE',execution:false},execution:false});
 if(req.method==='GET'&&pathname==='/health/collector'){
  const result=ops18?await ops18.health():{ok:false,status:'UNKNOWN',execution:false};
  if(!releaseMatch){result.ok=false;result.status='RELEASE_MISMATCH'}return json(res,result.ok?200:503,result);
 }
 // Dedicated token authorizes ONLY this encrypted export, never the owner API.
 if(req.method==='GET'&&pathname==='/api/backup18/offsite'){
  if(!backup18?.authorize(req.headers.authorization))return json(res,401,{error:'Kërkesë e paautorizuar'});return await sendBackup(res);
 }
 if(req.method==='POST'&&pathname==='/api/login'){
 const ip=req.socket.remoteAddress||'unknown',now=Date.now(),recent=(attempts.get(ip)||[]).filter(x=>x>now-600000);if(recent.length>=15)return json(res,429,{error:'Provo më vonë'});
 recent.push(now);attempts.set(ip,recent);
 const x=await body(req),email=String(x.email||'').toLowerCase().trim(),pw=String(x.password||'');
 if(pw.length>256)return json(res,400,{error:'Fjalëkalim jo i vlefshëm'});
 const user=mainStateError?null:db.users.find(u=>u.email===email&&u.active&&u.expires>now);
 const valid=email===ownerEmail?compare(pw,salt,ownerHash):user&&compare(pw,user.salt,user.hash);
 if(!valid)return json(res,401,{error:'Email, fjalëkalim ose abonim jo i vlefshëm'});
 const id=randomBytes(32).toString('hex'),csrf=randomBytes(24).toString('hex');
 // A different account signing in on this browser must not inherit old-account push alerts.
 try{const token=deviceId(req);if(token&&push&&!push.view({email,role:email===ownerEmail?'OWNER':'SUBSCRIBER',plan:user?.plan||'ELITE'},token).enabled)push.remove(token,undefined)}catch{}
 sessions.set(id,{email,csrf,exp:now+8*3600000});return json(res,200,{ok:true},{'Set-Cookie':cookie(id+'.'+signed(id),28800)})
 }
 const u=auth(req);
 if(!u)return json(res,401,{error:'Hyr në llogari'});
 if(req.method!=='GET'&&req.headers['x-csrf-token']!==u.csrf)return json(res,403,{error:'Kërkesë e paautorizuar'});
 if(req.method==='POST'&&pathname==='/api/logout'){try{push?.remove(deviceId(req),u.email)}catch{}sessions.delete(u.id);return json(res,200,{ok:true},{'Set-Cookie':[cookie('',0),pushCookie('',0)]})}
 if(mainStateError&&req.method!=='GET'&&!['/api/owner/ops18','/api/owner/demo13/disarm','/api/owner/radar-v02/stop'].includes(pathname))return json(res,503,{error:mainStateError});
 if(req.method==='GET'&&pathname==='/api/me')return json(res,200,{email:u.email,role:u.role,plan:u.plan,csrf:u.csrf,plans:db.plans});
 if(pathname==='/api/push'&&req.method==='GET'){
  return json(res,200,push?push.view(u,deviceId(req)):{available:false,external:false,enabled:false,error:'Moduli push nuk është instaluar.'});
 }
 if(req.method==='POST'&&pathname==='/api/push/subscribe'){
  if(!push)return json(res,503,{error:'Moduli push nuk është instaluar.'});
  try{const result=push.subscribe(u,deviceId(req),await body(req));return json(res,200,result.settings,{'Set-Cookie':pushCookie(result.id+'.'+signed('push:'+result.id),90*86400)})}
  catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='POST'&&pathname==='/api/push/unsubscribe'){
  try{push?.remove(deviceId(req),u.email);return json(res,200,{enabled:false},{'Set-Cookie':pushCookie('',0)})}
  catch(e){return json(res,503,{error:e.message})}
 }
 if(req.method==='POST'&&pathname==='/api/push/test'){
  if(!push)return json(res,503,{error:'Moduli push nuk është instaluar.'});
  try{const result=await push.test(u,deviceId(req));return json(res,200,result)}
  catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/dashboard'){
 const s=snapshot();const owner=u.role==='OWNER';
 const result={marketStatus:s.status,updatedAt:s.updatedAt,error:s.error,signals:owner?s.signals:publicSignals(u.plan),markets:owner?s.markets.slice(0,30):[],news:owner||['PRO','ELITE'].includes(u.plan)?news():null,executionEnabled:false};
 if(s.updatedAt&&Date.now()-s.updatedAt>Math.max(180000,2*(Number(process.env.SCAN_INTERVAL_MS)||120000))){result.marketStatus='STALE';result.markets=[];if(owner)result.signals=[];result.error='Të dhënat janë të vjetruara'}
 if(owner)Object.assign(result,{settings:db.settings,archive:db.signals.slice(-30).reverse()});
 return json(res,200,result)
 }
 if(u.role!=='OWNER')return json(res,403,{error:'Vetëm pronari ka akses'});
 if(req.method==='GET'&&pathname==='/api/owner/ops18'){
  if(!ops18)return json(res,503,{error:'Qendra V18 mungon'});return json(res,200,{...(await ops18.view()),backup:backup18?.view()??null,mainStateError,releaseMatch});
 }
 if(req.method==='POST'&&pathname==='/api/owner/ops18'){
  if(!ops18)return json(res,503,{error:'Qendra V18 mungon'});try{return json(res,200,{...(await ops18.configure(await body(req))),backup:backup18?.view()??null,mainStateError,releaseMatch})}catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/ops18/report'){
  const day=new URL(req.url,'http://localhost').searchParams.get('day'),r=await ops18?.report(day);if(!r)return json(res,404,{error:'Raporti nuk u gjet'});return json(res,200,r);
 }
 if(req.method==='POST'&&pathname==='/api/owner/ops18/backup'){
  if(mainStateError)return json(res,503,{error:mainStateError});return await sendBackup(res);
 }
 if(req.method==='GET'&&pathname==='/api/owner/validation17'){
  if(!validation17||!strategy16)return json(res,503,{error:'Validimi V17 mungon'});
  const id=new URL(req.url,'http://localhost').searchParams.get('report');
  if(!id){const v=strategy16.view();return json(res,200,{version:RELEASE_VERSION,execution:false,reports:[...(v.forward?[{id:'current',kind:'FORWARD',at:v.forward.startedAt,enabled:v.forward.enabled}]:[]),...v.reports.map(r=>({id:r.id,kind:r.kind,at:r.createdAt??r.startedAt,enabled:false}))]})}
  const data=strategy16.report(),report=id==='current'?data.forward:data.reports.find(r=>r.id===id);
  if(!report)return json(res,404,{error:'Raporti V16/V17 nuk u gjet'});
  try{return json(res,200,validation17.validateReport17(report))}catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/archive17'){
  if(!archive17)return json(res,503,{error:'Arkivi V17 mungon'});return json(res,200,await archive17.view());
 }
 if(req.method==='POST'&&pathname==='/api/owner/archive17'){
  if(!archive17)return json(res,503,{error:'Arkivi V17 mungon'});
  try{const r=await archive17.configure(await body(req));return json(res,200,r)}catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/archive17/file'){
  if(!archive17)return json(res,503,{error:'Arkivi V17 mungon'});
  const file=await archive17.download(new URL(req.url,'http://localhost').searchParams.get('name'));
  if(!file)return json(res,404,{error:'Kopja nuk u gjet'});
  res.writeHead(200,{'Content-Type':file.name.endsWith('.json')?'application/json; charset=utf-8':'application/x-ndjson; charset=utf-8','Content-Disposition':'attachment; filename="'+file.name+'"','Content-Length':file.buffer.length,'X-Archive-SHA256':file.sha256,'Cache-Control':'no-store'});res.end(file.buffer);return;
 }
 if(req.method==='GET'&&pathname==='/api/owner/strategy16'){
  if(!strategy16)return json(res,503,{error:'Laboratori V16 mungon'});return json(res,200,strategy16.view());
 }
 if(req.method==='GET'&&pathname==='/api/owner/strategy16/report'){
  if(!strategy16)return json(res,503,{error:'Laboratori V16 mungon'});return json(res,200,strategy16.report(),{'Content-Disposition':'attachment; filename="strategy-v16.json"'});
 }
 if(req.method==='POST'&&['preset','templates','remove','run','cancel','forward-start','forward-stop'].some(a=>pathname==='/api/owner/strategy16/'+a)){
  if(!strategy16)return json(res,503,{error:'Laboratori V16 mungon'});
  const x=await body(req),a=pathname.split('/').at(-1);
  try{
   const result=a==='preset'?strategy16.add(x):a==='templates'?strategy16.addTemplates():a==='remove'?strategy16.remove(x.id):a==='run'?strategy16.run(x):a==='cancel'?strategy16.cancelRun():a==='forward-start'?strategy16.startForward(x.ids,x):strategy16.stopForward();
   return json(res,a==='run'?202:200,result);
  }catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/gemini-demo'){
  if(!geminiDemo)return json(res,503,{error:'Gemini Demo mungon'});return json(res,200,geminiDemo.view());
 }
 if(req.method==='POST'&&['scan','test'].some(a=>pathname==='/api/owner/gemini-demo/'+a)){
  if(!geminiDemo)return json(res,503,{error:'Gemini Demo mungon'});
  const x=await body(req);try{
   const existing=demo13?.view();if(!existing||existing.active||existing.arm||existing.busy)throw Error('Demo V18 duhet i çarmatosur dhe pa rast aktiv');
   const r=pathname.endsWith('/scan')?await geminiDemo.scan(x.symbol):await geminiDemo.test(x.symbol,{notional:Number(x.notional),confirm:x.confirm});
   return json(res,200,r);
  }catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/demo13'){
  if(!demo13)return json(res,503,{error:'Moduli Demo mungon'});return json(res,200,demo13.view());
 }
 if(req.method==='GET'&&pathname==='/api/owner/demo13/report'){
  if(!demo13)return json(res,503,{error:'Moduli Demo mungon'});return json(res,200,demo13.report(),{'Content-Disposition':'attachment; filename="demo-v17.json"'});
 }
 if(req.method==='POST'&&['inspect','diagnose','history','test','arm','disarm','manual','reconcile','close'].some(a=>pathname==='/api/owner/demo13/'+a)){
  if(!demo13)return json(res,503,{error:'Moduli Demo mungon'});
  const x=await body(req),action=pathname.split('/').at(-1);
  try{
   let r;
   if(action==='inspect')r=await demo13.inspect();
   if(action==='diagnose')r=await demo13.diagnose(x);
   if(action==='history')r=await demo13.incomeHistory(x);
   if(action==='test')r=await demo13.testOrder(x);
   if(action==='arm')r=demo13.armMode(x);
   if(action==='disarm')r=demo13.disarm();
   if(action==='manual'){if(x.confirm!=='SEND DEMO')return json(res,400,{error:'Kërkohet konfirmimi Demo'});r=await demo13.manual(x)}
   if(action==='reconcile')r=await demo13.reconcile(false);
   if(action==='close'){if(x.confirm!=='CLOSE DEMO')return json(res,400,{error:'Kërkohet konfirmimi Demo'});r=await demo13.reconcile(true)}
   return json(res,200,r);
  }catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/portfolio12'){
  if(!portfolio12)return json(res,503,{error:'Portofoli V12 mungon'});return json(res,200,portfolio12.view());
 }
 if(req.method==='GET'&&pathname==='/api/owner/portfolio12/report'){
  if(!portfolio12)return json(res,503,{error:'Portofoli V12 mungon'});return json(res,200,portfolio12.report(),{'Content-Disposition':'attachment; filename="portfolio-v12.json"'});
 }
 if(req.method==='POST'&&pathname==='/api/owner/portfolio12'){
  if(!portfolio12)return json(res,503,{error:'Portofoli V12 mungon'});
  const x=await body(req);if(typeof x.enabled!=='boolean')return json(res,400,{error:'Vlerë jo e vlefshme'});
  if(x.enabled&&process.env.DISABLE_EXTERNAL_DATA==='true')return json(res,503,{error:'Të dhënat e jashtme janë të çaktivizuara'});
  if(x.enabled&&(!research.view().enabled||!lab11?.view().enabled))return json(res,409,{error:'Aktivizo Laboratorin LIVE dhe Strategjitë LIVE V11'});
  try{const result=portfolio12.toggle(x.enabled,x.settings);return json(res,200,result)}catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/quality12'){
  if(!quality12)return json(res,503,{error:'Diagnostika V12 mungon'});return json(res,200,{...await quality12.view(),release:{version:RELEASE_VERSION,uiVersions,releaseMatch,startedAt}});
 }
 if(req.method==='GET'&&pathname==='/api/owner/lab11'){
  if(!lab11)return json(res,503,{error:'Moduli V11 mungon'});return json(res,200,lab11.view());
 }
 if(req.method==='GET'&&pathname==='/api/owner/lab11/report'){
  if(!lab11)return json(res,503,{error:'Moduli V11 mungon'});return json(res,200,lab11.report(),{'Content-Disposition':'attachment; filename="lab-v11.json"'});
 }
 if(req.method==='POST'&&pathname==='/api/owner/lab11'){
  if(!lab11)return json(res,503,{error:'Moduli V11 mungon'});const x=await body(req);
  if(typeof x.enabled!=='boolean')return json(res,400,{error:'Vlerë jo e vlefshme'});
  if(x.enabled&&process.env.DISABLE_EXTERNAL_DATA==='true')return json(res,503,{error:'Të dhënat e jashtme janë të çaktivizuara'});
  if(x.enabled&&!research.view().enabled)return json(res,409,{error:'Aktivizo më parë Laboratorin LIVE'});
  try{const r=lab11.toggle(x.enabled);if(x.enabled)lab11.tick().catch(()=>{});return json(res,200,r)}catch(e){return json(res,503,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/execution'){
  if(!executionModule)return json(res,503,{error:'Moduli i projekt-urdhrave mungon'});return json(res,200,executionModule.executionStatus({settings:db.settings,apiConfigured:!!process.env.BINANCE_API_KEY&&!!process.env.BINANCE_API_SECRET,external:process.env.DISABLE_EXTERNAL_DATA!=='true'}));
 }
 if(req.method==='POST'&&pathname==='/api/owner/execution/draft'){
  if(!executionModule)return json(res,503,{error:'Moduli i projekt-urdhrave mungon'});
  const input=validatePreviewInput(await body(req));
  if(previewBusy||Date.now()-lastManualPreview<10000)return json(res,429,{error:'Prit 10 sekonda për kontrollin tjetër'});
  previewBusy=true;lastManualPreview=Date.now();
  const generation=autoGeneration;
  try{
   const result=await preview(input,{...db.settings});
   if(generation!==autoGeneration)return json(res,409,{error:'Konfigurimi ndryshoi; kontrollo përsëri'});
   return json(res,200,executionModule.buildExecutionDraft(result));
  }finally{previewBusy=false}
 }
 if(req.method==='GET'&&pathname==='/api/owner/replay')return json(res,200,{...replayJob,available:!!replayModule,execution:false});
 if(req.method==='GET'&&pathname==='/api/owner/replay/report'){
  if(!replayResult||replayJob.status!=='DONE')return json(res,404,{error:'Nuk ka raport të përfunduar'});
  return json(res,200,replayResult,{'Content-Disposition':'attachment; filename="replay-v11.json"'});
 }
 if(req.method==='POST'&&pathname==='/api/owner/replay/cancel'){
  if(replayJob.status!=='RUNNING')return json(res,409,{error:'Nuk ka test në proces'});
  replayCancel=true;return json(res,200,{status:'CANCELLING'});
 }
 if(req.method==='POST'&&pathname==='/api/owner/replay'){
  if(!replayModule)return json(res,503,{error:'Moduli Replay mungon'});
  let options;try{options=replayModule.validateReplay(await body(req))}catch(e){return json(res,400,{error:e.message})}
  if(process.env.DISABLE_EXTERNAL_DATA==='true')return json(res,503,{error:'Të dhënat e jashtme janë të çaktivizuara'});
  if(replayJob.status==='RUNNING'||backtestJob.status==='RUNNING'||lab11?.isBusy()||strategy16?.isBusy()||Date.now()-lastReplayStart<30000)return json(res,429,{error:'Prit përfundimin e testit tjetër ose 30 sekonda'});
  const rows=structuredClone(research.report().observations),now=Date.now();
  lastReplayStart=now;replayCancel=false;replayResult=null;
  replayJob={status:'RUNNING',startedAt:now,options,completed:0,total:0};
  replayModule.runReplay(rows,options,{progress:({completed,total})=>{replayJob={...replayJob,completed,total}},cancelled:()=>replayCancel}).then(result=>{
   replayResult=result;replayJob={...replayJob,status:'DONE',finishedAt:Date.now()};
  }).catch(e=>{replayJob={...replayJob,status:replayCancel?'CANCELLED':'ERROR',finishedAt:Date.now(),error:replayCancel?'Testi u anulua':e.message||'Testi dështoi'}});
  return json(res,202,replayJob);
 }
 if(req.method==='POST'&&pathname==='/api/owner/quick-draft'){
  if(!executionModule)return json(res,503,{error:'Moduli i projekt-urdhrave mungon'});
  const x=await body(req),input=validatePreviewInput(x),margin=Number(x.margin),leverage=Number(x.leverage),notional=margin*leverage;
  if(!Number.isFinite(margin)||margin<1||![1,2,3,5,10].includes(leverage)||!Number.isFinite(notional))return json(res,400,{error:'Marzhi ose leva jashtë kufijve'});
  if(notional>Number(db.settings.notional)||leverage>Number(db.settings.leverage))return json(res,200,{status:'BLOCKED',execution:false,reason:'Marzhi/levë tejkalon kufijtë aktualë te Tregtimi & rreziku; nuk i ndryshojmë automatikisht.'});
  let settings;try{settings={...db.settings,...validateSettings({...db.settings,notional,leverage})};}catch(e){return json(res,400,{error:e.message})}
  if(previewBusy||Date.now()-lastManualPreview<10000)return json(res,429,{error:'Prit 10 sekonda për kontrollin tjetër'});
  previewBusy=true;lastManualPreview=Date.now();const generation=autoGeneration;
  try{const result=await preview(input,settings);if(generation!==autoGeneration)return json(res,409,{error:'Konfigurimi ndryshoi; kontrollo përsëri'});return json(res,200,executionModule.buildExecutionDraft(result));}
  finally{previewBusy=false}
 }
 if(req.method==='GET'&&pathname==='/api/owner/quick-analysis'){
  if(!quickAnalysis)return json(res,503,{error:'Analiza e shpejtë mungon.'});
  try{const symbol=new URL(req.url,'http://localhost').searchParams.get('symbol');return json(res,200,await quickAnalysis.inspect(symbol));}catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/movement-radar')return movementRadar?json(res,200,movementRadar.snapshot()):json(res,503,{error:'Movement Radar nuk është i disponueshëm.'});
 if(req.method==='GET'&&pathname==='/api/owner/radar-v02')return radarV02?json(res,200,radarV02.view()):json(res,503,{error:'Radar nuk është i disponueshëm.'});
 if(req.method==='GET'&&pathname==='/api/owner/radar-v02/report')return radarV02?json(res,200,radarV02.report()):json(res,503,{error:'Radar nuk është i disponueshëm.'});
 if(req.method==='POST'&&pathname==='/api/owner/radar-v02/start'){
  if(!radarV02)return json(res,503,{error:'Radar nuk është i disponueshëm.'});
  try{const x=await body(req);return json(res,202,await radarV02.start(x.duration));}catch(e){return json(res,400,{error:e.message})}
 }
 if(req.method==='POST'&&pathname==='/api/owner/radar-v02/stop')return radarV02?json(res,200,radarV02.stop()):json(res,503,{error:'Radar nuk është i disponueshëm.'});
  if(req.method==='GET'&&pathname==='/api/owner/futures-catalog'){
   if(!futuresCatalog)return json(res,503,{error:'Katalogu nuk është i disponueshëm.'});
   try{return json(res,200,{...await futuresCatalog.load(),execution:false})}catch(e){return json(res,503,{error:e.message})}
  }
  if(req.method==='GET'&&pathname==='/api/owner/insights'){
  if(!insights)return json(res,503,{error:'Moduli i grafikëve mungon'});
  const q=new URL(req.url,'http://localhost').searchParams;
  let options;try{options=insightsModule.validateQuery(q.get('symbol'),q.get('interval'))}catch(e){return json(res,400,{error:e.message})}
  try{
   const series=await insights.chart(options.symbol,options.interval),now=Date.now();
   const context=insightsModule.contextView(research.view(),options.symbol,now);
   const scan=snapshot(),signal=scan.status==='LIVE_DATA'&&scan.updatedAt&&now-scan.updatedAt<=180000?scan.signals.find(s=>s.symbol===options.symbol):null;
   return json(res,200,{...series,context,filter:series.technical?insightsModule.evaluateFilter(signal,series.technical,context,now):{status:'LIMITED_HISTORY',checks:[],signal:null},execution:false});
  }catch(e){return json(res,503,{error:e.message||'Grafiku nuk u ngarkua'})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/performance'){
  if(!insightsModule)return json(res,503,{error:'Moduli i statistikave mungon'});
  return json(res,200,insightsModule.summarizeObservations(research.report().observations,Date.now()));
 }
 if(req.method==='GET'&&pathname==='/api/owner/calendar'){
  if(!calendar)return json(res,503,{error:'Moduli i kalendarit mungon'});
  return json(res,200,await calendar.refresh());
 }
  if(req.method==='GET'&&pathname==='/api/owner/research')return json(res,200,research.view());
 if(req.method==='POST'&&pathname==='/api/owner/research'){
  const x=await body(req);
  if(typeof x.enabled!=='boolean')return json(res,400,{error:'Vlerë jo e vlefshme'});
  if(x.enabled&&process.env.DISABLE_EXTERNAL_DATA==='true')return json(res,503,{error:'Të dhënat e jashtme janë të çaktivizuara'});
  try{const result=research.toggle(x.enabled);if(x.enabled)research.tick().catch(()=>{});return json(res,200,result)}
  catch(e){return json(res,503,{error:e.message})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/research/report')return json(res,200,research.report(),{'Content-Disposition':'attachment; filename="research-signals.json"'});
 if(req.method==='GET'&&pathname==='/api/owner/research/export'){
  const date=new URL(req.url,'http://localhost').searchParams.get('date'),target=research.exportDay(date);
  if(!target)return json(res,404,{error:'Nuk ka arkiv për këtë datë UTC'});
  res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Content-Disposition':'attachment; filename="research-'+date+'.ndjson"','Cache-Control':'no-store'});
  res.end(fs.readFileSync(target));return;
 }
 if(req.method==='GET'&&pathname==='/api/owner/backtest')return json(res,200,backtestJob);
 if(req.method==='POST'&&pathname==='/api/owner/backtest'){
  let options;try{const input=await body(req);options=input.mode==='batch'?validateBatch(input):validateBacktest(input)}catch(e){return json(res,400,{error:e.message})}
  if(process.env.DISABLE_EXTERNAL_DATA==='true')return json(res,503,{error:'Të dhënat e jashtme janë të çaktivizuara'});
  if(backtestJob.status==='RUNNING'||replayJob.status==='RUNNING'||lab11?.isBusy()||strategy16?.isBusy()||Date.now()-lastBacktestStart<30000)return json(res,429,{error:'Prit përfundimin e testit ose 30 sekonda'});
  lastBacktestStart=Date.now();backtestJob={status:'RUNNING',startedAt:lastBacktestStart,options,progress:0,stage:'Përgatitja'};
  const started=lastBacktestStart;
  db.backtestPending={startedAt:started,options};
  try{save()}catch{delete db.backtestPending;backtestJob={status:'ERROR',error:'Nuk u ruajt nisja e testit'};return json(res,503,{error:backtestJob.error})}
  const run=options.mode==='batch'?runBatch:runBacktest;
  run(options,{progress:(stage,progress)=>{backtestJob={...backtestJob,stage,progress}}})
  .then(result=>{
   const done={status:'DONE',startedAt:started,finishedAt:Date.now(),progress:100,result};
   db.lastBacktest=done;delete db.backtestPending;save();backtestJob=done;
  }).catch(e=>{backtestJob={status:'ERROR',startedAt:started,finishedAt:Date.now(),error:e.message||'Testi dështoi'};delete db.backtestPending;try{save()}catch{}});
  return json(res,202,backtestJob);
 }
 if(req.method==='GET'&&pathname==='/api/owner/prices')return json(res,200,priceSnapshot());
 if(req.method==='GET'&&pathname==='/api/owner/account')return json(res,200,await account());
 if(req.method==='GET'&&pathname==='/api/owner/risk'){
  try{return json(res,200,{status:'AVAILABLE',risk:await readRisk({...db.settings}),executionEnabled:false})}
  catch(e){return json(res,200,{status:'UNAVAILABLE',message:e.message?.startsWith('Binance')||/^(API |Historiku|Balanci|Pozicione|Ka aktivitete|Kapitali|Koha|Burimi)/.test(e.message||'')?e.message:'Kontrolli i riskut dështoi',executionEnabled:false})}
 }
 if(req.method==='GET'&&pathname==='/api/owner/risk-journal')return json(res,200,{events:db.riskJournal.slice(-100).reverse(),autoPreview:db.settings.autoPreview,executionEnabled:false});
 if(req.method==='POST'&&pathname==='/api/owner/preview'){
  const input=validatePreviewInput(await body(req));
  if(previewBusy||Date.now()-lastManualPreview<10000)return json(res,429,{error:'Prit 10 sekonda për kontrollin tjetër'});
  previewBusy=true;lastManualPreview=Date.now();
  try{const result=await preview(input,{...db.settings});return json(res,200,journal(result,'MANUAL'))}
  finally{previewBusy=false}
 }
 if(req.method==='POST'&&pathname==='/api/owner/auto-preview'){
  const x=await body(req);if(typeof x.enabled!=='boolean')return json(res,400,{error:'Vlerë jo e vlefshme'});
  autoGeneration++;db.settings.autoPreview=x.enabled;db.settings.halt=true;save();
  return json(res,200,{autoPreview:db.settings.autoPreview,executionEnabled:false});
 }
 if(req.method==='GET'&&pathname==='/api/owner/users')return json(res,200,{users:db.users.map(routeUser),plans:db.plans});
 if(req.method==='POST'&&pathname==='/api/owner/users'){
 const x=await body(req),email=String(x.email||'').toLowerCase().trim(),days=Number(x.days),password=String(x.password||'');
 if(!email.includes('@')||email===ownerEmail||email.length>200||!Object.hasOwn(db.plans,x.plan)||days<1||days>366||!Number.isInteger(days)||password.length<12||password.length>256||db.users.some(y=>y.email===email))return json(res,400,{error:'Të dhëna jo të vlefshme ose llogari ekzistuese'});
 const salt=randomBytes(16).toString('hex');db.users.push({email,plan:x.plan,active:true,expires:Date.now()+days*86400000,salt,hash:hash(password,salt)});save();return json(res,201,{ok:true});
 }
 if(req.method==='POST'&&pathname==='/api/owner/user-status'){
 const x=await body(req),user=db.users.find(y=>y.email===x.email);
 if(!user||typeof x.active!=='boolean')return json(res,400,{error:'Llogari jo e vlefshme'});
 user.active=x.active;if(!x.active){for(const [id,s] of sessions)if(s.email===user.email)sessions.delete(id);try{push?.removeUser(user.email)}catch{}}
 save();return json(res,200,{ok:true})
 }
 if(req.method==='POST'&&pathname==='/api/owner/settings'){
 const x=await body(req);let settings;
 try{settings=validateSettings({...db.settings,...x})}catch(e){return json(res,400,{error:e.message})}
 autoGeneration++;db.settings={...settings,autoPreview:false,halt:true};save();return json(res,200,db.settings)
 }
 if(req.method==='POST'&&pathname==='/api/owner/plans'){
 const x=await body(req);if(!Object.hasOwn(db.plans,x.plan)||x.plan==='FREE'||!Number.isFinite(Number(x.price))||Number(x.price)<0||Number(x.price)>10000)return json(res,400,{error:'Çmim jo i vlefshëm'});
 db.plans[x.plan].price=Number(x.price);save();return json(res,200,db.plans)
 }
 if(req.method==='POST'&&pathname==='/api/owner/halt'){autoGeneration++;db.settings.halt=true;db.settings.autoPreview=false;save();return json(res,200,{halt:true,autoPreview:false,executionEnabled:false})}
 return json(res,404,{error:'Nuk u gjet'});
 }catch(e){return json(res,400,{error:'Kërkesa dështoi. Kontrollo të dhënat.'})}
});
server.listen(Number(process.env.PORT)||3000,'0.0.0.0',()=>console.log('Scalping AI PRO 0.18.0 running; live execution disabled'));
if(ops18){setTimeout(()=>ops18.tick().catch(()=>{}),1000).unref();setInterval(()=>ops18.tick().catch(()=>{}),60000).unref();}
if(archive17){setTimeout(()=>archive17.tick().catch(()=>{}),15000).unref();setInterval(()=>archive17.tick().catch(()=>{}),60000).unref();}
if(process.env.DISABLE_EXTERNAL_DATA!=='true'){
 refreshPrices().catch(()=>{});setInterval(()=>refreshPrices().catch(()=>{}),QUOTE_INTERVAL_MS);
 if(movementRadar){setTimeout(()=>movementRadar.tick().catch(()=>{}),6000).unref();setInterval(()=>movementRadar.tick().catch(()=>{}),5000).unref();}
 cycle().catch(()=>{});refreshNews();
 research.tick().catch(()=>{});setInterval(()=>research.tick().catch(()=>{}),RESEARCH_INTERVAL);
 // No writes to research state or await inside its collection. Low-rate independent V11 timer.
 if(lab11){setTimeout(()=>lab11.tick().catch(()=>{}),5000).unref();setInterval(()=>lab11.tick().catch(()=>{}),10000).unref();}
 if(strategy16)setInterval(()=>strategy16.tick().catch(()=>{}),10000).unref();
 if(portfolio12){const capture=()=>{try{portfolio12.tick()}catch{}};setTimeout(capture,6000).unref();setInterval(capture,5000).unref()}
 if(demo13)setInterval(()=>{if(mainStateError)demo13.disarm();demo13.tick().catch(()=>{})},10000).unref();
 setInterval(()=>{if(research.feed.enabled)research.feed.tick()},5000).unref();
 setInterval(()=>cycle().catch(()=>{}),Math.max(60000,Number(process.env.SCAN_INTERVAL_MS)||120000));
 setInterval(refreshNews,15*60000);
 // Independent asynchronous queue; never awaited by market, risk or research timers.
 setInterval(()=>{if(!mainStateError)push?.tick().catch(()=>{})},30000).unref();
 // Calendar refresh is independent and slow; no awaited connection in collection cycles.
 if(calendar){setTimeout(()=>calendar.refresh().catch(()=>{}),60000).unref();setInterval(()=>calendar.refresh().catch(()=>{}),30*60000).unref();}

}
setInterval(()=>{for(const [id,s] of sessions)if(s.exp<Date.now())sessions.delete(id);for(const [ip,arr] of attempts)if(!arr.some(x=>x>Date.now()-600000))attempts.delete(ip)},60000).unref();
