import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Tape,radarSignals,Gate,confirm,focusSymbols,checkExit,makePosition,mark,summarize} from '../engines/radar-v02/core.mjs';
import {detect} from '../engines/radar-v02/early.mjs';
import {Feed} from '../engines/radar-v02/feed.mjs';
import {createRadarV02} from '../engines/radar-v02/controller.mjs';
import {parseCatalog,createFuturesCatalog} from '../engines/futures-catalog.js';
import {createInsights} from '../engines/insights.js';
const c=(symbol,contractType='PERPETUAL',status='TRADING',quoteAsset='USDT')=>({symbol,contractType,status,quoteAsset,marginAsset:'USDT',underlyingType:'COIN'});
const raw={symbols:[c('BTCUSDT'),c('AGTUSDT'),c('GPROUSDT','TRADIFI_PERPETUAL'),c('ETHUSDT_261225','CURRENT_QUARTER'),c('NOUSDT','PERPETUAL','BREAK'),c('BTCUSDC','PERPETUAL','TRADING','USDC')]};
test('catalog uses current USDT-margin exchange roster, including altcoin, TradFi and dated chart contracts',async()=>{
 const cat=parseCatalog(raw);assert.deepEqual(cat.map(x=>x.symbol),['AGTUSDT','BTCUSDT','ETHUSDT_261225','GPROUSDT']);assert.equal(cat.at(-1).category,'TRADIFI');
 let calls=0;const service=createFuturesCatalog({fetcher:async p=>{assert.equal(p,'/fapi/v1/exchangeInfo');calls++;return raw}});
 await service.requireSymbol('AGTUSDT');await service.requireSymbol('GPROUSDT');await assert.rejects(service.requireSymbol('NOUSDT'));assert.equal(calls,1);
 await assert.rejects(service.requireSymbol('https://evil.test'));
});
test('new coin chart accepts short contiguous verified history without fabricated indicators',async()=>{
 let calls=0;const now=Date.UTC(2026,11,24,9),step=60000;
 const service=createInsights({clock:()=>now,fetcher:async(url,p)=>{if(url==='/fapi/v1/exchangeInfo')return raw;calls++;assert.equal(p.symbol,'AGTUSDT');return Array.from({length:10},(_,i)=>[now-(10-i)*step,'.0007359','.00085','.00070','.00078','10',now-(9-i)*step-1,'0',10,'5','0','0'])}});
 const view=await service.chart('AGTUSDT','1m');assert.equal(view.candles.length,10);assert.equal(view.technical,null);assert.equal(view.historyStatus,'LIMITED_HISTORY');await assert.rejects(service.chart('MISSINGUSDT','1m'));assert.equal(calls,1);
});
test('tape protocol matches Radar windows, rejects a missing sequence and detects a short drop',()=>{
 const tape=new Tape();for(let i=0;i<200;i++)tape.trade({a:i,T:(1000+i)*1000,p:i<185?100:98,q:i<185?10:30,m:i>=185});
 const row=tape.stats(1199,15);assert.ok(Math.abs(row.change+.02)<1e-9);assert.equal(row.flow,-1);assert.ok(radarSignals(row).some(x=>x[0]==='EARLY_DROP'&&x[1]==='SHORT'));
 tape.trade({a:201,T:1200000,p:98,q:10,m:true});assert.equal(tape.stats(1200,15),null);
});
test('same-direction Early ENTRY only; later actual quote, size, cost and gap guard',()=>{
 const signal={symbol:'AGTUSDT',side:'SHORT',t:100},state={state:'ENTRY',side:'SHORT'},s={ok:true,bid:100,ask:100.01,bidqty:1000,askqty:1000,nextFunding:999999999999};
 assert.equal(confirm(signal,{...state,side:'LONG'},101,102),false);assert.equal(confirm(signal,state,100,101),false);assert.equal(confirm(signal,state,101,102),true);
 assert.equal(detect([]).state,'WARMUP');
 const g=new Gate(signal);g.step(101,102,s,state);
 assert.equal(g.confirmed,102);assert.ok(Object.values(g.lanes).some(x=>x.mode==='CONTROL'&&x.status==='OPEN'));assert.ok(!Object.values(g.lanes).some(x=>x.mode==='FILTER'&&x.status==='OPEN'));
 g.step(102,103,s,state);assert.ok(!Object.values(g.lanes).some(x=>x.mode==='FILTER'&&x.status==='OPEN'));
 g.step(103,104,s,state);assert.ok(Object.values(g.lanes).some(x=>x.mode==='FILTER'&&x.status==='OPEN'));
 g.step(105,106,s,state);assert.equal(summarize([g]).counts['FILTER|CENSORED'],12);
 const p=makePosition(signal,{...s,t:101,bidqty:.001},100,101,3,30,.001);assert.equal(p,null);
 const p2={symbol:'A',side:'SHORT',entry:100,qty:40,slip:0,fee:2,peak:0,stop:-50,target:30,entryT:100};
 const q={t:103,bid:99.197,ask:100-32.05/40,bidqty:1000,askqty:1000};
 assert.ok(Math.abs(mark(p2,q).net-28.066025)<1e-6);assert.equal(checkExit(p2,q,103),null);
});
test('dynamic focus is bounded and retains active/watch candidates',()=>{
 const m=new Map(['AGTUSDT','HOMEUSDT',...Array.from({length:60},(_,i)=>'COIN'+i+'USDT')].map((s,i)=>[s,{last:200,start:100,bars:[{t:100,price:1},{t:140,price:1},{t:200,price:1+i/100}]}]));
 const f=focusSymbols(m,['COIN0USDT'],200);assert.equal(f.length,24);assert.ok(f.includes('AGTUSDT')&&f.includes('HOMEUSDT')&&f.includes('COIN0USDT'));
});
test('controller opt-in, duration bounded, perpetual only, isolated worker env and stop',async()=>{
 let called=0;const w=new EventEmitter();w.postMessage=m=>{assert.deepEqual(m,{type:'stop'});w.emit('message',{type:'final',data:{status:'STOPPED',execution:false}});w.emit('message',{type:'report',data:{status:'STOPPED',execution:false,cohorts:[]}});w.emit('exit',0);};
 const ctrl=createRadarV02({catalog:{load:async()=>({symbols:parseCatalog(raw)})},workerFactory:(_url,opts)=>{called++;assert.ok(Object.keys(opts.env).every(k=>/^(?:HTTPS?_PROXY|ALL_PROXY|NO_PROXY|WSS?_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|NODE_USE_ENV_PROXY)$/i.test(k)));assert.equal(opts.env.BINANCE_API_KEY,undefined);assert.equal(opts.env.OWNER_PASSWORD,undefined);assert.equal(opts.workerData.symbols.length,3);return w}});
 assert.equal(ctrl.view().status,'OFF');assert.equal(called,0);await assert.rejects(ctrl.start(999));
 await ctrl.start(300);assert.equal(called,1);await assert.rejects(ctrl.start(300));ctrl.stop();assert.equal(ctrl.view().status,'STOPPED');assert.deepEqual(ctrl.report().cohorts,[]);
 await assert.rejects(createRadarV02({external:false}).start(300));
});

test('paired comparison counts only identical closed profiles',()=>{const g=new Gate({symbol:'AGTUSDT',side:'SHORT',t:100});g.lanes['CONTROL|1|30|0.001']={mode:'CONTROL',l:1,tp:30,c:.001,status:'CLOSED',exit:{pnl:-50}};g.lanes['FILTER|1|30|0.001']={mode:'FILTER',l:1,tp:30,c:.001,status:'CLOSED',exit:{pnl:30}};assert.deepEqual(summarize([g]).paired['1|30|0.001'],{closed:1,controlNet:-50,filterNet:30});});
