import test from 'node:test';
import assert from 'node:assert/strict';
import {buildExecutionDraft,executionStatus} from '../engines/execution.js';
const T=Date.UTC(2026,11,21,12);
const ready=()=>({status:'CHECKS_PASSED',time:T,symbol:'BTCUSDT',side:'LONG',settings:{leverage:1,notional:100},metrics:{quantity:.1,sl:980,tp:1050,estimatedEntry:1000,actualNotional:100,estimatedLoss:2.2,estimatedReward:4.8},risk:{complete:true,activePositions:0,remaining:10,tradeLimit:3}});
test('order draft is unsigned, opposite-side planned protection and always hard locked',()=>{
 const p=ready(),x=buildExecutionDraft(p,{clock:()=>T});assert.equal(x.status,'DRAFT_READY');assert.equal(x.execution,false);assert.equal(x.dispatchAvailable,false);assert.equal(x.entry.side,'BUY');assert.equal(x.protection.side,'SELL');assert.equal(x.protection.quantity,'SASIA REALISHT E MBUSHUR');assert.ok(x.expiresAt<=T+30000);
 const y=buildExecutionDraft({...p,side:'SHORT',metrics:{...p.metrics,sl:1020,tp:950}},{clock:()=>T});assert.equal(y.entry.side,'SELL');assert.equal(y.protection.side,'BUY');assert.notEqual(y.draftId,x.draftId);
 const state=executionStatus({apiConfigured:true,settings:p.settings,external:true});assert.equal(state.execution,false);assert.equal(state.manual,false);assert.equal(state.automatic,false);
});
test('blocks invalid/risky/stale preflight even with forged CHECKS_PASSED label',()=>{
 for(const modify of [p=>({...p,time:T-31000}),p=>({...p,metrics:{...p.metrics,quantity:0}}),p=>({...p,risk:{...p.risk,remaining:1}}),p=>({...p,metrics:{...p.metrics,sl:1010}}),p=>({...p,metrics:{...p.metrics,actualNotional:101}}),p=>({...p,risk:{...p.risk,activePositions:1}}),p=>({...p,status:'BLOCKED'})]){
  const result=buildExecutionDraft(modify(ready()),{clock:()=>T});assert.equal(result.status,'BLOCKED');assert.equal(result.execution,false);
 }
});
