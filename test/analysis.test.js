import test from 'node:test';
import assert from 'node:assert/strict';
import {FRAMES,normalize,rsi,frame,analyze} from '../engines/analysis.js';
const now=Date.now();
function candles(period,drift=.25){
 return Array.from({length:220},(_,i)=>{const c=100+i*drift;return {t:now-(220-i)*period+period-2,o:c-.1,h:c+.2,l:c-.2,c,v:100,buy:75}});
}
const ms={'1m':60000,'3m':180000,'5m':300000,'15m':900000,'1h':3600000};
test('only closed valid candles; excludes future and malformed',()=>{
 const row=[0,'10','12','9','11','100',now-1,'0','0','60','0'];
 assert.equal(normalize([row,[...row.slice(0,6),now+1,...row.slice(7)],['x']],now).length,1);
});
test('flat RSI and indicator values',()=>{assert.equal(rsi(Array(40).fill(1)),50);const f=frame(candles(60000));assert.ok(f.e9>f.e21);assert.ok(f.atr>0)});
test('missing or stale data prevents directional signal',()=>{
 assert.equal(analyze({symbol:'BTCUSDT',frames:{},price:100,now}).signal,'WAIT');
 const frames=Object.fromEntries(FRAMES.map(t=>[t,candles(ms[t])]));
 assert.equal(analyze({symbol:'BTCUSDT',frames,price:155,now}).signal,'WAIT');
 assert.equal(analyze({symbol:'BTCUSDT',frames,price:155,depth:{bids:[[154,1]],asks:[[156,1]]},mark:{lastFundingRate:0.0001,markPrice:155},oi:{openInterest:200},now}).signal,'WAIT');
});
