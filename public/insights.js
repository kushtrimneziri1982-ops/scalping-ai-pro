// No external scripts. Canvas charts render only verified read-only API responses.
(()=>{
const get=id=>document.getElementById(id);
const colors={background:'#0b131e',grid:'#233345',labels:'#9aafc4',up:'#32d6b0',down:'#ff757d',zone:'#ffc56b',level:'#91b5ff'};
let chart=null,chartBusy=false,perfBusy=false,calBusy=false,selected=null,lastData=null,catalog=null,catalogBusy=null,targetSymbol=null;
const chartVisible=()=>get('charts')&&!get('charts').hidden&&!document.hidden;
const perfVisible=()=>get('performance')&&!get('performance').hidden&&!document.hidden;
const canvasSize=canvas=>{
 const rect=canvas.getBoundingClientRect(),w=Math.max(1,rect.width),h=Math.max(1,rect.height),d=Math.min(2,devicePixelRatio||1);
 canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);const ctx=canvas.getContext('2d');ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h);return {ctx,w,h};
};
const p=(v,n=2)=>fmt(v,n);
const px=v=>v==null||!Number.isFinite(Number(v))?'—':fmt(v,Math.min(12,Math.max(2,Math.ceil(-Math.log10(Math.max(Math.abs(v),1e-12)))+4)));
const copy=(id,node)=>get(id).replaceChildren(node);
const chip=(text,cls='muted')=>el('span',text,cls);
const displayTrend=t=>({UP:'Trend rritës',DOWN:'Trend rënës',RANGE:'Konsolidim',MIXED:'I paqartë'})[t]||'—';
const displayVol=v=>({HIGH:'I lartë',LOW:'I ulët',NORMAL:'Normal',UNKNOWN:'I panjohur'})[v]||'—';
function visibleCandles(){
 if(!chart)return [];
 const count=+get('chart-zoom').value,end=+get('chart-pan').value;
 return chart.candles.slice(Math.max(0,end-count),end);
}
function syncPan(toLatest=false){
 if(!chart)return;
 const count=Math.min(+get('chart-zoom').value,chart.candles.length),range=get('chart-pan');
 range.min=count;range.max=chart.candles.length;
 if(toLatest)range.value=range.max;else range.value=Math.max(count,Math.min(chart.candles.length,+range.value));
 range.disabled=count>=chart.candles.length;
}
function draw(){
 const canvas=get('candle-chart');if(!canvas||!chartVisible())return;
 const {ctx,w,h}=canvasSize(canvas);ctx.fillStyle=colors.background;ctx.fillRect(0,0,w,h);
 ctx.font='11px system-ui';ctx.textAlign='center';ctx.fillStyle=colors.labels;
 const candles=visibleCandles();if(!candles.length){ctx.fillText('Në pritje të qirinjve të verifikuar',w/2,h/2);return}
 const left=10,right=Math.max(left+40,w-Math.min(88,Math.max(66,w*.19))),top=14,bottom=h-66,volTop=bottom+9,volBottom=h-23,plotW=right-left,step=plotW/candles.length;
 const min=Math.min(...candles.map(c=>c.l)),max=Math.max(...candles.map(c=>c.h));
 const span=Math.max(max-min,max*.0001);
 const isLatest=+get('chart-pan').value===chart.candles.length;
 const signal=isLatest?chart.filter?.signal:null,zones=isLatest?(chart.technical?.zones||[]):[];
 const levels=signal?Object.entries(signal.levels):[];
 const displayed=levels.filter(([,v])=>v>=min-span&&v<=max+span);
 const low=Math.min(min,...displayed.map(([,v])=>v))-span*.06,high=Math.max(max,...displayed.map(([,v])=>v))+span*.06;
 const y=v=>top+(high-v)/(high-low)*(bottom-top),x=i=>left+(i+.5)*step;
 ctx.textAlign='left';
 for(let i=0;i<=4;i++){
  const v=high-i*(high-low)/4,yy=y(v);ctx.strokeStyle=colors.grid;ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();ctx.fillStyle=colors.labels;ctx.fillText(px(v),right+5,yy+4);
 }
 const maxVol=Math.max(...candles.map(c=>c.v),1);
 for(const [i,c] of candles.entries()){
  const xx=x(i),up=c.c>=c.o,col=up?colors.up:colors.down;ctx.strokeStyle=col;ctx.fillStyle=col;ctx.beginPath();ctx.moveTo(xx,y(c.h));ctx.lineTo(xx,y(c.l));ctx.stroke();
  const body=Math.max(1.2,step*.66);ctx.fillRect(xx-body/2,Math.min(y(c.o),y(c.c)),body,Math.max(1,Math.abs(y(c.o)-y(c.c))));
  ctx.globalAlpha=.55;const bh=c.v/maxVol*(volBottom-volTop);ctx.fillRect(xx-body/2,volBottom-bh,body,bh);ctx.globalAlpha=1;
 }
 const line=(price,color,dashes,label)=>{
  if(price<low||price>high)return;
  const yy=y(price);ctx.strokeStyle=color;ctx.setLineDash(dashes);ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();ctx.setLineDash([]);if(label){
   const width=ctx.measureText(label).width+6;ctx.fillStyle=colors.background;ctx.fillRect(left+2,yy-11,width,14);ctx.fillStyle=color;ctx.fillText(label,left+5,yy);
  }
 };
 for(const zone of zones){if(zone.low>high||zone.high<low)continue;ctx.fillStyle='rgba(255,197,107,.10)';ctx.fillRect(left,y(Math.min(zone.high,high)),plotW,Math.max(2,y(Math.max(zone.low,low))-y(Math.min(zone.high,high))));line(zone.price,colors.zone,[2,5],null)}
 for(const [name,value] of displayed)line(value,name==='sl'?colors.down:colors.level,[5,4],name==='entry'?'Entry':name.toUpperCase());
 ctx.fillStyle=colors.labels;ctx.textAlign='center';
 const indexes=[0,Math.floor((candles.length-1)/2),candles.length-1];for(const i of indexes){
  const ts=new Date(candles[i].t),label=chart.interval==='4h'||chart.interval==='1h'?ts.toLocaleDateString('sq-AL',{month:'2-digit',day:'2-digit'}):ts.toLocaleTimeString('sq-AL',{hour:'2-digit',minute:'2-digit'});
  ctx.fillText(label,Math.max(25,Math.min(right-22,x(i))),h-7);
 }
 const c=selected===null?candles.at(-1):candles[Math.max(0,Math.min(candles.length-1,selected))];if(selected!==null){
  const xx=x(Math.max(0,Math.min(candles.length-1,selected)));ctx.strokeStyle='#9aafc4';ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(xx,top);ctx.lineTo(xx,volBottom);ctx.stroke();ctx.setLineDash([]);
 }
 get('chart-detail').textContent=date(c.t)+' · O '+px(c.o)+' · H '+px(c.h)+' · L '+px(c.l)+' · C '+px(c.c)+' · Vol '+p(c.v,2);
}
function renderChart(result){
 const changed=!chart||chart.symbol!==result.symbol||chart.interval!==result.interval;const atLatest=!chart||+get('chart-pan').value===chart.candles.length;
 chart=result;if(changed)selected=null;syncPan(changed||atLatest);
 const a=result.technical,c=result.context,f=result.filter;
 get('chart-price').textContent=px(result.candles.at(-1).c)+' USDT';
 get('chart-time').textContent='Qiri i mbyllur · '+date(result.candles.at(-1).t)+' · Përditësuar '+date(result.fetchedAt);
 get('chart-status').textContent=a?'QIRINJ TË MBYLLUR':'HISTORI E KUFIZUAR';get('chart-status').className=a?'badge live':'badge warn';
 if(!a){for(const id of ['chart-regime','chart-zones','chart-filter'])copy(id,el('p','Më pak se 205 qirinj të verifikuar; indikatorët nuk llogariten.','muted'));copy('chart-flow',el('p',c.status+' · '+date(c.at),'muted'));draw();return;}
 copy('chart-regime',statsGrid([['Regjimi',displayTrend(a.trend)],['ADX',p(a.adx,1)],['Volatiliteti',displayVol(a.volatility)],['ATR %',p(a.atrPct,3)],['RSI',p(a.rsi,1)],['EMA 21',px(a.ema21)],['EMA 50',px(a.ema50)],['VWAP 48',px(a.vwap)],['Qiriu',a.pattern],['BOS / Sweep / FVG',[a.bos,a.sweep,a.fvg].map(x=>x>0?'↑':x<0?'↓':'—').join(' / ')]]));
 copy('chart-zones',a.zones.length?resultTable(['Lloji','Zona (USDT)','Prekje'],a.zones.map(z=>[z.kind==='HIGH'?'Kulme':'Fund',px(z.low)+' – '+px(z.high),String(z.touches)])):el('p','Nuk u gjetën grupe me ≥2 pivote të afërta.','muted'));
 get('chart-flow').replaceChildren(el('p',c.status+' · '+date(c.at),'muted'),statsGrid([['CVD 60m',p(c.cvd,3)],['Taker buy %',p(c.buyPct,2)],['Imbalance',p(c.imbalance,3)],['Spread %',p(c.spreadPct,4)],['Open Interest',p(c.oi,3)],['Ndryshim OI %',p(c.oiChangePct,4)],['Funding %',p(c.fundingPct,5)],['Korrelacion BTC/ETH',p(c.correlation,3)],['Mark Price',px(c.markPrice)],['Index Price',px(c.indexPrice)]]));
 const filterBox=get('chart-filter'),labels={NO_FRESH_SIGNAL:'Nuk ka sinjal aktual LONG/SHORT për çiftin.',INVALID_LEVELS:'Nivele të pavlefshme',INSUFFICIENT_DATA:'Të dhëna të pamjaftueshme',EXPERIMENTAL_MATCH:'Përputhje eksperimentale',FILTERED:'Nuk kalon filtrin shtesë'};
 filterBox.replaceChildren(el('strong',labels[f.status]||f.status,f.status==='EXPERIMENTAL_MATCH'?'live':'warn'));
 if(f.signal){
  filterBox.append(el('p',f.signal.symbol+' · '+f.signal.side+' · Score '+p(f.signal.score,0)+' · '+date(f.signal.time),'muted'));
  filterBox.append(statsGrid(Object.entries(f.signal.levels).map(([k,v])=>[k.toUpperCase(),px(v)])));
  const checks=el('div',undefined,'check-list');for(const ck of f.checks){const row=el('div',undefined,'check-row');row.append(chip(ck.pass===true?'✓':ck.pass===false?'×':'?',ck.pass===true?'live':ck.pass===false?'danger':'warn'),el('span',ck.label));checks.append(row)}filterBox.append(checks);
  filterBox.append(el('p','Vijat vizatohen në pamjen e fundit vetëm kur janë pranë shkallës së çmimit. Nivelet e plota janë më sipër.','muted'));
 }
 draw();
}
function clearChart(message){
 chart=null;selected=null;get('chart-price').textContent='—';get('chart-time').textContent=message;get('chart-status').textContent='PA TË DHËNA';get('chart-status').className='badge warn';
 for(const id of ['chart-regime','chart-zones','chart-flow','chart-filter'])copy(id,el('p','Nuk ka të dhëna të verifikuara.','muted'));
 get('chart-detail').textContent='—';draw();
}
function populateContracts(preferred){
 const dropdown=get('chart-symbol'),query=(get('chart-search').value||'').trim().toUpperCase();
 const list=(catalog?.symbols||[]).filter(x=>x.symbol.includes(query));
 const selected=preferred||dropdown.value;
 const options=list.map(x=>{const o=el('option',x.symbol+(x.category==='TRADIFI'?' · TradFi':''));o.value=x.symbol;return o});
 dropdown.replaceChildren(...options);dropdown.disabled=!options.length;
 if(list.some(x=>x.symbol===selected))dropdown.value=selected;
 else if(list.some(x=>x.symbol==='BTCUSDT'))dropdown.value='BTCUSDT';
 else dropdown.value=list[0]?.symbol||'';
 get('chart-catalog-status').textContent=(catalog?.symbols.length||0)+' kontrata aktive USD-M USDT · '+list.length+' rezultate · '+date(catalog?.fetchedAt);
}
function applyChartTarget(){
 if(!targetSymbol)return true;
 const symbol=targetSymbol;get('chart-search').value='';
 if(!catalog?.symbols?.some(s=>s.symbol===symbol)){
  populateContracts();get('chart-symbol').value='';
  clearChart(symbol+' nuk është në katalogun aktual. Mund të kërkosh manualisht.');
  return false;
 }
 populateContracts(symbol);targetSymbol=null;return true;
}
async function loadCatalog(){
 if(catalog&&Date.now()-catalog.fetchedAt<300000)return applyChartTarget();
 if(catalogBusy)return catalogBusy;
 catalogBusy=(async()=>{try{catalog=await api('/api/owner/futures-catalog','GET',undefined,16000);if(!Array.isArray(catalog.symbols))throw Error('Katalogu nuk u verifikua');if(targetSymbol)return applyChartTarget();populateContracts();return true;}catch(e){catalog=null;get('chart-symbol').disabled=true;get('chart-catalog-status').textContent=e.message;clearChart(e.message);return false;}finally{catalogBusy=null;}})();
 return catalogBusy;
}
async function loadChart(){
 if(!chartVisible()||chartBusy||!me||me.role!=='OWNER')return;
 if(!await loadCatalog()||!get('chart-symbol').value||chartBusy)return;
 const symbol=get('chart-symbol').value,interval=get('chart-interval').value;
 chartBusy=true;get('chart-refresh').disabled=true;get('chart-status').textContent='Duke ngarkuar…';
 try{
  const x=await api('/api/owner/insights?'+new URLSearchParams({symbol,interval}),'GET',undefined,16000);
  if(!targetSymbol&&get('chart-symbol').value===symbol&&get('chart-interval').value===interval&&x.symbol===symbol)renderChart(x);
 }catch(e){if(!targetSymbol&&get('chart-symbol').value===symbol&&get('chart-interval').value===interval){clearChart(e.message);if(/5 sekonda|grafik tjetër/i.test(e.message))setTimeout(loadChart,5100);}}
 finally{chartBusy=false;get('chart-refresh').disabled=false;if(targetSymbol||get('chart-symbol').value!==symbol||get('chart-interval').value!==interval)setTimeout(loadChart,5100)}
}
function stats(m){return statsGrid([['Sinjale',String(m.total)],['Mbyllur',String(m.closed)],['PENDING',String(m.pending)],['Përjashtuar',String(m.excluded)],['Fitore %',p(m.winRate,1)],['PNL neto USDT',p(m.net,4)],['Profit factor',p(m.profitFactor,2)],['PNL mesatar',p(m.avgNet,4)]])}
function drawCurve(){
 if(!lastData?.curve?.length||!perfVisible())return;
 const {ctx,w,h}=canvasSize(get('performance-curve')),points=[{net:0},...lastData.curve],min=Math.min(0,...points.map(x=>x.net)),max=Math.max(0,...points.map(x=>x.net)),range=Math.max(.001,max-min);
 const left=12,right=w-64,top=16,bottom=h-25,y=v=>top+(max-v+.05*range)/(1.1*range)*(bottom-top),x=i=>left+i/Math.max(1,points.length-1)*(right-left);
 ctx.fillStyle=colors.background;ctx.fillRect(0,0,w,h);ctx.font='11px system-ui';ctx.strokeStyle=colors.grid;
 for(const v of [max,0,min].filter((v,i,a)=>a.indexOf(v)===i)){const yy=y(v);ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();ctx.fillStyle=colors.labels;ctx.fillText(p(v,3),right+5,yy+4)}
 ctx.strokeStyle=points.at(-1).net<0?colors.down:colors.up;ctx.lineWidth=2;ctx.beginPath();points.forEach((v,i)=>i?ctx.lineTo(x(i),y(v.net)):ctx.moveTo(x(i),y(v.net)));ctx.stroke();
 ctx.fillStyle=colors.labels;ctx.fillText('0',left,h-7);ctx.textAlign='right';ctx.fillText(lastData.curve.length+' raste',right,h-7);
}
async function loadPerformance(){
 if(!perfVisible()||perfBusy)return;perfBusy=true;get('performance-refresh').disabled=true;
 try{
  const r=await api('/api/owner/performance','GET',undefined,8000);lastData=r;
  get('performance-stats').replaceChildren(stats(r.overall));
  if(r.sampleInsufficient)get('performance-stats').append(el('p','Mostër e pamjaftueshme: më pak se 50 rezultate të mbyllura.','warn'));
  copy('performance-groups',resultTable(['Grupi','Mbyllur','Fitore %','PNL (USDT)','PF'],r.groups.map(g=>[g.label,String(g.closed),p(g.winRate,1),p(g.net,4),p(g.profitFactor,2)])));
  get('performance-curve-box').hidden=!r.curve.length;drawCurve();
 }catch(e){lastData=null;copy('performance-stats',el('p',e.message,'warn'));get('performance-groups').replaceChildren();get('performance-curve-box').hidden=true}
 finally{perfBusy=false;get('performance-refresh').disabled=false}
}
async function loadCalendar(){
 if(!perfVisible()||calBusy)return;calBusy=true;get('calendar-refresh').disabled=true;
 try{
  const r=await api('/api/owner/calendar','GET',undefined,17000);
  get('calendar-status').textContent='Burimi BLS: '+r.status+' · Verifikuar: '+date(r.fetchedAt);
  get('calendar-alerts').replaceChildren(...r.alerts.map(e=>el('p','Kujdes: '+e.kind+' është planifikuar në '+date(e.at)+' (brenda 60 minutash).','notice')));
  copy('calendar-bls',r.events.length?resultTable(['Ngjarja','Koha lokale'],r.events.map(e=>[e.title,date(e.at)])):el('p',r.status==='AVAILABLE'?'Nuk ka publikime të mbuluara në 90 ditët e ardhshme.':'Orari BLS nuk u verifikua; shiko burimin zyrtar.','muted'));
  copy('calendar-fed',r.fed.length?resultTable(['Data','Ngjarja'],r.fed.map(e=>[e.date,e.title+' · orientuese'])):el('p','Nuk ka data në referencën e ruajtur për këtë periudhë.','muted'));
 }catch(e){get('calendar-status').textContent=e.message;for(const id of ['calendar-alerts','calendar-bls','calendar-fed'])get(id).replaceChildren()}
 finally{calBusy=false;get('calendar-refresh').disabled=false}
}
if(get('candle-chart')){
 const canvas=get('candle-chart');
 for(const id of ['chart-symbol','chart-interval'])get(id).onchange=()=>{targetSymbol=null;clearChart('Duke pritur grafik të ri…');loadChart()};
 get('chart-refresh').onclick=loadChart;
 if(get('chart-quick'))get('chart-quick').onclick=()=>{const symbol=get('chart-symbol').value;if(symbol&&!targetSymbol)window.openQuickAnalysis?.(symbol);};
 get('chart-search').oninput=()=>{targetSymbol=null;if(catalog){const previous=get('chart-symbol').value;populateContracts();if(previous!==get('chart-symbol').value){clearChart('Zgjidh çiftin dhe kliko Rifresko.');}}};
 get('chart-zoom').onchange=()=>{syncPan(true);selected=null;draw()};
 get('chart-pan').oninput=()=>{selected=null;draw()};
 canvas.addEventListener('pointermove',e=>{if(!chart||e.pointerType==='touch')return;const w=canvas.getBoundingClientRect().width,right=w-Math.min(88,Math.max(66,w*.19));selected=Math.floor((e.clientX-canvas.getBoundingClientRect().left-10)/(right-10)*visibleCandles().length);draw()});
 canvas.addEventListener('pointerdown',e=>{if(!chart)return;const w=canvas.getBoundingClientRect().width,right=w-Math.min(88,Math.max(66,w*.19));selected=Math.floor((e.clientX-canvas.getBoundingClientRect().left-10)/(right-10)*visibleCandles().length);draw()});
 canvas.addEventListener('pointerleave',()=>{selected=null;draw()});
 canvas.addEventListener('keydown',e=>{if(!chart||!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();selected=Math.max(0,Math.min(visibleCandles().length-1,(selected??visibleCandles().length-1)+(e.key==='ArrowLeft'?-1:1)));draw()});
 get('performance-refresh').onclick=loadPerformance;get('calendar-refresh').onclick=loadCalendar;
 if('ResizeObserver'in window){const r=new ResizeObserver(()=>{draw();drawCurve()});r.observe(canvas);r.observe(get('performance-curve'))}
 window.openFuturesChart=symbol=>{if(me?.role!=='OWNER'||!/^[A-Z0-9_]{2,34}$/.test(symbol||''))return;targetSymbol=symbol;get('chart-search').value='';clearChart('Duke ngarkuar '+symbol+'…');tab('charts');};
 window.loadInsightsTab=id=>{if(id==='charts'){draw();loadChart()}else if(id==='performance'){drawCurve();loadPerformance();loadCalendar()}};
 setInterval(()=>{if(chartVisible())loadChart();if(perfVisible()){loadPerformance();loadCalendar()}},60000);
}
})();
