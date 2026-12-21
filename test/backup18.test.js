import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomBytes} from 'node:crypto';
import {makeBackup18,restoreBackup18,createBackup18,matchesToken,allowedFile} from '../engines/backup18.js';
const key=randomBytes(32).toString('hex'),token=randomBytes(32).toString('hex');
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'backup18-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const dir=path.join(root,'source');await fs.mkdir(dir);await fs.writeFile(path.join(dir,'state.json'),JSON.stringify({users:[],signals:[],plans:{},settings:{}}));
 await fs.writeFile(path.join(dir,'research-2026-12-21.ndjson'),'{"symbol":"BTCUSDT","at":1}\n');await fs.writeFile(path.join(dir,'.env'),'PRIVATE_SECRET');
 return {root,dir};
}
test('encrypted export verifies, restores to new directory, excludes .env and preserves source bytes',async t=>{
 const {root,dir}=await fixture(t);const b=await makeBackup18({dataDir:dir,key,tempRoot:root});
 t.after(b.cleanup);const bytes=await fs.readFile(b.file);assert.equal(bytes.subarray(0,8).toString(),'SCALP18\n');assert.equal(bytes.includes(Buffer.from('PRIVATE_SECRET')),false);
 const checked=await restoreBackup18({file:b.file,key});assert.equal(checked.files.length,2);assert.ok(checked.verified);
 const dest=path.join(root,'restored');await restoreBackup18({file:b.file,key,destination:dest,activeDataDir:dir});
 assert.equal(await fs.readFile(path.join(dest,'state.json'),'utf8'),await fs.readFile(path.join(dir,'state.json'),'utf8'));assert.deepEqual((await fs.readdir(dest)).sort(),['research-2026-12-21.ndjson','state.json']);
 await assert.rejects(restoreBackup18({file:b.file,key,destination:dest}),/ri/);
 await assert.rejects(restoreBackup18({file:b.file,key,destination:path.join(dir,'new'),activeDataDir:dir}),/aktiv/);
});
test('wrong key, tampering, corrupt source, path escapes and symlinks fail closed',async t=>{
 const {root,dir}=await fixture(t),b=await makeBackup18({dataDir:dir,key,tempRoot:root});t.after(b.cleanup);
 const dest=path.join(root,'wrong');await assert.rejects(restoreBackup18({file:b.file,key:token,destination:dest}));await assert.rejects(fs.stat(dest));
 const bytes=await fs.readFile(b.file);bytes[bytes.length-3]^=1;const damaged=path.join(root,'bad.sc18');await fs.writeFile(damaged,bytes);
 await assert.rejects(restoreBackup18({file:damaged,key,destination:dest}));await assert.rejects(fs.stat(dest));
 await fs.symlink(path.join(dir,'.env'),path.join(dir,'push.json'));await assert.rejects(makeBackup18({dataDir:dir,key,tempRoot:root}));assert.equal(allowedFile('../state.json'),false);
 await fs.unlink(path.join(dir,'push.json'));await fs.writeFile(path.join(dir,'state.json'),'{bad');await assert.rejects(makeBackup18({dataDir:dir,key,tempRoot:root}));assert.equal(await fs.readFile(path.join(dir,'state.json'),'utf8'),'{bad');
});
test('dedicated token cannot substitute encryption key; export is rate-limited',async t=>{
 const {root,dir}=await fixture(t),c=createBackup18({dataDir:dir,key,token,tempRoot:root});
 assert.equal(c.authorize('Bearer '+token),true);assert.equal(c.authorize('Bearer '+key),false);assert.equal(matchesToken('Bearer x',token),false);
 assert.equal(createBackup18({dataDir:dir,key,token:key}).authorize('Bearer '+key),false);
 const b=await c.create();await assert.rejects(c.create());await b.cleanup();await assert.rejects(c.create());
});
