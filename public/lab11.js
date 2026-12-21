// Owner-only views for independent forward laboratory and read-only order drafts.
(()=>{
 const get=id=>document.getElementById(id),shown=id=>get(id)&&!get(id).hidden&&!document.hidden;
 let lab=null,loading=false,posting=false,executionBusy=false,downloadBusy=false;
 const owner=()=>me?.role==='OWNER';
 const f=(x,n=4)=>fmt(x,n);
 async function loadLab(){
  if(!owner()||!shown('lab11')||loading||posting)return;
  loading=true;
  try{
   lab=await api('/api/owner/lab11','GET',undefined,8000);
   get('lab11-badge').textContent=lab.enabled?'VIRTUAL · ON':'OFF';
   get('lab11-toggle').textContent=lab.enabled?'Ndalo vetëm testimin V11':'Aktivizo testimin paralel';get('lab11-toggle').disabled=!!lab.storageError||!lab.external;
   get('lab11-status').textContent=(lab.storageError||lab.lastError||(lab.busy?'Duke vlerësuar një rast.':lab.enabled?(lab.sourceEnabled===false?'Në pritje: Laboratori LIVE është OFF.':'Në pritje të sinjaleve të reja / maturimit.'):'Testimi V11 i ndalur.'))+' · Nisur: '+date(lab.startedAt)+' · Kontrolli: '+date(lab.lastCheck)+(lab.capacityFull?' · Kufiri i arkivit u arrit. Shkarko raportin.':'');
   get('lab11-metrics').replaceChildren(statsGrid([['Regjistruar',lab.total],['Para hyrjes',lab.beforeEntry],['Regjistruar vonë',lab.lateRegistered],['Në pritje',lab.pending],['Vlerësuar',lab.done],['Pa të dhëna',lab.gaps]]));
   get('lab11-compare').replaceChildren(resultTable(['Varianti','Mbyllur bazë','Filtruar','PNL ulët','PNL bazë','PNL stres','PF bazë','TP1'],lab.summary.map(s=>{const base=s.costs.find(c=>c.id==='base'),low=s.costs.find(c=>c.id==='low'),stress=s.costs.find(c=>c.id==='stress');return [s.name,base.closed,base.filtered,f(low.net),f(base.net),f(stress.net),f(base.profitFactor,2),base.partial]})),el('p','Mos nxirr përfundim nga një mostër e vogël. Referencë: të paktën 50 mbyllje për variant; jo garanci.','warn'));
   get('lab11-cases').replaceChildren(resultTable(['Koha e sinjalit','Çifti','Ana','Regjistrimi','Statusi','PNL V11 kombinim bazë'],lab.cases.map(c=>[date(c.at),c.symbol,c.side,c.beforeEntry?'PARA HYRJES':'VONË',c.status+(c.lastError?' · '+c.lastError:''),f(c.results?.find(r=>r.variant==='v11_combined'&&r.cost==='base')?.net)])));
  }catch(e){get('lab11-status').textContent=e.message}finally{loading=false}
 }
 async function toggle(){
  if(!owner()||!lab||posting)return;
  posting=true;get('lab11-toggle').disabled=true;
  try{await api('/api/owner/lab11','POST',{enabled:!lab.enabled},10000)}
  catch(e){get('lab11-status').textContent=e.message}
  finally{posting=false;get('lab11-toggle').disabled=false;await loadLab()}
 }
 async function download(){
  if(!owner()||downloadBusy)return;downloadBusy=true;get('lab11-download').disabled=true;
  try{const r=await api('/api/owner/lab11/report','GET',undefined,20000),url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='lab-v11.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
  catch(e){get('lab11-status').textContent=e.message}finally{downloadBusy=false;get('lab11-download').disabled=false}
 }
 async function loadExecution(){
  if(!owner()||!shown('execution'))return;
  try{const x=await api('/api/owner/execution','GET',undefined,8000);
   get('execution-info').replaceChildren(statsGrid([['API',x.apiConfigured?'Konfiguruar (jo leje e verifikuar)':'E pakonfiguruar'],['Manual','OFF'],['Automatik','OFF'],['Leverage i kërkuar','x'+f(x.settings.leverage)],['Notional USDT',f(x.settings.notional)],['Kufi i synuar ditor %',f(x.settings.dailyLossPct)]]));
   const list=el('ul');for(const item of x.remaining)list.append(el('li',item));get('execution-remain').replaceChildren(el('h3','Para ekzekutimit real'),list)
  }catch(e){get('execution-info').textContent=e.message}
 }
 async function draft(e){
  e.preventDefault();if(!owner()||executionBusy)return;executionBusy=true;
  const box=get('execution-result');box.replaceChildren(el('p','Kontroll vetëm lexim…'));get('execution-draft').disabled=true;
  try{
   const x=await api('/api/owner/execution/draft','POST',Object.fromEntries(new FormData(e.target)),35000);
   box.replaceChildren(el('h3',x.status==='DRAFT_READY'?'PROJEKT-URDHËR · JO REAL':'BLLOKUAR'),el('p',x.reason,'warn'));
   if(x.status==='DRAFT_READY')box.append(statsGrid([['Çifti',x.symbol],['Drejtimi',x.side],['Veprimi',x.entry.side],['Sasia e vlerësuar',f(x.entry.quantity,8)],['SL (vetëm plan)',f(x.protection.stopLoss,8)],['TP (vetëm plan)',f(x.protection.takeProfit,8)],['Humbja e vlerësuar',f(x.estimatedLoss)],['Fitimi i vlerësuar',f(x.estimatedReward)],['Vlen deri',date(x.expiresAt)]]));
   box.append(el('p','Asnjë urdhër nuk është dërguar.','muted'));
  }catch(e){box.replaceChildren(el('p',e.message,'error'))}finally{executionBusy=false;get('execution-draft').disabled=false}
 }
 if(get('lab11')&&get('execution')){
  window.loadLab11Tab=id=>id==='lab11'?loadLab():loadExecution();
  get('lab11-refresh').onclick=loadLab;get('lab11-toggle').onclick=toggle;get('lab11-download').onclick=download;get('execution-form').onsubmit=draft;
  setInterval(()=>{if(shown('lab11'))loadLab()},5000);
 }
})();
