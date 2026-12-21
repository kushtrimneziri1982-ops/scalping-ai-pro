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
export function createQuality12({dataDir,source,clock=Date.now}){
 let cache=null,pending=null;
 async function load(){
  const now=clock(),report=source(),days=[...new Set([utc(now-D),utc(now)])],files=[],samples=[];let invalid=0;
  for(const day of days){
   const file=path.join(dataDir,'research-'+day+'.ndjson');
   try{const st=await fs.stat(file);if(!st.isFile()||st.size>MAX){files.push({day,status:'LIMIT'});continue}
    const raw=await fs.readFile(file,'utf8');if(Buffer.byteLength(raw)>MAX){files.push({day,status:'LIMIT'});continue}
    files.push({day,status:'AVAILABLE'});
    for(const [i,line] of raw.split('\n').entries()){if(i%250===0)await yieldNow();if(!line.trim())continue;try{const r=JSON.parse(line);if(!symbols.includes(r?.symbol)||!finite(r.at)||utc(r.at)!==day)throw Error();samples.push(r)}catch{invalid++}}
   }catch(e){files.push({day,status:e.code==='ENOENT'?'MISSING':'UNAVAILABLE'})}
  }
  return {checkedAt:now,from:now-D,files,invalid,collector:{enabled:report.enabled,sampleCount:report.sampleCount,lastAttempt:report.lastAttempt,enabledAt:report.enabledAt,storageError:report.storageError,lastError:report.lastError,latest:report.latest?.map(r=>({symbol:r.symbol,status:r.status,at:r.at}))},symbols:summarizeQuality(samples,now),execution:false};
 }
 async function view(){if(cache&&clock()-cache.checkedAt<60000)return cache;if(pending)return pending;pending=load().then(r=>cache=r).finally(()=>pending=null);return pending}
 return {view};
}
