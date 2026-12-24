// Owner-only view; all trades simulated, no private order endpoints.
(()=>{
const g=id=>document.getElementById(id);let busy=false,last=null;
const visible=()=>g('radar-v02')&&!g('radar-v02').hidden&&!document.hidden&&me?.role==='OWNER';
const n=(v,d=2)=>fmt(v,d);
const when=t=>t?date(t*1000):'—';
const active=s=>['STARTING','RUNNING'].includes(s);
function render(x){
 last=x;const run=active(x.status);
 g('radar-state').textContent=x.status;g('radar-state').className='badge '+(run?'live':x.status==='ERROR'?'warn':'');
 g('radar-start').disabled=run;g('radar-stop').disabled=!run;g('radar-duration').disabled=run;g('radar-download').disabled=x.status==='OFF';
 const dataStatus=!run?'':(!x.connected||!x.fresh?'BURIMI PA TË DHËNA':x.connected<x.totalShards?'MBULIM I PJESSHËM':'LIDHUR · mbulimi aktual te numëruesit');
 g('radar-note').textContent=(x.error||x.note||'Raporti ruhet në kujtesë deri në rinisje; shkarkoje pas provës.')+(dataStatus?' · '+dataStatus:'')+(Object.keys(x.errors||{}).length?' · '+Object.keys(x.errors).length+' lidhje me gabime':'')+(x.updatedAt?' · '+date(x.updatedAt):'');
 g('radar-stats').replaceChildren(statsGrid([['Katalogu',n(x.catalog,0)],['Me transaksione',n(x.seen,0)],['Të dhëna aktuale',n(x.fresh,0)],['Warmup gati',n(x.warmed,0)],['Shards',String(x.connected??0)+' / '+String(x.totalShards??0)],['Alarme',n(x.counts?.alarms??0,0)],['Kandidatë',n(x.candidates,0)],['Konfirmime',n(x.confirmed,0)],['Kundërshtime',n(x.opposite,0)],['Hyrje FILTER aktive',n(x.counts?.['FILTER|OPEN']??0,0)],['FILTER të mbyllura',n(x.counts?.['FILTER|CLOSED']??0,0)],['FILTER pa kuotë/sasi',n(x.counts?.['FILTER|NO_FILL']??0,0)],['FILTER pa konfirmim',n(x.counts?.['FILTER|NO_CONFIRM']??0,0)]]));
 const list=g('radar-candidates');list.replaceChildren();
 for(const c of x.recent||[]){
  const s=c.signal,card=el('article',undefined,'signal'),head=el('div',undefined,'signal-top');head.append(el('strong',s.symbol),el('span',s.side,s.side));card.append(head);
  card.append(el('p',s.strategy+' · '+n(s.change*100,2)+'% / '+s.w+'s · '+when(s.t)));
  card.append(el('p',c.confirmed?'KONFIRMUAR '+when(c.confirmed):c.opposite?'Drejtim i kundërt':c.closed?'Pa hyrje të konfirmuar':'Pret Early Detection',c.confirmed?'live':'muted'));
  card.append(el('small',Object.entries(c.lanes||{}).map(([k,v])=>k+': '+v).join(' · '),'muted'));
  const open=el('button','Hap grafikun');open.type='button';open.onclick=()=>window.openFuturesChart?.(s.symbol);const quick=el('button','Analizë e shpejtë');quick.type='button';quick.onclick=()=>window.openQuickAnalysis?.(s.symbol);card.append(quick,open);list.append(card);
 }
 if(!list.children.length)list.append(el('p','Nuk ka ende alarme të regjistruara.','muted'));
 g('radar-focus').replaceChildren(resultTable(['Çifti','Gjendja','Drejtimi','CVD','Imbalance'],(x.focus||[]).map(s=>[s.symbol,s.state,s.side||'—',n(s.delta,3),n(s.imb,3)])));
 const rows=Object.entries(x.profiles||{}).map(([k,v])=>[k,n(v.closed,0),n(v.wins,0),n(v.net,4)]);
 g('radar-profiles').replaceChildren(rows.length?resultTable(['Profili','Mbyllur','Fitore','Neto USDT'],rows):el('p','Nuk ka pozicione virtuale të mbyllura për PNL.','muted'));
 const paired=Object.entries(x.paired||{}).map(([k,v])=>[k,n(v.closed,0),n(v.controlNet,4),n(v.filterNet,4)]);if(paired.length){g('radar-profiles').append(el('h3','Vetëm rastet e njëjta të mbyllura'),resultTable(['Profili','Raste','CONTROL neto','FILTER neto'],paired));}
}
async function load(){
 if(!visible()||busy)return;busy=true;try{render(await api('/api/owner/radar-v02','GET',undefined,8000))}catch(e){g('radar-note').textContent=e.message}finally{busy=false;}
}
async function command(action,payload){
 if(!visible()||busy)return;busy=true;g('radar-start').disabled=true;g('radar-stop').disabled=true;
 try{render(await api('/api/owner/radar-v02/'+action,'POST',payload,18000))}catch(e){g('radar-note').textContent=e.message;g('radar-start').disabled=active(last?.status);g('radar-stop').disabled=!active(last?.status);}finally{busy=false;}
}
if(g('radar-v02')){
 g('radar-start').onclick=()=>command('start',{duration:Number(g('radar-duration').value)});
 g('radar-stop').onclick=()=>command('stop',{});
 g('radar-download').onclick=async()=>{try{const x=await api('/api/owner/radar-v02/report','GET',undefined,8000),blob=new Blob([JSON.stringify(x,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='radar-v02-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){g('radar-note').textContent=e.message}};
 window.loadRadarV02=load;setInterval(load,5000);
}
})();
