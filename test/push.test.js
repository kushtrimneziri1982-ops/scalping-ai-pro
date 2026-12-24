import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createECDH,randomBytes} from 'node:crypto';
import {generateRequestDetails} from 'web-push';
import {validateSubscription,makeEvents,createPush} from '../engines/push.js';
const M=60000,T=Date.UTC(2026,11,21,10);
const owner={email:'owner@example.com',role:'OWNER',plan:'ELITE'},free={email:'free@example.com',role:'SUBSCRIBER',plan:'FREE'},basic={email:'basic@example.com',role:'SUBSCRIBER',plan:'BASIC'},pro={email:'pro@example.com',role:'SUBSCRIBER',plan:'PRO'};
function subscription(id='device1',host='fcm.googleapis.com'){
 const ec=createECDH('prime256v1');ec.generateKeys();
 return {endpoint:'https://'+host+'/fcm/send/'+id,keys:{p256dh:ec.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
}
const signal=(id,at,side='SHORT')=>({id,symbol:'BTCUSDT',signal:side,time:at,publishedAt:at});
const headline=(title,at,source='Federal Reserve')=>({source,title,publishedAt:at});
function ctx(t,config={}){
 const dir=mkdtempSync(path.join(tmpdir(),'push-test-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let now=T;const users=new Map([owner,free,basic,pro].map(u=>[u.email,u]));const delivered=[];let signals=[],headlines=[];
 const options={dataDir:dir,ownerEmail:owner.email,getUser:e=>users.get(e),getEvents:(u,time)=>makeEvents(u,signals,headlines,time),clock:()=>now,
  sender:async(s,payload,opts)=>{delivered.push({s,body:JSON.parse(payload),opts});return {statusCode:201}},...config};
 const push=createPush(options);
 return {dir,options,push,users,delivered,advance:m=>{now+=m*M},now:()=>now,signals:x=>signals=x,headlines:x=>headlines=x};
}
test('validates HTTPS provider allowlist and browser encryption keys (blocks SSRF)',()=>{
 const v=subscription();assert.deepEqual(validateSubscription(v),v);
 for(const endpoint of ['http://fcm.googleapis.com/fcm/send/x','https://127.0.0.1/a','https://169.254.169.254/latest/meta-data','https://fcm.googleapis.com.evil.test/a','https://fcm.googleapis.com@evil.test/a','https://user:pw@fcm.googleapis.com/x','https://fcm.googleapis.com:8443/a','https://fcm.googleapis.com/a?redirect=evil','https://fcm.googleapis.com/a#x'])assert.throws(()=>validateSubscription({...v,endpoint}));
 assert.throws(()=>validateSubscription({...v,keys:{...v.keys,p256dh:randomBytes(65).toString('base64url')}}));
 assert.throws(()=>validateSubscription({...v,keys:{...v.keys,auth:'bad'}}));
});
test('news is restricted and FREE observes 15 minute delay, no stale or WAIT alerts',()=>{
 const at=T-2*M,news=[headline('FOMC statement',at),headline('CPI rises',at,'BLS'),headline('Old headline',T-4*60*M)];
 const signals=[signal('a',at),signal('b',at,'WAIT'),signal('c',T-26*M),signal('d',T-20*M)];
 assert.deepEqual(makeEvents(free,signals,news,T).map(e=>[e.kind,e.label]),[['signals','BTCUSDT SHORT']]);
 assert.equal(makeEvents(basic,signals,news,T).length,1);
 assert.equal(makeEvents(pro,signals,news,T).length,3);
 assert.equal(makeEvents(owner,[signal('future',T+M)],[],T).length,0);
});
test('push is opt-in, no old signals, test acceptance means provider only; VAPID private key never in view',async t=>{
 const c=ctx(t),p=c.push;
 c.signals([signal('old',T-M)]);await p.tick();assert.equal(c.delivered.length,0);
 const v=p.view(owner,null);assert.equal(v.enabled,false);assert.ok(v.publicKey);assert.ok(!JSON.stringify(v).includes('privateKey'));
 const s=p.subscribe(owner,null,{subscription:subscription(),signals:true,news:true});
 assert.equal(s.settings.enabled,true);assert.ok(s.settings.endpointHash);
 await p.tick();assert.equal(c.delivered.length,0);
 const r=await p.test(owner,s.id);assert.equal(r.status,'ACCEPTED');assert.equal(c.delivered[0].body.kind,'test');assert.equal(c.delivered[0].opts.TTL,120);
 assert.ok(c.delivered[0].opts.vapidDetails.privateKey);
 await assert.rejects(p.test(owner,s.id),/60 sekonda/);
 // The maintained push library really produces encrypted request headers; never send them in tests.
 const local=generateRequestDetails(c.delivered[0].s,JSON.stringify(c.delivered[0].body),c.delivered[0].opts);
 assert.ok(local.body.length>0);assert.ok(local.headers.Authorization);assert.equal(local.headers['Content-Encoding'],'aes128gcm');
});
test('dedup persists across process restart, notifications batch and preserve research files',async t=>{
 const c=ctx(t),initial='{"enabled":true,"sampleCount":16}';writeFileSync(path.join(c.dir,'research.json'),initial);
 const s=c.push.subscribe(owner,null,{subscription:subscription(),signals:true,news:false});
 c.advance(1);c.signals([signal('a',c.now()),signal('b',c.now(),'LONG')]);
 await c.push.tick();assert.equal(c.delivered.length,1);assert.match(c.delivered[0].body.body,/BTCUSDT SHORT · BTCUSDT LONG/);
 c.advance(2);const restored=createPush(c.options);
 assert.equal(restored.view(owner,s.id).publicKey,s.settings.publicKey);await restored.tick();assert.equal(c.delivered.length,1);
 assert.equal(readFileSync(path.join(c.dir,'research.json'),'utf8'),initial);
 c.advance(1);c.signals([signal('a',T+M),signal('c',c.now())]);await restored.tick();assert.equal(c.delivered.length,2);
});
test('rejects news for FREE/BASIC, checks user ownership and stops blocked subscriptions',async t=>{
 const c=ctx(t);const a=subscription();
 assert.throws(()=>c.push.subscribe(free,null,{subscription:a,signals:true,news:true}),/paketën/);
 const s=c.push.subscribe(basic,null,{subscription:a,signals:true,news:false});
 assert.equal(c.push.view(owner,s.id).enabled,false);
 await assert.rejects(c.push.test(owner,s.id));
 c.push.remove(s.id,owner.email);assert.equal(c.push.view(basic,s.id).enabled,true);
 c.users.delete(basic.email);c.advance(1);c.signals([signal('a',c.now())]);await c.push.tick();
 assert.equal(c.delivered.length,0);assert.equal(c.push.view(basic,s.id).enabled,false);
});
test('block/remove account or device, expired subscriptions deleted, no automatic retry after transient error',async t=>{
 let calls=0;
 const c=ctx(t,{sender:async()=>{calls++;throw Object.assign(Error('network'),{statusCode:calls===1?503:410})}});
 const s=c.push.subscribe(owner,null,{subscription:subscription(),signals:true,news:false});
 c.advance(1);c.signals([signal('a',c.now())]);await c.push.tick();assert.equal(calls,1);
 c.advance(2);await c.push.tick();assert.equal(calls,1);
 c.signals([signal('b',c.now())]);await c.push.tick();assert.equal(calls,2);assert.equal(c.push.view(owner,s.id).enabled,false);
});
test('per-user limit, endpoint reassignment only with legitimate encryption keys',t=>{
 const c=ctx(t);const a=subscription('one');
 const s=c.push.subscribe(owner,null,{subscription:a,signals:true,news:false});
 c.push.subscribe(owner,null,{subscription:subscription('two'),signals:true,news:false});c.push.subscribe(owner,null,{subscription:subscription('three'),signals:true,news:false});
 assert.throws(()=>c.push.subscribe(owner,null,{subscription:subscription('four'),signals:true,news:false}),/Kufiri/);
 assert.throws(()=>c.push.subscribe(free,null,{subscription:subscription('one'),signals:true,news:false}),/verifikua/);
 const changed=c.push.subscribe(free,null,{subscription:a,signals:true,news:false});assert.equal(c.push.view(owner,s.id).enabled,false);
 c.push.remove(changed.id,free.email);assert.equal(c.push.view(free,changed.id).enabled,false);
});
test('corrupt push file is preserved, disabled external mode makes no outgoing requests',async t=>{
 const c=ctx(t,{external:false});const s=c.push.subscribe(owner,null,{subscription:subscription(),signals:true,news:false});
 c.advance(1);c.signals([signal('a',c.now())]);await c.push.tick();await assert.rejects(c.push.test(owner,s.id));assert.equal(c.delivered.length,0);
 const file=path.join(c.dir,'push.json');writeFileSync(file,'broken');
 const p=createPush(c.options);assert.equal(p.view(owner,null).available,false);assert.equal(readFileSync(file,'utf8'),'broken');
});
test('removal during a dispatch prevents later queued messages from going to removed accounts',async t=>{
 const c=ctx(t);
 const s=c.push.subscribe(owner,null,{subscription:subscription(),signals:true,news:false});
 c.push.remove(s.id,owner.email);c.advance(1);c.signals([signal('a',c.now())]);await c.push.tick();assert.equal(c.delivered.length,0);
});
test('V18 operational alerts are reserved for subscribed OWNER devices',async t=>{
 const c=ctx(t,{getEvents:(u,now)=>[{key:'ops:test',kind:'ops',at:now,due:now,label:'Server check'}]});
 c.push.subscribe(owner,null,{subscription:subscription('ops-owner'),signals:true,news:false});
 c.push.subscribe(basic,null,{subscription:subscription('ops-basic'),signals:true,news:false});
 await c.push.tick();assert.equal(c.delivered.length,1);assert.equal(c.delivered[0].body.kind,'ops');assert.match(c.delivered[0].s.endpoint,/ops-owner/);
});
test('notification history preserves exact payload and cause after restart; no cross-user access',async t=>{
 const c=ctx(t);
 const s=c.push.subscribe(owner,null,{subscription:subscription('history'),signals:true,news:false});
 c.advance(1); c.signals([{...signal('history',c.now()),reason:'CVD dhe volum'}]);
 await c.push.tick();
 const h=c.push.view(owner,s.id).history;
 assert.equal(h.length,1);assert.equal(h[0].body,c.delivered[0].body.body);assert.equal(h[0].tag,c.delivered[0].body.tag);assert.equal(h[0].status,'ACCEPTED');assert.match(h[0].details[0],/CVD dhe volum/);
 assert.deepEqual(c.push.view(basic,s.id).history,[]);
 const restored=createPush(c.options);
 assert.deepEqual(restored.view(owner,s.id).history,h);
 c.advance(3);await restored.tick();assert.equal(restored.view(owner,s.id).history.length,1);
});
test('existing registration without history upgrades without clearing keys or preferences',async t=>{
 const c=ctx(t);const s=c.push.subscribe(owner,null,{subscription:subscription('legacy'),signals:true,news:true});
 const file=path.join(c.dir,'push.json'),db=JSON.parse(readFileSync(file,'utf8'));delete db.devices[0].history;writeFileSync(file,JSON.stringify(db));
 const restored=createPush(c.options);const view=restored.view(owner,s.id);
 assert.equal(view.enabled,true);assert.equal(view.publicKey,s.settings.publicKey);assert.deepEqual(view.history,[]);
 const x=await restored.test(owner,s.id);assert.equal(x.status,'ACCEPTED');
 assert.equal(restored.view(owner,s.id).history[0].kind,'test');
});
test('record failed delivery honestly and filter history by current entitlement',async t=>{
 const c=ctx(t,{sender:async()=>{throw Object.assign(Error('offline'),{statusCode:503})}});
 const s=c.push.subscribe(pro,null,{subscription:subscription('news'),signals:false,news:true});
 c.advance(1);c.headlines([headline('FOMC statement',c.now())]);await c.push.tick();
 const a=c.push.view(pro,s.id).history;assert.equal(a.length,1);assert.equal(a[0].status,'FAILED');
 const downgraded={...pro,plan:'BASIC'};assert.deepEqual(c.push.view(downgraded,s.id).history,[]);
});
test('history is bounded, remains associated with this device and expires from view',async t=>{
 const c=ctx(t);const s=c.push.subscribe(owner,null,{subscription:subscription('bound'),signals:true,news:false});
 for(let i=0;i<54;i++){c.advance(3);c.signals([signal('id'+i,c.now())]);await c.push.tick();}
 const history=c.push.view(owner,s.id).history;assert.equal(history.length,50);
 c.advance(8*24*60);assert.deepEqual(c.push.view(owner,s.id).history,[]);
});

test('FREE cannot read paid signal reasons, including after downgrade',async t=>{
 const c=ctx(t);const s=c.push.subscribe(pro,null,{subscription:subscription('paid-reason'),signals:true,news:false});
 c.advance(1);c.signals([{...signal('paid',c.now()),reason:'Paid reason'}]);await c.push.tick();
 assert.match(c.push.view(pro,s.id).history[0].details[0],/Paid reason/);
 assert.deepEqual(c.push.view({...pro,plan:'FREE'},s.id).history[0].details,[]);
 const mapped=makeEvents(free,[{...signal('free',c.now()-15*M),reason:'Hidden'}],[],c.now());
 assert.equal(mapped[0].detail,'BTCUSDT SHORT');
});

test('movement alerts use owner-only opt-in, exact history and independent fast cadence',async t=>{
 let events=[];
 const c=ctx(t,{getEvents:()=>events});
 const s=c.push.subscribe(owner,null,{subscription:subscription('radar-owner'),signals:true,news:false});
 c.push.subscribe(basic,null,{subscription:subscription('radar-subscriber'),signals:true,news:false});
 c.push.subscribe(owner,null,{subscription:subscription('radar-optout'),signals:false,news:true});
 c.advance(1);
 const e=(key,label)=>({key,kind:'signals',movement:true,at:c.now(),due:c.now(),label,detail:label+' · Vetëm lëvizje, jo sinjal tregtimi'});
 events=[e('m:z','ZILUSDT -4.00% / 55s')];await c.push.tick();
 assert.equal(c.delivered.length,1);assert.equal(c.delivered[0].body.title,'Radar · Scalping AI PRO');assert.match(c.delivered[0].body.body,/ZILUSDT/);
 assert.match(c.push.view(owner,s.id).history[0].details[0],/jo sinjal tregtimi/);
 c.advance(.5);events.push(e('m:h','HOMEUSDT +2.00% / 10s'));await c.push.tick();assert.equal(c.delivered.length,2);
 const restored=createPush(c.options);await restored.tick();assert.equal(c.delivered.length,2);
 c.advance(.5);events.push({key:'normal:s',kind:'signals',at:c.now(),due:c.now(),label:'BTCUSDT SHORT'});await restored.tick();
 assert.equal(c.delivered.length,4);assert.ok(c.delivered.slice(2).every(x=>x.body.title==='Sinjale · Scalping AI PRO'));
});
