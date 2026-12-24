// Isolated dynamic adapter based on the original Early Detection feed.
const N=n=>Number(n);
const slot=t=>Math.floor(t/1000)*1000;
const fresh=(e,now,ms)=>Number.isFinite(e)&&e<=now+1000&&now-e<=ms;
function bookRows(rows){
  if(!Array.isArray(rows)||!rows.length)return null;
  const r=rows.map(x=>Array.isArray(x)?[N(x[0]),N(x[1])]:[NaN,NaN]);
  return r.every(([p,q])=>Number.isFinite(p)&&p>0&&Number.isFinite(q)&&q>0)?r:null;
}
export class Feed {
  constructor(clock=Date.now){
    this.clock=clock;this.sockets={public:false,market:false};
    this.connectedAt={public:Infinity,market:Infinity};
    this.data={};
  }
  setSymbols(symbols){
    for(const s of Object.keys(this.data))if(!symbols.includes(s))delete this.data[s];
    for(const s of symbols)if(!this.data[s])this.data[s]={buckets:new Map(),book:null,mark:null,lastId:-1};
  }
  setConnection(kind,on,now=this.clock()){
    this.sockets[kind]=on;this.connectedAt[kind]=on?now:Infinity;
    // Never bridge a disconnection with carried measurements.
    for(const x of Object.values(this.data)){
      // Preserve last aggregate ID for duplicate suppression after reconnect.
      x.buckets.clear();x.book=null;x.mark=null;
    }
  }
  ingest(kind,msg,now=this.clock()){
    const m=msg?.data||msg;const x=this.data[m?.s];
    if(!x||!this.sockets[kind]||!fresh(N(m.E),now,3000))return false;
    const t=slot(now);
    let b=x.buckets.get(t);
    if(!b){b={buy:0,sell:0,trades:0,ofi:0,book:null,mark:null};x.buckets.set(t,b);}
    if(kind==='public'&&m.e==='depthUpdate'){
      const bids=bookRows(m.b),asks=bookRows(m.a);
      if(!bids||!asks||bids.length<20||asks.length<20)return false;
      bids.sort((a,b)=>b[0]-a[0]);asks.sort((a,b)=>a[0]-b[0]);
      const [bid,bq]=bids[0],[ask,aq]=asks[0];
      if(ask<bid)return false;
      const id=N(m.u);
      if(!Number.isSafeInteger(id)||(x.book&&id<=x.book.id))return false;
      const total=r=>r.reduce((a,[p,q])=>a+p*q,0);
      const bs=total(bids),as=total(asks);
      if(!Number.isFinite(bs+as)||bs+as<=0)return false;
      const last=x.book;
      if(last&&last.id===N(m.pu)){
        b.ofi+=(bid>=last.bid?bq:0)-(bid<=last.bid?last.bq:0)-(ask<=last.ask?aq:0)+(ask>=last.ask?last.aq:0);
      }
      x.book=b.book={id,bid,ask,bq,aq,imb:(bs-as)/(bs+as),e:N(m.E),received:now};
      return true;
    }
    if(kind==='market'&&m.e==='aggTrade'){
      const id=N(m.a),p=N(m.p),q=N(m.q);
      if(!Number.isSafeInteger(id)||id<=x.lastId||!(p>0)||!(q>0)||!Number.isFinite(p*q)||typeof m.m!=='boolean')return false;
      if(x.lastId>=0&&id!==x.lastId+1)b.gap=true;
      x.lastId=id;b[m.m?'sell':'buy']+=p*q;b.trades++;return true;
    }
    if(kind==='market'&&m.e==='markPriceUpdate'){
      const mark=N(m.p),funding=N(m.r),nextFunding=N(m.T);
      if(!(mark>0)||!Number.isFinite(mark)||!Number.isFinite(funding)||!Number.isSafeInteger(nextFunding)||nextFunding<=now-3000)return false;
      if(x.mark&&N(m.E)<x.mark.e)return false;
      x.mark=b.mark={mark,funding,nextFunding,e:N(m.E),received:now};return true;
    }
    return false;
  }
  finalize(t){
    const out={t,samples:{}};
    for(const s of Object.keys(this.data)){
      const x=this.data[s],b=x.buckets.get(t);
      // A mark from the next second MUST NOT be used. Find newest earlier mark.
      let mark=null;
      for(const [k,v] of x.buckets) if(k<=t&&v.mark&&(!mark||v.mark.received>mark.received))mark=v.mark;
      const connected=['public','market'].every(k=>this.sockets[k]&&this.connectedAt[k]<=t);
      if(!connected)out.samples[s]={ok:false,reason:'SOCKET_OR_PARTIAL_SECOND'};
      else if(b?.gap)out.samples[s]={ok:false,reason:'AGG_TRADE_GAP'};
      else if(!b?.book||!fresh(b.book.e,t+1000,2500))out.samples[s]={ok:false,reason:'DEPTH_MISSING'};
      else if(!mark||!fresh(mark.e,t+1000,3000)||mark.received<t-2000)out.samples[s]={ok:false,reason:'MARK_HEARTBEAT_MISSING'};
      else{
        const r=v=>Number(v.toFixed(8));
        out.samples[s]={ok:true,bid:b.book.bid,ask:b.book.ask,bidqty:b.book.bq,askqty:b.book.aq,imb:r(b.book.imb),buy:r(b.buy),sell:r(b.sell),trades:b.trades,ofi:r(b.ofi),mark:mark.mark,funding:mark.funding,nextFunding:mark.nextFunding,depthAge:t+1000-b.book.received,markAge:t+1000-mark.received};
      }
      for(const k of x.buckets.keys()) if(k<t-3000)x.buckets.delete(k);
    }
    return out;
  }
}
