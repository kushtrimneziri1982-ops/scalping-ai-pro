import {Worker} from 'node:worker_threads';
// Forward only configured network transport variables, never account/secrets.
const transportEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(?:HTTPS?_PROXY|ALL_PROXY|NO_PROXY|WSS?_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|NODE_USE_ENV_PROXY)$/i.test(k)));
const initial=()=>({status:'OFF',mode:'PAPER_ONLY',execution:false,catalog:0,seen:0,counts:{},candidates:0,confirmed:0,focus:[],recent:[],profiles:{}});
export function createRadarV02({catalog,external=true,workerFactory=(url,opts)=>new Worker(url,opts)}={}){
 let worker=null,starting=false,last=initial(),finalReport=null,stopTimer=null;
 const view=()=>last;
 const report=()=>finalReport||{...last,partial:true};
 async function start(duration){
  if(!external)throw Error('Të dhënat e jashtme janë të çaktivizuara');
  if(![300,600,900,1800].includes(duration))throw Error('Zgjidh 5, 10, 15 ose 30 minuta.');
  if(starting||worker)throw Error('Prova është tashmë aktive');
  starting=true;
  try{
   const info=await catalog.load(),symbols=info.symbols.filter(s=>['PERPETUAL','TRADIFI_PERPETUAL'].includes(s.contractType));
   if(!symbols.length||symbols.length>1600)throw Error('Katalogu i kontratave nuk u verifikua');
   finalReport=null;last={...initial(),status:'STARTING',catalog:symbols.length,startedAt:Date.now(),endAt:Date.now()+duration*1000};
   const w=workerFactory(new URL('./worker.mjs',import.meta.url),{workerData:{symbols,duration},env:transportEnv(),execArgv:[],resourceLimits:{maxOldGenerationSizeMb:192,maxYoungGenerationSizeMb:32,stackSizeMb:4}});
   worker=w;w.on('message',m=>{if(worker===w&&m.data?.execution===false){if(['snapshot','final'].includes(m?.type))last=m.data;else if(m.type==='report')finalReport=m.data;}});
   w.on('error',e=>{if(worker===w)last={...last,status:'ERROR',error:'Worker u ndal: '+String(e.message).slice(0,120)};});
   w.on('exit',code=>{if(worker===w){worker=null;if(stopTimer){clearTimeout(stopTimer);stopTimer=null;}if(['STARTING','RUNNING'].includes(last.status))last={...last,status:'ERROR',error:'Worker u mbyll pa raport ('+code+')'};}});
   return view();
  }finally{starting=false;}
 }
 function stop(){
  if(worker){const w=worker;if(!stopTimer){stopTimer=setTimeout(()=>{if(worker===w){last={...last,status:'ERROR',error:'Ndalimi nuk u raportua; rezultatet e papërfunduara nuk numërohen.'};w.terminate()}},5000);stopTimer.unref();}w.postMessage({type:'stop'});}
  return view();
 }
 return {view,report,start,stop};
}
