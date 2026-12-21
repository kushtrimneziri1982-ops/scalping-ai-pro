// UI release 0.18.0
(()=>{
 const g=id=>document.getElementById(id),owner=()=>me?.role==='OWNER',shown=()=>g('demo13')&&!g('demo13').hidden&&!document.hidden,f=(x,n=4)=>fmt(x,n);
 let data=null,working=false,loading=false,historyData=null;
 function buttons(){
  const active=data?.active,ready=data?.ready,locked=working||!!data?.busy,armed=data?.arm,write=data?.writeEnabled;
  g('demo13-inspect').disabled=locked||!ready;g('demo13-diagnose').disabled=locked||!ready;g('demo13-test').disabled=locked||!ready||!!active||!!armed;
  for(const id of ['demo13-arm-manual','demo13-arm-auto'])g(id).disabled=locked||!ready||!write||!!active||!!armed||!data?.lastTest||data.dailyAttempts>=3;
  g('demo13-send').disabled=locked||!ready||!write||armed?.mode!=='MANUAL'||!!active;
  if(g('demo15-history'))g('demo15-history').disabled=locked||!ready||!!active||!!armed;
  if(g('demo15-export'))g('demo15-export').disabled=!historyData||working;
  g('demo13-stop').disabled=!armed&&!locked;g('demo13-reconcile').disabled=locked||!ready||!active;g('demo13-close').disabled=locked||!ready||!write||!active;
 }
 function render(x){
  data=x;g('demo13-badge').textContent=x.arm?'DEMO · '+x.arm.mode:x.active?'DEMO · '+x.active.phase:'DEMO · OFF';
  g('demo13-info').replaceChildren(statsGrid([['API Demo',x.configured?'Konfiguruar':'Mungon'],['Dërgimi Demo',x.writeEnabled?'LEJOHET ME KONFIRMIM':'OFF'],['Ekzekutimi real','OFF'],['Tentativa UTC',x.dailyAttempts+' / '+x.maxDailyAttempts],['Armatosur',x.arm?x.arm.mode+' · '+(x.arm.symbol||''): 'OFF'],['Skadon',date(x.arm?.expiresAt)]]));
  g('demo13-status').textContent=x.storageError||(x.keyMismatch?'Çelësi Demo ka ndryshuar; arkivi i kyçur.':x.notice)||(!x.configured?'Vendos variablat DEMO_API_KEY dhe DEMO_API_SECRET në Railway.':!x.writeEnabled?'Vetëm kontroll/test. Dërgimi Demo është OFF (DEMO_TRADING_ENABLED nuk është true).':'Demo i gatshëm për kontroll.');
  const a=x.lastCheck;g('demo13-account').replaceChildren(...(a?[statsGrid([['Bilanci Demo',f(a.wallet)],['Disponueshëm',f(a.available)],['One-way',a.oneWay?'PO':'JO'],['Single asset',a.singleAsset?'PO':'JO'],['Leje tregtimi Demo',a.canTrade?'PO':'JO'],['Pozicione',a.positions.length],['Urdhra të hapur',a.orders+a.algos],['Kontrolluar',date(a.at)]]),resultTable(['Çifti','Sasia','Ana'],a.positions.map(p=>[p.symbol,p.amount,p.side]))]:[]));
  const d=x.lastDiagnostic;
  g('demo13-diagnostics').replaceChildren(...(d?[
   el('h3','Diagnostika · '+d.symbol),
   el('p',(d.passed?'Kontrollet bazë kaluan.':'Ka kontrolle të bllokuara ose të paverifikuara.')+' Vetëm lexim; jo provë e ekzekutimit.','muted'),
   statsGrid([['Kontrolluar',date(d.at)],['Leverage Demo',d.leverage==null?'—':d.leverage+'x'],['Bid',f(d.quote.bid,8)],['Ask',f(d.quote.ask,8)],['Mark Price',f(d.quote.mark,8)],['Spread %',f(d.quote.spreadPct,5)],['Kuota e freskët në kontroll',d.quote.fresh?'PO':'JO'],['Minimumi nominal',f(d.filters?.minNotional)],['Hapi i sasisë',f(d.filters?.stepSize,8)],['Dita e re UTC',new Date(d.resetAt).toISOString().slice(0,16).replace('T',' ')+' UTC'],['Dita e re (ora lokale)',date(d.resetAt)]]),
   ...(d.daily?[statsGrid([['PNL i realizuar (USDT)',f(d.daily.realizedPnl)],['Komisionet',f(d.daily.commission)],['Funding',f(d.daily.funding)],['PNL neto sot',f(d.daily.net)],['Kufiri ditor',f(d.daily.limit)],['Buxheti i mbetur',f(d.daily.remaining)],['Regjistrime të kontrolluara',d.daily.records]])]:[el('p','Historia ditore nuk është verifikuar. Asnjë vlerë nuk supozohet zero.','warn')]),
   resultTable(['Kontrolli','Rezultati','Detajet'],d.checks.map(c=>[c.label,c.status==='PASS'?'KALON':c.status==='BLOCKED'?'BLLOKUAR':'PA VERIFIKUAR',c.detail])),
   ...(Object.keys(d.errors||{}).length?[resultTable(['Burimi','Gabimi'],Object.entries(d.errors))]:[])
  ]:[]));
  g('demo13-test-status').textContent=x.lastTestError?'TESTI U BLLOKUA · '+x.lastTestError.message+' · '+date(x.lastTestError.at):x.lastTest?'TEST I PRANUAR · PA POZICION · '+date(x.lastTest.at):'Në pritje të testit. Diagnostika nuk ekzekuton asnjë urdhër.';
  const t=x.lastTest,p=t?.plan;g('demo13-plan').replaceChildren(...(p?[el('p','TEST I PRANUAR · PA POZICION'),statsGrid([['Çifti',p.symbol],['Ana',p.side],['Sasia',p.quantity],['Limit IOC',p.limit],['SL',p.stopLoss],['TP',p.takeProfit],['Nominal i vlerësuar',f(p.estimatedNotional)],['Risk i vlerësuar',f(p.estimatedLoss)],['Shpërblim i vlerësuar',f(p.estimatedReward)],['Kontrolluar',date(t.at)]])]:[]));
  const r=x.active;g('demo13-active').replaceChildren(...(r?[statsGrid([['Status',r.phase],['Çifti',r.symbol],['Ana',r.side],['Sasia e kërkuar',r.quantity],['Sasia e verifikuar',r.filledQty??'—'],['SL i planifikuar',r.stopLoss],['TP i planifikuar',r.takeProfit],['Nisur',date(r.at)]]),el('p',r.phase==='PROTECTED'?'SL/TP u verifikuan në kontrollin e fundit.':'Kontrollo gjendjen në Binance Demo. Mos ripërsërit hyrjen.','warn')]:[el('p','Asnjë rast i gjurmuar aktiv. Përdor Kontrollo llogarinë Demo për gjendjen e bursës.','muted')]));
  g('demo13-recovery').textContent=x.recovery?x.recovery.status+' · '+x.recovery.detail+' · '+date(x.recovery.at):'';
  g('demo13-journal').replaceChildren(resultTable(['Koha','Ngjarja'],x.journal.map(j=>[date(j.at),j.text])));
  buttons();
 }
 async function load(){
  if(!owner()||!shown()||working||loading)return;loading=true;try{const fresh=await api('/api/owner/demo13','GET',undefined,8000);if(!working&&owner())render(fresh)}catch(e){g('demo13-status').textContent=e.message}finally{loading=false}
 }
 const input=()=>Object.fromEntries(new FormData(g('demo13-form')));
 async function action(name,params={},confirm=null){
  if(!owner()||working&&name!=='disarm')return;
  if(confirm&&!window.confirm(confirm))return;
  if(name==='disarm'){
   try{render(await api('/api/owner/demo13/disarm','POST',{},10000))}catch(e){g('demo13-status').textContent=e.message}return
  }
  working=true;buttons();g('demo13-status').textContent='Duke kontrolluar Demo…';if(name==='test'||name==='diagnose')g('demo13-test-status').textContent='Duke kontrolluar…';
  try{render(await api('/api/owner/demo13/'+name,'POST',params,120000))}
  catch(e){g('demo13-status').textContent=e.message+' · Rifresko dhe kontrollo para çdo tentative tjetër.';if(name==='test'||name==='diagnose')g('demo13-test-status').textContent='Kontrolli u bllokua: '+e.message;try{const fresh=await api('/api/owner/demo13','GET',undefined,8000);render(fresh);if(name==='diagnose'||!fresh.lastTestError)g('demo13-test-status').textContent='Kontrolli u bllokua: '+e.message}catch{}}
  finally{working=false;buttons()}
 }
 async function download(){if(!owner())return;try{const x=await api('/api/owner/demo13/report','GET',undefined,10000),url=URL.createObjectURL(new Blob([JSON.stringify(x,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='demo-v17.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}catch(e){g('demo13-status').textContent=e.message}}
 function renderHistory(h){
  const out=g('demo15-history-report'),text=g('demo15-history-status');
  text.textContent='Marrë: '+date(h.checkedAt)+' · '+date(h.from)+' – '+date(h.to)+' · '+h.received+' regjistrime. '+(h.complete?'Përgjigjja kaloi kontrollin e formatit dhe kufirit.':'PËRGJIGJE E PAPLOTË: totalet nuk llogariten. Zgjidh datë më të shkurtër ose kontrollo burimin.');
  const rows=[
   statsGrid([['Regjistrime të vlefshme',h.validRows],['Format i pavlefshëm',h.invalid],['Dublike',h.duplicate],['Kufiri 1000',h.capped?'ARRITUR':'JO'],['Asete të tjera',h.nonUsdt]]),
  ];
  if(h.complete&&h.totals){
   const t=h.totals;
   rows.push(el('p','Vetëm USDT. PNL neto = PNL i realizuar + komisione + funding; transfertat dhe flukset e tjera përjashtohen. Dita aktuale është e pjesshme.','muted'),
    statsGrid([['PNL i realizuar USDT',f(t.realized)],['Komisione USDT',f(t.commission)],['Funding USDT',f(t.funding)],['PNL neto USDT',f(t.net)],['Flukse të tjera USDT',f(t.other)]]),
    resultTable(['Data UTC','PNL bruto','Komision','Funding','PNL neto USDT','Të tjera USDT','Rreshta'],h.days.map(d=>[d.day,f(d.realized),f(d.commission),f(d.funding),f(d.net),f(d.other),d.records])),
    el('h3','PNL neto sipas çiftit (vetëm USDT)'),
    resultTable(['Çifti','PNL bruto','Komision','Funding','PNL neto'],h.symbols.map(d=>[d.symbol,f(d.realized),f(d.commission),f(d.funding),f(d.net)])),
    el('h3','Lloji i fluksit dhe aseti'),resultTable(['Aseti','Lloji','Shuma','Regjistrime'],h.types.map(d=>[d.asset,d.type,f(d.amount,8),d.records])));
   if(h.nonUsdt)rows.push(el('p','Ka asete të tjera; nuk konvertohen në USDT. Totali nuk është vlerë e plotë e llogarisë.','warn'));
  }
  rows.push(el('h3','50 regjistrimet e fundit të vlefshme'),resultTable(['Koha','Çifti','Lloji','Aseti','Shuma'],h.rows.slice(0,50).map(r=>[date(r.time),r.symbol||'—',r.type,r.asset,f(r.amount,8)])));
  out.replaceChildren(...rows);
 }
 async function history(){
  if(!owner()||working||!data?.ready||data?.active||data?.arm)return;
  working=true;historyData=null;buttons();g('demo15-history-report').replaceChildren();g('demo15-history-status').textContent='Duke lexuar historikun Demo…';
  try{const h=await api('/api/owner/demo13/history','POST',{days:Number(g('demo15-days').value)},20000);if(owner()){historyData=h;renderHistory(h)}}catch(e){g('demo15-history-status').textContent=e.message}
  finally{working=false;buttons()}
 }
 function saveHistory(){
  if(!owner()||!historyData)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(historyData,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='historiku-demo-v17.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 if(g('demo13')){
  window.loadDemo13=load;g('demo13-form').onsubmit=e=>e.preventDefault();
  g('demo13-refresh').onclick=load;g('demo13-inspect').onclick=()=>action('inspect');
  g('demo13-diagnose').onclick=()=>{const x=input();action('diagnose',{symbol:x.symbol,notional:x.notional})};
  g('demo13-test').onclick=()=>{if(g('demo13-form').reportValidity())action('test',input())};
  g('demo13-arm-manual').onclick=()=>action('arm',{mode:'MANUAL',notional:input().notional,confirm:'ARM DEMO'},'Armatos një tentativë manuale për çiftin '+(data?.lastTest?.plan?.symbol||'e testuar')+' vetëm në Binance Demo?');
  g('demo13-arm-auto').onclick=()=>action('arm',{mode:'AUTO',notional:input().notional,confirm:'ARM DEMO'},'Lejon serverin të dërgojë një tentativë automatike vetëm për '+(data?.lastTest?.plan?.symbol||'çiftin e testuar')+' në Binance Demo brenda 15 minutash?');
  g('demo13-send').onclick=()=>{if(g('demo13-form').reportValidity())action('manual',{...input(),confirm:'SEND DEMO'},'Dërgo një urdhër vetëm në llogarinë Binance Demo?')};
  g('demo13-stop').onclick=()=>action('disarm');g('demo13-reconcile').onclick=()=>action('reconcile');
  g('demo13-close').onclick=()=>action('close',{confirm:'CLOSE DEMO'},'Mbyll vetëm pozicionin e gjurmuar në Binance Demo?');
  g('demo13-download').onclick=download;if(g('demo15-history'))g('demo15-history').onclick=history;if(g('demo15-export'))g('demo15-export').onclick=saveHistory;window.setInterval(load,5000);buttons();
 }
})();
