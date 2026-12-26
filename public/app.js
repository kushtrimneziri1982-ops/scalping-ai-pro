const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
const fmt=(v,max=6)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('en-US',{maximumFractionDigits:max});
const date=v=>v?new Date(v).toLocaleString('sq-AL'):'—';
let me,data,timer,priceTimer,settingLoaded=false,priceRequestBusy=false,backtestTimer,backtestBusy=false,backtestRendered=null,researchBusy=false,researchTimer;
async function api(url,method='GET',body,timeoutMs){
 const r=await fetch(url,{method,headers:{'Content-Type':'application/json',...(me?{'X-CSRF-Token':me.csrf}:{})},...(body?{body:JSON.stringify(body)}:{}),...(timeoutMs?{signal:AbortSignal.timeout(timeoutMs)}:{})});
 const x=await r.json();if(!r.ok)throw Error(x.error||'Kërkesa dështoi');return x
}
function notify(text){$('notice').textContent=text}
function tab(id){
 document.querySelectorAll('.tab').forEach(x=>x.hidden=x.id!==id);
 document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('selected',x.dataset.tab===id));
 $('page-title').textContent=document.querySelector('nav button[data-tab="'+id+'"]')?.textContent||'Përmbledhje';
 if(id==='notifications'&&typeof window.loadPwaSettings==='function')window.loadPwaSettings();
 if(id==='users'&&me.role==='OWNER')loadUsers().catch(e=>notify(e.message));
 if(id==='research'&&me.role==='OWNER')loadResearch();
 if(id==='replay'&&me.role==='OWNER'&&typeof window.loadReplay==='function')window.loadReplay();
 if(id==='ops18'&&me.role==='OWNER'&&typeof window.loadOps18==='function')window.loadOps18();
 if(id==='validation17'&&me.role==='OWNER'&&typeof window.loadValidation17==='function')window.loadValidation17();
 if(id==='strategy16'&&me.role==='OWNER'&&typeof window.loadStrategy16==='function')window.loadStrategy16();
 if(id==='demo13'&&me.role==='OWNER'&&typeof window.loadDemo13==='function')window.loadDemo13();
 if(id==='gemini-demo'&&me.role==='OWNER'&&typeof window.loadGeminiDemo==='function')window.loadGeminiDemo();
 if(['portfolio12','quality12'].includes(id)&&me.role==='OWNER'&&typeof window.loadV12Tab==='function')window.loadV12Tab(id);
 if(['lab11','execution'].includes(id)&&me.role==='OWNER'&&typeof window.loadLab11Tab==='function')window.loadLab11Tab(id);
 if(id==='radar-v02'&&me.role==='OWNER'&&typeof window.loadRadarV02==='function')window.loadRadarV02();
 if(['charts','performance'].includes(id)&&me.role==='OWNER'&&typeof window.loadInsightsTab==='function')window.loadInsightsTab(id);
 if(id==='backtest'&&me.role==='OWNER')loadBacktest().catch(e=>notify(e.message));
 if(id==='settings'&&me.role==='OWNER')loadJournal().catch(e=>notify(e.message));
}
function signalCard(s){
 const card=el('article',undefined,'signal'),top=el('div',undefined,'signal-top');
 top.append(el('strong',s.symbol),el('span',s.signal,s.signal));card.append(top);
 if(s.score!==undefined)card.append(el('div','Score: '+s.score+' / ±100','score'));
 if(s.reason)card.append(el('p',s.reason));
 if(s.levels){const grid=el('div',undefined,'levels');for(const [k,title] of [['entry','Entry'],['sl','Stop Loss'],['tp1','TP1'],['tp2','TP2'],['tp3','TP3']]){const item=el('div');item.append(el('span',title),el('b',fmt(s.levels[k],8)));grid.append(item)}card.append(grid)}
 card.append(el('p',date(s.publishedAt||s.time)));
 if(me?.role==='OWNER'&&s.levels&&['LONG','SHORT'].includes(s.signal)){
  const b=el('button','Kontrollo urdhrin');b.type='button';b.onclick=()=>{tab('settings');const f=$('preview-form');f.elements.symbol.value=s.symbol;f.elements.side.value=s.signal;f.elements.stopLoss.value=s.levels.sl;f.elements.takeProfit.value=s.levels.tp2;f.scrollIntoView({behavior:'smooth',block:'center'})};card.append(b)
 }
 if(s.frames||s.futures){const d=el('details',undefined,'details');d.append(el('summary','Detajet e analizës'));
 if(s.frames)for(const [tf,f] of Object.entries(s.frames))if(f)d.append(el('div',tf+' · '+(f.technical>0?'Bullish':f.technical<0?'Bearish':'Neutral')+' · '+f.pattern+(f.rsi!==undefined?' · RSI '+fmt(f.rsi,1):'')));
 if(s.futures)for(const [k,v] of Object.entries(s.futures))d.append(el('div',k+' : '+fmt(v,6)));card.append(d)}
 return card
}
function putSignals(id,list){const p=$(id);p.replaceChildren();if(!list.length)p.append(el('p','Nuk ka sinjale të vlefshme për momentin.','muted'));for(const s of list)p.append(signalCard(s))}
const engineData=[['Multi-timeframe','1m · 3m · 5m · 15m · 1h'],['Teknike','EMA, RSI, MACD, ATR, VWAP'],['Qirinjtë','Engulfing, Doji, Pin Bar, Inside Bar'],['Smart Money','BOS, sweep, FVG — heuristika'],['Futures & order flow','Funding, OI, spread, delta, imbalance'],['Lajmet makro','Federal Reserve RSS, vetëm informim'],['On-chain / ML','Në plan, jo aktiv'],['Risk Engine','Kontrolli manual dhe automatik · preview'],['Backtest','10 strategji historike · vetëm virtual'],['Laboratori LIVE','BTC/ETH · matje prospektive, pa urdhra'],['Ekzekutimi LIVE','Jo aktiv']];
function renderEngines(){$('engines').replaceChildren(...engineData.map(([name,status])=>{const x=el('div',name,'engine');x.append(el('small',status));return x}))}
function renderPlans(plans){
 const features={FREE:['3 sinjale/ditë, me 15 min vonesë','Nivelet Entry, SL, TP'],BASIC:['15 sinjale/ditë','Score, strukturë dhe timeframe'],PRO:['Pa limit ditor','Detaje Futures, order flow dhe lajme'],ELITE:['Pa limit ditor','Të gjitha detajet aktuale; on-chain/ML në plan']};
 $('plan-list').replaceChildren();for(const [k,p] of Object.entries(plans)){const x=el('article',undefined,'plan');x.append(el('h2',k),el('div','€'+fmt(p.price,2)+'/muaj','price'));const ul=el('ul');for(const f of features[k])ul.append(el('li',f));x.append(ul);
 if(me.role==='OWNER'&&k!=='FREE'){const form=el('form'),input=el('input');input.type='number';input.min='0';input.step='.01';input.value=p.price;form.append(input,el('button','Ruaj çmimin'));form.onsubmit=async e=>{e.preventDefault();try{me.plans=await api('/api/owner/plans','POST',{plan:k,price:input.value});renderPlans(me.plans);notify('Çmimi u ruajt')}catch(err){notify(err.message)}};x.append(form)}$('plan-list').append(x)}
}
async function refresh(){
 try{
 data=await api('/api/dashboard');const b=$('market-badge');b.textContent=data.marketStatus==='LIVE_DATA'?'Të dhëna LIVE':data.marketStatus;b.classList.toggle('live',data.marketStatus==='LIVE_DATA');
 if(data.error)notify('Burimi Binance nuk është i disponueshëm: '+data.error+'. Nuk shfaqen çmime të sajuara.');
 else if(data.marketStatus!=='LIVE_DATA')notify('Të dhënat nuk janë ende të plota.');else if($('notice').textContent.startsWith('Burimi')||$('notice').textContent.startsWith('Të dhënat')||$('notice').textContent.startsWith('Lidhja me panelin'))notify('');
 $('signal-count').textContent=data.signals.filter(s=>s.signal!=='WAIT').length;$('updated').textContent='Përditësuar: '+date(data.updatedAt);
 // Market rows are updated only by the independent quote loop, never from an old analysis snapshot.
 putSignals('recent-signals',data.signals.slice(0,3));filter();
 $('news-list').replaceChildren();if(!data.news)$('news-list').append(el('p','News Analysis është në paketat PRO dhe ELITE.','muted'));
 else if(!data.news.items.length)$('news-list').append(el('p','Burimi i lajmeve nuk është i disponueshëm.','muted'));
 else for(const n of data.news.items){const x=el('article',undefined,'news-item'),a=el(n.link?'a':'span',n.title);if(n.link){a.href=n.link;a.target='_blank';a.rel='noopener noreferrer'}x.append(a,el('small',n.source+' · '+n.time));$('news-list').append(x)}
 if(data.settings){
  if(!settingLoaded){for(const k of ['leverage','notional','dailyLossPct','maxTradeLossPct','minRewardRisk','maxSpreadPct'])$('settings-form').elements[k].value=data.settings[k];settingLoaded=true}
  renderAuto(data.settings.autoPreview);

 }
 }catch(e){$('market-badge').textContent='Lidhja u ndërpre';$('market-badge').classList.remove('live');notify(e.name==='TypeError'?'Lidhja me panelin u ndërpre përkohësisht; testimi në server mund të vazhdojë.':e.message)}
}
function renderQuotes(feed){
 const p=$('market-rows'),badge=$('quote-status');if(!p||!badge)return;
 badge.textContent=({LIVE:'Çmime LIVE',PARTIAL:'Pjesërisht LIVE',STALE:'Të vjetruara',UNAVAILABLE:'Pa lidhje',STARTING:'Në pritje'})[feed.status]||'Pa lidhje';
 badge.classList.toggle('live',feed.status==='LIVE');badge.classList.toggle('warn',feed.status!=='LIVE');
 $('price-updated').textContent='Çmimi i fundit Futures · marrë: '+date(feed.updatedAt)+(feed.error?' · '+feed.error:'')+' · 24h/volumi: '+date(feed.metadataUpdatedAt);
 p.replaceChildren();
 for(const m of feed.markets||[]){
  const tr=el('tr'),price=el('td',m.quoteFresh?fmt(m.price,8):'—',m.quoteFresh?'':'muted');
  if(m.quoteTime){const time=el('small',new Date(m.quoteTime).toLocaleTimeString('sq-AL'),'muted');price.append(el('br'),time)}
  tr.append(el('td',m.symbol),price,el('td',m.change===null?'—':fmt(m.change,2)+'%',m.change===null?'muted':m.change>=0?'positive':'negative'),el('td',fmt(m.volume,0)));p.append(tr);
 }
 if(!feed.markets?.length){const tr=el('tr'),td=el('td','Në pritje të çmimeve Futures.');td.colSpan=4;tr.append(td);p.append(tr)}
 if($('market-symbols')&&feed.markets?.length)$('market-symbols').replaceChildren(...feed.markets.map(m=>{const o=el('option');o.value=m.symbol;return o}));
}
async function refreshQuotes(){
 if(me?.role!=='OWNER'||priceRequestBusy||document.hidden)return;
 priceRequestBusy=true;
 try{renderQuotes(await api('/api/owner/prices','GET',undefined,8000))}
 catch(e){renderQuotes({status:'UNAVAILABLE',updatedAt:null,metadataUpdatedAt:null,error:'Rifreskimi dështoi',markets:[]})}
 finally{priceRequestBusy=false}
}
function filter(){if(data)putSignals('all-signals',data.signals.filter(s=>$('filter').value==='ALL'||s.signal===$('filter').value))}
async function loadUsers(){const x=await api('/api/owner/users');$('user-rows').replaceChildren();for(const u of x.users){const tr=el('tr');tr.append(el('td',u.email),el('td',u.plan),el('td',date(u.expires)),el('td',u.active?'Aktiv':'Bllokuar'));const c=el('td'),b=el('button',u.active?'Blloko':'Aktivizo');b.onclick=async()=>{try{await api('/api/owner/user-status','POST',{email:u.email,active:!u.active});await loadUsers()}catch(e){notify(e.message)}};c.append(b);tr.append(c);$('user-rows').append(tr)}}
async function checkAccount(){try{const a=await api('/api/owner/account');$('account-status').textContent=a.status+(a.message?' · '+a.message:'');$('balance').textContent=a.balance==null?'—':fmt(a.balance,4)+' USDT';$('positions').replaceChildren(el('p',a.status));for(const p of a.positions||[])$('positions').append(el('div',p.symbol+' · '+p.side+' · '+p.amount+' · PNL '+p.unrealized));if(a.status==='CONNECTED_READ_ONLY'&&!a.positions.length)$('positions').append(el('p','Asnjë pozicion aktiv.'))}catch(e){notify(e.message)}}
function renderAuto(enabled){
 if(!$('auto-status'))return;
 const b=$('auto-status');b.textContent=enabled?'AUTO PREVIEW ON':'AUTO PREVIEW OFF';b.classList.toggle('live',Boolean(enabled));
 $('toggle-auto').textContent=enabled?'Çaktivizo auto-preview':'Aktivizo auto-preview';$('toggle-auto').dataset.enabled=String(Boolean(enabled));
}
function statsGrid(values){const g=el('div',undefined,'levels');for(const [label,value] of values){const item=el('div');item.append(el('span',label),el('b',value));g.append(item)}return g}
function riskStats(r){return statsGrid([['Bilanci USDT',fmt(r.wallet,4)],['Marzhi i disponueshëm',fmt(r.available,4)],['PNL i realizuar neto',fmt(r.dailyNetPnl,4)],['PNL i parealizuar',fmt(r.unrealized,4)],['Humbja e vlerësuar',fmt(r.estimatedDailyLoss,4)],['Kufiri ditor',fmt(r.dailyLimit,4)],['Buxheti i mbetur',fmt(r.remaining,4)],['Limit për tregtim',fmt(r.tradeLimit,4)],['Pozicione aktive',String(r.activePositions)],['Dita UTC',r.day]])}
function previewCard(x){
 const c=el('article',undefined,'signal'),top=el('div',undefined,'signal-top');top.append(el('strong',x.symbol+' · '+x.side),el('span',x.status==='CHECKS_PASSED'?'KALUAN':'BLLOKUAR',x.status==='CHECKS_PASSED'?'LONG':'SHORT'));c.append(top,el('p',x.reason));
 if(x.source)c.append(el('p',x.source+' · '+date(x.loggedAt||x.time)));
 if(x.metrics){const m=x.metrics;c.append(statsGrid([['Entry i vlerësuar',fmt(m.estimatedEntry,8)],['Sasia',fmt(m.quantity,8)],['Notional USDT',fmt(m.actualNotional,4)],['Marzhi i vlerësuar USDT',fmt(m.margin,4)],['SL',fmt(m.sl,8)],['TP',fmt(m.tp,8)],['Humbja e vlerësuar',fmt(m.estimatedLoss,4)+' USDT'],['Fitimi i vlerësuar',fmt(m.estimatedReward,4)+' USDT'],['Risk/Reward neto',fmt(m.rr,2)],['Spread %',fmt(m.spreadPct,4)],['Komisione në SL (USDT)',fmt(m.stopFees,4)],['Skenari i slippage %',fmt(m.slippageScenarioPct,3)]]))}
 if(x.minimumNotional!==undefined)c.append(el('p','Minimumi nominal Binance: '+fmt(x.minimumNotional,4)+' USDT'));
 c.append(el('p','Asnjë urdhër nuk është dërguar.'));return c
}
async function checkRisk(){
 const b=$('check-risk');b.disabled=true;$('risk-summary').textContent='Duke kontrolluar llogarinë…';
 try{const x=await api('/api/owner/risk');$('risk-summary').replaceChildren(x.risk?riskStats(x.risk):el('p',x.message||'Risku nuk u verifikua','error'))}
 catch(e){$('risk-summary').textContent=e.message}finally{b.disabled=false}
}
async function loadJournal(){const x=await api('/api/owner/risk-journal');renderAuto(x.autoPreview);const p=$('risk-journal');p.replaceChildren();if(!x.events.length)p.append(el('p','Nuk ka kontrolle të regjistruara ende.','muted'));else for(const event of x.events)p.append(previewCard(event))}
function renderResearch(r){
 const b=$('research-badge'),t=$('research-toggle');
 b.textContent=r.enabled?'MBLEDHJA ON':'MBLEDHJA OFF';b.classList.toggle('live',r.enabled);b.classList.toggle('warn',!r.enabled);
 t.textContent=r.enabled?'Ndalo mbledhjen':'Aktivizo mbledhjen';t.dataset.enabled=String(r.enabled);t.disabled=Boolean(r.storageError)||!r.external;
 $('research-status').textContent=(r.storageError||r.lastError||(!r.external?'Burimet e jashtme të çaktivizuara.':r.enabled?'Mbledhja vazhdon në server edhe kur faqja mbyllet.':'Mbledhja është ndalur.'))+' · Nisur: '+date(r.enabledAt)+' · Cikli i fundit: '+date(r.lastAttempt)+' · Matje të shkruara: '+r.sampleCount;
 const markets=$('research-markets');markets.replaceChildren();
 for(const m of r.latest){
  const c=el('article',undefined,'signal'),s=m.data;
  c.append(el('h3',m.symbol+' · '+m.status),el('p','Matja: '+date(m.at),'muted'));
  if(s){const k=s.book,l=s.liquidations,f=s.flow;
   c.append(statsGrid([['Bid / Ask',k?fmt(k.bid,8)+' / '+fmt(k.ask,8):'—'],['Spread %',fmt(k?.spreadPct,4)],['Likuiditet Bid (USDT)',fmt(k?.bidUSDT,0)],['Likuiditet Ask (USDT)',fmt(k?.askUSDT,0)],['Imbalance',fmt(k?.imbalance,3)],['Open Interest (monedhë)',fmt(s.openInterest,3)],['Ndryshim OI nga matja e kaluar %',fmt(s.oiChangePct,4)],['Funding %',fmt(s.funding===null?null:s.funding*100,5)],['Mark Price',fmt(s.markPrice,8)],['Index Price',fmt(s.indexPrice,8)],['Funding i radhës',date(s.nextFundingTime)],['CVD 60m (monedhë)',fmt(f?.delta,3)],['Taker buy %',fmt(f?.buyPct,2)],['Korrelacion BTC/ETH',fmt(s.correlation?.value,3)],['Likuidime LONG të marra (60s)',fmt(l?.longUSDT,2)],['Likuidime SHORT të marra (60s)',fmt(l?.shortUSDT,2)],['Ngjarje likuidimi (mostër)',fmt(l?.count,0)]]),el('p','Burimi i likuidimeve: '+(l?.status==='SAMPLED'?'Mostër e lidhur · 60s':'Nuk ka mbulim të verifikuar'),'muted'));
  }else c.append(el('p','Nuk ka matje të freskëta.','muted'));
  markets.append(c);
 }
 const s=r.summary;
 $('research-summary').replaceChildren(statsGrid([['Sinjale të regjistruara',String(s.total)],['Të vlerësuara',String(s.closed)],['Në pritje',String(s.pending)],['Të përjashtuara',String(s.excluded)],['PNL virtual neto (USDT)',fmt(s.net,4)],['Fitore %',fmt(s.winRate,1)],['Profit factor',fmt(s.profitFactor,2)]]));
 const obs=$('research-observations');obs.replaceChildren();
 if(!r.observations.length)obs.append(el('p','Ende nuk ka sinjale të reja të regjistruara. WAIT nuk numërohet si tregtim.','muted'));
 else obs.append(resultTable(['Koha e regjistrimit','Çifti','Drejtimi','Score','Statusi','Dalja','PNL neto'],r.observations.map(o=>[date(o.observedAt),o.symbol,o.side,fmt(o.score,0),o.status,o.reason||'—',fmt(o.net,4)])));
 const n=$('research-news');n.replaceChildren();
 for(const source of ['Federal Reserve','BLS']){const st=r.newsStatus[source];n.append(el('p',source+': '+(st?.status||'Në pritje')+' · '+date(st?.checkedAt),'muted'));if(st?.details)n.append(el('p',Object.entries(st.details).map(([k,v])=>k+': '+v).join(' · '),'muted'))}
 for(const h of r.headlines){const a=el('article',undefined,'news-item'),title=el(h.link?'a':'span',h.title);if(h.link){title.href=h.link;title.target='_blank';title.rel='noopener noreferrer'}a.append(title,el('small',h.source+' · Publikuar '+date(h.publishedAt)+' · Parë '+date(h.observedAt)));n.append(a)}
}
async function loadResearch(){
 if(me?.role!=='OWNER'||researchBusy||!$('research'))return;researchBusy=true;
 try{renderResearch(await api('/api/owner/research','GET',undefined,8000))}
 catch(e){$('research-status').textContent='Lidhja me laboratorin dështoi; kontrollo versionin e serverit dhe rifresko.'}
 finally{researchBusy=false}
}
if($('research-toggle'))$('research-toggle').onclick=async()=>{
 if(researchBusy)return;researchBusy=true;const b=$('research-toggle');b.disabled=true;
 try{renderResearch(await api('/api/owner/research','POST',{enabled:b.dataset.enabled!=='true'},10000))}
 catch(e){$('research-status').textContent=e.message;b.disabled=false}finally{researchBusy=false}
};
if($('research-refresh'))$('research-refresh').onclick=loadResearch;
if($('research-export'))$('research-export').elements.date.value=new Date().toISOString().slice(0,10);
if($('research-report'))$('research-report').onclick=()=>downloadResearch('/api/owner/research/report','research-signals.json');
if($('research-export'))$('research-export').onsubmit=e=>{
 e.preventDefault();const date=e.target.elements.date.value;downloadResearch('/api/owner/research/export?date='+encodeURIComponent(date),'research-'+date+'.ndjson');
};
async function downloadResearch(endpoint,filename){
 const p=$('research-export-status');
 try{const r=await fetch(endpoint);if(!r.ok)throw Error((await r.json()).error||'Arkivi mungon');
 const url=URL.createObjectURL(await r.blob()),a=el('a');a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);p.textContent='Arkivi u përgatit.'}
 catch(e){p.textContent=e.message}
}
function backtestStats(title,r){
 const d=el('div'),metrics=[['Tregtime',String(r.count)],['Fitore %',fmt(r.winRate,1)],['PNL neto USDT',fmt(r.net,4)],['Kthim %',fmt(r.returnPct,3)],['Profit factor',fmt(r.profitFactor,2)],['Drawdown maksimal %',fmt(r.maxDrawdown,3)],['Komisione USDT',fmt(r.fees,4)],['Funding neto USDT',fmt(r.funding,4)],['Bllokuar: kufiri i kontratës',String(r.blocked.minContract)],['Bllokuar: risk / kapital / ditor',String(r.blocked.risk+r.blocked.capital+r.blocked.daily)]];
 if(r.diagnostics){const x=r.diagnostics;metrics.push(['PNL bruto para kostove',fmt(x.grossBeforeCosts,4)],['Slippage USDT',fmt(x.slippage,4)],['PNL mesatar / tregtim',fmt(x.meanNet,5)],['Fitimi mesatar',fmt(x.winMean,5)],['Humbja mesatare',fmt(x.lossMean,5)],['Bllokuar: hendeku në hyrje',String(r.blocked.gap||0)])}
 d.append(el('h3',title),statsGrid(metrics));
 if(r.diagnostics){const x=r.diagnostics;d.append(el('p','LONG: '+x.sides.LONG.count+' · '+fmt(x.sides.LONG.net,4)+' USDT | SHORT: '+x.sides.SHORT.count+' · '+fmt(x.sides.SHORT.net,4)+' USDT'),el('p','Daljet: '+(Object.entries(x.exitReasons).map(([k,v])=>k+' '+v).join(' · ')||'—')))}
 return d
}
function backtestCompare(r){
 const box=el('div',undefined,'scroll'),table=el('table'),head=el('thead'),tr=el('tr');
 for(const name of ['Strategjia','Tregtime','PNL neto','Profit factor','30% fundore'])tr.append(el('th',name));head.append(tr);table.append(head);
 const body=el('tbody');
 for(const s of r.results){const row=el('tr');for(const v of [s.name,String(s.all.count),fmt(s.all.net,4),fmt(s.all.profitFactor,2),fmt(s.holdout.net,4)])row.append(el('td',v));body.append(row)}
 table.append(body);box.append(table);return box
}
function syncBacktestMode(){
 const f=$('backtest-form'),batch=f.elements.mode?.value==='batch';
 $('single-symbol-label').hidden=batch;$('batch-symbol-label').hidden=!batch;$('batch-windows-label').hidden=!batch;$('batch-explain').hidden=!batch;
 f.elements.symbol.disabled=batch;f.elements.symbol.required=!batch;f.elements.symbols.disabled=!batch;f.elements.symbols.required=batch;f.elements.windows.disabled=!batch;
 const days=Number(f.elements.days.value)*(batch?Number(f.elements.windows.value):1),end=f.elements.endDate.value?Date.parse(f.elements.endDate.value+'T00:00:00Z'):Math.floor(Date.now()/3600000)*3600000;
 $('backtest-planned').textContent=Number.isFinite(end)&&Number.isFinite(days)?'Periudha e planifikuar UTC: '+new Date(end-days*86400000).toISOString().slice(0,10)+' – '+new Date(end).toISOString().slice(0,10)+' · '+days+' ditë gjithsej.':'Kontrollo datën.';
}
function restoreBacktestForm(){
 try{const saved=JSON.parse(localStorage.getItem('scalping-backtest-form')||'null');if(!saved){syncBacktestMode();return}
 const f=$('backtest-form');for(const k of ['mode','symbol','symbols','windows','days','capital','notional','feePct','slippagePct','endDate'])if(saved[k]!==undefined&&f.elements[k])f.elements[k].value=saved[k];
 }catch{}
 syncBacktestMode();
}
function saveBacktestForm(){
 try{const f=$('backtest-form'),values={...Object.fromEntries(new FormData(f)),symbol:f.elements.symbol.value,symbols:f.elements.symbols.value,windows:f.elements.windows.value};localStorage.setItem('scalping-backtest-form',JSON.stringify(values))}catch{}
}
function resultTable(headers,rows){
 const box=el('div',undefined,'scroll'),table=el('table'),head=el('thead'),tr=el('tr'),body=el('tbody');
 for(const h of headers)tr.append(el('th',h));head.append(tr);table.append(head);
 for(const values of rows){const row=el('tr');for(const v of values)row.append(el('td',v));body.append(row)}
 table.append(body);box.append(table);return box;
}
function renderBatch(r,result){
 const o=r.options;
 result.replaceChildren(el('h3',r.version==='batch-v2'?'Testim në grup · V6':'Testim në grup · V5'),el('p',o.symbols+' · '+date(r.start)+' – '+date(r.end)+' · '+o.days+' ditë për periudhë · '+(o.windows||2)+' periudha · '+r.cases.length+' raste të pavarura për skenar.'),el('p','Kapitali virtual '+fmt(o.capital,2)+' USDT për rast · notional '+fmt(o.notional,2)+' USDT · x1 · komision '+o.feePct+'% për anë.'),el('p','Slippage për anë: '+r.scenarios.map(x=>x.name+' '+fmt(x.slippagePct,3)+'%').join(' · ')));
 result.append(el('h3','Krahasimi i kostove'),resultTable(['Strategjia','Tregtime bazë','PNL ulët','PNL bazë','PNL stres','Raste pozitive bazë','Filtri'],r.summary.map(s=>[s.name,String(s.measures.base.count),fmt(s.measures.low.net,4),fmt(s.measures.base.net,4),fmt(s.measures.stress.net,4),s.measures.base.positiveCases+'/'+s.measures.base.cases,s.status])));
 result.append(el('p','Shumat janë PNL USDT nga simulime me kapital të veçantë; jo kthim i një portofoli të vetëm.','muted'));
 result.append(resultTable(['Strategjia','Kthim mesatar bazë %','30% neto bazë','30% neto stres','Drawdown më i lartë bazë %','Raste pozitive stres'],r.summary.map(s=>[s.name,fmt(s.measures.base.meanReturnPct??100*s.measures.base.net/(o.capital*s.measures.base.cases),4),fmt(s.measures.base.holdoutNet,4),fmt(s.measures.stress.holdoutNet,4),fmt(s.measures.base.worstDrawdown,3),s.measures.stress.positiveCases+'/'+s.measures.stress.cases])));
 if(r.version==='batch-v2')result.append(resultTable(['Strategjia','Rasti më i dobët bazë','30% raste pozitive bazë','Minimum tregtime bazë'],r.summary.map(s=>[s.name,fmt(s.measures.base.worstNet,4),s.measures.base.positiveHoldouts+'/'+s.measures.base.cases,String(s.measures.base.minTrades)])));
 for(const c of r.cases){
  const details=el('details',undefined,'details');details.append(el('summary',c.symbol+' · '+date(c.start)+' – '+date(c.end)));
  for(const sc of c.scenarios){details.append(el('h3',sc.name+' · '+fmt(sc.slippagePct,3)+'%'),resultTable(['Strategjia','Tregtime','PNL neto','PF','Drawdown %','30% fundore','PNL bruto','Komisione','Slippage'],sc.results.map(s=>[s.name,String(s.all.count),fmt(s.all.net,4),fmt(s.all.profitFactor,2),fmt(s.all.maxDrawdown,2),fmt(s.holdout.net,4),fmt(s.all.gross,4),fmt(s.all.fees,4),fmt(s.all.slippage,4)])))}
  result.append(details);
 }
 const limits=el('ul');for(const line of r.limitations)limits.append(el('li',line));result.append(el('h3','Kufizimet e testit'),limits);
}
function renderBacktest(job){
 const b=$('backtest-start'),status=$('backtest-status'),result=$('backtest-result');
 b.disabled=job.status==='RUNNING';
 if(job.status==='RUNNING'){status.textContent=(job.options?.symbols||job.options?.symbol||'')+' · '+(job.options?.days||'')+' ditë · '+job.stage+' · '+job.progress+'%';result.textContent='Testi po përpunohet…';backtestRendered=null;return}
 if(job.status==='ERROR'){status.textContent='Testi dështoi: '+job.error;result.textContent='Nuk ka rezultat të vlefshëm nga ky test.';backtestRendered=null;return}
 if(job.status!=='DONE'){status.textContent='Në pritje të testit.';return}
 status.textContent='Përfunduar · '+date(job.finishedAt);
 if(backtestRendered===job.finishedAt)return;backtestRendered=job.finishedAt;
 const r=job.result,o=r.options;
 if(r.version==='batch-v1'||r.version==='batch-v2'){renderBatch(r,result);return}
 result.replaceChildren(el('p',r.symbol+' · '+date(r.start)+' – '+date(r.end)),el('p',r.candles+' qirinj 1m · '+r.fundingEvents+' ngjarje funding · Warmup: '+r.warmupCandles+' qirinj'),el('p','Kapitali virtual '+fmt(o.capital,2)+' USDT · notional '+fmt(o.notional,2)+' USDT · x1 · komision '+o.feePct+'% · slippage '+o.slippagePct+'% për anë.'),el('p','Kontrolli i fundit fillon: '+date(r.split)+'. Çdo strategji testohet me të njëjtin kapital fillestar.'));
 result.prepend(el('p',r.version==='historical-v4'?'V6 · 10 strategji':r.version==='historical-v3'?'V5 · 8 strategji':r.version==='historical-v2'?'V4 · 6 strategji':'Rezultat nga versioni i mëparshëm','muted'));
 result.append(backtestCompare(r));
 for(const s of r.results){
  const a=el('article',undefined,'signal');a.append(el('h2',s.name),backtestStats('E gjithë periudha',s.all),backtestStats('Segmenti i fundit 30%',s.holdout));
  const d=el('details',undefined,'details');d.append(el('summary','Mostra e parë 70% & tregtimet e fundit'),backtestStats('Mostra e parë 70%',s.first));for(const t of s.all.trades.slice(-10).reverse()){d.append(el('p',date(t.closed)+' · '+t.side+' · '+t.reason+' · PNL '+fmt(t.net,5)+' USDT'))}
  a.append(d);result.append(a)
 }
 const limits=el('ul');for(const line of r.limitations)limits.append(el('li',line));result.append(el('h3','Kufizimet e testit'),limits);
}
async function loadBacktest(){
 if(me?.role!=='OWNER'||backtestBusy||!$('backtest'))return;backtestBusy=true;
 try{renderBacktest(await api('/api/owner/backtest','GET',undefined,8000))}
 catch(e){$('backtest-status').textContent='Lidhja u ndërpre përkohësisht. Do të provohet sërish; mos e nis testin nga e para.'}finally{backtestBusy=false}
}
async function start(){
 me=await api('/api/me');$('login').hidden=true;$('app').hidden=false;
 document.querySelectorAll('.owner').forEach(x=>{if(me.role!=='OWNER')x.remove()});
 $('identity').textContent=me.email+' · '+(me.role==='OWNER'?'OWNER':me.plan);renderPlans(me.plans);
 if(me.role==='OWNER'){renderEngines();checkAccount();refreshQuotes();priceTimer=setInterval(refreshQuotes,3000);restoreBacktestForm();researchTimer=setInterval(()=>{if($('research')&&!$('research').hidden&&!document.hidden)loadResearch()},15000);backtestTimer=setInterval(()=>{if(!$("backtest").hidden&&!document.hidden)loadBacktest()},3000)}const requested=new URLSearchParams(location.search).get('open');
 tab(['signals','news','notifications','ops18'].includes(requested)&&(requested!=='ops18'||me.role==='OWNER')&&$(requested)?requested:'overview');
 if(requested)history.replaceState(null,'',location.pathname);
 await refresh();timer=setInterval(()=>{refresh();if(me.role==='OWNER'&&!$('settings').hidden)loadJournal().catch(()=>{})},30000);
}
$('login-form').onsubmit=async e=>{e.preventDefault();try{await api('/api/login','POST',Object.fromEntries(new FormData(e.target)));await start()}catch(err){$('login-error').textContent=err.message}};
$('logout').onclick=async()=>{try{await api('/api/logout','POST');if(typeof window.clearLocalPush==='function')await Promise.race([window.clearLocalPush(),new Promise(resolve=>setTimeout(resolve,2000))]);clearInterval(timer);clearInterval(priceTimer);clearInterval(backtestTimer);clearInterval(researchTimer);location.reload()}catch(e){notify(e.message)}};
document.querySelectorAll('nav button').forEach(x=>x.onclick=()=>tab(x.dataset.tab));document.querySelectorAll('[data-go]').forEach(x=>x.onclick=()=>tab(x.dataset.go));$('filter').onchange=filter;
$('settings-form').onsubmit=async e=>{e.preventDefault();try{const saved=await api('/api/owner/settings','POST',Object.fromEntries(new FormData(e.target)));renderAuto(saved.autoPreview);notify('Konfigurimi u ruajt; auto-preview u ndal për rikonfirmim.')}catch(err){notify(err.message)}};
$('user-form').onsubmit=async e=>{e.preventDefault();try{await api('/api/owner/users','POST',Object.fromEntries(new FormData(e.target)));e.target.reset();await loadUsers();notify('Abonimi u krijua.')}catch(err){notify(err.message)}};
$('halt').onclick=async()=>{try{await api('/api/owner/halt','POST',{});renderAuto(false);notify('Auto-preview u ndal. Ky veprim nuk mbyll pozicionet në Binance.')}catch(e){notify(e.message)}};
$('check-account').onclick=checkAccount;
$('check-risk').onclick=checkRisk;
$('refresh-journal').onclick=()=>loadJournal().catch(e=>notify(e.message));
$('toggle-auto').onclick=async()=>{try{const enabled=$('toggle-auto').dataset.enabled!=='true';const x=await api('/api/owner/auto-preview','POST',{enabled});renderAuto(x.autoPreview);notify(x.autoPreview?'Kontrolli automatik u aktivizua; nuk dërgon urdhra.':'Kontrolli automatik u ndal.')}catch(e){notify(e.message)}};
$('preview-form').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;$('preview-result').textContent='Duke kontrolluar të dhënat LIVE…';
 try{const x=await api('/api/owner/preview','POST',Object.fromEntries(new FormData(e.target)));$('preview-result').replaceChildren(previewCard(x));await loadJournal()}catch(err){$('preview-result').textContent=err.message}finally{button.disabled=false}};
$('backtest-form').onchange=()=>{syncBacktestMode();saveBacktestForm()};
$('backtest-form').onsubmit=async e=>{
 e.preventDefault();if(backtestBusy)return;saveBacktestForm();backtestBusy=true;$('backtest-start').disabled=true;
 try{renderBacktest(await api('/api/owner/backtest','POST',Object.fromEntries(new FormData(e.target))))}
 catch(err){$('backtest-status').textContent=err.name==='TypeError'?'Kërkesa nuk u konfirmua. Prit kontrollin e statusit para se të provosh përsëri.':err.message;$('backtest-start').disabled=false}finally{backtestBusy=false}
};
$('backtest-refresh').onclick=()=>loadBacktest();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshQuotes()});
start().catch(()=>{});
