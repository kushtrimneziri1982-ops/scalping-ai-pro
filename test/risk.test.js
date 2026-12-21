import test from 'node:test';
import assert from 'node:assert/strict';
import {RISK_DEFAULTS,validateSettings,validatePreviewInput,portfolioRisk,calculatePreview} from '../engines/risk.js';
const now=Date.UTC(2026,11,20,12);
const settings={...RISK_DEFAULTS,notional:100};
const fixture=()=>({
 input:{symbol:'TESTUSDT',side:'LONG',stopLoss:99,takeProfit:105},
 settings:{...settings},
 contract:{symbol:'TESTUSDT',status:'TRADING',contractType:'PERPETUAL',quoteAsset:'USDT',orderTypes:['MARKET'],filters:[
 {filterType:'LOT_SIZE',minQty:'0.01',maxQty:'1000',stepSize:'0.01'},
 {filterType:'MARKET_LOT_SIZE',minQty:'0.01',maxQty:'1000',stepSize:'0.01'},
 {filterType:'PRICE_FILTER',minPrice:'0.01',maxPrice:'100000',tickSize:'0.01'},
 {filterType:'MIN_NOTIONAL',notional:'5'}
 ]},
 book:{symbol:'TESTUSDT',bidPrice:'99.99',askPrice:'100.01',bidQty:'20',askQty:'20',time:now-1000},
 mark:{symbol:'TESTUSDT',markPrice:'100',time:now-1000},
 fee:{takerCommissionRate:'0.0005'},brackets:{symbol:'TESTUSDT',brackets:[{notionalFloor:0,notionalCap:10000,initialLeverage:10}]},
 openOrders:[],algoOrders:[],risk:{remaining:20,tradeLimit:5,available:1000,activePositions:0,updatedAt:now,complete:true},now
});
test('default settings preserve 10 USDT notional x1 and 10% daily loss',()=>{
 assert.equal(RISK_DEFAULTS.notional,10);assert.equal(RISK_DEFAULTS.leverage,1);assert.equal(RISK_DEFAULTS.dailyLossPct,10);
 assert.throws(()=>validateSettings({...settings,leverage:20}));assert.throws(()=>validateSettings({...settings,maxTradeLossPct:3}));
 assert.throws(()=>validatePreviewInput({symbol:'../foo',side:'LONG',stopLoss:99,takeProfit:105}));
});
test('portfolio loss includes commission, funding and negative unrealized; deposits not PNL',()=>{
 const a={assets:[{asset:'USDT',walletBalance:'103',availableBalance:'101',unrealizedProfit:'-1'}],positions:[{positionAmt:'0'}]};
 const row=(type,income)=>({asset:'USDT',incomeType:type,income:String(income),time:now-5000});
 const r=portfolioRisk(a,[row('TRANSFER',5),row('REALIZED_PNL',-1),row('COMMISSION',-.5),row('FUNDING_FEE',-.5)],now,settings);
 assert.equal(r.estimatedStartWallet,100);assert.equal(r.dailyNetPnl,-2);assert.equal(r.estimatedDailyLoss,3);assert.equal(r.remaining,7);assert.equal(r.activePositions,0);
});
test('incomplete and non-USDT histories fail closed',()=>{
 const a={assets:[{asset:'USDT',walletBalance:100,availableBalance:100,unrealizedProfit:0}],positions:[]};
 assert.throws(()=>portfolioRisk(a,Array(1000).fill({}),now,settings));
 assert.throws(()=>portfolioRisk(a,[{asset:'BNB',income:'-.01',time:now}],now,settings));
 assert.throws(()=>portfolioRisk(a,[{asset:'USDT',income:'2',time:0}],now,settings));
});
test('valid LONG and SHORT pass but never send orders',()=>{
 let x=calculatePreview(fixture());assert.equal(x.status,'CHECKS_PASSED',x.reason);assert.equal(x.executionEnabled,false);assert.ok(x.metrics.actualNotional<=100);assert.ok(x.metrics.rr>=1.5);assert.ok(x.metrics.stopFees>0);
 const f=fixture();f.input.side='SHORT';f.input.stopLoss=101;f.input.takeProfit=95;x=calculatePreview(f);
 assert.equal(x.status,'CHECKS_PASSED',x.reason);assert.equal(x.executionEnabled,false);assert.ok(x.metrics.sl>x.metrics.entry);
});
test('fails closed on stale quotes, large spread, wrong SL and low risk/reward',()=>{
 for(const change of [f=>f.book.time=now-60000,f=>f.book.askPrice='102',f=>f.input.stopLoss=110,f=>f.input.takeProfit=100.2,f=>f.mark.symbol='OTHERUSDT']){
  const f=fixture();change(f);assert.equal(calculatePreview(f).status,'BLOCKED');
 }
});
test('fails closed for insufficient notional, insufficient depth, margin, bracket and risk limits',()=>{
 for(const change of [f=>f.contract.filters[3].notional='500',f=>f.book.askQty='.01',f=>f.risk.available=.1,f=>{f.settings.leverage=10;f.brackets.brackets[0].initialLeverage=1},f=>f.risk.tradeLimit=.01,f=>f.risk.remaining=0]){
  const f=fixture();change(f);assert.equal(calculatePreview(f).status,'BLOCKED');
 }
});
test('existing positions and regular/algo orders block additional exposure',()=>{
 for(const change of [f=>f.risk.activePositions=1,f=>f.openOrders=[{}],f=>f.algoOrders=[{}],f=>f.risk.complete=false]){
  const f=fixture();change(f);assert.equal(calculatePreview(f).status,'BLOCKED');
 }
});
