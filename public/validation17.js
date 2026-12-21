// UI release 0.18.0
(()=>{
 const g=id=>document.getElementById(id),base='/api/owner/validation17',archive='/api/owner/archive17';
 let data=null,backup=null,busy=false,archiveBusy=false,signature='';
 const shown=()=>me?.role==='OWNER'&&!g('validation17')?.hidden&&!document.hidden;
 const f=(v,n=4)=>fmt(v,n),rlabels={CONTROL:'KONTROLL',EXPLORATORY:'VETËM REPLAY',OPEN_STUDY:'STUDIM I HAPUR',UNVERIFIED:'PA VERIFIKIM',NOT_READY:'NUK KALON',CANDIDATE:'KANDIDAT PËR MË SHUMË TESTIM'};
 const labels={DATA_GAP:'Raste të paverifikuara/në pritje',SAMPLE:'Mostër e pamjaftueshme',TRADE_DAYS:'Më pak se 10 ditë me tregtime',NET:'PNL/PF jo pozitive',TIME_BLOCKS:'Blloqe kohore jo të qëndrueshme',BASELINE:'Nuk e tejkalon kontrollin',CONCENTRATION:'Fitim i përqendruar në një ditë',PAIR:'BTC/ETH jo të qëndrueshme',PORTFOLIO:'Portofoli nuk kalon',UNSEALED:'Studimi i papërfunduar',CAPTURE:'Regjistrime të vonuara',RECEIPT:'Mungon koha e rezultatit'};
 const row=(v,c)=>v.results.find(r=>r.cost===c);
 const costName=c=>c==='base'?'Bazë (0.10%)':'Stres (0.20%)';
 function detail(){
  const v=data?.variants.find(v=>v.id===g('v17-variant').value),box=g('v17-detail');box.replaceChildren();
  if(!v)return;
  for(const r of v.results){
   box.append(el('h3',costName(r.cost)),statsGrid([['Raste të krahasueshme',r.paired.count],['Diferenca ndaj kontrollit USDT',f(r.paired.delta)],['Ditë me tregtime',r.overall.tradeDays],['PNL maksimal i një dite / ditë pozitive',r.concentration==null?'—':f(r.concentration*100,1)+'%'],['PNL mesatar',f(r.overall.mean)],['Profit factor',f(r.overall.profitFactor,2)]]));
   box.append(el('p',r.reasons.map(k=>labels[k]||k).join(' · ')||'Kalojnë kontrollet numerike të këtij skenari.','muted'));
   if(r.blocks.length)box.append(resultTable(['Blloku nga','Mbyllur','Pa verifikuar','PNL'],r.blocks.map(b=>[date(b.from),b.closed,b.gaps,f(b.net)])));
   box.append(resultTable(['Grupi','Mbyllur','Filtruar','PNL','Fitore %'],r.groups.map(b=>[b.key,b.closed,b.filtered,f(b.net),f(b.winRate,1)])));
   const d=el('details');d.append(el('summary','Rezultatet sipas ditës UTC (hyrja e planifikuar)'),resultTable(['UTC','Mbyllur','PNL','Pa verifikuar'],r.days.map(b=>[b.key,b.closed,f(b.net),b.gaps])));box.append(d);
  }
 }
 function render(dataNew){
  data=dataNew;g('v17-export').disabled=false;g('v17-status').textContent='Raport '+(data.kind==='FORWARD'?(data.sealed?'prospektiv i mbyllur':'prospektiv i hapur'):'retrospektiv')+' · pa urdhra.';
  g('v17-summary').replaceChildren(statsGrid([['Raste në raport',data.registered],['Në mostër',data.eligible],['Vlerësuar',data.evaluated],['Para hyrjes',data.captureRatio==null?'—':f(data.captureRatio*100,1)+'%'],['Nga',date(data.firstAt)],['Deri',date(data.lastAt)],['Kufiri fundor + embargo',data.cutoff==null?'—':date(data.cutoff+data.embargoMs)]]));
  g('v17-ranking').replaceChildren(resultTable(['Varianti','Mbyllur bazë','PNL bazë','PNL stres','30%+60m bazë','30%+60m stres','Verdikti'],data.variants.map(v=>[v.name,row(v,'base').overall.closed,f(row(v,'base').overall.net),f(row(v,'stress').overall.net),f(row(v,'base').late.net),f(row(v,'stress').late.net),rlabels[v.verdict]||v.verdict])));
  const sel=g('v17-variant'),before=sel.value;sel.replaceChildren(...data.variants.map(v=>{const o=el('option',v.name);o.value=v.id;return o}));sel.value=data.variants.some(v=>v.id===before)?before:data.variants[0]?.id||'';detail();
  g('v17-portfolio').replaceChildren(resultTable(['Varianti','Kosto','Bilanc','PNL','DD %','Mbyllur','Mbivendosje','Ditor','Në pritje','Status'],data.variants.flatMap(v=>v.results.map(r=>{const p=r.portfolio;return [v.name,costName(r.cost),f(p.balance),f(p.net),f(p.maxDrawdown,2),p.counts.closed,p.counts.overlap,p.counts.daily,p.counts.pending,p.halt||'VIRTUAL']}))));
 }
 async function list(){
  if(!shown())return;
  try{const x=await api(base,'GET',undefined,10000),select=g('v17-report'),before=select.value,key=x.reports.map(r=>r.id).join('|');
   if(signature!==key||!select.options.length){signature=key;select.replaceChildren(...x.reports.map(r=>{const o=el('option',(r.kind==='FORWARD'?'Prospektiv':'Replay')+' · '+date(r.at)+(r.enabled?' · ON':''));o.value=r.id;return o}));select.value=x.reports.some(r=>r.id===before)?before:x.reports[0]?.id||'';}
   g('v17-load').disabled=!x.reports.length;if(!x.reports.length){g('v17-status').textContent='Ende nuk ka raporte. Nis një test te Strategjitë V17.';data=null;g('v17-export').disabled=true;for(const id of ['v17-summary','v17-ranking','v17-detail','v17-portfolio','v17-variant'])g(id).replaceChildren()}
  }catch(e){g('v17-status').textContent=e.message}
 }
 async function analyze(){
  if(!shown()||busy||!g('v17-report').value)return;busy=true;g('v17-status').textContent='Duke analizuar…';g('v17-export').disabled=true;
  try{const x=await api(base+'?report='+encodeURIComponent(g('v17-report').value),'GET',undefined,20000);if(shown())render(x)}catch(e){g('v17-status').textContent=e.message;data=null;for(const id of ['v17-summary','v17-ranking','v17-detail','v17-portfolio','v17-variant'])g(id).replaceChildren()}finally{busy=false}
 }
 async function loadArchive(){
  if(!shown()||archiveBusy)return;archiveBusy=true;
  try{renderArchive(await api(archive,'GET',undefined,10000))}catch(e){g('a17-status').textContent=e.message}finally{archiveBusy=false}
 }
 function renderArchive(x){
  const previous=backup;backup=x;g('a17-badge').textContent=x.enabled?'ON':'OFF';g('a17-toggle').textContent=x.enabled?'Ndalo kopjimin':'Aktivizo kopjet rezervë';g('a17-toggle').disabled=!!x.error||x.busy;g('a17-save-limit').disabled=!!x.error||x.busy;if(!previous||previous.limitMiB!==x.limitMiB)g('a17-limit').value=String(x.limitMiB);
  g('a17-status').textContent=x.error||x.blocked||(x.enabled?'Kopjimi aktiv.':'Kopjimi i ndalur.');
  g('a17-metrics').replaceChildren(statsGrid([['Hapësira e përdorur (MiB)',x.bytes==null?'—':f(x.bytes/1048576,2)],['Kufiri (MiB)',x.limitMiB],['Skedarë',x.files.length],['Kontrolli i fundit',date(x.lastAt)],['Kopja e fundit',x.lastSaved?.name||'—']]));
  const box=g('a17-files');box.replaceChildren();
  for(const item of [...x.files].reverse()){
   const d=el('div',undefined,'signal'),a=el('a',item.name);a.href=archive+'/file?name='+encodeURIComponent(item.name);a.download=item.name;d.append(a,el('p',f(item.bytes/1024,1)+' KiB · '+date(item.modifiedAt),'muted'));box.append(d);
  }
 }
 async function configure(toggle=true){
  if(!shown()||archiveBusy||!backup)return;
  archiveBusy=true;g('a17-status').textContent='Duke ruajtur…';
  try{renderArchive(await api(archive,'POST',{enabled:toggle?!backup.enabled:backup.enabled,limitMiB:Number(g('a17-limit').value)},10000))}catch(e){g('a17-status').textContent=e.message}finally{archiveBusy=false}
 }
 g('v17-load').onclick=analyze;g('v17-refresh').onclick=async()=>{await list();await analyze()};g('v17-variant').onchange=detail;g('v17-report').onchange=()=>{g('v17-export').disabled=true;data=null;for(const id of ['v17-summary','v17-ranking','v17-detail','v17-portfolio','v17-variant'])g(id).replaceChildren();g('v17-status').textContent='Kliko Analizo raportin.'};
 g('v17-export').onclick=()=>{if(!shown()||!data)return;const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='validimi-v17.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)};
 g('a17-toggle').onclick=()=>configure(true);g('a17-save-limit').onclick=()=>configure(false);g('a17-refresh').onclick=loadArchive;
 window.loadValidation17=async()=>{await list();await loadArchive()};setInterval(loadArchive,60000);
})();
