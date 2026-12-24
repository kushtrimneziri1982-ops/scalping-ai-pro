import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../public/pwa.js',import.meta.url),'utf8'),html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
test('owner movement notification panel lists actual direction and opens the right chart, subscriber sees no radar',async()=>{
 const nodes=new Map(),calls=[],charts=[],analyses=[],timers=[];
 const node=tag=>({tag,hidden:false,children:[],textContent:'',style:{},classList:{toggle(){}},replaceChildren(...a){this.children=a},append(...a){this.children.push(...a)}});
 for(const m of html.matchAll(/\bid="([^"]+)"/g))nodes.set(m[1],node(m[1]));
 const g=id=>nodes.get(id),me={role:'OWNER'},window={isSecureContext:false,matchMedia:()=>({matches:false}),addEventListener(){},openFuturesChart:s=>charts.push(s),openQuickAnalysis:s=>analyses.push(s)};
 const context={document:{hidden:false,getElementById:g,createElement:node},window,navigator:{},location:{search:''},URLSearchParams,me,Date,
 api:async u=>{calls.push(u);if(u==='/api/owner/movement-radar')return{status:'PARTIAL',fresh:750,catalog:776,warmed:500,totals:1,events:[{label:'ZILUSDT -4.00% / 60s',detail:'Vetëm lëvizje, jo sinjal tregtimi',symbol:'ZILUSDT',at:Date.now()}]};return {available:false,preferences:{},history:[{tag:"alert1",title:"Radar",kind:"signals",body:"FRAXUSDT +2.00% · ZILUSDT -4.00% / 60s",sentAt:Date.now(),status:"ACCEPTED",details:["RADAR · FRAXUSDT +2.00%","RADAR · ZILUSDT -4.00%"]},{tag:"single",title:"Radar",kind:"signals",body:"HOMEUSDT +2.00%",sentAt:Date.now(),status:"ACCEPTED",details:["RADAR · HOMEUSDT +2.00%"]}]}},
 setInterval:f=>{timers.push(f);return 1},setTimeout:()=>1};
 runInNewContext(source,context);
 await new Promise(r=>setImmediate(r));await timers[0]();assert.equal(g('movement-radar-panel').hidden,false);assert.match(g('movement-radar-status').textContent,/750\/776/);
 const card=g('movement-radar-events').children[0];assert.match(card.children[0].textContent,/-4.00%/);card.children.at(-1).onclick();assert.deepEqual(charts,['ZILUSDT']);card.children.at(-2).onclick();assert.deepEqual(analyses,['ZILUSDT']);
 const hist=g('push-history').children[0];const buttons=hist.children.filter(x=>x.tag==='button');assert.equal(buttons.length,4);buttons[0].onclick();buttons[2].onclick();buttons[1].onclick();buttons[3].onclick();assert.deepEqual(charts,['ZILUSDT','FRAXUSDT','ZILUSDT']);assert.deepEqual(analyses,['ZILUSDT','FRAXUSDT','ZILUSDT']);const single=g('push-history').children[1];single.children[1].onclick();assert.deepEqual(charts,['ZILUSDT','FRAXUSDT','ZILUSDT','HOMEUSDT']);
 const count=calls.filter(u=>u==='/api/owner/movement-radar').length;me.role='SUBSCRIBER';await timers[0]();assert.equal(g('movement-radar-panel').hidden,true);assert.equal(calls.filter(u=>u==='/api/owner/movement-radar').length,count);
});
