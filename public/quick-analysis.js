// Read-only analysis + local manual order worksheet. No real or Demo order route.
(()=>{
const g=id=>document.getElementById(id);
const px=x=>typeof x==='number'&&Number.isFinite(x)?String(Number(x.toPrecision(9))):'—';
const n=(x,d=2)=>typeof x==='number'&&Number.isFinite(x)?fmt(x,d):'—';
const percent=(x,d=2)=>x==null?'—':n(x,d)+'%';
let active=null,busy=false,queued=null,generation=0,checked=null;
const canUse=()=>me?.role==='OWNER'&&!!g('quick-analysis');
const direction=x=>({UP:'Bullish ↑',DOWN:'Bearish ↓',NEUTRAL:'Neutral',RANGE:'Range',MIXED:'I përzier'})[x]||'—';
const smc=x=>x>0?'↑':x<0?'↓':'—';
function clear(msg){
 active=null;checked=null;g('qa-decision').textContent='WAIT';g('qa-decision').className='badge warn';g('qa-status').textContent=msg;
 for(const id of ['qa-summary','qa-reasons','qa-frames','qa-zones','qa-flow','qa-draft-result','qa-preflight-result'])g(id).replaceChildren();
 g('qa-chart').disabled=true;g('qa-fill').disabled=true;
 g('qa-real-status').textContent='E paverifikuar.';
 const f=g('qa-draft');f.elements.entry.value='';f.elements.sl.value='';f.elements.tp.value='';f.elements.side.value='';
}
function render(x){
 active=x;g('qa-decision').textContent=x.decision;g('qa-decision').className='badge '+(x.decision==='WAIT'?'warn':x.decision==='LONG'?'live':'danger');
 g('qa-status').textContent=x.symbol+' · '+date(x.asOf)+' · '+x.market+' · Analizë, jo urdhër';g('qa-chart').disabled=false;
 g('qa-summary').replaceChildren(statsGrid([['Çmimi LIVE',px(x.price)],['Score',n(x.score,0)],['Drejtimi',x.decision],['24h',percent(x.daily?.changePct)],['Kulmi 24h',px(x.daily?.high)],['Fundi 24h',px(x.daily?.low)]]));
 g('qa-reasons').replaceChildren(el('strong',x.reason),...x.issues.map(e=>el('p','⚠ '+e,'warn')));
 const rows=Object.entries(x.frames).map(([tf,f])=>f?[tf,direction(f.direction),direction(f.trend),n(f.rsi,1),n(f.adx,1),n(f.volumeRatio,2)+'×',f.pattern,[smc(f.bos),smc(f.sweep),smc(f.fvg)].join('/'),px(f.ema9)+' / '+px(f.ema21),px(f.macd),px(f.vwap)]:[tf,'Pa të dhëna','—','—','—','—','—','—','—','—','—']);
 g('qa-frames').replaceChildren(resultTable(['TF','Drejtim','Regjim','RSI','ADX','Volum','Qiri','BOS/Sweep/FVG','EMA9 / EMA21','MACD hist','VWAP'],rows));
 const zones=[...x.supportResistance.support.map(z=>['Support',z]),...x.supportResistance.resistance.map(z=>['Rezistencë',z])];
 g('qa-zones').replaceChildren(zones.length?resultTable(['Lloji','Niveli','TF','Burimi'],zones.map(([k,z])=>[k,px(z.price),z.interval,z.kind+(z.touches?' · '+z.touches+' prekje':'')])):el('p','Nuk ka nivele të verifikuara.','muted'));
 const b=x.orderBook,f=x.flow5,f15=x.flow15,oi=x.oi30;
 g('qa-flow').replaceChildren(statsGrid([['Bid / Ask',px(b?.bid)+' / '+px(b?.ask)],['Imbalance 20',n(b?.imbalance,3)],['Spread',percent(b?.spreadPct,4)],['Bid USDT',n(b?.bidUSDT,0)],['Ask USDT',n(b?.askUSDT,0)],['Taker buy 5m',percent(f?.buyPct)],['Delta 5m USDT',n(f?.deltaUSDT,0)],['Delta 15m USDT',n(f15?.deltaUSDT,0)],['OI',n(x.oi,0)],['OI 30m',percent(oi?.changePct)],['Funding',percent(x.fundingPct,5)],['Mark / Index',px(x.markPrice)+' / '+px(x.indexPrice)]]));
 g('qa-draft').elements.entry.value=x.price==null?'':x.price;
 g('qa-fill').disabled=!x.levels;
}
async function run(symbol){
 if(!canUse())return;
 symbol=String(symbol||'').trim().toUpperCase();
 if(!/^[A-Z0-9_]{2,34}$/.test(symbol)){clear('Zgjidh simbolin Futures.');return;}
 g('qa-symbol').value=symbol;
 const token=++generation;
 if(busy){queued=symbol;clear('Në pritje të analizës për '+symbol);return;}
 clear('Duke analizuar '+symbol+'…');busy=true;g('qa-run').disabled=true;
 try{
  const x=await api('/api/owner/quick-analysis?'+new URLSearchParams({symbol}),'GET',undefined,18000);
  if(token===generation&&x.symbol===symbol&&x.execution===false)render(x);
 }catch(e){if(token===generation)clear(e.message);}
 finally{busy=false;g('qa-run').disabled=false;if(queued){const next=queued,latest=generation;queued=null;setTimeout(()=>{if(latest===generation)run(next);},5100);}}
}
window.openQuickAnalysis=symbol=>{if(canUse()){tab('quick-analysis');return run(symbol);}};
if(g('qa-symbol-form')){
 g('qa-symbol-form').onsubmit=e=>{e.preventDefault();run(g('qa-symbol').value);};
 g('qa-chart').onclick=()=>{if(active)window.openFuturesChart?.(active.symbol);};
 g('qa-fill').onclick=()=>{
  if(!active?.levels||active.decision==='WAIT'||Date.now()-active.asOf>30000)return g('qa-draft-result').textContent='Rifresko analizën. Nivelet nuk janë aktuale.';
  const f=g('qa-draft').elements;f.side.value=active.decision;f.entry.value=active.levels.entry;f.sl.value=active.levels.sl;f.tp.value=active.levels.tp2;
 };
 g('qa-real-check').onclick=async()=>{
  if(!canUse())return;
  g('qa-real-check').disabled=true;
  try{const a=await api('/api/owner/account','GET',undefined,18000);checked={status:a.status,at:Date.now()};g('qa-real-status').textContent=a.status+' · vetëm lexim. Nuk provon leje dërgimi ose mbrojtje.'+(a.status==='CONNECTED_READ_ONLY'?' Pozicione ekzistuese: '+(a.positions?.length??'—'):'');}
  catch(e){checked=null;g('qa-real-status').textContent='Lidhja reale nuk u verifikua: '+e.message}
  finally{g('qa-real-check').disabled=false;}
 };
 g('qa-preflight').onclick=async()=>{
  if(!canUse()||!active||Date.now()-active.asOf>30000||active.price===null){g('qa-preflight-result').textContent='Rifresko analizën e çiftit.';return;}
  const f=g('qa-draft').elements,side=f.side.value,margin=+f.margin.value,leverage=+f.leverage.value,stopLoss=+f.sl.value,takeProfit=+f.tp.value,entry=+f.entry.value,sign=side==='LONG'?1:side==='SHORT'?-1:0;
  if(!sign||![margin,leverage,stopLoss,takeProfit,entry].every(x=>Number.isFinite(x)&&x>0)||sign*(entry-stopLoss)<=0||sign*(takeProfit-entry)<=0){g('qa-preflight-result').textContent='Plotëso të gjitha vlerat me drejtimin e duhur.';return;}
  const symbol=active.symbol,token=generation,box=g('qa-preflight-result');g('qa-preflight').disabled=true;box.textContent='Kontroll vetëm lexim i rrezikut dhe kontratës…';
  try{
   const x=await api('/api/owner/quick-draft','POST',{symbol,side,margin,leverage,stopLoss,takeProfit},35000);
   if(token!==generation)return;
   box.replaceChildren(el('strong',x.status==='DRAFT_READY'?'PROJEKT I VERIFIKUAR · ASNJË URDHËR':'BLLOKUAR'),el('p',x.reason));
   const m=x.preflight?.metrics;if(m)box.append(statsGrid([['Entry e vlerësuar',px(m.estimatedEntry)],['Sasia e rrumbullakosur',px(m.quantity)],['Shuma nominale',n(m.actualNotional)],['SL i rrumbullakosur',px(m.sl)],['TP i rrumbullakosur',px(m.tp)],['Humbja',n(m.estimatedLoss)],['Fitimi',n(m.estimatedReward)],['Risk/Reward',n(m.rr)],['Komisioni taker',percent(m.feeRate*100,4)]]));
   box.append(el('p','Çmimi i hyrjes llogaritet nga kuota aktuale e bursës, jo nga numri i shkruar. Kontrolli nuk provon leje tregtimi, as nuk vendos stop apo take profit.','muted'));
  }catch(e){if(token===generation)box.textContent=e.message;}
  finally{g('qa-preflight').disabled=false;}
 };
 g('qa-draft').onsubmit=e=>{
  e.preventDefault();const out=g('qa-draft-result'),f=e.target.elements;
  if(!active||Date.now()-active.asOf>30000||active.price===null||Math.abs(Date.now()-active.quoteTime)>45000){out.textContent='Çmimi i projektit nuk është aktual; rifresko analizën.';return;}
  const side=f.side.value,sign=side==='LONG'?1:side==='SHORT'?-1:0,margin=+f.margin.value,lev=+f.leverage.value,entry=+f.entry.value,sl=+f.sl.value,tp=+f.tp.value;
  if(!sign||![margin,lev,entry,sl,tp].every(x=>Number.isFinite(x)&&x>0)||margin>100000||![1,2,3,5,10].includes(lev)||sign*(entry-sl)<=0||sign*(tp-entry)<=0){out.textContent='Plotëso drejtimin, shumën dhe SL/TP në anën e duhur të hyrjes.';return;}
  const notional=margin*lev,qty=notional/entry,fees=(qty*(entry+sl))*.0005,loss=qty*Math.abs(entry-sl)+fees+notional*.002;
  const reward=qty*Math.abs(tp-entry)-(qty*(entry+tp))*.0005-notional*.002;
  out.replaceChildren(el('strong',active.symbol+' · '+side+' · PROJEKT MANUAL REAL, PA DËRGIM'),
   statsGrid([['Margin',n(margin)+' USDT'],['Ekspozim',n(notional)+' USDT'],['Leva','x'+lev],['Sasi e përafërt',px(qty)],['Entry',px(entry)],['SL',px(sl)],['TP',px(tp)],['Humbje e modeluar',n(loss)+' USDT'],['Fitim i modeluar',n(reward)+' USDT'],['R/R',loss>0?n(reward/loss):'—']]),
   el('p','Llogaritje shembull: 0.05% komision për anë, 0.1% rrëshqitje për anë, pa funding. Nuk është kontroll i sasisë/tick, çmimit të likuidimit, bilancit ose lejeve të tregtimit.','muted'),
   el('p','Konfirmimi real mbetet OFF. Asnjë urdhër nuk është vendosur.','warn'));
 };
}
})();
