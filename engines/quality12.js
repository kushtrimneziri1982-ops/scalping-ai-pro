// Read-only diagnostic for the existing NDJSON archive. No requests to Binance, no collector state writes.
import fs from 'node:fs/promises';
import path from 'node:path';
import {setImmediate as yieldNow} from 'node:timers/promises';
const M=60000,D=1440*M,MAX=6*1024*1024;
const symbols=['BTCUSDT','ETHUSDT'],finite=x=>typeof x==='number'&&Number.isFinite(x);
const utc=t=>new Date(t).toISOString().slice(0,10);
export function summarizeQuality(samples,now){
 return symbols.map(symbol=>{
  const rows=samples.filter(s=>s?.symbol===symbol&&finite(s.at)&&s.at>=now-D&&s.at<=now).sort((a,b)=>a.at-b.at);
  const list=[],seen=new Set();let duplicate=0;
  for(const r of rows){if(seen.has(r.at)){duplicate++;continue}seen.add(r.at);list.push(r)}
  const gaps=[];for(let i=1;i<list.length;i++){const ms=list[i].at-list[i-1].at;if(ms>150000)gaps.push({from:list[i-1].at,to:list[i].at,seconds:ms/1000})}
  const full=list.filter(r=>r.book&&finite(r.openInterest)&&finite(r.funding)&&r.flow).length;
  return {symbol,samples:list.length,duplicate,complete:full,partial:list.length-full,firstAt:list[0]?.at??null,lastAt:list.at(-1)?.at??null,ageSec:list.length?(now-list.at(-1).at)/1000:null,gapCount:gaps.length,maxGapSec:gaps.length?Math.max(...gaps.map(g=>g.seconds)):null,gaps:gaps.slice(-20)};
 });
}
// Observe current freshness separately from historical archive quality.
export function continuitySummary(report){
 const {checkedAt,collector:c,symbols:data=[],files=[],invalid=0}=report;
 const age=t=>finite(t)&&t<=checkedAt?(checkedAt-t)/1000:null;
 const cycleAgeSec=age(c.lastAttempt),currentFile=files.find(f=>f.day===utc(checkedAt));
 const latest=symbols.map(symbol=>{const source=c.latest?.find(r=>r.symbol===symbol),archive=data.find(r=>r.symbol===symbol);
  return {symbol,sourceStatus:source?.status??'UNKNOWN',sourceAgeSec:age(source?.at),archiveAgeSec:archive?.ageSec??null};
 });
 let freshness,reason;
 if(c.storageError){freshness='ERROR';reason='Ruajtja nuk u verifikua'}
 else if(!c.enabled){freshness='OFF';reason='Mbledhja është ndalur'}
 else if(cycleAgeSec===null){freshness='UNKNOWN';reason='Cikli i fundit nuk u verifikua'}
 else if(cycleAgeSec>150||latest.some(x=>x.sourceAgeSec!==null&&x.sourceAgeSec>150||x.archiveAgeSec!==null&&x.archiveAgeSec>150)){freshness='LATE';reason='Cikli ose matja e fundit është mbi 150 sekonda'}
 else if(c.lastError||currentFile?.status!=='AVAILABLE'||latest.some(x=>x.sourceStatus!=='AVAILABLE'||x.sourceAgeSec===null||x.archiveAgeSec===null)){freshness='CHECK';reason='Ka burime ose arkiva të paverifikuara'}
 else {freshness='FRESH';reason='BTC/ETH dhe arkivi aktual kanë matje të freskëta në kontroll'}
 return {freshness,reason,cycleAgeSec,latest,archiveWarnings:{files:files.filter(f=>f.status!=='AVAILABLE').length,invalid,gaps:data.reduce((a,s)=>a+s.gapCount,0),partial:data.reduce((a,s)=>a+s.partial,0),duplicate:data.reduce((a,s)=>a+s.duplicate,0)}};
}
export function createQuality12({dataDir,source,clock=Date.now}){
 let cache=null,pending=null;
 async function load(){
  const now=clock(),report=source(),days=[...new Set([utc(now-D),utc(now)])],files=[],samples=[];let invalid=0;
  for(const day of days){
   const file=path.join(dataDir,'research-'+day+'.ndjson');
   try{const st=await fs.stat(file);if(!st.isFile()||st.size>MAX){files.push({day,status:'LIMIT'});continue}
    const raw=await fs.readFile(file,'utf8');if(Buffer.byteLength(raw)>MAX){files.push({day,status:'LIMIT'});continue}
    const meta={day,status:'AVAILABLE',bytes:Buffer.byteLength(raw),records:0,invalid:0};files.push(meta);
    for(const [i,line] of raw.split('\n').entries()){if(i%250===0)await yieldNow();if(!line.trim())continue;try{const r=JSON.parse(line);if(!symbols.includes(r?.symbol)||!finite(r.at)||utc(r.at)!==day)throw Error();samples.push(r);meta.records++}catch{invalid++;meta.invalid++}}
   }catch(e){files.push({day,status:e.code==='ENOENT'?'MISSING':'UNAVAILABLE'})}
  }
  const result={checkedAt:now,from:now-D,files,invalid,collector:{enabled:report.enabled,sampleCount:report.sampleCount,lastAttempt:report.lastAttempt,enabledAt:report.enabledAt,storageError:report.storageError,lastError:report.lastError,latest:report.latest?.map(r=>({symbol:r.symbol,status:r.status,at:r.at}))},symbols:summarizeQuality(samples,now),execution:false};
  return {...result,continuity:continuitySummary(result)};
 }
 async function view(){if(cache&&clock()-cache.checkedAt<60000)return cache;if(pending)return pending;pending=load().then(r=>cache=r).finally(()=>pending=null);return pending}
 return {view};
}
