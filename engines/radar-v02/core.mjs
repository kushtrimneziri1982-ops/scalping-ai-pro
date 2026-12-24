// Port of the separately tested v0.2 paper protocol; thresholds unchanged.
export const WINDOWS=[5,15,30,60],WARMUP=180,MAX_AGE=5,GATE_SECONDS=90;
export const MARGIN=1000,LEVS=[1,3,5],TARGETS=[30,50],COSTS=[.001,.002],FEE=.0005;
export const WATCH=['AGTUSDT','RVNUSDT','RAVEUSDT','DIAUSDT','GPROUSDT','HOMEUSDT','KOMAUSDT','TOWNSUSDT'];
export class Tape{
 constructor(){this.reset();this.liq=0;this.liqSide='';this.liqTime=0;}
 reset(){this.bars=[];this.lastId=-1;this.last=0;this.start=0;this.liqTime=0;}
 trade(d){
  const i=Number(d.a),t=Math.floor(Number(d.T)/1000),p=Number(d.p),v=p*Number(d.q);
  if(!Number.isSafeInteger(i)||!Number.isFinite(t)||i<=this.lastId||t<this.last||!(p>0&&v>0)||!Number.isFinite(v)||typeof d.m!=='boolean')return false;
  if(this.lastId>=0&&(i!==this.lastId+1||t-this.last>30))this.reset();
  if(!this.bars.length)this.start=t;
  if(!this.bars.length||this.bars.at(-1).t<t)this.bars.push({t,price:p,vol:0,buy:0,high:p,low:p});
  const b=this.bars.at(-1);b.price=p;b.vol+=v;if(!d.m)b.buy+=v;b.high=Math.max(b.high,p);b.low=Math.min(b.low,p);this.last=t;this.lastId=i;
  while(this.bars.length&&(this.bars[0].t<t-600||this.bars.length>601))this.bars.shift();return true;
 }
 stats(t,w){
  if(!this.start||t-this.start<WARMUP||t-this.last>MAX_AGE||t<this.last)return null;
  let prev,volume=0,buy=0,baseline=0,price,peak=-Infinity,floor=Infinity;
  for(const b of this.bars){if(b.t>t)continue;if(b.t<=t-w)prev=b.price;
   if(b.t>t-w){volume+=b.vol;buy+=b.buy;price=b.price;}else if(b.t>t-w-120)baseline+=b.vol;
   if(b.t>t-180){peak=Math.max(peak,b.high);floor=Math.min(floor,b.low);}}
  if(!prev||!price||!(baseline>0&&volume>0&&floor>0))return null;
  return {w,price,change:price/prev-1,volume,volume_ratio:volume/w/(baseline/120),flow:(2*buy-volume)/volume,cvd_usdt:2*buy-volume,peak,floor,range:peak/floor-1,drawdown:price/peak-1,rebound:price/floor-1};
 }
}
export function radarSignals(s,liq=0,liqSide=''){
 const {w,change:ch,volume,volume_ratio:vr,flow:fl,range,drawdown,rebound}=s;
 const threshold={5:.005,15:.0075,30:.010,60:.015}[w];if(!threshold||volume<10000||vr<2)return [];
 const a=[];
 if(ch>=threshold&&fl>=.30)a.push(['EARLY_PUMP','LONG']);
 if(ch<=-threshold&&fl<=-.30)a.push(['EARLY_DROP','SHORT']);
 if(ch>=threshold&&fl>=.20&&rebound>=.025&&drawdown>-.006)a.push(['MOMENTUM','LONG']);
 if(range>=.04&&drawdown<=-.008&&ch<=-threshold&&fl<=-.20)a.push(['REVERSAL','SHORT']);
 if(range>=.04&&drawdown>-.008&&drawdown<=-.003&&fl<=-.10&&ch<0)a.push(['EXHAUSTION','WATCH']);
 if(liq>=10000&&Math.abs(ch)>=threshold&&((ch>0&&liqSide==='BUY'&&fl>=.20)||(ch<0&&liqSide==='SELL'&&fl<=-.20)))a.push(['LIQUIDATION_SNAPSHOT',ch>0?'LONG':'SHORT']);
 return a;
}
export function focusSymbols(tapes,candidates,t,max=24){
 const mandatory=[...new Set([...candidates,...WATCH.filter(s=>tapes.has(s))])].sort(),scores=[];
 for(const [s,x] of tapes){
  if(mandatory.includes(s)||!x.last||x.last>t||t-x.last>5||x.start>t-60)continue;
  const prev=x.bars.findLast(b=>b.t<=t-60);if(prev&&prev.price>0)scores.push([Math.abs(x.bars.at(-1).price/prev.price-1),s]);
 }
 scores.sort((a,b)=>b[0]-a[0]||a[1].localeCompare(b[1]));
 return [...mandatory.slice(0,max),...scores.slice(0,Math.max(0,max-mandatory.length)).map(x=>x[1])];
}
export const confirm=(s,d,t,r)=>d?.state==='ENTRY'&&d.side===s.side&&s.t<t&&t<=r&&r<=s.t+GATE_SECONDS&&r-t<=3;
export function makePosition(signal,q,trigger,now,leverage,target,slip){
 if(!q||q.t<=trigger||now<=trigger||now-trigger>10||q.t>now||now-q.t>MAX_AGE||!(q.bid>0&&q.ask>=q.bid)||(q.ask-q.bid)/q.bid>.003)return null;
 const notional=MARGIN*leverage;if(Math.min(q.bid*q.bidqty,q.ask*q.askqty)<notional)return null;
 const entry=signal.side==='LONG'?q.ask*(1+slip):q.bid*(1-slip);
 return {symbol:signal.symbol,side:signal.side,entry,qty:notional/entry,entryT:now,leverage,target,slip,fee:notional*FEE,peak:0,stop:-50,exitReason:null,exitTrigger:null};
}
export function mark(p,q){const price=p.side==='LONG'?q.bid*(1-p.slip):q.ask*(1+p.slip),net=p.qty*(price-p.entry)*(p.side==='LONG'?1:-1)-p.fee-p.qty*price*FEE;return {price,net};}
export function checkExit(p,q,t){
 const {price,net}=mark(p,q);
 if(!p.exitReason){p.peak=Math.max(p.peak,net);if(p.peak>=20)p.stop=Math.max(p.stop,p.peak*.5);
  const why=net>=p.target?'TP':net<=p.stop?(p.stop>0?'TRAIL':'SL'):t-p.entryT>=1800?'TIME':null;
  if(why){p.exitReason=why;p.exitTrigger=t;}}
 const size=p.side==='LONG'?q.bidqty:q.askqty;
 if(p.exitReason&&size>=p.qty)return {pnl:Number(net.toFixed(4)),price,reason:p.exitReason,triggerT:p.exitTrigger,exitT:t};
 return null;
}
const profileKey=(mode,l,tp,c)=>[mode,l,tp,c].join('|');
export class Gate{
 constructor(signal){this.signal=signal;this.confirmed=null;this.opposite=false;this.last=null;this.lanes={};this.closed=false;
  for(const mode of ['CONTROL','FILTER'])for(const l of LEVS)for(const tp of TARGETS)for(const c of COSTS)this.lanes[profileKey(mode,l,tp,c)]={mode,l,tp,c,status:'WAIT'};}
 step(t,r,sample,state){
  if(this.closed||t<=this.signal.t||t>r||r-t>3||this.last!==null&&t<=this.last)return;
  const valid=sample?.ok&&sample.bidqty>0&&sample.askqty>0&&sample.bid>0&&sample.ask>=sample.bid;
  const gap=this.last!==null&&t-this.last!==1||!valid;this.last=t;
  if(gap)for(const l of Object.values(this.lanes))if(l.status==='OPEN'){l.status='CENSORED';l.reason='MISSING_SECOND';}
  if(!valid)return;
  const q={t,bid:sample.bid,ask:sample.ask,bidqty:sample.bidqty,askqty:sample.askqty};
  if(this.confirmed===null&&confirm(this.signal,state,t,r))this.confirmed=r;
  else if(this.confirmed===null&&state?.state==='ENTRY'&&state.side!==this.signal.side)this.opposite=true;
  for(const l of Object.values(this.lanes)){
   if(l.status==='OPEN'){
    if(t*1000>=l.nextFunding||sample.nextFunding!==l.nextFunding){l.status='CENSORED';l.reason='FUNDING_BOUNDARY';continue;}
    if(t<=l.position.entryT)continue;const exit=checkExit(l.position,q,t);
    if(exit){l.status='CLOSED';l.exit=exit;}else if(l.position.exitTrigger&&t-l.position.exitTrigger>60||t-l.position.entryT>1860){l.status='CENSORED';l.reason='EXIT_SIZE';}
   }else if(l.status==='WAIT'){
    const trigger=l.mode==='CONTROL'?this.signal.t:this.confirmed;if(trigger===null)continue;
    const p=makePosition(this.signal,q,trigger,r,l.l,l.tp,l.c);
    if(p){l.status='OPEN';l.position=p;l.nextFunding=sample.nextFunding;}
   }
  }
 }
 expire(t,final=false){
  for(const l of Object.values(this.lanes)){
   if(l.status==='WAIT'){const trigger=l.mode==='CONTROL'?this.signal.t:this.confirmed;
    if(final)l.status='CENSORED_WINDOW';else if(trigger===null&&t>this.signal.t+GATE_SECONDS)l.status='NO_CONFIRM';else if(trigger!==null&&t>trigger+10)l.status='NO_FILL';}
   if(final&&l.status==='OPEN'){l.status='CENSORED';l.reason='SESSION_END';}
  }this.closed=!Object.values(this.lanes).some(l=>l.status==='WAIT'||l.status==='OPEN');return this.closed;
 }
}
export function summarize(gates){
 const counts={},profiles={},paired={};
 for(const g of gates)for(const [key,l] of Object.entries(g.lanes)){
  const label=l.mode+'|'+l.status;counts[label]=(counts[label]||0)+1;
  if(l.status==='CLOSED'){const p=profiles[key]??={closed:0,wins:0,net:0};p.closed++;p.wins+=l.exit.pnl>0?1:0;p.net+=l.exit.pnl;}
 }
 for(const g of gates)for(const l of Object.values(g.lanes))if(l.mode==='CONTROL'&&l.status==='CLOSED'){const b=g.lanes[profileKey('FILTER',l.l,l.tp,l.c)];if(b?.status==='CLOSED'){const key=[l.l,l.tp,l.c].join('|'),x=paired[key]??={closed:0,controlNet:0,filterNet:0};x.closed++;x.controlNet+=l.exit.pnl;x.filterNet+=b.exit.pnl;}}
 return {candidates:gates.length,confirmed:gates.filter(g=>g.confirmed!==null).length,opposite:gates.filter(g=>g.opposite).length,counts,profiles,paired};
}
