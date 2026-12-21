// Official BLS calendar + explicitly tentative, dated FOMC reference. No order logic.
import {createHash} from 'node:crypto';
const H=3600000,D=24*H;
export const BLS_URL='https://www.bls.gov/schedule/news_release/bls.ics';
export const FED_URL='https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
export const FED_REVISION_URL='https://www.federalreserve.gov/newsevents/pressreleases/monetary20261112a.htm';
const FED_DATES=['2027-01-27','2027-03-17','2027-04-28','2027-06-09','2027-07-28','2027-09-15','2027-10-27','2027-11-17','2028-01-26'];
const eastern=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function fields(at){const p=Object.fromEntries(eastern.formatToParts(at).map(x=>[x.type,x.value]));return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)}
// Explicit Z or IANA/US Eastern zone only. No guessed timestamps or all-day releases.
export function parseCalendarTime(value,params=''){
 const m=/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(value);
 if(!m)return null;
 const [y,mo,d,h,mi,s]=m.slice(1,7).map(v=>Number(v||0)),wall=Date.UTC(y,mo-1,d,h,mi,s),date=new Date(wall);
 if(y<2020||y>2100||date.getUTCFullYear()!==y||date.getUTCMonth()!==mo-1||date.getUTCDate()!==d||date.getUTCHours()!==h||date.getUTCMinutes()!==mi||date.getUTCSeconds()!==s)return null;
 if(m[7])return wall;
 const zone=/(?:^|;)TZID="?([^;"]+)"?(?:;|$)/i.exec(params)?.[1];
 if(!['America/New_York','US/Eastern','US-Eastern','Eastern Standard Time','EST5EDT'].includes(zone))return null;
 // Validate the wall time roundtrip; skip ambiguous DST transition hours.
 const candidates=[wall+4*H,wall+5*H].filter(at=>fields(at)===wall);
 return candidates.length===1?candidates[0]:null;
}
const category=t=>/^Consumer Price Index\b/i.test(t)?'CPI':/^(The )?Employment Situation\b/i.test(t)?'EMPLOYMENT':/^Producer Price Index\b/i.test(t)?'PPI':/^Job Openings and Labor Turnover\b/i.test(t)?'JOLTS':null;
export function parseBlsCalendar(raw){
 if(typeof raw!=='string'||raw.length>1000000||!/^\s*BEGIN:VCALENDAR\s*$/m.test(raw)||!/^END:VCALENDAR\s*$/m.test(raw))throw Error('Formati i kalendarit nuk u verifikua');
 const lines=raw.replace(/\r\n/g,'\n').replace(/\n[ \t]/g,'').split('\n'),events=new Map(),cancelled=new Set();
 const declaredZone=lines.find(l=>l.startsWith('X-WR-TIMEZONE:'))?.slice(14);
 for(const block of lines.join('\n').matchAll(/BEGIN:VEVENT\n([\s\S]*?)\nEND:VEVENT/g)){
  const props={};
  for(const line of block[1].split('\n')){const i=line.indexOf(':');if(i<0)continue;const [key,...params]=line.slice(0,i).split(';');props[key.toUpperCase()]={params:params.join(';'),value:line.slice(i+1).trim()}}
  const title=props.SUMMARY?.value?.replace(/\\[,;]/g,x=>x[1]).replace(/\\[nN]/g,' ').replace(/[\x00-\x1f]/g,' ').slice(0,160),kind=category(title||'');
  if(!kind||props.RRULE||props['RECURRENCE-ID'])continue;
  const at=parseCalendarTime(props.DTSTART?.value||'',props.DTSTART?.params||(declaredZone?'TZID='+declaredZone:''));
  if(at===null)continue;
  const key=kind+':'+at;if(props.STATUS?.value==='CANCELLED'){cancelled.add(key);continue}events.set(key,{id:key,source:'BLS',kind,title,at,link:BLS_URL,status:'PUBLISHED_SCHEDULE'});
 }
 for(const key of cancelled)events.delete(key);
 if(!events.size)throw Error('Asnjë ngjarje e njohur me orar të verifikuar');
 return [...events.values()].sort((a,b)=>a.at-b.at);
}
export function fedSchedule(now){
 const day=new Date(now).toISOString().slice(0,10),endDay=new Date(now+90*D).toISOString().slice(0,10);
 return FED_DATES.filter(x=>x>=day&&x<=endDay).map(date=>({id:'FED:'+date,source:'Federal Reserve',kind:'FOMC',title:date==='2027-10-27'?'FOMC · diskutim strategjie, jo vendim i planifikuar':'FOMC · dita e dytë e mbledhjes',date,link:FED_URL,status:'TENTATIVE_REFERENCE',referenceDate:'2026-11-12'}));
}
async function download(){
 const r=await fetch(BLS_URL,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{'User-Agent':'ScalpingAI/0.9 Calendar','Accept':'text/calendar,text/plain'}});
 if(!r.ok||!r.body)throw Error('BLS HTTP '+r.status);
 const reader=r.body.getReader(),parts=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1000000){await reader.cancel();throw Error('Kalendar tepër i madh')}parts.push(Buffer.from(value))}}
 finally{reader.releaseLock()}
 return Buffer.concat(parts).toString('utf8');
}
export function createCalendar({fetchText=download,clock=Date.now,external=true}={}){
 let events=[],fetchedAt=null,lastAttempt=null,error=null,pending=null;
 const view=(now=clock())=>{
  const valid=fetchedAt!==null&&now-fetchedAt<=6*H&&!error;
  const upcoming=valid?events.filter(x=>x.at>=now&&x.at<=now+90*D).slice(0,30):[];
  return {status:!external?'DISABLED':valid?'AVAILABLE':error?'UNAVAILABLE':fetchedAt!==null?'STALE':'STARTING',fetchedAt,lastAttempt,events:upcoming,fed:fedSchedule(now),alerts:upcoming.filter(x=>x.at-now<=H),sources:{bls:BLS_URL,fed:FED_URL,fedRevision:FED_REVISION_URL},execution:false};
 };
 async function refresh(){
  if(!external)return view();
  if(pending)return pending;
  const now=clock();if(lastAttempt!==null&&now-lastAttempt<5*60*1000)return view();
  if(fetchedAt!==null&&now-fetchedAt<4*H&&!error)return view();
  lastAttempt=now;
  pending=(async()=>{try{events=parseBlsCalendar(await fetchText());fetchedAt=clock();error=null}catch{error='BLS nuk u verifikua'}return view()})();
  try{return await pending}finally{pending=null}
 }
 // Uses the existing news opt-in and dedup mechanism. Only upcoming BLS releases from a fresh published schedule.
 const reminders=now=>view(now).events.filter(x=>x.at-now<=30*60000&&x.at-now>=60000).map(x=>{
  const due=x.at-30*60000;
  return {key:'calendar:'+createHash('sha256').update(x.id).digest('base64url'),kind:'news',at:due,due,label:x.kind+' · BLS, planifikuar '+new Date(x.at).toISOString().slice(0,16).replace('T',' ')+' UTC. Shiko kalendarin.'};
 });
 return {view,refresh,reminders};
}
