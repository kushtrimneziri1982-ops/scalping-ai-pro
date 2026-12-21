import test from 'node:test';
import assert from 'node:assert/strict';
import {refreshMarketCatalog,refreshPrices,priceSnapshot,QUOTE_FRESH_MS} from '../engines/market.js';
test('quotes update independently from the slow scan, never use stale analysis prices',async()=>{
 let now=Date.now(),price=46330;
 const api=async path=>{
  if(path==='/fapi/v1/exchangeInfo')return {symbols:[{symbol:'BTCUSDT',status:'TRADING',contractType:'PERPETUAL',quoteAsset:'USDT'}]};
  if(path==='/fapi/v1/ticker/24hr')return [{symbol:'BTCUSDT',lastPrice:'46300',priceChangePercent:'1',quoteVolume:'123456'}];
  if(path==='/fapi/v2/ticker/price')return [{symbol:'BTCUSDT',price:String(price),time:now}];
  throw Error('unexpected call');
 };
 await refreshMarketCatalog(api,()=>now);
 await refreshPrices(api,()=>now);
 assert.equal(priceSnapshot(now).markets[0].price,46330);
 assert.equal(priceSnapshot(now).status,'LIVE');
 now+=2000;price=46365;
 await refreshPrices(api,()=>now);
 assert.equal(priceSnapshot(now).markets[0].price,46365);
 await refreshMarketCatalog(api,()=>now); // slow metadata must not overwrite a new price
 assert.equal(priceSnapshot(now).markets[0].price,46365);
 assert.equal(priceSnapshot(now+QUOTE_FRESH_MS+1).markets[0].price,null);
 assert.equal(priceSnapshot(now+QUOTE_FRESH_MS+1).status,'STALE');
 await refreshPrices(async()=>{throw Error('Binance HTTP 451')},()=>now+2000);
 assert.equal(priceSnapshot(now+2000).status,'PARTIAL');
 assert.equal(priceSnapshot(now+QUOTE_FRESH_MS+1).markets[0].price,null);
 // A recently downloaded response with an old exchange timestamp is not live.
 await refreshPrices(api,()=>now+60000);
 assert.equal(priceSnapshot(now+60000).markets[0].price,null);
 assert.equal(priceSnapshot(now+60000).status,'STALE');
});
