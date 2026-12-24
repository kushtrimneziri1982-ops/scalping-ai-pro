// Dedicated read-only worker. Only public Binance streams; no auth, no orders.
import {parentPort,workerData} from 'node:worker_threads';
import {Tape,WINDOWS,radarSignals,focusSymbols,Gate,summarize,WARMUP} from './core.mjs';
import {Feed} from './feed.mjs';
import {detect,validSample} from './early.mjs';
const {symbols,duration}=workerData;
const started=Date.now(),end=started+duration*1000;
const tapes=new Map(symbols.map(s=>[s.symbol,new Tape()])),categories=new Map(symbols.map(s=>[s.symbol,s.category]));
const f=new Feed(),windows=new Map(),states=new Map(),sockets=new Map(),timers=new Set(),cool=new Map(),lastCandidate=new Map(),active=new Map(),cases=[],seen=new Set();
const counts={alarms:0,watches:0,duplicates:0,capacityExcluded:0,tradeMessages:0,liquidations:0},errors={};
let focused=[],focusAt=0,lastSample=0,finished=false;
const sec=()=>Math.floor(Date.now()/1000);
const routes={public:s=>[s.toLowerCase()+'@depth20@100ms'],market:s=>[s.toLowerCase()+'@aggTrade',s.toLowerCase()+'@markPrice@1s']};
let seq=0;
function subscribe(kind){
 const c=sockets.get(kind);if(!c||c.ws.readyState!==WebSocket.OPEN)return;
 const goal=new Set(focused.flatMap(routes[kind])),add=[...goal].filter(s=>!c.sub.has(s)),rm=[...c.sub].filter(s=>!goal.has(s));
 for(const [method,params] of [['UNSUBSCRIBE',rm],['SUBSCRIBE',add]])if(params.length)c.ws.send(JSON.stringify({method,params,id:++seq}));
 c.sub=goal;
}
function connect(id,url,onPayload,onChange){
 if(finished)return;
 let ws;try{ws=new WebSocket(url)}catch(e){errors[id]='SOCKET_CREATE';retry();return;}
 const c={ws,last:Date.now(),open:false,ended:false,sub:new Set()};sockets.set(id,c);
 function retry(){if(finished)return;const timer=setTimeout(()=>{timers.delete(timer);connect(id,url,onPayload,onChange)},3000);timers.add(timer);}
 function close(){if(c.ended)return;c.ended=true;c.open=false;onChange(false);if(!finished){errors[id]='DISCONNECTED';retry()}}
 ws.addEventListener('open',()=>{c.open=true;c.last=Date.now();delete errors[id];onChange(true);});
 ws.addEventListener('message',e=>{c.last=Date.now();try{onPayload(JSON.parse(e.data))}catch{counts.badMessages=(counts.badMessages||0)+1;}});
 ws.addEventListener('close',close);ws.addEventListener('error',()=>{try{ws.close()}catch{}close()});
}
const names=[...tapes.keys()];
for(let i=0;i<names.length;i+=100){
 const group=names.slice(i,i+100),idx=i/100,streams=group.map(s=>s.toLowerCase()+'@aggTrade');if(i===0)streams.push('!forceOrder@arr');
 connect('trades:'+idx,'wss://fstream.binance.com/market/stream?streams='+streams.join('/'),raw=>{
  const d=raw.data||raw;
  if(d.e==='aggTrade'&&tapes.get(d.s)?.trade(d)){seen.add(d.s);counts.tradeMessages++;}
  if(d.e==='forceOrder'){const o=d.o,x=tapes.get(o?.s),q=Number(o?.ap)*Number(o?.z);if(x&&q>0){x.liq=q;x.liqSide=o.S;x.liqTime=Math.floor(Number(o.T)/1000);counts.liquidations++;}}
 },on=>{if(!on)for(const s of group)tapes.get(s).reset()});
}
for(const kind of ['market','public'])connect(kind,'wss://fstream.binance.com/'+kind+'/ws',raw=>f.ingest(kind,raw),on=>{f.setConnection(kind,on);if(on)subscribe(kind);});
function updateFocus(t){
 if(t<focusAt)return;focusAt=t+5;
 focused=focusSymbols(tapes,[...active.keys()],t);
 f.setSymbols(focused);for(const s of windows.keys())if(!focused.includes(s)){windows.delete(s);states.delete(s);}
 for(const k of ['public','market'])subscribe(k);
}
function sample(){
 const r=sec(),ms=Math.floor((Date.now()-100)/1000)*1000-1000,t=ms/1000;
 if(ms<=lastSample)return;if(lastSample&&ms-lastSample!==1000)windows.clear();lastSample=ms;
 const row=f.finalize(ms);
 for(const [s,v] of Object.entries(row.samples)){
  if(!validSample(v)){windows.delete(s);states.set(s,{state:'GAP',reason:v.reason});continue;}
  let w=windows.get(s)||[];w.push(v);if(w.length>31)w.shift();windows.set(s,w);
  states.set(s,{...detect(w),window:w.length,bid:v.bid,ask:v.ask,imbalance:v.imb,mark:v.mark,funding:v.funding,sampleAt:ms});
 }
 for(const [s,g] of active){g.step(t,r,row.samples[s],states.get(s));if(g.expire(r))active.delete(s);}
}
function scan(){
 const t=sec();updateFocus(t);
 for(const [symbol,tape] of tapes)for(const w of WINDOWS){
  const st=tape.stats(t,w);if(!st)continue;
  for(const [strategy,side] of radarSignals(st,t-tape.liqTime<=w?tape.liq:0,tape.liqSide)){
   const key=[symbol,w,strategy,side].join('|');if(t-(cool.get(key)||0)<120)continue;cool.set(key,t);
   if(side==='WATCH'){counts.watches++;continue;}counts.alarms++;
   if(active.has(symbol)||t-(lastCandidate.get(symbol)||0)<120){counts.duplicates++;continue;}
   if(active.size>=12||cases.length>=300){counts.capacityExcluded++;continue;}
   const g=new Gate({symbol,category:categories.get(symbol),side,strategy,t,...st});lastCandidate.set(symbol,t);active.set(symbol,g);cases.push(g);
  }
 }
 for(const [s,g] of active)if(g.expire(t))active.delete(s);
 for(const c of sockets.values())if(c.open&&Date.now()-c.last>15000)try{c.ws.close()}catch{}
}
function snapshot(status){
 const t=sec(),sum=summarize(cases),focus=focused.map(symbol=>({symbol,...states.get(symbol)||{state:'WARMUP'}}));
 return {status,mode:'PAPER_ONLY',execution:false,startedAt:started,updatedAt:Date.now(),endAt:end,catalog: symbols.length,crypto:symbols.filter(x=>x.category==='CRYPTO').length,tradifi:symbols.filter(x=>x.category==='TRADIFI').length,seen:seen.size,fresh:[...tapes.values()].filter(x=>x.last>0&&t>=x.last&&t-x.last<=5).length,warmed:[...tapes.values()].filter(x=>x.start>0&&t-x.start>=WARMUP&&t>=x.last&&t-x.last<=5).length,connected:[...sockets].filter(([k,c])=>k.startsWith('trades:')&&c.open).length,totalShards:Math.ceil(symbols.length/100),...sum,counts:{...counts,...sum.counts},focus,errors:{...errors},recent:cases.slice(-80).reverse().map(g=>({signal:g.signal,confirmed:g.confirmed,opposite:g.opposite,closed:g.closed,lanes:summarize([g]).counts})),note:'Katalog i verifikuar në nisje. Vetëm 24 çifte njëkohësisht me order book; OI nuk verifikohet nga ky modul.'};
}
const a=setInterval(sample,200),b=setInterval(scan,1000),c=setInterval(()=>parentPort.postMessage({type:'snapshot',data:snapshot('RUNNING')}),3000);
const timeout=setTimeout(()=>stop('COMPLETE'),duration*1000);
function stop(status){
 if(finished)return;finished=true;clearInterval(a);clearInterval(b);clearInterval(c);clearTimeout(timeout);
 for(const timer of timers)clearTimeout(timer);
 for(const g of cases)g.expire(sec(),true);
 const result=snapshot(status);parentPort.postMessage({type:'final',data:result});
 parentPort.postMessage({type:'report',data:{...result,cohorts:cases.map(g=>({signal:g.signal,confirmed:g.confirmed,opposite:g.opposite,lanes:g.lanes}))}});
 for(const socket of sockets.values())try{socket.ws.close()}catch{}parentPort.close();
 setTimeout(()=>process.exit(0),100).unref();
}
parentPort.on('message',m=>{if(m?.type==='stop')stop('STOPPED')});
parentPort.postMessage({type:'snapshot',data:snapshot('RUNNING')});
