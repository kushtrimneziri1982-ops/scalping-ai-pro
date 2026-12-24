import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
function worker(pages=[]){
 const listeners={},notifications=[],opened=[];
 const self={location:{origin:'https://app.example.com'},addEventListener:(k,f)=>listeners[k]=f,
  registration:{showNotification:async(title,options)=>notifications.push({title,options})},
  clients:{matchAll:async()=>pages,openWindow:async url=>opened.push(url),claim:async()=>{}},skipWaiting:async()=>{}};
 runInNewContext(source,{self,Date,URL,Response,fetch:async()=>{throw Error('offline')}});
 return {listeners,notifications,opened};
}
test('worker handles a signal and stale push without following untrusted notification URLs',async()=>{
 const {listeners,notifications,opened}=worker();let pending;
 const push=data=>listeners.push({data:{json:()=>data},waitUntil:p=>pending=p});
 push({kind:'signals',title:'Test',body:'BTCUSDT SHORT',tag:'test',sentAt:Date.now(),url:'https://other.example.com'});await pending;
 assert.equal(notifications[0].title,'Test');assert.equal(notifications[0].options.data.tab,'notifications');assert.equal(notifications[0].options.data.tag,'test');
 push({kind:'news',title:'Old',body:'Stale headline',tag:'delayed-tag',sentAt:Date.now()-3600000});await pending;
 assert.equal(notifications[1].title,'Scalping AI PRO');assert.doesNotMatch(notifications[1].options.body,/Stale headline/);assert.equal(notifications[1].options.data.tag,'delayed-tag');
 listeners.notificationclick({notification:{close(){},data:{tab:'https://other.example.com'}},waitUntil:p=>pending=p});await pending;
 assert.equal(opened[0],'https://app.example.com/?open=notifications');
});
test('worker never caches private responses and offline navigation shows no live data',async()=>{
 const {listeners}=worker();let response;
 listeners.fetch({request:{mode:'cors',method:'GET',url:'https://app.example.com/api/dashboard'},respondWith:p=>response=p});
 assert.equal(response,undefined);
 listeners.fetch({request:{mode:'navigate',method:'GET',url:'https://app.example.com/'},respondWith:p=>response=p});
 const r=await response;assert.equal(r.status,503);assert.equal(r.headers.get('Cache-Control'),'no-store');assert.match(await r.text(),/Pa lidhje/);
});

test('delayed notification navigates and focuses an already-open app at the exact history tag',async()=>{
 let focused=false,navigated, pending;
 const {listeners,notifications,opened}=worker([{url:'https://app.example.com/',navigate:async url=>{navigated=url;return {focus:async()=>{focused=true}}}}]);
 listeners.push({data:{json:()=>({kind:'signals',title:'Delayed',body:'BTCUSDT SHORT',tag:'late-test',sentAt:Date.now()-3600000})},waitUntil:p=>pending=p});await pending;
 listeners.notificationclick({notification:{close(){},data:notifications[0].options.data},waitUntil:p=>pending=p});await pending;
 assert.equal(focused,true);assert.equal(opened.length,0);assert.equal(navigated,'https://app.example.com/?open=notifications&notification=late-test');
});
