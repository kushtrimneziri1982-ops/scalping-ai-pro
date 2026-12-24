import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../public/pwa.js',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
test('owner movement notification panel lists actual direction and opens the right chart, subscriber sees no radar',async()=>{
 const nodes=new Map(),calls=[],charts=[],timers=[];
 const node=tag=>({tag,hidden:false,children:[],textContent:'',classList:{toggle(){}},replaceChildren(...a){this.children=a},append(...a){this.children.push(...a)}});
 for(const m of html.matchAll(/\bid="([^"]+)"/g))nodes.set(m[1],node(m[1]));
 const g=id=>nodes.get(id),me={role:'OWNER'},window={isSecureContext:false,matchMedia:()=>({matches:false}),addEventListener(){},openFuturesChart:s=>charts.push(s)};
 const context={document:{hidden:false,getElementById:g,createElement:node},window,navigator:{},location:{search:''},URLSearchParams,me,Date,
 api:async u=>{calls.push(u);if(u==='/api/owner/movement-radar')return{status:'PARTIAL',fresh:750,catalog:776,warmed:500,totals:1,events:[{label:'ZILUSDT -4.00% / 60s',detail:'Vetëm lëvizje, jo sinjal tregtimi',symbol:'ZILUSDT',at:Date.now()}]};return {available:false,preferences:{},history:[]}},
 setInterval:f=>{timers.push(f);return 1},setTimeout:()=>1};
 runInNewContext(source,context);
 await timers[0]();assert.equal(g('movement-radar-panel').hidden,false);assert.match(g('movement-radar-status').textContent,/750\/776/);
 const card=g('movement-radar-events').children[0];assert.match(card.children[0].textContent,/-4.00%/);card.children.at(-1).onclick();assert.deepEqual(charts,['ZILUSDT']);
 const count=calls.filter(u=>u==='/api/owner/movement-radar').length;me.role='SUBSCRIBER';await timers[0]();assert.equal(g('movement-radar-panel').hidden,true);assert.equal(calls.filter(u=>u==='/api/owner/movement-radar').length,count);
});
