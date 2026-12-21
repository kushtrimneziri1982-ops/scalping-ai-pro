import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,scryptSync,timingSafeEqual,createHmac} from 'node:crypto';
import {scan,snapshot,account,refreshPrices,priceSnapshot,QUOTE_INTERVAL_MS} from './engines/market.js';
import {news,refreshNews} from './engines/news.js';
import {RISK_DEFAULTS,validateSettings,validatePreviewInput,readRisk,preview} from './engines/risk.js';
import {createResearch,INTERVAL as RESEARCH_INTERVAL} from './engines/research.js';
import {runBacktest,validateBacktest,runBatch,validateBatch} from './engines/backtest.js';
const base=path.dirname(fileURLToPath(import.meta.url));
const ownerEmail=(process.env.OWNER_EMAIL||'').trim().toLowerCase();
const ownerPassword=process.env.OWNER_PASSWORD||'';
const secret=process.env.SESSION_SECRET||'';
if(!ownerEmail.includes('@')||ownerPassword.length<12||ownerPassword.includes('CHANGE_ME')||secret.length<32||secret.includes('CHANGE_ME')){
 console.error('Vendos OWNER_EMAIL, OWNER_PASSWORD (min. 12 karaktere) dhe SESSION_SECRET (min. 32 karaktere).');process.exit(1)
}
const secure=process.env.SECURE_COOKIE!=='false';
const dataDir=path.resolve(process.env.DATA_DIR||path.join(base,'data'));
fs.mkdirSync(dataDir,{recursive:true});
const file=path.join(dataDir,'state.json');
const research=createResearch({dataDir,external:process.env.DISABLE_EXTERNAL_DATA!=='true'});
const defaults={users:[],settings:{...RISK_DEFAULTS},plans:{FREE:{price:0,limit:3},BASIC:{price:9.99,limit:15},PRO:{price:24.99,limit:null},ELITE:{price:49.99,limit:null}},signals:[]};
let db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):structuredClone(defaults);
// Preserve existing users, plans, signals and settings; execution stays hard-disabled.
db.settings={...RISK_DEFAULTS,...db.settings,halt:true};
db.riskJournal=Array.isArray(db.riskJournal)?db.riskJournal:[];
db.autoSeen=Array.isArray(db.autoSeen)?db.autoSeen:[];
let backtestJob=db.backtestPending?{status:'ERROR',startedAt:db.backtestPending.startedAt,error:'Serveri u rinis gjatë testit; nis një test të ri.'}:db.lastBacktest?.status==='DONE'?db.lastBacktest:{status:'IDLE'};
delete db.backtestPending;
let lastBacktestStart=0;
function save(){const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(db,null,2),{mode:0o600});fs.renameSync(temp,file)}
save();
const hash=(p,s)=>scryptSync(p,s,64).toString('hex');
const salt=randomBytes(16).toString('hex'),ownerHash=hash(ownerPassword,salt);
const compare=(p,s,h)=>{try{return timingSafeEqual(Buffer.from(hash(p,s),'hex'),Buffer.from(h,'hex'))}catch{return false}};
const sessions=new Map(),attempts=new Map();
const signed=x=>createHmac('sha256',secret).update(x).digest('hex');
const cookie=(id,maxAge)=>'sid='+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+maxAge+(secure?'; Secure':'');
function json(res,code,value,headers={}){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});res.end(JSON.stringify(value))}
function auth(req){
 const raw=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith('sid='))?.slice(4)||'';
 const [id,sig]=raw.split('.');
 if(!id||!sig||signed(id)!==sig)return null;
 const session=sessions.get(id);if(!session||session.exp<Date.now()){sessions.delete(id);return null}
 if(session.email===ownerEmail)return {email:ownerEmail,role:'OWNER',plan:'ELITE',csrf:session.csrf,id};
 const u=db.users.find(x=>x.email===session.email&&x.active&&x.expires>Date.now());
 return u?{email:u.email,role:'SUBSCRIBER',plan:u.plan,csrf:session.csrf,id}:null;
}
async function body(req){
 let content='';for await(const chunk of req){content+=chunk;if(content.length>16000)throw Error('Kërkesa shumë e madhe')}
 return JSON.parse(content||'{}');
}
function routeUser(u){return {email:u.email,plan:u.plan,active:u.active,expires:u.expires}}
function collect(){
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
 if(!db.settings.autoPreview||previewBusy)return;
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
async function cycle(){if(cycleBusy)return;cycleBusy=true;try{await scan();collect();try{research.recordSignals(snapshot().status==='LIVE_DATA'?snapshot().signals:[])}catch{}await runAutoCheck()}finally{cycleBusy=false}}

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
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'};
const staticFiles=new Set(['/','/style.css','/app.js']);
const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
 const pathname=new URL(req.url,'http://localhost').pathname;
 try{
 if(req.method==='GET'&&staticFiles.has(pathname)){const target=path.join(base,'public',pathname==='/'?'index.html':pathname.slice(1));res.writeHead(200,{'Content-Type':mime[path.extname(target)],'Cache-Control':'no-cache'});res.end(fs.readFileSync(target));return}
 if(req.method==='GET'&&pathname==='/health')return json(res,200,{ok:true,version:'0.7.0',market:snapshot().status,prices:priceSnapshot().status,pricesUpdatedAt:priceSnapshot().updatedAt,execution:false});
 if(req.method==='POST'&&pathname==='/api/login'){
 const ip=req.socket.remoteAddress||'unknown',now=Date.now(),recent=(attempts.get(ip)||[]).filter(x=>x>now-600000);if(recent.length>=15)return json(res,429,{error:'Provo më vonë'});
 recent.push(now);attempts.set(ip,recent);
 const x=await body(req),email=String(x.email||'').toLowerCase().trim(),pw=String(x.password||'');
 if(pw.length>256)return json(res,400,{error:'Fjalëkalim jo i vlefshëm'});
 const user=db.users.find(u=>u.email===email&&u.active&&u.expires>now);
 const valid=email===ownerEmail?compare(pw,salt,ownerHash):user&&compare(pw,user.salt,user.hash);
 if(!valid)return json(res,401,{error:'Email, fjalëkalim ose abonim jo i vlefshëm'});
 const id=randomBytes(32).toString('hex'),csrf=randomBytes(24).toString('hex');
 sessions.set(id,{email,csrf,exp:now+8*3600000});return json(res,200,{ok:true},{'Set-Cookie':cookie(id+'.'+signed(id),28800)})
 }
 const u=auth(req);
 if(!u)return json(res,401,{error:'Hyr në llogari'});
 if(req.method!=='GET'&&req.headers['x-csrf-token']!==u.csrf)return json(res,403,{error:'Kërkesë e paautorizuar'});
 if(req.method==='POST'&&pathname==='/api/logout'){sessions.delete(u.id);return json(res,200,{ok:true},{'Set-Cookie':cookie('',0)})}
 if(req.method==='GET'&&pathname==='/api/me')return json(res,200,{email:u.email,role:u.role,plan:u.plan,csrf:u.csrf,plans:db.plans});
 if(req.method==='GET'&&pathname==='/api/dashboard'){
 const s=snapshot();const owner=u.role==='OWNER';
 const result={marketStatus:s.status,updatedAt:s.updatedAt,error:s.error,signals:owner?s.signals:publicSignals(u.plan),markets:owner?s.markets.slice(0,30):[],news:owner||['PRO','ELITE'].includes(u.plan)?news():null,executionEnabled:false};
 if(s.updatedAt&&Date.now()-s.updatedAt>Math.max(180000,2*(Number(process.env.SCAN_INTERVAL_MS)||120000))){result.marketStatus='STALE';result.markets=[];if(owner)result.signals=[];result.error='Të dhënat janë të vjetruara'}
 if(owner)Object.assign(result,{settings:db.settings,archive:db.signals.slice(-30).reverse()});
 return json(res,200,result)
 }
 if(u.role!=='OWNER')return json(res,403,{error:'Vetëm pronari ka akses'});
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
  if(backtestJob.status==='RUNNING'||Date.now()-lastBacktestStart<30000)return json(res,429,{error:'Prit përfundimin e testit ose 30 sekonda'});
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
 user.active=x.active;if(!x.active)for(const [id,s] of sessions)if(s.email===user.email)sessions.delete(id);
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
server.listen(Number(process.env.PORT)||3000,'0.0.0.0',()=>console.log('Scalping AI PRO 0.7.0 running; execution disabled'));
if(process.env.DISABLE_EXTERNAL_DATA!=='true'){
 refreshPrices().catch(()=>{});setInterval(()=>refreshPrices().catch(()=>{}),QUOTE_INTERVAL_MS);
 cycle().catch(()=>{});refreshNews();
 research.tick().catch(()=>{});setInterval(()=>research.tick().catch(()=>{}),RESEARCH_INTERVAL);
 setInterval(()=>{if(research.feed.enabled)research.feed.tick()},5000).unref();
 setInterval(()=>cycle().catch(()=>{}),Math.max(60000,Number(process.env.SCAN_INTERVAL_MS)||120000));
 setInterval(refreshNews,15*60000);
}
setInterval(()=>{for(const [id,s] of sessions)if(s.exp<Date.now())sessions.delete(id);for(const [ip,arr] of attempts)if(!arr.some(x=>x>Date.now()-600000))attempts.delete(ip)},60000).unref();
