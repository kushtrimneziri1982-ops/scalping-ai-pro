// Public USD-M catalog; no account, order, or collector state.
import {get} from './market.js';
export const SYMBOL_PATTERN=/^[A-Z0-9_]{2,34}$/;
export function parseCatalog(info){
 if(!Array.isArray(info?.symbols))throw Error('Katalogu Binance Futures mungon');
 const seen=new Set(),rows=[];
 for(const s of info.symbols){
  if(s.status!=='TRADING'||s.quoteAsset!=='USDT'||s.marginAsset!=='USDT'||!SYMBOL_PATTERN.test(s.symbol)||seen.has(s.symbol))continue;
  if(typeof s.contractType!=='string'||!s.contractType)continue;
  seen.add(s.symbol);rows.push({symbol:s.symbol,contractType:s.contractType,category:s.contractType==='TRADIFI_PERPETUAL'?'TRADIFI':s.underlyingType==='COIN'?'CRYPTO':'OTHER'});
 }
 if(!rows.length)throw Error('Katalogu Futures është bosh');
 return rows.sort((a,b)=>a.symbol.localeCompare(b.symbol));
}
export function createFuturesCatalog({fetcher=get,external=true,clock=Date.now}={}){
 let cached=null,pending=null;
 async function load(){
  if(!external)throw Error('Të dhënat e jashtme janë të çaktivizuara');
  if(cached&&clock()-cached.fetchedAt<300000)return cached;
  if(pending)return pending;
  pending=(async()=>{const rows=parseCatalog(await fetcher('/fapi/v1/exchangeInfo',{},0));return cached={source:'BINANCE_USDM_EXCHANGE_INFO',fetchedAt:clock(),symbols:rows}})();
  try{return await pending}finally{pending=null}
 }
 async function requireSymbol(symbol){
  if(!SYMBOL_PATTERN.test(symbol||''))throw Error('Çift i pavlefshëm');
  const cat=await load();if(!cat.symbols.some(s=>s.symbol===symbol))throw Error('Çifti nuk është në katalogun aktiv USD-M USDT');return cat;
 }
 return {load,requireSymbol};
}
