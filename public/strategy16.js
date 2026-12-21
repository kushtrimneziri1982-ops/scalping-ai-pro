// UI release 0.18.0
(()=>{
 const g=id=>document.getElementById(id),root='/api/owner/strategy16';
 let state=null,loading=false,posting=false,signature='',demoBusy=false;
 const shown=()=>me?.role==='OWNER'&&!g('strategy16')?.hidden&&!document.hidden;
 const f=(x,n=4)=>fmt(x,n),verdict={DATA_GAP:'PA TË DHËNA',INSUFFICIENT:'MOSTËR E PAMJAFTUESHME',REJECTED:'NUK KALON FILTRIN',CANDIDATE:'KANDIDAT PËR TESTIM'};
 const selected=()=>Array.from(g('s16-presets').querySelectorAll('input[type=checkbox]:checked'),e=>e.value);
 function copy(p){g('s16-form').reset();const elements=g('s16-form').elements;for(const [k,v] of Object.entries(p)){const x=elements.namedItem(k);if(!x)continue;if(x.type==='checkbox')x.checked=v;else x.value=v}elements.name.value=(p.name+' · kopje').slice(0,60);g('s16-form').scrollIntoView({behavior:'smooth',block:'start'})}
 function presets(){
  const key=JSON.stringify(state.presets);if(signature===key)return;
  const chosen=new Set(selected());signature=key;const box=g('s16-presets');box.replaceChildren();
  if(!state.presets.length)box.append(el('p','Ruaj variantin e parë për të nisur krahasimin.','muted'));
  for(const p of state.presets){
   const d=el('div',undefined,'signal'),label=el('label'),input=el('input');input.type='checkbox';input.value=p.id;input.checked=chosen.has(p.id)||state.presets.length===1;label.append(input,document.createTextNode(' '+p.name));
   const copyBtn=el('button','Kopjo parametrat'),removeBtn=el('button','Hiq variantin');copyBtn.onclick=()=>copy(p);removeBtn.onclick=()=>{if(confirm('Hiq vetëm variantin nga lista? Rezultatet e ruajtura nuk ndryshojnë.'))act('remove',{id:p.id})};
   d.append(label,el('p',p.symbol+' · '+p.side+' · |score| ≥ '+p.minScore+' · '+p.trend+' · ADX '+p.minAdx+' · ATR '+p.minAtrPct+'% · '+p.entry+' · '+(p.levels==='ATR'?'SL '+p.slAtr+' ATR / TP '+p.tpAtr+' ATR':'SL/TP origjinal')+(p.flow?' · CVD':'')+(p.fundingGuard?' · Funding':'')+(p.oiIncrease?' · OI ↑':'')+(p.book?' · BOOK':'')+(p.costFilter?' · Kosto':'')+(p.partial?' · 50%':'')+(p.protect?' · Mbrojtje':''),'muted'),copyBtn,removeBtn);box.append(d);
  }
 }
 function reportList(){
  const select=g('s16-report'),before=select.value,list=[...(state.forward?[{...state.forward,id:'forward-current'}]:[]),...state.reports];
  const sig=list.map(r=>r.id).join('|');
  if(select.dataset.list!==sig||!select.options.length){select.dataset.list=sig;select.replaceChildren();for(const r of list){const op=el('option',(r.kind==='FORWARD'?'Prospektiv':'Replay')+' · '+date(r.createdAt||r.startedAt));op.value=r.id;select.append(op)}if(list.some(r=>r.id===before))select.value=before;else if(list.length)select.value=list[0].id}
  const result=list.find(r=>r.id===select.value),box=g('s16-results');box.replaceChildren();
  if(!result){box.append(el('p','Ende nuk ka raport.','muted'));return}
  if(result.kind==='REPLAY'&&result.options?.endAt)box.append(el('p','Burimi: '+(result.options.source==='ARCHIVE'?'LIVE + kopje rezervë':'LIVE')+' · Fundi: '+date(result.options.endAt)+(result.sourceMeta?' · Ditë me snapshot: '+result.sourceMeta.files.length+' · Skedarë jo të vlefshëm: '+result.sourceMeta.invalidFiles.length+' · Konflikte të përjashtuara: '+result.sourceMeta.conflicts+' · Mbulim jo i garantuar.':''),'muted'));
  const summary=result.summary,ranked=[...summary].sort((a,b)=>(b.costs.find(c=>c.id==='base').overall.net??-Infinity)-(a.costs.find(c=>c.id==='base').overall.net??-Infinity));
  box.append(el('p',(result.kind==='FORWARD'?'Vlerësime prospektive: '+result.evaluated+' / '+result.beforeEntry:'Raste të zgjedhura: '+result.selected+' · Pa maturuar: '+result.immature+' · Mbi limit: '+result.truncated+' · Format jo i vlefshëm: '+result.invalid)+' · Kufiri 70/30: '+date(result.boundary),'muted'));
  box.append(resultTable(['Varianti','Mbyllur bazë','Filtruar bazë','Boshllëqe bazë/stres','PNL ulët','PNL bazë','PNL stres','30% bazë','30% stres','PF bazë','Fitore %','Vlerësimi'],ranked.map(s=>{const l=s.costs.find(c=>c.id==='low'),b=s.costs.find(c=>c.id==='base'),t=s.costs.find(c=>c.id==='stress');return [s.name,b.overall.closed,b.overall.filtered,b.overall.gaps+' / '+t.overall.gaps,f(l.overall.net),f(b.overall.net),f(t.overall.net),f(b.late.net),f(t.late.net),f(b.overall.profitFactor,2),f(b.overall.winRate,1),verdict[s.verdict]]})));
  const detail=el('details'),sub=el('summary','Parametrat e fiksuar të raportit');detail.append(sub);for(const p of result.presets){detail.append(el('h3',p.name),el('pre',JSON.stringify(p,null,2)))}box.append(detail);
  for(const s of ranked){const b=s.costs.find(c=>c.id==='base').overall,why=Object.entries(b.blocks||{}).map(([k,v])=>k+': '+v).join(' · ');if(why)box.append(el('p',s.name+' — '+why,'muted'))}
 }
 function render(x){
  const old=state;state=x;presets();reportList();const fw=x.forward,job=x.job;
  if(job.status==='DONE'&&job.id!==old?.job?.id||job.status==='DONE'&&old?.job?.status==='RUNNING'){
   g('s16-report').value=job.id;reportList();
  }else if(fw&&fw.id!==old?.forward?.id){g('s16-report').value='forward-current';reportList()}
  g('s16-job').textContent='Replay: '+job.status+(job.status==='RUNNING'?' · '+job.completed+'/'+job.total:job.finishedAt?' · '+date(job.finishedAt):'')+(job.error?' · '+job.error:'');
  g('s16-forward-badge').textContent=fw?.enabled?'VIRTUAL · ON':'OFF';
  g('s16-forward').replaceChildren(fw?statsGrid([['Nisur',date(fw.startedAt)],['Regjistruar',fw.registered],['Para hyrjes',fw.beforeEntry],['Regjistruar vonë',fw.lateRegistered],['Në pritje',fw.pending],['Vlerësuar',fw.evaluated],['Pa të dhëna (kontroll)',fw.gaps]]):el('p','Nuk ka eksperiment aktiv apo të ruajtur.','muted'));
  if(fw)g('s16-forward').append(el('p','Kufiri i studimit: '+(fw.days??14)+' ditë / '+(fw.maxCases??120)+' raste','muted'),el('p','Variantet: '+fw.presets.map(p=>p.name).join(', '),'muted'));
  g('s16-run').disabled=posting||x.busy||!x.external||!!x.storageError;
  g('s16-cancel').disabled=posting||job.status!=='RUNNING';
  g('s16-start').disabled=posting||x.busy||!x.external||!x.sourceEnabled||!!x.storageError||!!fw?.enabled||!!fw?.pending;
  g('s16-stop').disabled=posting||!fw?.enabled;
  if(x.storageError)g('s16-status').textContent=x.storageError;
 }
 async function load(){if(!shown()||loading||posting)return;loading=true;try{const x=await api(root,'GET',undefined,15000);if(shown()&&!posting)render(x)}catch(e){g('s16-status').textContent=e.message}finally{loading=false}}
 async function act(action,body={}){
  if(me?.role!=='OWNER'||posting)return;posting=true;g('s16-status').textContent='Duke ruajtur…';
  try{const x=await api(root+'/'+action,'POST',body,15000);posting=false;render(x);g('s16-status').textContent='Kërkesa u pranua.'}catch(e){g('s16-status').textContent=e.message}finally{posting=false;await load()}
 }
 g('s16-form').onsubmit=e=>{e.preventDefault();const fd=new FormData(e.target),x=Object.fromEntries(fd);for(const k of ['minScore','minAdx','minAtrPct','maxChase','slAtr','tpAtr'])x[k]=Number(x[k]);for(const k of ['flow','book','partial','protect','costFilter','fundingGuard','oiIncrease'])x[k]=fd.has(k);act('preset',x)};
 g('s16-refresh').onclick=load;g('s16-run').onclick=()=>act('run',{ids:selected(),days:Number(g('s16-days').value),maxCases:Number(g('s16-max').value),source:g('s17-source').value,endDate:g('s17-end-date').value});g('s16-cancel').onclick=()=>act('cancel');
 g('s16-start').onclick=()=>act('forward-start',{ids:selected(),days:Number(g('s17-forward-days').value),maxCases:Number(g('s17-forward-max').value)});g('s17-templates').onclick=()=>act('templates');g('s16-stop').onclick=()=>act('forward-stop');g('s16-report').onchange=reportList;
 g('s16-export').onclick=async()=>{if(!shown())return;try{const x=await api(root+'/report','GET',undefined,30000),url=URL.createObjectURL(new Blob([JSON.stringify(x,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='strategjite-v16.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}catch(e){g('s16-status').textContent=e.message}};
 g('s16-demo-check').onclick=async()=>{if(!shown()||demoBusy)return;demoBusy=true;const box=g('s16-demo');box.textContent='Kontroll i llogarisë Demo…';try{const x=await api('/api/owner/demo13/diagnose','POST',{symbol:g('s16-demo-symbol').value,notional:100},45000),d=x.lastDiagnostic;if(!d)throw Error('Nuk ka diagnostikë.');box.replaceChildren(el('p',d.symbol+' · '+date(d.at)+' · '+(d.passed?'KALON KONTROLLET':'BLLOKUAR / PA VERIFIKIM')),resultTable(['Kontrolli','Statusi','Detajet'],d.checks.map(c=>[c.label||c.key,c.status,c.detail])))}catch(e){box.textContent=e.message}finally{demoBusy=false}};
 window.loadStrategy16=load;setInterval(load,15000);
})();
