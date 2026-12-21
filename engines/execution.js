// Binance order DATA preparation only. No signing, private keys, POST transport or dispatch.
// Risk preflight is read-only and already exists in risk.js. Hard lock cannot be lifted by env/UI.
import {randomUUID} from 'node:crypto';
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const positive=x=>finite(x)&&x>0;
const validSymbol=s=>typeof s==='string'&&/^[A-Z0-9]{2,30}USDT$/.test(s);
export function executionStatus({settings,apiConfigured=false,external=true}={}){
 return {version:'0.11.0',mode:'DRAFT_ONLY',execution:false,manual:false,automatic:false,apiConfigured:!!apiConfigured,external,settings:{leverage:settings?.leverage??null,notional:settings?.notional??null,dailyLossPct:settings?.dailyLossPct??null},remaining:['Konfirmo lejet Futures dhe mënyrën e pozicionit','Kontroll i mbushjeve reale dhe rikthim pas humbjes së lidhjes','Vendosje/verifikim i urdhrave mbrojtës në bursë dhe menaxhim dështimi','Mbyllje emergjente e verifikuar dhe kufij risku në ekzekutim','Test integrimi i pavarur para aktivizimit']};
}
export function buildExecutionDraft(preflight,{clock=Date.now}={}){
 const mode={execution:false,kind:'UNSIGNED_DRAFT',dispatchAvailable:false};
 if(preflight?.status!=='CHECKS_PASSED')return {...mode,status:'BLOCKED',reason:preflight?.reason||'Kontrollet nuk kaluan',preflight};
 const {symbol,side,metrics:m,settings:s,risk,time}=preflight;
 if(!validSymbol(symbol)||!['LONG','SHORT'].includes(side)||!finite(time)||clock()-time>30000||time-clock()>5000||![m?.quantity,m?.sl,m?.tp,m?.estimatedEntry,m?.actualNotional,m?.estimatedLoss,m?.estimatedReward].every(positive)||!risk?.complete||risk.activePositions!==0||!positive(s?.notional)||m.actualNotional>s.notional*(1+1e-8)||!finite(risk.remaining)||m.estimatedLoss>risk.remaining||!finite(risk.tradeLimit)||m.estimatedLoss>risk.tradeLimit||!['LONG','SHORT'].includes(side)||(side==='LONG'?(m.sl>=m.estimatedEntry||m.tp<=m.estimatedEntry):(m.sl<=m.estimatedEntry||m.tp>=m.estimatedEntry)))return {...mode,status:'BLOCKED',reason:'Kontroll i pavlefshëm ose i vjetruar'};
 const token=randomUUID().replaceAll('-','').slice(0,22),buy=side==='LONG',opening=buy?'BUY':'SELL',closing=buy?'SELL':'BUY';
 // Conceptual order intent, not a valid signed payload; position mode and fills not verified.
 return {...mode,status:'DRAFT_READY',reason:'Vetëm projekt-urdhër. Dërgimi në Binance nuk është implementuar.',draftId:token,createdAt:clock(),expiresAt:Math.min(time+30000,clock()+30000),symbol,side,leverageRequested:s.leverage,estimatedNotional:m.actualNotional,estimatedLoss:m.estimatedLoss,estimatedReward:m.estimatedReward,entry:{kind:'MARKET',side:opening,quantity:m.quantity,clientReference:'v11-'+token},protection:{side:closing,stopLoss:m.sl,takeProfit:m.tp,quantity:'SASIA REALISHT E MBUSHUR',triggerBasis:'DUHET VERIFIKUAR',note:'Vetëm plan SL/TP; asnjë urdhër mbrojtës nuk ekziston në Binance.'},preflight};
}
