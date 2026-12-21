import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {validatePreset,summarize16} from '../engines/strategy16.js';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8'),script=readFileSync(new URL('../public/strategy16.js',import.meta.url),'utf8');
test('V16 UI shows bounded preset and comparison, uses owner-only read and Demo diagnosis',async()=>{
 const nodes=new Map(),calls=[];
 function node(tag,text=''){return {tag,textContent:text,value:'',dataset:{},hidden:false,disabled:false,children:[],append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},get options(){return this.children},querySelectorAll(){return this.children.flatMap(d=>d.children?.[0]?.children?.filter(x=>x.type==='checkbox'&&x.checked)||[])}}}
 for(const m of html.matchAll(/\bid="([^"]+)"/g))nodes.set(m[1],node('div'));
 const g=id=>nodes.get(id)||null,window={};
 const preset={id:'test-preset',...validatePreset({name:'Test'})};
 const state={job:{status:'IDLE'},external:true,sourceEnabled:true,busy:false,storageError:null,presets:[preset],forward:null,reports:[{id:'recent',kind:'REPLAY',createdAt:1000,presets:[preset],selected:0,immature:0,truncated:0,invalid:0,boundary:null,summary:summarize16([],[preset],null)}]};
 const scope={document:{hidden:false,getElementById:g,createTextNode:x=>x},window,me:{role:'OWNER'},fmt:v=>v==null?'—':String(v),date:v=>v==null?'—':String(v),el:node,confirm:()=>false,statsGrid:x=>({grid:x}),resultTable:(h,r)=>({headers:h,rows:r}),setInterval:()=>{},api:async(url,method,body)=>{calls.push([url,method,body]);return url.includes('diagnose')?{lastDiagnostic:{symbol:'BTCUSDT',at:1,passed:false,checks:[{label:'Kufiri',status:'BLOCKED',detail:'Kufiri ditor'}]}}:state}};
 runInNewContext(script,scope);await window.loadStrategy16();
 assert.equal(g('s16-presets').children.length,1);assert.equal(g('s16-report').value,'recent');
 assert.equal(g('s16-results').children[1].rows.length,2);assert.equal(g('s16-results').children[1].rows[0].at(-1),'MOSTËR E PAMJAFTUESHME');
 g('s16-demo-symbol').value='BTCUSDT';await g('s16-demo-check').onclick();
 assert.equal(calls[1][0],'/api/owner/demo13/diagnose');assert.match(g('s16-demo').children[0].textContent,/BLLOKUAR/);
 scope.me.role='SUBSCRIBER';await window.loadStrategy16();await g('s16-demo-check').onclick();assert.equal(calls.length,2);
 assert.match(html,/data-tab="strategy16"/);
});
