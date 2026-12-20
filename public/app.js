const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
const fmt=(v,max=6)=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':Number(v).toLocaleString('en-US',{maximumFractionDigits:max});
const date=v=>v?new Date(v).toLocaleString('sq-AL'):'—';
let me,data,timer,settingLoaded=false;
async function api(url,method='GET',body){
 const r=await fetch(url,{method,headers:{'Content-Type':'application/json',...(me?{'X-CSRF-Token':me.csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const x=await r.json();if(!r.ok)throw Error(x.error||'Kërkesa dështoi');return x
}
function notify(text){$('notice').textContent=text}
function tab(id){
 document.querySelectorAll('.tab').forEach(x=>x.hidden=x.id!==id);
 document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('selected',x.dataset.tab===id));
 $('page-title').textContent=document.querySelector('nav button[data-tab="'+id+'"]')?.textContent||'Përmbledhje';
 if(id==='users'&&me.role==='OWNER')loadUsers().catch(e=>notify(e.message));
}
function signalCard(s){
 const card=el('article',undefined,'signal'),top=el('div',undefined,'signal-top');
 top.append(el('strong',s.symbol),el('span',s.signal,s.signal));card.append(top);
 if(s.score!==undefined)card.append(el('div','Score: '+s.score+' / ±100','score'));
 if(s.reason)card.append(el('p',s.reason));
 if(s.levels){const grid=el('div',undefined,'levels');for(const [k,title] of [['entry','Entry'],['sl','Stop Loss'],['tp1','TP1'],['tp2','TP2'],['tp3','TP3']]){const item=el('div');item.append(el('span',title),el('b',fmt(s.levels[k],8)));grid.append(item)}card.append(grid)}
 card.append(el('p',date(s.publishedAt||s.time)));
 if(s.frames||s.futures){const d=el('details',undefined,'details');d.append(el('summary','Detajet e analizës'));
 if(s.frames)for(const [tf,f] of Object.entries(s.frames))if(f)d.append(el('div',tf+' · '+(f.technical>0?'Bullish':f.technical<0?'Bearish':'Neutral')+' · '+f.pattern+(f.rsi!==undefined?' · RSI '+fmt(f.rsi,1):'')));
 if(s.futures)for(const [k,v] of Object.entries(s.futures))d.append(el('div',k+' : '+fmt(v,6)));card.append(d)}
 return card
}
function putSignals(id,list){const p=$(id);p.replaceChildren();if(!list.length)p.append(el('p','Nuk ka sinjale të vlefshme për momentin.','muted'));for(const s of list)p.append(signalCard(s))}
const engineData=[['Multi-timeframe','1m · 3m · 5m · 15m · 1h'],['Teknike','EMA, RSI, MACD, ATR, VWAP'],['Qirinjtë','Engulfing, Doji, Pin Bar, Inside Bar'],['Smart Money','BOS, sweep, FVG — heuristika'],['Futures & order flow','Funding, OI, spread, delta, imbalance'],['Lajmet makro','Federal Reserve RSS, vetëm informim'],['On-chain / ML','Në plan, jo aktiv'],['Ekzekutimi & backtest','Në plan, jo aktiv']];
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
 else if(data.marketStatus!=='LIVE_DATA')notify('Të dhënat nuk janë ende të plota.');else if($('notice').textContent.startsWith('Burimi')||$('notice').textContent.startsWith('Të dhënat'))notify('');
 $('signal-count').textContent=data.signals.filter(s=>s.signal!=='WAIT').length;$('updated').textContent='Përditësuar: '+date(data.updatedAt);
 if($('market-rows')){$('market-rows').replaceChildren();for(const m of data.markets){const tr=el('tr');tr.append(el('td',m.symbol),el('td',fmt(m.price,8)),el('td',fmt(m.change,2)+'%',m.change>=0?'positive':'negative'),el('td',fmt(m.volume,0)));$('market-rows').append(tr)}
 if(!data.markets.length){const tr=el('tr'),td=el('td','Nuk ka të dhëna tregu.');td.colSpan=4;tr.append(td);$('market-rows').append(tr)}}
 putSignals('recent-signals',data.signals.slice(0,3));filter();
 $('news-list').replaceChildren();if(!data.news)$('news-list').append(el('p','News Analysis është në paketat PRO dhe ELITE.','muted'));
 else if(!data.news.items.length)$('news-list').append(el('p','Burimi i lajmeve nuk është i disponueshëm.','muted'));
 else for(const n of data.news.items){const x=el('article',undefined,'news-item'),a=el(n.link?'a':'span',n.title);if(n.link){a.href=n.link;a.target='_blank';a.rel='noopener noreferrer'}x.append(a,el('small',n.source+' · '+n.time));$('news-list').append(x)}
 if(data.settings&&!settingLoaded){for(const k of ['leverage','notional','dailyLossPct'])$('settings-form').elements[k].value=data.settings[k];settingLoaded=true}
 }catch(e){notify(e.message)}
}
function filter(){if(data)putSignals('all-signals',data.signals.filter(s=>$('filter').value==='ALL'||s.signal===$('filter').value))}
async function loadUsers(){const x=await api('/api/owner/users');$('user-rows').replaceChildren();for(const u of x.users){const tr=el('tr');tr.append(el('td',u.email),el('td',u.plan),el('td',date(u.expires)),el('td',u.active?'Aktiv':'Bllokuar'));const c=el('td'),b=el('button',u.active?'Blloko':'Aktivizo');b.onclick=async()=>{try{await api('/api/owner/user-status','POST',{email:u.email,active:!u.active});await loadUsers()}catch(e){notify(e.message)}};c.append(b);tr.append(c);$('user-rows').append(tr)}}
async function checkAccount(){try{const a=await api('/api/owner/account');$('account-status').textContent=a.status+(a.message?' · '+a.message:'');$('balance').textContent=a.balance==null?'—':fmt(a.balance,4)+' USDT';$('positions').replaceChildren(el('p',a.status));for(const p of a.positions||[])$('positions').append(el('div',p.symbol+' · '+p.side+' · '+p.amount+' · PNL '+p.unrealized));if(a.status==='CONNECTED_READ_ONLY'&&!a.positions.length)$('positions').append(el('p','Asnjë pozicion aktiv.'))}catch(e){notify(e.message)}}
async function start(){
 me=await api('/api/me');$('login').hidden=true;$('app').hidden=false;
 document.querySelectorAll('.owner').forEach(x=>{if(me.role!=='OWNER')x.remove()});
 $('identity').textContent=me.email+' · '+(me.role==='OWNER'?'OWNER':me.plan);renderPlans(me.plans);
 if(me.role==='OWNER')renderEngines();tab('overview');await refresh();timer=setInterval(refresh,30000);
}
$('login-form').onsubmit=async e=>{e.preventDefault();try{await api('/api/login','POST',Object.fromEntries(new FormData(e.target)));await start()}catch(err){$('login-error').textContent=err.message}};
$('logout').onclick=async()=>{try{await api('/api/logout','POST');clearInterval(timer);location.reload()}catch(e){notify(e.message)}};
document.querySelectorAll('nav button').forEach(x=>x.onclick=()=>tab(x.dataset.tab));document.querySelectorAll('[data-go]').forEach(x=>x.onclick=()=>tab(x.dataset.go));$('filter').onchange=filter;
$('settings-form').onsubmit=async e=>{e.preventDefault();try{await api('/api/owner/settings','POST',Object.fromEntries(new FormData(e.target)));notify('Konfigurimi u ruajt; ekzekutimi mbetet i bllokuar.')}catch(err){notify(err.message)}};
$('user-form').onsubmit=async e=>{e.preventDefault();try{await api('/api/owner/users','POST',Object.fromEntries(new FormData(e.target)));e.target.reset();await loadUsers();notify('Abonimi u krijua.')}catch(err){notify(err.message)}};
$('halt').onclick=async()=>{try{await api('/api/owner/halt','POST',{});notify('Bllokimi u ruajt. Ky version nuk ka urdhra aktivë.')}catch(e){notify(e.message)}};
$('check-account').onclick=checkAccount;start().catch(()=>{});
