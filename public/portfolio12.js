// UI release 0.18.0
// V12 owner-only virtual allocation and read-only archive diagnostics.
(()=>{
 const g=id=>document.getElementById(id),shown=id=>g(id)&&!g(id).hidden&&!document.hidden,owner=()=>me?.role==='OWNER';
 let data=null,loading=false,posting=false,qLoading=false,downloadBusy=false,qualityData=null;
 const f=(x,n=3)=>fmt(x,n),status=x=>({PENDING:'Në pritje',RESERVED:'Rezervim aktiv',DAILY_STOP:'Kufi ditor',RISK:'Risk',FUNDS:'Kapital',LATE:'Vonë',HALTED:'Bllokuar',DATA_GAP:'Pa të dhëna',FILTERED:'Filtruar',SKIPPED:'Pa hyrje',CLOSED:'Mbyllur'}[x]||x);
 function renderHistory(){
  if(!data)return;const b=data.books.find(x=>x.id===g('portfolio12-variant').value)??data.books[0],r=b?.costs.find(x=>x.cost==='base');
  if(!r)return;g('portfolio12-history').replaceChildren(statsGrid([['Bilanci USDT',f(r.balance)],['PNL i realizuar USDT',f(r.net)],['PNL sot UTC',f(r.dayPnl)],['Drawdown i realizuar %',f(r.drawdown)],['Win rate %',f(r.winRate)],['Profit factor',f(r.profitFactor)],['Kufiri ditor',r.dayLocked?'BLLOKUAR':'JO'],['Statusi',r.halt?'BLLOKUAR · '+r.halt:r.counts.pending?'REZERVUAR':'I LIRË']]),resultTable(['Koha e planifikuar','Çifti','Ana','Statusi','PNL USDT','Bilanci USDT'],[...r.rows].reverse().map(x=>[date(x.at),x.symbol,x.side,status(x.status),f(x.net),f(x.balance)])));
 }
 function render(x){
  data=x;const form=g('portfolio12-form');
  g('portfolio12-badge').textContent=x.enabled?'VIRTUAL · ON':'OFF';
  g('portfolio12-toggle').textContent=x.enabled?'Ndalo regjistrimet V12':x.configured?'Vazhdo portofolin virtual':'Aktivizo portofolin virtual';
  g('portfolio12-toggle').disabled=!!x.storageError||!x.external||x.capacityFull;
  for(const k of ['capital','notional','riskPct','dailyLossPct']){const e=form.elements[k];if(x.configured)e.value=x.settings[k];e.disabled=x.configured}
  g('portfolio12-status').textContent=(x.storageError||x.lastError||(x.capacityFull?'Kufiri i arkivit u arrit.':x.enabled?(x.sourceEnabled===false?'Burimi V11 është OFF.':'Regjistrimi aktiv. Vlerësimet presin V11.'):'Regjistrimi i ndalur.'))+' · Nisur: '+date(x.startedAt)+' · Kontroll: '+date(x.lastCheck);
  g('portfolio12-metrics').replaceChildren(statsGrid([['Raste',x.total],['Para hyrjes',x.beforeEntry],['Vonë',x.late],['Vlerësuar nga V11',x.done],['Në pritje V11',x.pending],['Pa të dhëna',x.gaps]]));
  g('portfolio12-compare').replaceChildren(resultTable(['Varianti','Mbyllur','PNL ulët','PNL bazë','PNL stres','Bilanc bazë','DD %','Rezervim','Bllokuar risk/ditor/kapital','Status'],x.books.map(b=>{const low=b.costs.find(c=>c.cost==='low'),base=b.costs.find(c=>c.cost==='base'),stress=b.costs.find(c=>c.cost==='stress');return [b.name,base.counts.closed,f(low.net),f(base.net),f(stress.net),f(base.balance),f(base.drawdown),base.counts.overlap,base.counts.risk+base.counts.daily+base.counts.funds,base.halt?'BLLOKUAR':base.counts.pending?'NË PRITJE':'—']})));
  const select=g('portfolio12-variant'),previous=select.value;select.replaceChildren(...x.books.map(b=>{const o=el('option',b.name);o.value=b.id;return o}));if(x.books.some(b=>b.id===previous))select.value=previous;
  renderHistory();
 }
 async function load(){
  if(!owner()||!shown('portfolio12')||loading||posting)return;loading=true;
  try{render(await api('/api/owner/portfolio12','GET',undefined,10000))}catch(e){g('portfolio12-status').textContent=e.message}finally{loading=false}
 }
 async function toggle(e){
  e.preventDefault();if(!owner()||!data||posting)return;posting=true;g('portfolio12-toggle').disabled=true;
  try{render(await api('/api/owner/portfolio12','POST',{enabled:!data.enabled,...(!data.configured?{settings:Object.fromEntries(new FormData(e.target))}:{})},10000))}
  catch(e){g('portfolio12-status').textContent=e.message;g('portfolio12-toggle').disabled=false}finally{posting=false}
 }
 async function download(){
  if(!owner()||downloadBusy)return;downloadBusy=true;g('portfolio12-download').disabled=true;
  try{const r=await api('/api/owner/portfolio12/report','GET',undefined,20000),url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='portfolio-v12.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
  catch(e){g('portfolio12-status').textContent=e.message}finally{downloadBusy=false;g('portfolio12-download').disabled=false}
 }
 async function quality(){
  if(!owner()||!shown('quality12')||qLoading)return;qLoading=true;
  try{
   const x=await api('/api/owner/quality12','GET',undefined,15000),c=x.collector;qualityData=x;
   g('quality12-status').textContent=(c.storageError||c.lastError||'Kontroll i arkivit përfunduar.')+' · Kontrolluar: '+date(x.checkedAt);
   g('quality12-metrics').replaceChildren(statsGrid([['Mbledhja',c.enabled?'ON':'OFF'],['Matje gjithsej',c.sampleCount],['Cikli i fundit',date(c.lastAttempt)],['Rreshta të pavlefshëm',x.invalid]]));
   g('quality12-files').replaceChildren(resultTable(['Data UTC','Arkivi','Rreshta të vlefshëm','Të pavlefshëm','KB'],x.files.map(x=>[x.day,x.status,f(x.records,0),f(x.invalid,0),f(x.bytes==null?null:x.bytes/1024,1)])));
   if(g('quality15-monitor')&&x.continuity){const m=x.continuity,w=m.archiveWarnings,v=x.release;
    g('quality15-monitor').replaceChildren(el('h3','Vazhdimësia LIVE · kontrolli i fundit'),
     el('p',m.freshness+' · '+m.reason,'muted'),
     statsGrid([['Cikli i fundit (sek)',f(m.cycleAgeSec,0)],['Boshllëqe të arkivit',w.gaps],['Matje të pjesshme',w.partial],['Dublike',w.duplicate],['Arkiva të paverifikuara',w.files],['Serveri',v?.version||'—'],['Përputhje e versioneve',v?.releaseMatch===true?'PO':v?.releaseMatch===false?'JO':'—'],['Nisja e serverit',date(v?.startedAt)]]),
     resultTable(['Çifti','Gjendja','Mosha e burimit (s)','Mosha në arkiv (s)'],m.latest.map(r=>[r.symbol,r.sourceStatus,f(r.sourceAgeSec,0),f(r.archiveAgeSec,0)])),
     el('p','FRESH tregon vetëm matjet e fundit. Nuk provon mbledhje pa ndërprerje në gjithë periudhën. Raporti i arkivit mund të krahasohet para/pas deploy.','muted'));
   }
   if(g('quality15-download'))g('quality15-download').disabled=false;
   g('quality12-table').replaceChildren(resultTable(['Çifti','Mostra','Plotë','Pjesshme','Dublike','Boshllëqe >150s','Max sek.','Mosha sek.','E para','E fundit'],x.symbols.map(s=>[s.symbol,s.samples,s.complete,s.partial,s.duplicate,s.gapCount,f(s.maxGapSec,0),f(s.ageSec,0),date(s.firstAt),date(s.lastAt)])));
   g('quality12-gaps').replaceChildren(resultTable(['Çifti','Nga','Deri','Sekonda'],x.symbols.flatMap(s=>s.gaps.map(x=>[s.symbol,date(x.from),date(x.to),f(x.seconds,0)]))));
  }catch(e){g('quality12-status').textContent=e.message;qualityData=null;if(g('quality15-download'))g('quality15-download').disabled=true}finally{qLoading=false}
 }
 function saveQuality(){if(!owner()||!qualityData)return;const url=URL.createObjectURL(new Blob([JSON.stringify(qualityData,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='kontrolli-live-v15.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
 if(g('portfolio12')&&g('quality12')){
  window.loadV12Tab=id=>id==='quality12'?quality():load();g('portfolio12-form').onsubmit=toggle;g('portfolio12-refresh').onclick=load;g('portfolio12-variant').onchange=renderHistory;g('portfolio12-download').onclick=download;g('quality12-refresh').onclick=quality;if(g('quality15-download'))g('quality15-download').onclick=saveQuality;
  setInterval(()=>{if(shown('portfolio12'))load()},10000);setInterval(()=>{if(shown('quality12'))quality()},60000);
 }
})();
