(()=>{
 const g=id=>document.getElementById(id),owner=()=>me?.role==='OWNER',shown=()=>g('demo13')&&!g('demo13').hidden&&!document.hidden,f=(x,n=4)=>fmt(x,n);
 let data=null,working=false,loading=false;
 function buttons(){
  const active=data?.active,ready=data?.ready,locked=working||!!data?.busy,armed=data?.arm,write=data?.writeEnabled;
  g('demo13-inspect').disabled=locked||!ready;g('demo13-test').disabled=locked||!ready||!!active||!!armed;
  for(const id of ['demo13-arm-manual','demo13-arm-auto'])g(id).disabled=locked||!ready||!write||!!active||!!armed||!data?.lastTest||data.dailyAttempts>=3;
  g('demo13-send').disabled=locked||!ready||!write||armed?.mode!=='MANUAL'||!!active;
  g('demo13-stop').disabled=!armed&&!locked;g('demo13-reconcile').disabled=locked||!ready||!active;g('demo13-close').disabled=locked||!ready||!write||!active;
 }
 function render(x){
  data=x;g('demo13-badge').textContent=x.arm?'DEMO · '+x.arm.mode:x.active?'DEMO · '+x.active.phase:'DEMO · OFF';
  g('demo13-info').replaceChildren(statsGrid([['API Demo',x.configured?'Konfiguruar':'Mungon'],['Dërgimi Demo',x.writeEnabled?'LEJOHET ME KONFIRMIM':'OFF'],['Ekzekutimi real','OFF'],['Tentativa UTC',x.dailyAttempts+' / '+x.maxDailyAttempts],['Armatosur',x.arm?.mode??'OFF'],['Skadon',date(x.arm?.expiresAt)]]));
  g('demo13-status').textContent=x.storageError||(x.keyMismatch?'Çelësi Demo ka ndryshuar; arkivi i kyçur.':x.notice)||(!x.configured?'Vendos variablat DEMO_API_KEY dhe DEMO_API_SECRET në Railway.':!x.writeEnabled?'Vetëm kontroll/test. DEMO_TRADING_ENABLED mungon.':'Demo i gatshëm për kontroll.');
  const a=x.lastCheck;g('demo13-account').replaceChildren(...(a?[statsGrid([['Bilanci Demo',f(a.wallet)],['Disponueshëm',f(a.available)],['One-way',a.oneWay?'PO':'JO'],['Single asset',a.singleAsset?'PO':'JO'],['Pozicione',a.positions.length],['Urdhra të hapur',a.orders+a.algos],['Kontrolluar',date(a.at)]]),resultTable(['Çifti','Sasia','Ana'],a.positions.map(p=>[p.symbol,p.amount,p.side]))]:[]));
  const t=x.lastTest,p=t?.plan;g('demo13-plan').replaceChildren(...(p?[el('p','TEST I PRANUAR · PA POZICION'),statsGrid([['Çifti',p.symbol],['Ana',p.side],['Sasia',p.quantity],['Limit IOC',p.limit],['SL',p.stopLoss],['TP',p.takeProfit],['Nominal i vlerësuar',f(p.estimatedNotional)],['Risk i vlerësuar',f(p.estimatedLoss)],['Kontrolluar',date(t.at)]])]:[]));
  const r=x.active;g('demo13-active').replaceChildren(...(r?[statsGrid([['Status',r.phase],['Çifti',r.symbol],['Ana',r.side],['Sasia e kërkuar',r.quantity],['Sasia e verifikuar',r.filledQty??'—'],['SL i planifikuar',r.stopLoss],['TP i planifikuar',r.takeProfit],['Nisur',date(r.at)]]),el('p',r.phase==='PROTECTED'?'SL/TP u verifikuan në kontrollin e fundit.':'Kontrollo gjendjen në Binance Demo. Mos ripërsërit hyrjen.','warn')]:[el('p','Asnjë rast i gjurmuar aktiv. Përdor Kontrollo llogarinë Demo për gjendjen e bursës.','muted')]));
  g('demo13-journal').replaceChildren(resultTable(['Koha','Ngjarja'],x.journal.map(j=>[date(j.at),j.text])));
  buttons();
 }
 async function load(){
  if(!owner()||!shown()||working||loading)return;loading=true;try{render(await api('/api/owner/demo13','GET',undefined,8000))}catch(e){g('demo13-status').textContent=e.message}finally{loading=false}
 }
 const input=()=>Object.fromEntries(new FormData(g('demo13-form')));
 async function action(name,params={},confirm=null){
  if(!owner()||working&&name!=='disarm')return;
  if(confirm&&!window.confirm(confirm))return;
  if(name==='disarm'){
   try{render(await api('/api/owner/demo13/disarm','POST',{},10000))}catch(e){g('demo13-status').textContent=e.message}return
  }
  working=true;buttons();g('demo13-status').textContent='Duke kontrolluar Demo…';
  try{render(await api('/api/owner/demo13/'+name,'POST',params,120000))}
  catch(e){g('demo13-status').textContent=e.message+' · Rifresko dhe kontrollo para çdo tentative tjetër.'}
  finally{working=false;buttons()}
 }
 async function download(){if(!owner())return;try{const x=await api('/api/owner/demo13/report','GET',undefined,10000),url=URL.createObjectURL(new Blob([JSON.stringify(x,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='demo-v13.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}catch(e){g('demo13-status').textContent=e.message}}
 if(g('demo13')){
  window.loadDemo13=load;g('demo13-form').onsubmit=e=>e.preventDefault();
  g('demo13-refresh').onclick=load;g('demo13-inspect').onclick=()=>action('inspect');
  g('demo13-test').onclick=()=>{if(g('demo13-form').reportValidity())action('test',input())};
  g('demo13-arm-manual').onclick=()=>action('arm',{mode:'MANUAL',notional:input().notional,confirm:'ARM DEMO'},'Armatos një tentativë manuale vetëm në Binance Demo?');
  g('demo13-arm-auto').onclick=()=>action('arm',{mode:'AUTO',notional:input().notional,confirm:'ARM DEMO'},'Lejon serverin të dërgojë një tentativë automatike vetëm në Binance Demo brenda 15 minutash?');
  g('demo13-send').onclick=()=>{if(g('demo13-form').reportValidity())action('manual',{...input(),confirm:'SEND DEMO'},'Dërgo një urdhër vetëm në llogarinë Binance Demo?')};
  g('demo13-stop').onclick=()=>action('disarm');g('demo13-reconcile').onclick=()=>action('reconcile');
  g('demo13-close').onclick=()=>action('close',{confirm:'CLOSE DEMO'},'Mbyll vetëm pozicionin e gjurmuar në Binance Demo?');
  g('demo13-download').onclick=download;window.setInterval(load,5000);buttons();
 }
})();
