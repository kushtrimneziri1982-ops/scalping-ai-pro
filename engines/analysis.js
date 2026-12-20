export const FRAMES = ['1m','3m','5m','15m','1h'];
const mean = a => a.reduce((s,x)=>s+x,0)/a.length;
const clip = (x,a,b)=>Math.max(a,Math.min(b,x));
export function normalize(rows, now=Date.now()){
 return rows.filter(r=>Array.isArray(r)&&r.length>=11&&Number(r[6])<now).map(r=>({t:+r[6],o:+r[1],h:+r[2],l:+r[3],c:+r[4],v:+r[5],buy:+r[9]})).filter(x=>Object.values(x).every(Number.isFinite)&&x.h>=Math.max(x.o,x.c)&&x.l<=Math.min(x.o,x.c)&&x.l>0&&x.v>=0&&x.buy>=0&&x.buy<=x.v).sort((a,b)=>a.t-b.t);
}
export function ema(a,n){let x=mean(a.slice(0,n));for(const v of a.slice(n))x+=(v-x)*2/(n+1);return x}
export function rsi(a,n=14){let g=0,l=0;for(let i=1;i<=n;i++){const d=a[i]-a[i-1];g+=Math.max(d,0)/n;l+=Math.max(-d,0)/n}for(let i=n+1;i<a.length;i++){const d=a[i]-a[i-1];g=(g*(n-1)+Math.max(d,0))/n;l=(l*(n-1)+Math.max(-d,0))/n}return l===0?g===0?50:100:100-100/(1+g/l)}
export function frame(a){
 if(a.length<205)return null;
 const c=a.at(-1),p=a.at(-2),v=a.map(x=>x.c),e9=ema(v,9),e21=ema(v,21),e50=ema(v,50),e200=ema(v,200);
 const macdSeries=[];for(let i=26;i<=v.length;i++)macdSeries.push(ema(v.slice(0,i),12)-ema(v.slice(0,i),26));
 const macd=macdSeries.at(-1)-ema(macdSeries,9),r=rsi(v),atr=mean(a.slice(-14).map((x,i)=>Math.max(x.h-x.l,Math.abs(x.h-a[a.length-15+i].c),Math.abs(x.l-a[a.length-15+i].c))));
 const past=a.slice(-21,-1),hi=Math.max(...past.map(x=>x.h)),lo=Math.min(...past.map(x=>x.l));
 const volumeRatio=mean(past.map(x=>x.v))>0?c.v/mean(past.map(x=>x.v)):null;
 const window=a.slice(-48),vol=window.reduce((s,x)=>s+x.v,0),vwap=vol?window.reduce((s,x)=>s+(x.h+x.l+x.c)/3*x.v,0)/vol:null;
 const delta=vol?window.reduce((s,x)=>s+2*x.buy-x.v,0)/vol:null;
 const body=Math.abs(c.c-c.o),range=c.h-c.l,upper=c.h-Math.max(c.c,c.o),lower=Math.min(c.c,c.o)-c.l;
 let pattern='Asnjë',patternDirection=0;
 if(c.c>c.o&&p.c<p.o&&c.c>=p.o&&c.o<=p.c){pattern='Bullish engulfing';patternDirection=1}
 else if(c.c<c.o&&p.c>p.o&&c.o>=p.c&&c.c<=p.o){pattern='Bearish engulfing';patternDirection=-1}
 else if(range>0&&body/range<=.1)pattern='Doji';
 else if(range>0&&lower>2*body&&upper<range*.25){pattern='Hammer / pin bar';patternDirection=1}
 else if(range>0&&upper>2*body&&lower<range*.25){pattern='Shooting star / pin bar';patternDirection=-1}
 else if(c.h<=p.h&&c.l>=p.l)pattern='Inside bar';
 const bos=c.c>hi?1:c.c<lo?-1:0,sweep=c.l<lo&&c.c>lo?1:c.h>hi&&c.c<hi?-1:0;
 const third=a.at(-3),fvg=c.l>third.h?1:c.h<third.l?-1:0;
 const structure=clip(bos+sweep+fvg,-1,1);
 const technical=mean([Math.sign(e9-e21),Math.sign(e21-e50),Math.sign(c.c-e200),Math.sign(macd),r>55?1:r<45?-1:0,vwap===null?0:Math.sign(c.c-vwap)]);
 return {price:c.c,t:c.t,e9,e21,e50,e200,rsi:r,macd,atr,volumeRatio,vwap,delta,high:hi,low:lo,technical,structure,pattern,patternDirection,bos,sweep,fvg,regime:Math.abs(e21-e50)>atr?'Trend':'Range / i paqartë'};
}
export function analyze({symbol,frames,depth,mark,oi,price,now=Date.now()}){
 const out=Object.fromEntries(FRAMES.map(t=>[t,frame(frames[t]||[])]));
 const ms={'1m':60000,'3m':180000,'5m':300000,'15m':900000,'1h':3600000};
 const missing=FRAMES.filter(t=>!out[t]||now-out[t].t>2*ms[t]);
 if(missing.length||!Number.isFinite(price)||price<=0)return {symbol,signal:'WAIT',score:0,reason:'Qirinj aktualë të pamjaftueshëm: '+missing.join(', '),time:now,levels:null,frames:out};
 const f=out['5m'],trend=mean(FRAMES.map(t=>out[t].technical));
 const bid=depth?.bids?.[0]?.[0],ask=depth?.asks?.[0]?.[0];
 const spread=Number(bid)>0&&Number(ask)>=Number(bid)?(ask-bid)/price:null;
 const volume=arr=>arr?.reduce((s,x)=>s+Number(x[0])*Number(x[1]),0);
 const b=volume(depth?.bids),a=volume(depth?.asks);
 const imbalance=Number.isFinite(b+a)&&b+a>0?(b-a)/(b+a):null;
 const funding=Number(mark?.lastFundingRate),openInterest=Number(oi?.openInterest);
 const markPrice=Number(mark?.markPrice);
 const structure=mean([out['3m'].structure,f.structure,out['15m'].structure]);
 const flow=f.delta===null||imbalance===null?null:(f.delta+imbalance)/2;
 const score=Math.round(100*clip(.40*trend+.25*structure+.15*f.patternDirection+.20*(flow??0),-1,1));
 const direction=score>0?'LONG':'SHORT';
 let reason='Konfirmimi i pamjaftueshëm';let signal='WAIT';
 if(spread===null||spread>.002)reason='Spread i panjohur ose i lartë';
 else if(flow===null||!Number.isFinite(funding)||!Number.isFinite(openInterest)||openInterest<=0||!Number.isFinite(markPrice)||markPrice<=0)reason='Të dhënat Futures/Order Flow mungojnë';
 else if(Math.abs(price-f.price)>2*f.atr)reason='Çmimi është larg qiriut të konfirmuar';
 else if(Math.abs(score)>=65&&f.atr>0&&Math.sign(out['1h'].technical)===Math.sign(score)&&Math.sign(out['5m'].technical)===Math.sign(score)){signal=direction;reason='Trend, strukturë, qirinj dhe order flow në përputhje'}
 const d=1.5*f.atr,sign=signal==='LONG'?1:-1;
 const levels=signal==='WAIT'||price-3*d<=0?null:{entry:price,sl:price-sign*d,tp1:price+sign*d,tp2:price+sign*2*d,tp3:price+sign*3*d};
 if(!levels&&signal!=='WAIT'){signal='WAIT';reason='Nivele jo të vlefshme'}
 return {symbol,signal,score,reason,time:now,price,levels,frames:out,futures:{funding:Number.isFinite(funding)?funding:null,openInterest:Number.isFinite(openInterest)?openInterest:null,markPrice:Number.isFinite(markPrice)?markPrice:null,spread,imbalance,delta:f.delta}};
}
