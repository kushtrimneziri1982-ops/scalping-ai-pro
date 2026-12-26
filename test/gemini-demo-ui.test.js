import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const ui=readFileSync(new URL('../public/gemini-demo.js',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('separate owner-only panel and clear no-fill wording',()=>{
 assert.match(html,/<button class="owner" data-tab="gemini-demo">Gemini Demo Altcoin<\/button>/);
 assert.match(html,/<section id="gemini-demo" class="tab owner" hidden>/);
 assert.match(html,/id="gd-test" type="button" disabled/);
 assert.match(app,/id==='gemini-demo'&&me.role==='OWNER'/);
 assert.match(ui,/me\?\.role!=='OWNER'/);
 assert.match(ui,/window.confirm\('Vetëm test Demo PA MBUSHJE/);
 assert.match(ui,/TEST DEMO NO FILL/);
 assert.doesNotMatch(ui,/\/api\/owner\/demo13\/(manual|arm|close)/);
 assert.doesNotMatch(ui,/\/fapi\/v1\/order/);
});
