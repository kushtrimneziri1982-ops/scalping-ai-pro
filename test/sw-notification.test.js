import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
function context(){
 const handlers={},shown=[],opened=[];const self={location:{origin:'https://scalping.example'},addEventListener:(k,f)=>handlers[k]=f,registration:{showNotification:async(title,opts)=>{shown.push({title,opts})}},clients:{matchAll:async()=>[],openWindow:async(url)=>opened.push(url)}};
 vm.runInNewContext(source,{self,Date,URL});
 return {handlers,shown,opened};
}
test('push body never blank; notification tag opens authenticated in-app history',async()=>{
 const c=context();let pending;
 c.handlers.push({data:{json:()=>({kind:'signals',title:' ',body:' ',tag:'abc-123',sentAt:Date.now()})},waitUntil:p=>pending=p});
 await pending;
 assert.ok(c.shown[0].title.trim());assert.ok(c.shown[0].opts.body.trim());assert.equal(c.shown[0].opts.data.tag,'abc-123');
 c.handlers.notificationclick({notification:{data:c.shown[0].opts.data,close(){}},waitUntil:p=>pending=p});
 await pending;const url=new URL(c.opened[0]);assert.equal(url.searchParams.get('open'),'notifications');assert.equal(url.searchParams.get('notification'),'abc-123');assert.equal(url.origin,'https://scalping.example');
});
test('malformed payload and unsafe tag cannot create unsafe navigation or blank notification',async()=>{
 const c=context();let pending;
 c.handlers.push({data:{json:()=>{throw Error('bad')}},waitUntil:p=>pending=p});await pending;assert.ok(c.shown[0].opts.body);
 c.handlers.notificationclick({notification:{data:{tag:'https://evil.example'},close(){}},waitUntil:p=>pending=p});await pending;
 const url=new URL(c.opened[0]);assert.equal(url.origin,'https://scalping.example');assert.equal(url.searchParams.get('notification'),null)
});
