(()=> {
 const g=id=>document.getElementById(id);
 let state=null,busy=false;
 function valid(){const t=state?.lastScan?.candidate?.decisionAt;return !!state?.ready&&state?.lastScan?.symbol===g('gd-symbol').value&&Number.isFinite(t)&&Date.now()>=t&&Date.now()-t<=15000}
 function controls(){g('gd-scan').disabled=busy||!state?.ready;g('gd-test').disabled=busy||!valid();g('gd-refresh').disabled=busy}
 function render(x){
  state=x;const select=g('gd-symbol'),saved=select.value;
  if(select.options.length===0)for(const s of x.universe){const o=document.createElement('option');o.textContent=s;o.value=s;select.append(o)}
  if(saved&&x.universe.includes(saved))select.value=saved;
  g('gd-status').textContent=x.accessBlocked||(!x.ready?'Demo Gemini OFF: kërkon aktivizim të veçantë dhe API Demo.':x.lastTest?'TEST I PRANUAR PA POZICION':x.lastScan?.candidate?'Kandidat për test teknik, jo sinjal i validuar.':x.lastScan?'WAIT: nuk ka kandidat të freskët.':'Gati për kontroll teknik.');
  const a=x.lastScan?.candidate,p=x.lastTest?.plan;const lines=[];
  if(a)lines.push(['Çifti',a.symbol],['Drejtimi',a.side],['Faza',a.phase],['Sinjali',date(a.decisionAt)],['Skadon',date(a.decisionAt+15000)],['Referenca Demo',fmt(a.reference,8)],['Support',fmt(a.support,8)],['ATR',fmt(a.atr,8)]);
  if(p)lines.push(['Çifti',p.symbol],['Nominali i planifikuar',fmt(p.estimatedNotional)],['Limit IOC',p.limit],['SL i propozuar',p.stopLoss],['TP i propozuar',p.takeProfit],['Risk i vlerësuar',fmt(p.estimatedLoss)],['Status','Pa mbushje / pa pozicion']);
  g('gd-result').replaceChildren(...(lines.length?[statsGrid(lines)]:[]));controls()
 }
 async function run(action,body){
  if(me?.role!=='OWNER'||busy)return;busy=true;controls();g('gd-status').textContent='Duke kontrolluar Demo…';
  try{render(await api('/api/owner/gemini-demo'+(action?'/'+action:''),action?'POST':'GET',body,30000))}
  catch(e){state=null;g('gd-result').replaceChildren();g('gd-status').textContent='Kontrolli u bllokua: '+e.message+'. Mos përsërit pa kontroll.'}
  finally{busy=false;controls()}
 }
 window.loadGeminiDemo=()=>run('');
 g('gd-refresh').onclick=()=>run('');
 g('gd-symbol').onchange=controls;
 g('gd-scan').onclick=()=>run('scan',{symbol:g('gd-symbol').value});
 g('gd-test').onclick=()=>{if(!valid())return;if(window.confirm('Vetëm test Demo PA MBUSHJE. Nuk hap pozicion. Vazhdo?'))run('test',{symbol:g('gd-symbol').value,notional:Number(g('gd-notional').value),confirm:'TEST DEMO NO FILL'})};
 setInterval(()=>{if(!g('gemini-demo').hidden&&!document.hidden)controls()},1000);
})();
