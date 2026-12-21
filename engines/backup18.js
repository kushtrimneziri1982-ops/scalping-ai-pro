// A bounded encrypted export of persistent data; no mutation of the source volume.
// Format: 8-byte magic + 12-byte random nonce + AES-256-GCM ciphertext of gzipped JSONL + 16-byte tag.
import fs from 'node:fs/promises';
import {createReadStream,createWriteStream,constants} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash,createCipheriv,createDecipheriv,randomBytes,timingSafeEqual} from 'node:crypto';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createGzip,createGunzip} from 'node:zlib';
import readline from 'node:readline';
const MiB=1024*1024,MAX_TOTAL=192*MiB,MAX_FILE=32*MiB,MAX_FILES=200,MAX_CIPHER=260*MiB,MAX_PLAIN=260*MiB;
const MAGIC=Buffer.from('SCALP18\n'),HEADER=20,TAG=16;
const roots=new Set(['state.json','research.json','lab11.json','portfolio12.json','demo13.json','push.json','strategy16.json','ops18.json']);
const sha=b=>createHash('sha256').update(b).digest('hex');
export const validKey=x=>typeof x==='string'&&/^[0-9a-fA-F]{64}$/.test(x);
export const allowedFile=n=>typeof n==='string'&&(roots.has(n)||/^research-\d{4}-\d{2}-\d{2}\.ndjson$/.test(n)||/^archive17\/(?:config\.json|research-\d{4}-\d{2}-\d{2}\.ndjson|signals-\d{4}-\d{2}-\d{2}\.json)$/.test(n));
export function matchesToken(header,token){
 if(!validKey(token)||typeof header!=='string'||!/^Bearer [0-9a-fA-F]{64}$/.test(header))return false;
 return timingSafeEqual(Buffer.from(header.slice(7),'hex'),Buffer.from(token,'hex'));
}
const keyBytes=k=>{if(!validKey(k))throw Error('Kërkohet çelës backup 64 karaktere hex.');return Buffer.from(k,'hex')};
async function listFiles(dir){
 const out=(await fs.readdir(dir)).filter(n=>allowedFile(n));
 const archive=path.join(dir,'archive17');
 try{const stat=await fs.lstat(archive);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('Folderi i arkivit nuk u verifikua.');
  for(const n of await fs.readdir(archive))if(allowedFile('archive17/'+n))out.push('archive17/'+n);
 }catch(e){if(e.code!=='ENOENT')throw e}
 if(out.length>MAX_FILES)throw Error('Mbi kufirin e skedarëve.');
 return out.sort();
}
function validateContents(name,b){
 if(name.endsWith('.json')){
  const x=JSON.parse(b.toString('utf8'));if(!x||typeof x!=='object'||Array.isArray(x))throw Error('JSON jo i vlefshëm.');
  if(name==='state.json'&&(!Array.isArray(x.users)||!Array.isArray(x.signals)||!x.plans||!x.settings))throw Error('state.json nuk u verifikua.');
  if(name==='research.json'&&(x.version!==1||!Array.isArray(x.observations)||!Array.isArray(x.headlines)||!x.latest))throw Error('research.json nuk u verifikua.');
 }else{
  if(b.length&&b.at(-1)!==10)throw Error('NDJSON jo i plotë.');
  for(const line of b.toString('utf8').split('\n'))if(line.trim()){const row=JSON.parse(line);if(!row||typeof row!=='object'||!Number.isFinite(row.at))throw Error('NDJSON jo i verifikuar.')}
 }
}
// Read via handle; an atomic rename gives the old complete JSON inode. For append-only
// NDJSON capture a fixed prefix. A concurrent prune/rename may fail the export; retry later.
async function snapshotFile(dir,name){
 const full=path.join(dir,name),handle=await fs.open(full,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const s=await handle.stat();if(!s.isFile()||s.size>MAX_FILE)throw Error('Skedar jashtë kufirit: '+name);
  const buffer=Buffer.alloc(s.size);let offset=0;
  while(offset<buffer.length){const {bytesRead}=await handle.read(buffer,offset,buffer.length-offset,offset);if(!bytesRead)throw Error('Lexim i paplotë.');offset+=bytesRead}
  const after=await handle.stat();if(after.size<s.size||name.endsWith('.json')&&(after.size!==s.size||after.mtimeMs!==s.mtimeMs))throw Error('Skedari ndryshoi gjatë leximit.');
  validateContents(name,buffer);return buffer;
 }finally{await handle.close()}
}
function limitBytes(limit){let bytes=0;return new Transform({transform(chunk,enc,cb){bytes+=chunk.length;cb(bytes>limit?Error('Kufiri i madhësisë u tejkalua.'):null,chunk)}})}
export async function makeBackup18({dataDir,key,clock=Date.now,tempRoot=os.tmpdir()}){
 const secret=keyBytes(key),names=await listFiles(dataDir);
 if(!names.includes('state.json'))throw Error('state.json mungon; nuk mund të krijohet backup i plotë.');
 const startedAt=clock(),dir=await fs.mkdtemp(path.join(tempRoot,'scalp18-')),file=path.join(dir,'backup.sc18');
 const nonce=randomBytes(12),header=Buffer.concat([MAGIC,nonce]),cipher=createCipheriv('aes-256-gcm',secret,nonce);cipher.setAAD(header);
 const manifest=[];let total=0;
 async function* records(){
  yield JSON.stringify({format:'SCALP18',version:1,startedAt,consistency:'FILEWISE_NOT_TRANSACTIONAL'})+'\n';
  for(const name of names){
   const b=await snapshotFile(dataDir,name);total+=b.length;if(total>MAX_TOTAL)throw Error('Kufiri total 192 MiB u tejkalua.');
   const meta={path:name,bytes:b.length,sha256:sha(b)};manifest.push(meta);
   yield JSON.stringify({...meta,data:b.toString('base64')})+'\n';
  }
  yield JSON.stringify({end:true,count:manifest.length,total,manifestHash:sha(Buffer.from(JSON.stringify(manifest))),finishedAt:clock()})+'\n';
 }
 try{
  await fs.writeFile(file,header,{mode:0o600,flag:'wx'});
  await pipeline(Readable.from(records()),limitBytes(MAX_PLAIN),createGzip({level:3}),cipher,limitBytes(MAX_CIPHER),createWriteStream(file,{flags:'a'}));
  await fs.appendFile(file,cipher.getAuthTag());
  const bytes=(await fs.stat(file)).size;const digest=createHash('sha256');for await(const chunk of createReadStream(file))digest.update(chunk);
  return {file,bytes,sha256:digest.digest('hex'),count:manifest.length,startedAt,cleanup:()=>fs.rm(dir,{recursive:true,force:true})};
 }catch(e){await fs.rm(dir,{recursive:true,force:true});throw e}
}
// Verify GCM *before publishing plaintext*. New destination only. Never restore into live DATA_DIR.
export async function restoreBackup18({file,key,destination=null,activeDataDir=null}){
 const secret=keyBytes(key),st=await fs.stat(file);
 if(!st.isFile()||st.size<=HEADER+TAG||st.size>MAX_CIPHER+HEADER+TAG)throw Error('Backup jo i vlefshëm.');
 const h=await fs.open(file,'r'),header=Buffer.alloc(HEADER),tag=Buffer.alloc(TAG);
 try{if((await h.read(header,0,HEADER,0)).bytesRead!==HEADER||(await h.read(tag,0,TAG,st.size-TAG)).bytesRead!==TAG)throw Error('Backup i paplotë.')}finally{await h.close()}
 if(!header.subarray(0,8).equals(MAGIC))throw Error('Formati nuk njihet.');
 let dest=null,stage=null;
 if(destination){
  const requested=path.resolve(destination);dest=path.join(await fs.realpath(path.dirname(requested)),path.basename(requested));
  if(activeDataDir){const live=await fs.realpath(activeDataDir).catch(()=>path.resolve(activeDataDir));if(dest===live||dest.startsWith(live+path.sep)||live.startsWith(dest+path.sep))throw Error('Destinacioni nuk mund të jetë volume-i aktiv.')}
  try{await fs.lstat(dest);throw Error('Destinacioni duhet të jetë i ri.')}catch(e){if(e.code!=='ENOENT')throw e}
  stage=await fs.mkdtemp(path.join(path.dirname(dest),'.scalp18-restore-'));
 }
 const decipher=createDecipheriv('aes-256-gcm',secret,header.subarray(8));decipher.setAAD(header);decipher.setAuthTag(tag);
 const stream=createReadStream(file,{start:HEADER,end:st.size-TAG-1});
 const out=new Transform({transform(c,e,cb){cb(null,c)}});
 const pumping=pipeline(stream,decipher,createGunzip(),limitBytes(MAX_PLAIN),out);
 // Attach a rejection handler immediately; await below after parsing queued lines.
 pumping.catch(()=>{});
 const rl=readline.createInterface({input:out,crlfDelay:Infinity});let manifest=[],seen=new Set(),total=0,head=null,end=null;
 try{
  for await(const line of rl){
   if(line.length>MAX_FILE*1.4+1024)throw Error('Rresht tepër i madh.');
   const x=JSON.parse(line);
   if(!head){if(x.format!=='SCALP18'||x.version!==1||!Number.isFinite(x.startedAt)||x.consistency!=='FILEWISE_NOT_TRANSACTIONAL')throw Error('Manifest jo i vlefshëm.');head=x;continue}
   if(end)throw Error('Të dhëna pas manifestit.');
   if(x.end===true){end=x;continue}
   if(!allowedFile(x.path)||seen.has(x.path)||manifest.length>=MAX_FILES||!Number.isInteger(x.bytes)||x.bytes<0||x.bytes>MAX_FILE||typeof x.data!=='string'||typeof x.sha256!=='string')throw Error('Rrugë ose manifest jo i vlefshëm.');
   const b=Buffer.from(x.data,'base64');if(b.length!==x.bytes||b.toString('base64')!==x.data||sha(b)!==x.sha256)throw Error('SHA256 nuk përputhet.');
   validateContents(x.path,b);seen.add(x.path);manifest.push({path:x.path,bytes:x.bytes,sha256:x.sha256});total+=b.length;if(total>MAX_TOTAL)throw Error('Kufiri total.');
   if(stage){const target=path.join(stage,x.path);await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});await fs.writeFile(target,b,{mode:0o600,flag:'wx'})}
  }
  await pumping;
  if(!head||!end||!seen.has('state.json')||end.count!==manifest.length||end.total!==total||end.manifestHash!==sha(Buffer.from(JSON.stringify(manifest))))throw Error('Manifest i paplotë.');
  if(stage){ // Never overwrite even an empty directory created during verification.
   await fs.mkdir(dest,{mode:0o700});try{for(const n of await fs.readdir(stage))await fs.rename(path.join(stage,n),path.join(dest,n));}catch(e){await fs.rm(dest,{recursive:true,force:true});throw e}
  }
  return {verified:true,startedAt:head.startedAt,finishedAt:end.finishedAt,files:manifest,total,destination:dest,consistency:head.consistency};
 }finally{rl.close();out.destroy();await pumping.catch(()=>{});if(stage)await fs.rm(stage,{recursive:true,force:true})}
}
export function createBackup18({dataDir,key,token,clock=Date.now,external=true,tempRoot}){
 let busy=false,last=null,lastStarted=null;
 const configured=validKey(key),tokenEnabled=configured&&validKey(token)&&!matchesToken('Bearer '+key,token);
 function view(){return {configured,tokenEnabled,busy,last,execution:false,maxMiB:192}}
 function authorize(header){return tokenEnabled&&matchesToken(header,token)}
 async function create(){
  if(!configured)throw Error('OPS18_BACKUP_KEY mungon ose nuk është 64 hex.');
  const now=clock();if(busy||lastStarted!==null&&now-lastStarted<5*60000)throw Error('Backup në proces ose prit 5 minuta.');
  busy=true;lastStarted=now;
  try{
   const b=await makeBackup18({dataDir,key,clock,tempRoot});
   last={at:clock(),status:'READY',count:b.count,bytes:b.bytes,sha256:b.sha256};
   const cleanup=b.cleanup;return {...b,cleanup:async()=>{try{await cleanup()}finally{busy=false}}};
  }catch(e){busy=false;last={at:clock(),status:'FAILED'};throw e}
 }
 return {view,authorize,create};
}
