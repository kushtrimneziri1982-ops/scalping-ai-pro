// Owner-only experimental replay, separate from the live signal display.
(()=>{
const get=id=>document.getElementById(id),show=()=>!!get('replay')&&!get('replay').hidden&&!document.hidden;
let loading=false,posting=false,result=null,finished=null,job=null;
const f=(x,n=4)=>fmt(x,n),count=x=>String(x??0),pnl=x=>f(x,4);
function stats(m){
 return statsGrid([['Raste',count(m.candidates)],['Mbyllur',count(m.closed)],['Filtruar',count(m.filtered)],['Pa hyrje',count(m.skipped)],['Të dhëna të pakonfirmuara',count(m.gaps)],['Fitore %',f(m.winRate,1)],['PNL neto (USDT)',pnl(m.net)],['Profit factor',f(m.profitFactor,2)],['PNL mesatar / tregtim',pnl(m.mean)],['PNL / rast i zgjedhur',pnl(m.netPerCandidate)],['Komisione USDT',pnl(m.fees)],['Slippage USDT',pnl(m.slippage)],['Funding USDT',pnl(m.funding)]]);
}
const shortRow=(name,m)=>[name,count(m.candidates),count(m.closed),count(m.filtered),count(m.gaps),pnl(m.net),f(m.winRate,1),f(m.profitFactor,2)];
function detail(){
 if(!result)return;
 const selected=result.results.find(x=>x.variant===get('replay-variant').value&&x.cost===get('replay-cost').value);
 if(!selected)return;const m=selected.overall;
 get('replay-metrics').replaceChildren(stats(m),el('p',m.closed<50||selected.late.closed<20?'Mostër e pamjaftueshme për këtë variant (referencë: 50 mbyllje, 20 në pjesën e fundit).':'Mostra plotëson minimumin orientues, jo provë fitimprurjeje.','warn'));
 const headers=['Grupi','Raste','Mbyllur','Filtruar','Boshllëqe','PNL neto','Fitore %','PF'];
 get('replay-periods').replaceChildren(resultTable(headers,[shortRow('Pjesa e parë',selected.early),shortRow('Pjesa e fundit',selected.late)]));
 get('replay-regimes').replaceChildren(resultTable(headers,selected.groups.map(x=>shortRow(({UP:'Trend rritës',DOWN:'Trend rënës',RANGE:'Konsolidim',MIXED:'I paqartë',UNKNOWN:'Pa të dhëna'})[x.label]||x.label,x))));
 get('replay-volatility').replaceChildren(resultTable(headers,selected.volatility.map(x=>shortRow(({HIGH:'I lartë',NORMAL:'Normal',LOW:'I ulët',UNKNOWN:'Pa të dhëna'})[x.label]||x.label,x))));
 const reasons=[...Object.entries(m.exitCounts).map(([k,v])=>['Dalje · '+k,count(v)]),...Object.entries(m.blocks).map(([k,v])=>['Bllokim · '+k,count(v)])];
 get('replay-reasons').replaceChildren(reasons.length?resultTable(['Arsyeja','Raste'],reasons):el('p','Nuk ka raste.','muted'));
 const features=new Map(result.features.map(x=>[x.id,x]));
 const rows=selected.rows.slice().reverse().map(r=>{const x=features.get(r.id)||{};return [date(r.at),r.symbol,r.side,r.regime,f(x.referenceDistanceATR,2),f(r.entryGapATR,2),r.status+' · '+r.reason,count(r.waitMinutes),r.partialDone?'PO':'—',pnl(r.net),f(r.mfePct,3),f(r.maePct,3)]});
 get('replay-cases').replaceChildren(resultTable(['Koha','Çifti','Ana','Regjimi','Distancë EMA/ATR','Gap/ATR','Rezultati','Pritje (min)','TP1 50%','PNL USDT','MFE %','MAE %'],rows));
}
function render(r){
 result=r;get('replay-results').hidden=false;get('replay-detail-panel').hidden=false;
 get('replay-cohort').replaceChildren(el('p',date(r.firstAt)+' – '+date(r.lastAt)+' · Kufiri 70/30: '+date(r.boundary),'muted'),statsGrid([['Sinjale në periudhë',count(r.candidates)],['Zgjedhur',count(r.selected)],['Historik i verifikuar',count(r.prepared)],['Ende pa 60 min',count(r.immature)],['Përjashtuar: format',count(r.invalid)],['Mbi maksimumin',count(r.truncated)]]));
 const a=r.audit;
 get('replay-audit').replaceChildren(el('p','Kontrolli i origjinalit kundrejt rezultateve të arkivuara: '+a.matched+' raste të krahasuara; '+a.mismatched+' ndryshime > 0.01 USDT. Devijimi maksimal: '+f(a.maxDifference,4)+' USDT.',a.mismatched?'warn':'muted'),el('p',a.sampleInsufficient?'Mostër e pamjaftueshme. Edhe një rezultat pozitiv nuk mjafton për aktivizim real.':'Minimumi orientues arrihet për origjinalin; kërkohet ende testim i pavarur.','warn'));
 const base=r.results.filter(x=>x.cost==='base');
 const compare=base.map(x=>{const low=r.results.find(v=>v.variant===x.variant&&v.cost==='low'),stress=r.results.find(v=>v.variant===x.variant&&v.cost==='stress');return [x.name,count(x.overall.closed),count(x.overall.filtered),count(x.overall.gaps),pnl(low.overall.net),pnl(x.overall.net),pnl(stress.overall.net),pnl(x.late.net),f(x.overall.profitFactor,2)]});
 get('replay-comparison').replaceChildren(resultTable(['Varianti','Mbyllur bazë','Filtruar','Boshllëqe','PNL ulët','PNL bazë','PNL stres','PNL 30%','PF bazë'],compare));
 const select=get('replay-variant'),saved=select.value;select.replaceChildren(...base.map(x=>{const opt=el('option',x.name);opt.value=x.variant;return opt}));
 select.value=base.some(x=>x.variant===saved)?saved:'baseline';
 get('replay-download').disabled=false;detail();
}
async function load(){
 if(!show()||loading||posting||me?.role!=='OWNER')return;
 loading=true;
 try{
  job=await api('/api/owner/replay','GET',undefined,8000);const running=job.status==='RUNNING';
  get('replay-start').disabled=running||!job.available;get('replay-cancel').disabled=!running;
  const progress=get('replay-progress');progress.hidden=!running;progress.value=job.total?100*job.completed/job.total:0;
  get('replay-status').textContent=running?'Në proces · '+count(job.completed)+' / '+count(job.total)+' raste. Mbledhja LIVE vazhdon.':job.status==='DONE'?'Përfunduar · '+date(job.finishedAt):job.status==='ERROR'||job.status==='CANCELLED'?job.error||job.status:job.available?'Në pritje.':'Moduli Replay nuk është i disponueshëm.';
  if(job.status==='DONE'&&finished!==job.finishedAt){const r=await api('/api/owner/replay/report','GET',undefined,20000);render(r);finished=job.finishedAt}
  if(job.status!=='DONE'){result=null;finished=null;get('replay-results').hidden=true;get('replay-detail-panel').hidden=true;get('replay-download').disabled=true}
 }catch(e){get('replay-status').textContent=e.message||'Lidhja me Replay dështoi.'}
 finally{loading=false}
}
if(get('replay')){
 window.loadReplay=load;
 get('replay-form').onsubmit=async e=>{
  e.preventDefault();if(posting||loading)return;posting=true;get('replay-start').disabled=true;
  try{const x=Object.fromEntries(new FormData(e.target));await api('/api/owner/replay','POST',x,10000);finished=null;result=null;get('replay-results').hidden=true;get('replay-detail-panel').hidden=true;get('replay-download').disabled=true;get('replay-status').textContent='Replay u nis.'}
  catch(err){get('replay-status').textContent=err.message;get('replay-start').disabled=false;return}
  finally{posting=false}
  load();
 };
 get('replay-cancel').onclick=async()=>{try{await api('/api/owner/replay/cancel','POST',{},8000);get('replay-status').textContent='Anulimi i Replay u kërkua. Laboratori LIVE vazhdon.';get('replay-cancel').disabled=true}catch(e){get('replay-status').textContent=e.message}};
 get('replay-variant').onchange=detail;get('replay-cost').onchange=detail;
 get('replay-download').onclick=()=>{
  if(!result)return;const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download='replay-v11.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 };
 setInterval(()=>{if(show())load()},3000);
}
})();
