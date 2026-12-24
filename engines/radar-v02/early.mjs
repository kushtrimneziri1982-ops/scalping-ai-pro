// Original Early Detection detector, copied without changing its rule.
export const RULE = Object.freeze({lookback:30, priorMove:0.0006, turn:0.0001, chase:0.0008, flow:0.15, imbalance:0.20, spread:0.0005});
const round = x => Number(x.toFixed(8));
export function validSample(s) {
  return s && s.ok === true && ['bid','ask','imb','buy','sell','ofi','mark','funding','nextFunding'].every(k => Number.isFinite(s[k])) &&
    s.bid>0 && s.ask>=s.bid && s.mark>0 && Math.abs(s.imb)<=1 &&
    s.buy>=0 && s.sell>=0 && s.nextFunding>0;
}
const mid = s => (s.bid+s.ask)/2;
export function detect(w) {
  if(w.length<31) return {state:'WARMUP'};
  const a=w[0], b=w[25], c=w[30], recent=w.slice(26);
  const prior=mid(b)/mid(a)-1;
  const side=prior<0?1:-1;
  const turn=side*(mid(c)/mid(b)-1);
  const sum=k=>recent.reduce((v,s)=>v+s[k],0);
  const volume=sum('buy')+sum('sell');
  const delta=volume ? side*(sum('buy')-sum('sell'))/volume : 0;
  const spread=(c.ask-c.bid)/mid(c);
  const d={side:side===1?'LONG':'SHORT',prior:round(prior),turn:round(turn),delta:round(delta),imb:round(c.imb),spread:round(spread)};
  if(Math.abs(prior)<RULE.priorMove) return {...d,state:'WAIT'};
  if(turn>RULE.chase || spread>RULE.spread) return {...d,state:'INVALID'};
  if(turn>=0 && volume>0 && delta>=RULE.flow && side*c.imb>=RULE.imbalance && side*sum('ofi')>0)
    return {...d,state:turn>=RULE.turn?'ENTRY':'READY'};
  return {...d,state:'PREPARE'};
}
