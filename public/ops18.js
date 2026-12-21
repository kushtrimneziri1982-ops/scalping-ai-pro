// UI release 0.18.0
(()=>{
 const g=id=>document.getElementById(id),root='/api/owner/ops18',mib=x=>x==null?'—':fmt(x/1048576,1)+' MiB';
 const shown=()=>me?.role==='OWNER'&&!g('ops18')?.hidden&&!document.hidden;
 let state=null,report=null,busy=false,downloading=false;
 function render(v){
  const old=state;state=v;const l=v.latest,r=l?.resources;
  g('ops18-health').textContent=v.stale?'PA MATJE':l?.status||'—';
  g('ops18-status').textContent=v.mainStateError||v.storageError||(!v.releaseMatch?'Versionet nuk përputhen.':l?.warnings?.length?'Paralajmërime: '+l.warnings.join(' · '):v.stale?'Prit matjen e radhës.':'Kontrolluar: '+date(l?.at));
  g('ops18-metrics').replaceChildren(statsGrid([['Kontrolluar',date(l?.at)],['Cikli LIVE',date(l?.cycleAt)],['Matje LIVE',l?.sampleCount??'—'],['Arkivi i modifikuar',date(l?.archiveAt)],['CPU % (1 core)',fmt(r?.cpuPct,1)],['RSS',mib(r?.rss)],['Heap',mib(r?.heapUsed)],['Kufi RAM (kur dihet)',mib(r?.memoryLimit)],['Disk i lirë',mib(r?.disk?.free)],['Disk i përdorur %',fmt(r?.disk?.usedPct,1)],['Uptime h',r?fmt(r.uptimeSec/3600,2):'—']]));
  if(!old||old.config.alerts!==v.config.alerts||old.config.dailyReport!==v.config.dailyReport){g('ops18-alerts').checked=v.config.alerts;g('ops18-daily').checked=v.config.dailyReport}
  g('ops18-save').disabled=!!v.storageError||v.busy;
  g('ops18-alert-status').textContent=v.lastAlert?date(v.lastAlert.at)+' · '+v.lastAlert.label:'Ende nuk ka alarm të ruajtur.';
  const sel=g('ops18-report'),before=sel.value,keys=v.reports.map(x=>x.day).join('|');
  if(sel.dataset.keys!==keys){sel.dataset.keys=keys;sel.replaceChildren(...v.reports.map(r=>{const o=el('option',r.day);o.value=r.day;return o}));if(v.reports.some(r=>r.day===before))sel.value=before}
  g('ops18-load').disabled=!v.reports.length;
  const b=v.backup;
  g('ops18-backup-state').replaceChildren(statsGrid([['Çelësi i backup-it',b?.configured?'Konfiguruar':'Mungon'],['Token për transfer të jashtëm',b?.tokenEnabled?'Konfiguruar':'OFF'],['Statusi',b?.busy?'Në proces':b?.last?.status||'—'],['Backup i fundit (krijuar)',date(b?.last?.at)],['Skedarë',b?.last?.count??'—'],['Madhësia',mib(b?.last?.bytes)]]));
  g('ops18-backup').disabled=downloading||!b?.configured||b.busy||!!v.mainStateError;
 }
 async function load(){if(!shown()||busy)return;busy=true;try{render(await api(root,'GET',undefined,10000))}catch(e){g('ops18-status').textContent=e.message}finally{busy=false}}
 async function config(){if(!shown()||busy)return;busy=true;try{render(await api(root,'POST',{alerts:g('ops18-alerts').checked,dailyReport:g('ops18-daily').checked},10000));g('ops18-alert-status').textContent='Konfigurimi u ruajt.'}catch(e){g('ops18-status').textContent=e.message}finally{busy=false}}
 function table(rows){return resultTable(['Grupi','Raste','Mbyllur','Në pritje','Pa të dhëna','Filtruar','PNL USDT','Fitore %','PF'],rows.map(r=>[r.name||r.symbol||'Origjinali',r.cases,r.closed,r.pending,r.unknown,r.filtered,fmt(r.net,4),fmt(r.winRate,1),fmt(r.profitFactor,2)]))}
 async function loadReport(){if(!shown()||!g('ops18-report').value)return;const box=g('ops18-report-data');g('ops18-export').disabled=true;report=null;try{report=await api(root+'/report?day='+encodeURIComponent(g('ops18-report').value),'GET',undefined,15000);const r=report;box.replaceChildren(el('h3',r.day+' UTC'),el('p',r.notes,'muted'),statsGrid([['Kontrolle monitorimi',r.monitor?.observedChecks??'—'],['Të freskëta',r.monitor?.freshChecks??'—'],['Interval maksimal s',fmt(r.monitor?.maxCheckGapSec,0)]]),table([r.original,...r.bySymbol]));if(r.forward)box.append(el('h3','Studimi prospektiv · kostot'),table(r.forward.variants.map(v=>({...v,name:v.name+' · '+v.cost}))));g('ops18-export').disabled=false}catch(e){box.replaceChildren(el('p',e.message))}}
 function download(blob,name){const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
 async function backup(){if(!shown()||downloading)return;downloading=true;g('ops18-backup').disabled=true;g('ops18-backup-status').textContent='Duke krijuar backup-in…';
  try{const r=await fetch(root+'/backup',{method:'POST',headers:{'X-CSRF-Token':me.csrf,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(180000)});if(!r.ok){const x=await r.json();throw Error(x.error||'Backup dështoi.')}const name=r.headers.get('content-disposition')?.match(/filename="([a-zA-Z0-9.-]+)"/)?.[1]||'scalping-backup.sc18';const blob=await r.blob(),expected=r.headers.get('X-Backup-SHA256');if(!expected||!crypto.subtle)throw Error('Kontrolli SHA256 nuk është i disponueshëm. Përdor HTTPS.');const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');if(sha!==expected)throw Error('SHA256 nuk përputhet.');download(blob,name);g('ops18-backup-status').textContent='Shkarkimi u nis; SHA256 i përputhur. Verifiko çelësin/rikthimin në pajisje të sigurt.'}catch(e){g('ops18-backup-status').textContent=e.message}finally{downloading=false;await load()}
 }
 g('ops18-refresh').onclick=load;g('ops18-save').onclick=config;g('ops18-load').onclick=loadReport;g('ops18-report').onchange=()=>{report=null;g('ops18-export').disabled=true;g('ops18-report-data').replaceChildren()};g('ops18-export').onclick=()=>{if(report&&shown())download(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}),'raporti-'+report.day+'.json')};g('ops18-backup').onclick=backup;
 window.loadOps18=load;setInterval(load,60000);
})();
