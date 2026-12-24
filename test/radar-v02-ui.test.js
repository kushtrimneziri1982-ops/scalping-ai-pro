import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../public/radar-v02.js',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
test('owner radar page renders safe text, paper status, start and stop, selected-symbol chart link',async()=>{
 const ids=new Map(),calls=[],changes=[];const node=(tag,text,cls)=>({tag,textContent:text,className:cls,hidden:false,children:[],replaceChildren(...a){this.children=a},append(...a){this.children.push(...a)}});
 for(const m of html.matchAll(/\bid="([^"]+)"/g))ids.set(m[1],node(m[1]));
 const g=id=>ids.get(id);g('radar-duration').value='900';
 const window={openFuturesChart:s=>changes.push(s)},view={status:'RUNNING',catalog:776,seen:750,focus:[{symbol:'AGTUSDT',state:'PREPARE',delta:.2,imb:-.1}],candidates:26,confirmed:3,counts:{alarms:77},execution:false,recent:[{signal:{symbol:'AGTUSDT',strategy:'EARLY_DROP',side:'SHORT',change:-.01,w:30,t:1000},closed:false,lanes:{'FILTER|WAIT':12}}],profiles:{}};
 runInNewContext(source,{document:{hidden:false,getElementById:g},window,me:{role:'OWNER'},fmt:v=>String(v),date:v=>String(v),el:node,statsGrid:x=>x,resultTable:(a,b)=>({a,b}),api:async(u,m,b)=>{calls.push([u,m,b]);return u.endsWith('/stop')?{...view,status:'STOPPED'}:view},setInterval:()=>0,setTimeout:()=>0});
 await window.loadRadarV02();assert.equal(g('radar-state').textContent,'RUNNING');assert.equal(g('radar-start').disabled,true);
 assert.ok(g('radar-stats').children[0].some(([label,x])=>label==='Alarme'&&x==='77'));
 const card=g('radar-candidates').children[0];card.children.at(-1).onclick();assert.deepEqual(changes,['AGTUSDT']);
 await g('radar-stop').onclick();assert.equal(g('radar-state').textContent,'STOPPED');assert.equal(g('radar-start').disabled,false);
 await g('radar-start').onclick();assert.equal(calls.at(-1)[0],'/api/owner/radar-v02/start');assert.equal(calls.at(-1)[2].duration,900);
});
